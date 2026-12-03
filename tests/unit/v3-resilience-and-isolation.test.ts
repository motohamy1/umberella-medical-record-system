import { describe, it, expect, vi } from 'vitest';
import { isTransientDbError, withDbRetry } from '@/lib/resilience/dbRetry';
import { readMemoryStore, writeMemoryStore } from '@/data/memoryFallback';
import { buildIdempotentAppointmentId } from '@/modules/scheduling/repository';
import {
  applyOutboxToBoard,
  isNetworkOrUnavailableError,
  type OfflineOutboxItem,
} from '@/lib/resilience/offlineClinicStore';
import type { BoardAppointment, DayBoardSnapshot } from '@/modules/scheduling/repository';

function sampleAppointment(overrides: Partial<BoardAppointment> = {}): BoardAppointment {
  return {
    id: 'apt-1',
    providerId: 'prv-1',
    branchId: 'br-1',
    visitTypeId: 'vt-1',
    visitTypeNameAr: 'كشف',
    visitTypeNameEn: 'Consultation',
    visitTypeColor: null,
    visitTypePriceEgp: 300,
    contactId: 'ct-1',
    patientId: 'p-1',
    contactName: 'Ahmed Ali',
    contactPhone: '+201001112223',
    dependentName: null,
    dependentRelation: null,
    chiefComplaint: null,
    bookingMode: 'slots',
    startAt: '2026-12-02T15:00:00.000Z',
    endAt: '2026-12-02T15:20:00.000Z',
    expectedStartAt: '2026-12-02T15:00:00.000Z',
    expectedDurationMin: 20,
    durationMin: 20,
    queueNumber: null,
    status: 'booked',
    confirmationState: 'confirmed',
    isUrgent: false,
    source: 'secretary',
    notes: null,
    actualStart: null,
    actualEnd: null,
    patientConfirmedAt: null,
    reminder24hSentAt: null,
    reminder2hSentAt: null,
    twoAheadNotifiedAt: null,
    nextTurnNotifiedAt: null,
    ...overrides,
  };
}

describe('Pillar 2 Resilience & Tenant Isolation', () => {
  it('identifies transient SQL and network errors while rejecting constraint and auth errors', () => {
    expect(isTransientDbError(Object.assign(new Error('admin shutdown'), { code: '57P01' }))).toBe(true);
    expect(isTransientDbError(Object.assign(new Error('connection failure'), { code: '08006' }))).toBe(true);
    expect(isTransientDbError(Object.assign(new Error('serialization'), { code: '40001' }))).toBe(true);
    expect(isTransientDbError(new Error('fetch failed: ECONNRESET'))).toBe(true);

    expect(isTransientDbError(Object.assign(new Error('slot overlap'), { code: '23P01' }))).toBe(false);
    expect(isTransientDbError(Object.assign(new Error('unique violation'), { code: '23505' }))).toBe(false);
    expect(isTransientDbError(new Error('UNAUTHORIZED'))).toBe(false);
    expect(isTransientDbError(new Error('FORBIDDEN'))).toBe(false);
  });

  it('retries transient DB errors with backoff and aborts immediately on non-transient errors', async () => {
    let transientCalls = 0;
    const sleep = vi.fn(async () => {});
    const result = await withDbRetry(
      async () => {
        transientCalls++;
        if (transientCalls < 3) {
          throw Object.assign(new Error('ETIMEDOUT'), { code: '08006' });
        }
        return 'ok';
      },
      { maxAttempts: 3, baseDelayMs: 50, sleep }
    );
    expect(result).toBe('ok');
    expect(transientCalls).toBe(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenNthCalledWith(1, 50);
    expect(sleep).toHaveBeenNthCalledWith(2, 100);

    let constraintCalls = 0;
    await expect(
      withDbRetry(
        async () => {
          constraintCalls++;
          throw Object.assign(new Error('slot_taken'), { code: '23P01' });
        },
        { maxAttempts: 3, baseDelayMs: 50, sleep }
      )
    ).rejects.toThrow('slot_taken');
    expect(constraintCalls).toBe(1);
  });

  it('disables memory store reads and writes in production even when DATABASE_URL is set', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevDb = process.env.DATABASE_URL;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
      expect(() => readMemoryStore()).toThrow(/In-memory fallback is disabled in production/);
      expect(() => writeMemoryStore({ patients: [] })).toThrow(
        /In-memory fallback is disabled in production/
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevDb === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = prevDb;
      }
    }
  });

  it('computes deterministic org-scoped idempotent appointment IDs', () => {
    const a1 = buildIdempotentAppointmentId('org-a', 'req-123');
    const a2 = buildIdempotentAppointmentId('org-a', ' req-123 ');
    const b1 = buildIdempotentAppointmentId('org-b', 'req-123');
    const c1 = buildIdempotentAppointmentId('org-a', 'req-456');

    expect(a1).toBe(a2);
    expect(a1).toMatch(/^apt-req-[a-f0-9]{24}$/);
    expect(a1).not.toBe(b1);
    expect(a1).not.toBe(c1);
  });

  it('overlays pending and conflicted offline outbox items cleanly onto a DayBoardSnapshot', () => {
    const board: DayBoardSnapshot = {
      dateKey: '2026-12-02',
      generatedAt: '2026-12-02T12:00:00.000Z',
      appointments: [
        sampleAppointment({ id: 'apt-1', status: 'booked' }),
        sampleAppointment({ id: 'apt-2', status: 'booked' }),
      ],
      sessions: [],
    };

    const outbox: OfflineOutboxItem[] = [
      {
        type: 'transition',
        id: 'offline-tr-1',
        orgId: 'org-1',
        branchId: 'br-1',
        dateKey: '2026-12-02',
        createdAt: 1000,
        status: 'pending',
        attempts: 0,
        payload: { appointmentId: 'apt-1', to: 'arrived', patientLabel: 'Ahmed Ali' },
      },
      {
        type: 'transition',
        id: 'offline-tr-2',
        orgId: 'org-1',
        branchId: 'br-1',
        dateKey: '2026-12-02',
        createdAt: 1500,
        status: 'conflict',
        attempts: 1,
        lastError: 'Status changed elsewhere',
        payload: { appointmentId: 'apt-2', to: 'waiting', patientLabel: 'Sara Hassan' },
      },
      {
        type: 'book',
        id: 'offline-bk-1',
        orgId: 'org-1',
        branchId: 'br-1',
        dateKey: '2026-12-02',
        createdAt: 2000,
        status: 'pending',
        attempts: 0,
        payload: {
          providerId: 'prv-1',
          visitTypeId: 'vt-1',
          startAt: '2026-12-02T16:00:00.000Z',
          sessionDateKey: '2026-12-02',
          contactName: 'Mona Adel',
          contactPhone: '+201009998887',
          dependentName: null,
          chiefComplaint: 'Follow-up',
          isUrgent: false,
          override: false,
          durationMin: 30,
        },
      },
    ];

    const overlaid = applyOutboxToBoard(board, outbox, 'br-1', '2026-12-02');
    expect(overlaid.board.appointments).toHaveLength(3);
    expect(overlaid.board.appointments.find((a) => a.id === 'apt-1')?.status).toBe('arrived');
    expect(overlaid.board.appointments.find((a) => a.id === 'offline-bk-1')?.contactName).toBe(
      'Mona Adel'
    );
    expect(overlaid.pendingIds.has('apt-1')).toBe(true);
    expect(overlaid.pendingIds.has('offline-bk-1')).toBe(true);
    expect(overlaid.conflictIds.has('apt-2')).toBe(true);
  });

  it('distinguishes network or 503 unavailability from validation errors', () => {
    expect(isNetworkOrUnavailableError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkOrUnavailableError('Database unreachable (503)')).toBe(true);
    expect(isNetworkOrUnavailableError('DATABASE_URL is required')).toBe(true);
    expect(isNetworkOrUnavailableError('INVALID_PHONE')).toBe(false);
    expect(isNetworkOrUnavailableError('INVALID_TRANSITION')).toBe(false);
  });
});
