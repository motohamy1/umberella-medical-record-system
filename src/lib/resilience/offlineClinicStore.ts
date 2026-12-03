import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import type { BoardAppointment, DayBoardSnapshot } from '@/modules/scheduling/repository';
import type { AppointmentStatus } from '@/modules/scheduling/types';

export interface CachedScheduleSnapshot {
  key: string;
  orgId: string;
  branchId: string;
  dateKey: string;
  savedAt: number;
  board: DayBoardSnapshot;
  config?: ClinicConfigurationSnapshot;
}

export type OfflineOutboxStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export type OfflineOutboxItem =
  | {
      type: 'transition';
      id: string;
      orgId: string;
      branchId: string;
      dateKey: string;
      createdAt: number;
      status: OfflineOutboxStatus;
      attempts: number;
      lastError?: string;
      payload: {
        appointmentId: string;
        to: AppointmentStatus;
        patientLabel: string;
      };
    }
  | {
      type: 'book';
      id: string;
      orgId: string;
      branchId: string;
      dateKey: string;
      createdAt: number;
      status: OfflineOutboxStatus;
      attempts: number;
      lastError?: string;
      payload: {
        providerId: string;
        visitTypeId: string | null;
        startAt: string;
        sessionDateKey: string;
        contactName: string;
        contactPhone: string;
        dependentName: string | null;
        chiefComplaint: string | null;
        isUrgent: boolean;
        override: boolean;
        visitTypeLabel?: string;
        durationMin?: number;
      };
    };

const DB_NAME = 'umbrella_clinic_offline_v1';
const DB_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const OUTBOX_STORE = 'outbox';
const SNAPSHOT_MAX_AGE_MS = 48 * 60 * 60 * 1000;

const NETWORK_OR_DB_UNAVAILABLE_RE =
  /Failed to fetch|NetworkError|Load failed|503|ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|unreachable|DATABASE_URL|Control plane|fetch failed|network/i;

export function snapshotKey(orgId: string, branchId: string, dateKey: string): string {
  return `${orgId}::${branchId}::${dateKey}`;
}

export function isNetworkOrUnavailableError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!err) return false;
  const text =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
          ? (err as { message: string }).message
          : '';
  return NETWORK_OR_DB_UNAVAILABLE_RE.test(text);
}

export function applyOutboxToBoard(
  board: DayBoardSnapshot,
  items: OfflineOutboxItem[],
  branchId: string,
  dateKey: string
): { board: DayBoardSnapshot; pendingIds: Set<string>; conflictIds: Set<string> } {
  const appointments: BoardAppointment[] = board.appointments.map((a) => ({ ...a }));
  const pendingIds = new Set<string>();
  const conflictIds = new Set<string>();

  const relevant = items
    .filter((item) => item.branchId === branchId && item.dateKey === dateKey)
    .sort((a, b) => a.createdAt - b.createdAt);

  for (const item of relevant) {
    const isConflict = item.status === 'conflict';
    if (item.type === 'transition') {
      const target = appointments.find((a) => a.id === item.payload.appointmentId);
      if (target) {
        target.status = item.payload.to;
      }
      if (isConflict) {
        conflictIds.add(item.payload.appointmentId);
      } else {
        pendingIds.add(item.payload.appointmentId);
      }
      continue;
    }

    const durationMin = Math.max(5, item.payload.durationMin ?? 20);
    const startMs = new Date(item.payload.startAt).getTime();
    const safeStartIso = Number.isNaN(startMs) ? item.payload.startAt : new Date(startMs).toISOString();
    const safeEndIso = Number.isNaN(startMs)
      ? item.payload.startAt
      : new Date(startMs + durationMin * 60000).toISOString();

    if (!appointments.some((a) => a.id === item.id)) {
      const synthetic: BoardAppointment = {
        id: item.id,
        providerId: item.payload.providerId,
        branchId: item.branchId,
        visitTypeId: item.payload.visitTypeId,
        visitTypeNameAr: item.payload.visitTypeLabel || 'حجز (قيد المزامنة)',
        visitTypeNameEn: item.payload.visitTypeLabel || 'Booking (Pending sync)',
        visitTypeColor: null,
        visitTypePriceEgp: null,
        contactId: null,
        patientId: null,
        contactName: item.payload.contactName,
        contactPhone: item.payload.contactPhone,
        dependentName: item.payload.dependentName,
        dependentRelation: null,
        chiefComplaint: item.payload.chiefComplaint,
        bookingMode: 'slots',
        startAt: safeStartIso,
        endAt: safeEndIso,
        expectedStartAt: safeStartIso,
        expectedDurationMin: durationMin,
        durationMin,
        queueNumber: null,
        status: 'booked',
        confirmationState: 'confirmed',
        isUrgent: item.payload.isUrgent,
        source: 'secretary',
        notes: item.lastError || (isConflict ? 'Offline sync conflict' : 'Pending offline sync'),
        actualStart: null,
        actualEnd: null,
        patientConfirmedAt: null,
        reminder24hSentAt: null,
        reminder2hSentAt: null,
        twoAheadNotifiedAt: null,
        nextTurnNotifiedAt: null,
      };
      appointments.push(synthetic);
    }

    if (isConflict) {
      conflictIds.add(item.id);
    } else {
      pendingIds.add(item.id);
    }
  }

  appointments.sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  return {
    board: {
      ...board,
      appointments,
    },
    pendingIds,
    conflictIds,
  };
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return openOfflineDb().then((db) => {
    if (!db) return null;
    return new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = run(store);
        req.onsuccess = () => resolve((req.result as T) ?? null);
        req.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      } finally {
        // Close asynchronously once transaction settles
        setTimeout(() => {
          try {
            db.close();
          } catch {}
        }, 50);
      }
    });
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const res = await withStore<T[]>(storeName, 'readonly', (store) => store.getAll());
  return Array.isArray(res) ? res : [];
}

export async function saveScheduleSnapshot(snapshot: CachedScheduleSnapshot): Promise<void> {
  const all = await getAllFromStore<CachedScheduleSnapshot>(SNAPSHOT_STORE);
  const cutoff = Date.now() - SNAPSHOT_MAX_AGE_MS;
  for (const existing of all) {
    if (existing.savedAt < cutoff && existing.key !== snapshot.key) {
      await withStore(SNAPSHOT_STORE, 'readwrite', (store) => store.delete(existing.key));
    }
  }
  await withStore(SNAPSHOT_STORE, 'readwrite', (store) => store.put(snapshot));
}

export async function loadScheduleSnapshot(
  orgId: string,
  branchId: string,
  dateKey: string
): Promise<CachedScheduleSnapshot | null> {
  const key = snapshotKey(orgId, branchId, dateKey);
  return withStore<CachedScheduleSnapshot>(SNAPSHOT_STORE, 'readonly', (store) => store.get(key));
}

export async function loadLatestConfigSnapshot(orgId?: string): Promise<ClinicConfigurationSnapshot | null> {
  const all = await getAllFromStore<CachedScheduleSnapshot>(SNAPSHOT_STORE);
  const filtered = all
    .filter((s) => Boolean(s.config) && (!orgId || s.orgId === orgId))
    .sort((a, b) => b.savedAt - a.savedAt);
  return filtered[0]?.config ?? null;
}

export async function enqueueOutboxItem(item: OfflineOutboxItem): Promise<void> {
  await withStore(OUTBOX_STORE, 'readwrite', (store) => store.put(item));
}

export async function listOutboxItems(orgId: string): Promise<OfflineOutboxItem[]> {
  const all = await getAllFromStore<OfflineOutboxItem>(OUTBOX_STORE);
  return all.filter((i) => i.orgId === orgId).sort((a, b) => a.createdAt - b.createdAt);
}

export async function updateOutboxItem(id: string, patch: Partial<OfflineOutboxItem>): Promise<void> {
  const current = await withStore<OfflineOutboxItem>(OUTBOX_STORE, 'readonly', (store) => store.get(id));
  if (!current) return;
  const next = { ...current, ...patch } as OfflineOutboxItem;
  await withStore(OUTBOX_STORE, 'readwrite', (store) => store.put(next));
}

export async function removeOutboxItem(id: string): Promise<void> {
  await withStore(OUTBOX_STORE, 'readwrite', (store) => store.delete(id));
}

export async function clearAllOfflineClinicData(): Promise<void> {
  await withStore(SNAPSHOT_STORE, 'readwrite', (store) => store.clear());
  await withStore(OUTBOX_STORE, 'readwrite', (store) => store.clear());
}
