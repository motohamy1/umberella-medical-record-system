import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { MedicationsTabView } from '@/components/patient/MedicationsTabView';
import { getPatientMedications } from '@/data/repository';
import type { Medication, Allergy } from '@/data/types';

const mockMedications: Medication[] = [
  {
    id: 'med-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    name: 'Amlodipine',
    strength: '10 mg',
    dosesPerDay: 1,
    route: 'Oral',
    instructions: 'Take 1 tablet daily',
    status: 'active',
    startDate: '2025-05-02T10:00:00.000Z',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
  {
    id: 'med-2',
    orgId: 'org-nile',
    patientId: 'p-001',
    name: 'Metformin HCl',
    strength: '850 mg',
    dosesPerDay: 2,
    route: 'Oral',
    instructions: 'Take 1 tablet BID with meals',
    status: 'active',
    startDate: '2025-05-02T10:00:00.000Z',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
  {
    id: 'med-4',
    orgId: 'org-nile',
    patientId: 'p-001',
    name: 'Perindopril',
    strength: '4 mg',
    dosesPerDay: 1,
    route: 'Oral',
    instructions: 'Discontinued due to ACE inhibitor induced cough',
    status: 'stopped',
    startDate: '2025-11-03T11:00:00.000Z',
    endDate: '2025-12-03T11:00:00.000Z',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
];

const mockAllergies: Allergy[] = [
  {
    id: 'alg-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    substance: 'Penicillin',
    reaction: 'Urticarial rash & facial flushing',
    severity: 'moderate',
    status: 'active',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
    createdAt: '2025-05-01T10:00:00.000Z',
  },
];

describe('Slice S8: Medications Tab Component & Logic', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders Current and History filter pills with count badges', () => {
    render(
      <MedicationsTabView
        patientId="p-001"
        medications={mockMedications}
        allergies={mockAllergies}
      />
    );

    expect(screen.getByText('Current')).toBeInTheDocument();
    expect(screen.getByText('History')).toBeInTheDocument();
    // 2 active in Current, 1 stopped in History
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('renders active medications in Current view', () => {
    render(
      <MedicationsTabView
        patientId="p-001"
        medications={mockMedications}
        allergies={mockAllergies}
      />
    );

    expect(screen.getByText('Amlodipine')).toBeInTheDocument();
    expect(screen.getByText('10 mg')).toBeInTheDocument();
    expect(screen.getByText('Metformin HCl')).toBeInTheDocument();
    expect(screen.getByText('850 mg')).toBeInTheDocument();
    expect(screen.queryByText('Perindopril')).not.toBeInTheDocument();
  });

  it('switches to History view and renders discontinued medications', () => {
    render(
      <MedicationsTabView
        patientId="p-001"
        medications={mockMedications}
        allergies={mockAllergies}
      />
    );

    // Click History pill
    const historyButton = screen.getByRole('button', { name: /history/i });
    fireEvent.click(historyButton);

    expect(screen.getByText('Perindopril')).toBeInTheDocument();
    expect(screen.getByText('Discontinued due to ACE inhibitor induced cough')).toBeInTheDocument();
    expect(screen.queryByText('Amlodipine')).not.toBeInTheDocument();
  });

  it('renders allergy cross-reactivity warning banner when patient has penicillin sensitivity', () => {
    render(
      <MedicationsTabView
        patientId="p-001"
        medications={mockMedications}
        allergies={mockAllergies}
      />
    );

    expect(screen.getByText(/Potential Sensitivity Flag/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Penicillin/i).length).toBeGreaterThanOrEqual(1);
  });

  it('does not render allergy warning when patient has no allergies (e.g. Nour El-Sayed baseline)', () => {
    render(
      <MedicationsTabView
        patientId="p-007"
        medications={[]}
        allergies={[]}
      />
    );

    expect(screen.queryByText(/Potential Sensitivity Flag/i)).not.toBeInTheDocument();
  });

  it('renders clean empty state when no active medications exist (Nour El-Sayed baseline)', () => {
    render(
      <MedicationsTabView
        patientId="p-007"
        medications={[]}
        allergies={[]}
      />
    );

    expect(screen.getByText(/No active medications on file/i)).toBeInTheDocument();
  });

  it('calls onShowOnTimeline when Show on timeline button is clicked', () => {
    const handleShowOnTimeline = vi.fn();
    render(
      <MedicationsTabView
        patientId="p-001"
        medications={mockMedications}
        allergies={mockAllergies}
        onShowOnTimeline={handleShowOnTimeline}
      />
    );

    const timelineButtons = screen.getAllByTitle(/Jump to timeline at start date/i);
    expect(timelineButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(timelineButtons[0]);

    expect(handleShowOnTimeline).toHaveBeenCalledWith('2025-05-02T10:00:00.000Z');
  });

  it('opens change dose modal when Change dose is clicked', () => {
    render(
      <MedicationsTabView
        patientId="p-001"
        medications={mockMedications}
        allergies={mockAllergies}
      />
    );

    const changeDoseButtons = screen.getAllByRole('button', { name: /change dose/i });
    fireEvent.click(changeDoseButtons[0]);

    expect(screen.getByText(/Change Dosage: Amlodipine/i)).toBeInTheDocument();
  });

  it('opens discontinue modal when Stop is clicked', () => {
    render(
      <MedicationsTabView
        patientId="p-001"
        medications={mockMedications}
        allergies={mockAllergies}
      />
    );

    const stopButtons = screen.getAllByRole('button', { name: /stop/i });
    fireEvent.click(stopButtons[0]);

    expect(screen.getByText(/Discontinue Medication: Amlodipine/i)).toBeInTheDocument();
  });

  it('loads hero patient medications from repository', async () => {
    const heroMeds = await getPatientMedications('p-001');
    expect(heroMeds.length).toBeGreaterThanOrEqual(4);
    const activeHeroMeds = heroMeds.filter((m) => m.status === 'active');
    expect(activeHeroMeds.length).toBeGreaterThanOrEqual(3);

    const baselineMeds = await getPatientMedications('p-007');
    expect(baselineMeds.length).toBe(0);
  });
});
