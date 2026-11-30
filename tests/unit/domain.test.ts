import { describe, it, expect, beforeEach } from 'vitest';
import { readStore } from '@/data/db';
import {
  getPatients,
  getPatientById,
  getTimeline,
  getSeries,
  getClinicStats,
  getClinicAppointments,
} from '@/data/repository';

describe('Slice S1: Domain Core & Demo Dataset Verification', () => {
  it('loads the 8 canonical synthetic patients from §8.3 (Tiffany Woodward removed)', async () => {
    const patients = await getPatients();
    expect(patients.length).toBe(8);

    // Verify synthetic patient names
    const names = patients.map((p) => p.name);
    expect(names).toContain('Mostafa Ibrahim');
    expect(names).toContain('Fatma Hassan');
    expect(names).toContain('Omar Hany');
    expect(names).toContain('Ahmed Nabil');
    expect(names).toContain('Salma Reda');
    expect(names).toContain('Kareem Tarek');
    expect(names).toContain('Nour El-Sayed');
    expect(names).toContain('Layla Mahmoud');

    // Hard Rule 1 & 2 check: No reference image names
    expect(names).not.toContain('Tiffany Woodward');
  });

  it('asserts hero patient Mostafa Ibrahim meets minimum clinical content thresholds (§8.4)', async () => {
    const hero = await getPatientById('p-001');
    expect(hero).toBeDefined();
    expect(hero?.name).toBe('Mostafa Ibrahim');
    expect(hero?.status).toBe('Follow-up');

    const store = readStore();
    const heroVisits = (store.visits || []).filter((v: any) => v.patientId === 'p-001');
    const heroVitals = (store.vitals || []).filter((v: any) => v.patientId === 'p-001');
    const heroLabs = (store.labs || []).filter((l: any) => l.patientId === 'p-001');
    const heroImaging = (store.imaging || []).filter((i: any) => i.patientId === 'p-001');
    const heroSymptoms = (store.symptoms || []).filter((s: any) => s.patientId === 'p-001');
    const heroHospitalizations = (store.hospitalizations || []).filter((h: any) => h.patientId === 'p-001');
    const heroEcg = (store.ecg || []).filter((e: any) => e.patientId === 'p-001');
    const heroAllergies = (store.allergies || []).filter((a: any) => a.patientId === 'p-001');
    const heroDocs = (store.documents || []).filter((d: any) => d.patientId === 'p-001');
    const heroEvents = (store.careEvents || []).filter((c: any) => c.patientId === 'p-001');

    // Thresholds from §8.4
    expect(heroVisits.length).toBeGreaterThanOrEqual(17);
    expect(heroVitals.length).toBeGreaterThanOrEqual(150);
    expect(heroLabs.length).toBeGreaterThanOrEqual(12);
    expect(heroImaging.length).toBeGreaterThanOrEqual(2);
    expect(heroSymptoms.length).toBeGreaterThanOrEqual(10);
    expect(heroHospitalizations.length).toBeGreaterThanOrEqual(1);
    expect(heroEcg.length).toBeGreaterThanOrEqual(2);
    expect(heroAllergies.length).toBeGreaterThanOrEqual(1);
    expect(heroDocs.length).toBeGreaterThanOrEqual(3);
    expect(heroEvents.length).toBeGreaterThanOrEqual(20);
  });

  it('exercises new patient Nour El-Sayed as zero-event empty state baseline (§8.3 & §8.4)', async () => {
    const newPt = await getPatientById('p-007');
    expect(newPt).toBeDefined();
    expect(newPt?.status).toBe('New');

    const store = readStore();
    const newPtEvents = (store.careEvents || []).filter((c: any) => c.patientId === 'p-007');
    const newPtVisits = (store.visits || []).filter((v: any) => v.patientId === 'p-007');

    expect(newPtEvents.length).toBe(0);
    expect(newPtVisits.length).toBe(0);
  });

  it('projects timeline milestones and events via getTimeline (§7.2)', async () => {
    const timeline = await getTimeline('p-001');
    expect(timeline.milestones.length).toBeGreaterThanOrEqual(17);
    expect(timeline.events.length).toBeGreaterThanOrEqual(20);

    // Filter by kind
    const labTimeline = await getTimeline('p-001', undefined, undefined, ['lab']);
    expect(labTimeline.events.every((e) => e.kind === 'lab')).toBe(true);
  });

  it('extracts numerical time-series for sparklines via getSeries (§7.2)', async () => {
    const bpSeries = await getSeries('p-001', 'pressure');
    expect(bpSeries.length).toBeGreaterThanOrEqual(150);
    expect(bpSeries[0]).toHaveProperty('systolic');
    expect(bpSeries[0]).toHaveProperty('diastolic');

    // Confirm downwards systolic trend (168 -> 128)
    const earlyReading = bpSeries[0].systolic!;
    const latestReading = bpSeries[bpSeries.length - 1].systolic!;
    expect(earlyReading).toBeGreaterThan(latestReading);
  });

  it('verifies appointments and clinic stats with wait times', async () => {
    const apts = await getClinicAppointments();
    expect(apts.length).toBe(4);

    const stats = await getClinicStats();
    expect(stats.totalPatients).toBe(8);
    expect(stats.completedToday).toBe(2);
    expect(stats.waitTimes).toBe('12 min');
  });
});
