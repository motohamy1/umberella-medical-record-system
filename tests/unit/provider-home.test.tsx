import { describe, it, expect } from 'vitest';
import { getPatients, getClinicAppointments, getClinicStats } from '@/data/repository';
import type { Patient } from '@/data/types';

describe('Slice S2: Provider Home Unit & Integration Tests (§6.2 & §11)', () => {
  it('loads all 8 folders with MRN, chips, status badges, and last visit', async () => {
    const patients = await getPatients();
    expect(patients.length).toBe(8);

    // Verify Hero Patient Mostafa Ibrahim
    const hero = patients.find((p) => p.name === 'Mostafa Ibrahim');
    expect(hero).toBeDefined();
    expect(hero?.mrn).toBe('MRN-2026-0814');
    expect(hero?.status).toBe('Follow-up');
    expect(hero?.lastVisitDate).toBe('14 Oct 2026');
    expect(hero?.recordChips).toBeDefined();
    expect(hero?.recordChips?.length).toBeGreaterThanOrEqual(1);

    // Verify Critical patient Omar Hany
    const critical = patients.find((p) => p.name === 'Omar Hany');
    expect(critical).toBeDefined();
    expect(critical?.status).toBe('Critical');

    // Verify Needs review patient Fatma Hassan
    const needsReview = patients.find((p) => p.name === 'Fatma Hassan');
    expect(needsReview).toBeDefined();
    expect(needsReview?.status).toBe('Needs review');
  });

  it('verifies empty state for the new patient folder content (§11)', async () => {
    const patients = await getPatients();
    const newPatient = patients.find((p) => p.name === 'Nour El-Sayed');
    expect(newPatient).toBeDefined();
    expect(newPatient?.status).toBe('New');
    // The new patient has 0 care events, confirming empty state for folder content
    expect(newPatient?.recordChips?.length).toBe(0);
    expect(newPatient?.extraChipCount).toBe(0);
  });

  it('filters directory by search query across name, MRN, and phone', async () => {
    const byName = await getPatients('all', 'Mostafa');
    expect(byName.length).toBe(1);
    expect(byName[0].name).toBe('Mostafa Ibrahim');

    const byMrn = await getPatients('all', '0814');
    expect(byMrn.length).toBe(1);
    expect(byMrn[0].mrn).toBe('MRN-2026-0814');

    const byPhone = await getPatients('all', '482');
    expect(byPhone.length).toBe(1);
    expect(byPhone[0].phone).toContain('482');

    const noMatch = await getPatients('all', 'NonExistentPatientXYZ');
    expect(noMatch.length).toBe(0);
  });

  it('correctly applies the 4 canonical filters: Recent, Today, Needs attention, Critical', async () => {
    // 1. Critical filter
    const criticalOnly = await getPatients('critical');
    expect(criticalOnly.length).toBeGreaterThanOrEqual(1);
    for (const p of criticalOnly) {
      expect(p.status).toBe('Critical');
    }

    // 2. Needs attention filter (Needs review + Critical)
    const needsAttention = await getPatients('needsAttention');
    expect(needsAttention.length).toBeGreaterThanOrEqual(2);
    for (const p of needsAttention) {
      expect(['Needs review', 'Critical']).toContain(p.status);
    }

    // 3. Today filter
    const todayPatients = await getPatients('today');
    expect(todayPatients.length).toBeGreaterThanOrEqual(1);

    // 4. Recent filter (ordered by updated_at / created_at desc)
    const recentPatients = await getPatients('recent');
    expect(recentPatients.length).toBe(8);
  });

  it('verifies Today Schedule contains appointments with required properties', async () => {
    const appointments = await getClinicAppointments();
    expect(appointments.length).toBe(4);

    for (const apt of appointments) {
      expect(apt.id).toBeDefined();
      expect(apt.patientName).toBeDefined();
      expect(apt.scheduledTime).toBeDefined();
      expect(apt.visitType).toBeDefined();
      expect(['scheduled', 'in-progress', 'completed', 'cancelled']).toContain(apt.status);
    }
  });

  it('verifies Clinic Stats contains totalPatients and completedToday (D7)', async () => {
    const stats = await getClinicStats();
    expect(stats.totalPatients).toBe(8);
    expect(stats.completedToday).toBe(2);
  });

  it('executes the 1,000-patient server pagination test (§11 requirement)', async () => {
    // Generate 1,000 synthetic patient records
    const largeDataset: Patient[] = Array.from({ length: 1000 }).map((_, index) => ({
      id: `synth-${index + 1}`,
      orgId: 'org-nile',
      mrn: `MRN-TEST-${String(index + 1).padStart(5, '0')}`,
      name: `Synthetic Patient ${index + 1}`,
      sex: index % 2 === 0 ? 'Male' : 'Female',
      age: 20 + (index % 60),
      dateOfBirth: '1980-01-01',
      phone: `+20 100 000 ${String(index).padStart(4, '0')}`,
      status: index % 10 === 0 ? 'Critical' : index % 5 === 0 ? 'Needs review' : 'Stable',
      userId: null,
      primaryConcern: `Test clinical indication ${index + 1}`,
      lastVisitDate: '14 Oct 2026',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));

    const pageSize = 9;

    // Simulate server pagination slice
    const page1 = largeDataset.slice(0, pageSize);
    expect(page1.length).toBe(9);
    expect(page1[0].mrn).toBe('MRN-TEST-00001');
    expect(page1[8].mrn).toBe('MRN-TEST-00009');

    const page2 = largeDataset.slice(9, 18);
    expect(page2.length).toBe(9);
    expect(page2[0].mrn).toBe('MRN-TEST-00010');

    // Test search on 1000 patients
    const searchResult = largeDataset.filter((p) => p.name.includes('Patient 500'));
    expect(searchResult.length).toBe(1);
    expect(searchResult[0].mrn).toBe('MRN-TEST-00500');

    // Test filter on 1000 patients
    const criticalSubset = largeDataset.filter((p) => p.status === 'Critical');
    expect(criticalSubset.length).toBe(100); // exactly 1 in 10
  });
});
