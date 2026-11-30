import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';
import { AllergiesTabView } from '@/components/patient/AllergiesTabView';
import { GeneticsTabView } from '@/components/patient/GeneticsTabView';
import { PatientContextBar } from '@/components/patient/PatientContextBar';
import {
  createAllergy,
  updateAllergy,
  getPatientGenetics,
  createGeneticFinding,
  getPatientAllergies,
} from '@/data/repository';
import type { Allergy, GeneticFinding, Patient } from '@/data/types';

afterEach(() => {
  cleanup();
});

const mockAllergies: Allergy[] = [
  {
    id: 'alg-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    substance: 'Penicillin',
    reaction: 'Anaphylaxis & severe angioedema',
    severity: 'critical',
    status: 'active',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
    createdAt: '2025-09-01T10:00:00.000Z',
  },
  {
    id: 'alg-2',
    orgId: 'org-nile',
    patientId: 'p-001',
    substance: 'Aspirin',
    reaction: 'Mild urticaria and localized rash',
    severity: 'mild',
    status: 'active',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
    createdAt: '2026-01-15T10:00:00.000Z',
  },
];

const mockGenetics: GeneticFinding[] = [
  {
    id: 'gen-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    finding: 'CYP2C19 *1/*1 Standard Metabolizer',
    sourceDocument: 'Comprehensive Pharmacogenomics Panel (GeneDX)',
    occurredAt: '2025-10-14T09:30:00.000Z',
    interpretation: 'Normal enzymatic metabolism of clopidogrel and standard activation kinetics.',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
    createdAt: '2025-10-14T09:30:00.000Z',
  },
  {
    id: 'gen-2',
    orgId: 'org-nile',
    patientId: 'p-001',
    finding: 'CYP2D6 *1/*2 Extensive Metabolizer',
    sourceDocument: 'Molecular Genetics Core Lab',
    occurredAt: '2026-02-20T11:00:00.000Z',
    interpretation: 'Standard conversion of prodrugs into active analgesics.',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
    createdAt: '2026-02-20T11:00:00.000Z',
  },
];

const mockPatient: Patient = {
  id: 'p-001',
  orgId: 'org-nile',
  mrn: 'MRN-2026-0041',
  name: 'Mostafa Ibrahim',
  sex: 'Male',
  age: 58,
  dateOfBirth: '1968-04-12',
  phone: '+20 100 234 5678',
  status: 'Stable',
  primaryConcern: 'Essential Hypertension, Type 2 Diabetes Mellitus',
  lastVisitDate: '2026-09-15',
  createdAt: '2024-01-01',
  updatedAt: '2026-09-15',
};

describe('Slice S12: Allergies & Genetics Tabs (§6.5 & §11)', () => {
  it('1. Renders AllergiesTabView with allergy rows, substances, reactions, and severity badges', () => {
    render(
      <AllergiesTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        allergies={mockAllergies}
      />
    );

    expect(screen.getByText('Allergies & Sensitivities')).toBeInTheDocument();
    expect(screen.getByText('Penicillin')).toBeInTheDocument();
    expect(screen.getByText('Anaphylaxis & severe angioedema')).toBeInTheDocument();
    expect(screen.getByText('Aspirin')).toBeInTheDocument();
    expect(screen.getByText('Mild urticaria and localized rash')).toBeInTheDocument();
  });

  it('2. Surfaces critical allergy with pulsing red indicator badge', () => {
    render(
      <AllergiesTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        allergies={mockAllergies}
      />
    );

    const criticalBadges = screen.getAllByTestId('critical-severity-badge');
    expect(criticalBadges.length).toBeGreaterThan(0);
    expect(criticalBadges[0]).toHaveTextContent('CRITICAL');
  });

  it('3. Filters allergies by severity pills (All, Critical, Mild)', () => {
    render(
      <AllergiesTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        allergies={mockAllergies}
      />
    );

    // Click Critical filter
    const criticalFilter = screen.getByTestId('allergy-filter-critical');
    fireEvent.click(criticalFilter);

    expect(screen.getByText('Penicillin')).toBeInTheDocument();
    expect(screen.queryByText('Aspirin')).not.toBeInTheDocument();

    // Click Mild filter
    const mildFilter = screen.getByTestId('allergy-filter-mild');
    fireEvent.click(mildFilter);

    expect(screen.queryByText('Penicillin')).not.toBeInTheDocument();
    expect(screen.getByText('Aspirin')).toBeInTheDocument();

    // Click All filter
    const allFilter = screen.getByTestId('allergy-filter-all');
    fireEvent.click(allFilter);

    expect(screen.getByText('Penicillin')).toBeInTheDocument();
    expect(screen.getByText('Aspirin')).toBeInTheDocument();
  });

  it('4. Renders NKDA designed empty state for baseline patient with 0 allergies (p-007 Nour El-Sayed)', () => {
    render(
      <AllergiesTabView
        patientId="p-007"
        patientName="Nour El-Sayed"
        allergies={[]}
      />
    );

    expect(screen.getByText('No Known Allergies (NKDA)')).toBeInTheDocument();
    expect(
      screen.getByText('Patient has no documented drug sensitivities or adverse environmental reactions on file.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add Allergy/i }).length).toBeGreaterThanOrEqual(2);
  });

  it('5. Doctor opens "+ Add Allergy" modal and submits new allergy', async () => {
    const handleAdd = vi.fn().mockResolvedValue(undefined);
    render(
      <AllergiesTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        allergies={mockAllergies}
        onAddAllergy={handleAdd}
      />
    );

    const addButton = screen.getByTestId('add-allergy-button');
    fireEvent.click(addButton);

    expect(screen.getByText('Record Patient Allergy / Adverse Reaction')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('input-allergy-substance'), {
      target: { value: 'Sulfa Drugs' },
    });
    fireEvent.change(screen.getByTestId('input-allergy-reaction'), {
      target: { value: 'Maculopapular rash' },
    });
    fireEvent.change(screen.getByTestId('select-allergy-severity'), {
      target: { value: 'severe' },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('submit-add-allergy'));
    });

    expect(handleAdd).toHaveBeenCalledTimes(1);
    expect(handleAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        substance: 'Sulfa Drugs',
        reaction: 'Maculopapular rash',
        severity: 'severe',
        status: 'active',
      })
    );
  });

  it('6. Doctor opens edit modal for an allergy and updates severity and reaction', async () => {
    const handleUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <AllergiesTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        allergies={mockAllergies}
        onUpdateAllergy={handleUpdate}
      />
    );

    const editBtn = screen.getByTestId('edit-allergy-btn-alg-1');
    fireEvent.click(editBtn);

    expect(screen.getByText('Edit Allergy Record')).toBeInTheDocument();
    expect(screen.getByTestId('edit-input-allergy-substance')).toHaveValue('Penicillin');

    fireEvent.change(screen.getByTestId('edit-input-allergy-reaction'), {
      target: { value: 'Severe anaphylactic shock & laryngeal edema' },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('submit-edit-allergy'));
    });

    expect(handleUpdate).toHaveBeenCalledTimes(1);
    expect(handleUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        allergyId: 'alg-1',
        substance: 'Penicillin',
        reaction: 'Severe anaphylactic shock & laryngeal edema',
        severity: 'critical',
      })
    );
  });

  it('7. Renders GeneticsTabView with restrained rows: finding, source document, date, and interpretation', () => {
    render(
      <GeneticsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        genetics={mockGenetics}
      />
    );

    expect(screen.getByText('Genetics & Genomic Profile')).toBeInTheDocument();
    expect(screen.getByText('CYP2C19 *1/*1 Standard Metabolizer')).toBeInTheDocument();
    expect(screen.getByText('Comprehensive Pharmacogenomics Panel (GeneDX)')).toBeInTheDocument();
    expect(screen.getByText('CYP2D6 *1/*2 Extensive Metabolizer')).toBeInTheDocument();
    expect(screen.getByText('Molecular Genetics Core Lab')).toBeInTheDocument();
  });

  it('8. Renders designed empty state for baseline patient with 0 genetic findings (p-007)', () => {
    render(
      <GeneticsTabView
        patientId="p-007"
        patientName="Nour El-Sayed"
        genetics={[]}
      />
    );

    expect(screen.getByText('No Genomic Findings Recorded')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Add Finding/i }).length).toBeGreaterThanOrEqual(2);
  });

  it('9. Doctor opens "+ Add Finding" modal and submits new genetic finding with provenance', async () => {
    const handleAdd = vi.fn().mockResolvedValue(undefined);
    render(
      <GeneticsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        genetics={mockGenetics}
        onAddFinding={handleAdd}
      />
    );

    const addBtn = screen.getByTestId('add-genetic-finding-button');
    fireEvent.click(addBtn);

    expect(screen.getByText('Record Genomic / Pharmacogenomic Finding')).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('input-genetic-finding'), {
      target: { value: 'VKORC1 -1639G>A Sensitive Warfarin Responder' },
    });
    fireEvent.change(screen.getByTestId('input-genetic-source-doc'), {
      target: { value: 'Anticoagulation Pharmacogenomics Panel' },
    });
    fireEvent.change(screen.getByTestId('input-genetic-interpretation'), {
      target: { value: 'Lower dose requirement for vitamin K antagonists.' },
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId('submit-add-genetic'));
    });

    expect(handleAdd).toHaveBeenCalledTimes(1);
    expect(handleAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        finding: 'VKORC1 -1639G>A Sensitive Warfarin Responder',
        sourceDocument: 'Anticoagulation Pharmacogenomics Panel',
        interpretation: 'Lower dose requirement for vitamin K antagonists.',
      })
    );
  });

  it('10. PatientContextBar surfaces patient context and critical allergy alert chip with pulsing dot', () => {
    const handleAllergyClick = vi.fn();
    render(
      <PatientContextBar
        patient={mockPatient}
        criticalAllergy={mockAllergies[0]}
        onAllergyClick={handleAllergyClick}
      />
    );

    expect(screen.getByTestId('patient-context-bar')).toBeInTheDocument();
    expect(screen.getByText('Mostafa Ibrahim')).toBeInTheDocument();
    expect(screen.getByText('Male · 58 yrs')).toBeInTheDocument();
    expect(screen.getByText('MRN-2026-0041')).toBeInTheDocument();

    const criticalChip = screen.getByTestId('context-critical-allergy-chip');
    expect(criticalChip).toBeInTheDocument();
    expect(criticalChip).toHaveTextContent('Critical: Penicillin (Anaphylaxis & severe angioedema)');

    fireEvent.click(criticalChip);
    expect(handleAllergyClick).toHaveBeenCalledTimes(1);
  });

  it('11. Repository integration: createAllergy, updateAllergy, and createGeneticFinding project to store and timeline', async () => {
    const newAllergy = await createAllergy({
      patientId: 'p-001',
      substance: 'Codeine',
      reaction: 'Severe nausea & respiratory depression',
      severity: 'severe',
      source: 'doctor',
      createdBy: 'Dr. Tarek',
    });

    expect(newAllergy.id).toBeDefined();
    expect(newAllergy.substance).toBe('Codeine');
    expect(newAllergy.severity).toBe('severe');

    const updated = await updateAllergy({
      allergyId: newAllergy.id,
      reaction: 'Life-threatening bronchospasm',
      severity: 'critical',
    });

    expect(updated).not.toBeNull();
    expect(updated?.severity).toBe('critical');

    const newGen = await createGeneticFinding({
      patientId: 'p-001',
      finding: 'SLCO1B1 *5 Reduced Transporter Function',
      sourceDocument: 'Statin Induced Myopathy Panel',
      occurredAt: '2026-03-10T12:00:00Z',
      source: 'doctor',
      createdBy: 'Dr. Tarek',
    });

    expect(newGen.id).toBeDefined();
    expect(newGen.finding).toBe('SLCO1B1 *5 Reduced Transporter Function');

    const allGen = await getPatientGenetics('p-001');
    expect(allGen.some((g) => g.id === newGen.id)).toBe(true);
  });
});
