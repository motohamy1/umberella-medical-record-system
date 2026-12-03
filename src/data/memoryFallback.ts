/**
 * Non-production in-memory fallback used only when DATABASE_URL is absent (e.g. isolated unit tests).
 * Local filesystem persistence is permanently removed.
 */

export interface MemoryStoreShape {
  patients: unknown[];
  careEvents: unknown[];
  vitals: unknown[];
  appointments: unknown[];
  visits: unknown[];
  medications: unknown[];
  labs: unknown[];
  imaging: unknown[];
  clinics: unknown[];
  visitCycleTracks: unknown[];
  patientCycleStates: unknown[];
  clinicDayBlocks: unknown[];
  queueOverrideAudits: unknown[];
  patientDependentLinks: Record<string, unknown>;
  [key: string]: unknown;
}

function createEmptyStore(): MemoryStoreShape {
  return {
    patients: [],
    careEvents: [],
    vitals: [],
    appointments: [],
    visits: [],
    medications: [],
    labs: [],
    imaging: [],
    clinics: [],
    visitCycleTracks: [],
    patientCycleStates: [],
    clinicDayBlocks: [],
    queueOverrideAudits: [],
    patientDependentLinks: {},
  };
}

let memoryStore: MemoryStoreShape = createEmptyStore();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readMemoryStore(): any {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('In-memory fallback is disabled in production. All clinic data must persist to Postgres.');
  }
  return memoryStore;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function writeMemoryStore(next: any): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('In-memory fallback is disabled in production. All clinic data must persist to Postgres.');
  }
  memoryStore = {
    ...createEmptyStore(),
    ...next,
  };
}

export function resetMemoryStore(): void {
  memoryStore = createEmptyStore();
}
