// @vitest-environment node
import '@/data/db';
import { afterAll, describe, expect, it } from 'vitest';
import { requireDb } from '@/data/db';
import { addDaysToDateKey, getCairoDateKey, weekdayOfDateKey } from '@/lib/timezone';
import {
  bookAppointment,
  deleteAppointmentsForTests,
  findAvailability,
  transitionAppointment,
} from '@/modules/scheduling/repository';

const hasDb = Boolean(process.env.DATABASE_URL);
const ORG = 'org-demo-derm';
const BRANCH = 'br-derm-moh';
const PHONE_PREFIX = '+201000000';

function nextWeekday(weekday: number, minDaysAhead = 3): string {
  const today = getCairoDateKey();
  for (let i = minDaysAhead; i < minDaysAhead + 14; i++) {
    const key = addDaysToDateKey(today, i);
    if (weekdayOfDateKey(key) === weekday) return key;
  }
  throw new Error('no matching weekday');
}

const created: string[] = [];

function track(ids: Array<string | null>) {
  for (const id of ids) if (id) created.push(id);
}

async function bookAs(n: number, providerId: string, startAt: string) {
  return bookAppointment({
    orgId: ORG,
    branchId: BRANCH,
    providerId,
    startAt,
    contactName: `Concurrency Test ${n}`,
    contactPhone: `${PHONE_PREFIX}${String(n).padStart(3, '0')}`,
    actor: 'integration-test',
  });
}

describe.skipIf(!hasDb)('M3 concurrency against the real database', () => {
  afterAll(async () => {
    await deleteAppointmentsForTests(ORG, created);
    await (requireDb() as unknown as { query: (q: string, p: unknown[]) => Promise<unknown> }).query(
      `DELETE FROM contacts WHERE org_id = $1 AND phone LIKE $2`,
      [ORG, `${PHONE_PREFIX}%`]
    );
  });

  it('lets exactly one of six simultaneous bookings take the same slot', async () => {
    const dateKey = nextWeekday(6);
    const availability = await findAvailability({
      orgId: ORG,
      providerId: 'prv-derm-1',
      branchId: BRANCH,
      dateKey,
    });
    expect(availability.options.length).toBeGreaterThan(0);
    const startAt = availability.options[0].startAt;

    const results = await Promise.all([1, 2, 3, 4, 5, 6].map((n) => bookAs(n, 'prv-derm-1', startAt)));
    track(results.map((r) => r.appointmentId));

    const winners = results.filter((r) => r.created);
    const losers = results.filter((r) => !r.created);
    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(5);
    for (const loser of losers) {
      expect(loser.outcome).toBe('rejected');
      expect(loser.alternatives.length).toBeGreaterThan(0);
      expect(loser.alternatives.every((a) => a.startAt !== startAt || a.dateKey !== dateKey)).toBe(true);
    }
  });

  it('never double-books a provider even when requests race across different slots', async () => {
    const dateKey = nextWeekday(1);
    const availability = await findAvailability({
      orgId: ORG,
      providerId: 'prv-derm-1',
      branchId: BRANCH,
      dateKey,
    });
    const [first, second] = availability.options;
    const results = await Promise.all([
      bookAs(11, 'prv-derm-1', first.startAt),
      bookAs(12, 'prv-derm-1', first.startAt),
      bookAs(13, 'prv-derm-1', second.startAt),
      bookAs(14, 'prv-derm-1', second.startAt),
    ]);
    track(results.map((r) => r.appointmentId));
    expect(results.filter((r) => r.created)).toHaveLength(2);
  });

  it('assigns unique queue numbers to simultaneous queue bookings', async () => {
    const dateKey = nextWeekday(0);
    const availability = await findAvailability({
      orgId: ORG,
      providerId: 'prv-derm-2',
      branchId: BRANCH,
      dateKey,
    });
    expect(availability.options[0].mode).toBe('queue');
    const startAt = availability.options[0].startAt;
    const results = await Promise.all([21, 22, 23, 24].map((n) => bookAs(n, 'prv-derm-2', startAt)));
    track(results.map((r) => r.appointmentId));

    const numbers = results.filter((r) => r.created).map((r) => r.queueNumber);
    expect(numbers).toHaveLength(4);
    expect(new Set(numbers).size).toBe(4);
  });

  it('follows the status flow and records history', async () => {
    const dateKey = nextWeekday(6, 10);
    const availability = await findAvailability({
      orgId: ORG,
      providerId: 'prv-derm-1',
      branchId: BRANCH,
      dateKey,
    });
    const booked = await bookAs(31, 'prv-derm-1', availability.options[0].startAt);
    track([booked.appointmentId]);
    expect(booked.created).toBe(true);
    const id = booked.appointmentId as string;

    const skip = await transitionAppointment({ orgId: ORG, appointmentId: id, to: 'completed', actor: 'test' });
    expect(skip.ok).toBe(false);

    for (const to of ['arrived', 'in_visit', 'completed'] as const) {
      const step = await transitionAppointment({ orgId: ORG, appointmentId: id, to, actor: 'test' });
      expect(step.ok).toBe(true);
    }

    const events = (await (requireDb() as unknown as {
      query: (q: string, p: unknown[]) => Promise<Array<{ event_type: string }>>;
    }).query(`SELECT event_type FROM appointment_events WHERE appointment_id = $1`, [id])) as Array<{
      event_type: string;
    }>;
    expect(events.length).toBe(4);
  });
});
