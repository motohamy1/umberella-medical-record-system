import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { VisitsTabView } from '@/components/patient/VisitsTabView';
import { getPatientVisits, getVisitById, getVisitVitals } from '@/data/repository';
import type { Visit, VitalObservation } from '@/data/types';

afterEach(() => {
  cleanup();
});

const mockVisits: Visit[] = [
  {
    id: 'vst-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    title: 'Routine Endocrine Follow-up',
    visitType: 'Endocrinology',
    reason: 'HbA1c optimization and Metformin dosage titration review',
    notes: 'S: Patient reports good adherence to Metformin. O: BP 124/82 mmHg. A: Type 2 diabetes well controlled. P: Continue Metformin 850mg BID.',
    plan: 'Maintain diet restrictions, repeat HbA1c in 3 months',
    status: 'completed',
    stage: 'after',
    occurredAt: '2026-10-14T10:30:00.000Z',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
  {
    id: 'vst-2',
    orgId: 'org-nile',
    patientId: 'p-001',
    title: 'Cardiology Blood Pressure Review',
    visitType: 'Cardiology',
    reason: 'Hypertension monitoring and Amlodipine titration check',
    notes: 'Blood pressure stable on Amlodipine 10mg daily.',
    plan: 'Continue current dosage, log daily morning BP.',
    status: 'completed',
    stage: 'after',
    occurredAt: '2026-09-18T14:00:00.000Z',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
  {
    id: 'vst-3',
    orgId: 'org-nile',
    patientId: 'p-001',
    title: 'Upcoming Diabetic Foot & Retinal Screening',
    visitType: 'Preventive Care',
    reason: 'Annual screening exam',
    status: 'scheduled',
    stage: 'before',
    occurredAt: '2026-11-20T09:00:00.000Z',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
];

const mockVitals: VitalObservation[] = [
  {
    id: 'vo-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    visitId: 'vst-1',
    metric: 'pressure',
    value: '124/82',
    unit: 'mmHg',
    measuredAt: '2026-10-14T10:35:00.000Z',
    source: 'doctor',
    createdBy: 'Nurse Fatima',
  },
  {
    id: 'vo-2',
    orgId: 'org-nile',
    patientId: 'p-001',
    visitId: 'vst-1',
    metric: 'pulse',
    value: '72',
    unit: 'bpm',
    measuredAt: '2026-10-14T10:35:00.000Z',
    source: 'doctor',
    createdBy: 'Nurse Fatima',
  },
];

describe('VisitsTabView Component (Slice S9)', () => {
  it('1. renders month groupings and visit rows with title, type, and date capsule', () => {
    render(
      <VisitsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        visits={mockVisits}
        vitals={mockVitals}
      />
    );

    // Grouping headings
    expect(screen.getByText(/October 2026/i)).toBeInTheDocument();
    expect(screen.getByText(/September 2026/i)).toBeInTheDocument();

    // Visit rows
    expect(screen.getByText('Routine Endocrine Follow-up')).toBeInTheDocument();
    expect(screen.getByText('Cardiology Blood Pressure Review')).toBeInTheDocument();
    expect(screen.getByText('Endocrinology')).toBeInTheDocument();
  });

  it('2. filters encounters by status tab pills', async () => {
    render(
      <VisitsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        visits={mockVisits}
        vitals={mockVitals}
      />
    );

    // Filter by Scheduled
    const scheduledBtn = screen.getByRole('button', { name: /scheduled/i });
    fireEvent.click(scheduledBtn);

    expect(screen.getByText('Upcoming Diabetic Foot & Retinal Screening')).toBeInTheDocument();
    expect(screen.queryByText('Routine Endocrine Follow-up')).not.toBeInTheDocument();

    // Switch back to All
    const allBtn = screen.getByRole('button', { name: /all/i });
    fireEvent.click(allBtn);

    expect(screen.getByText('Routine Endocrine Follow-up')).toBeInTheDocument();
  });

  it('3. opens the encounter detail modal when an encounter row is clicked', () => {
    render(
      <VisitsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        visits={mockVisits}
        vitals={mockVitals}
      />
    );

    const visitRow = screen.getByText('Routine Endocrine Follow-up');
    fireEvent.click(visitRow);

    // Header in modal
    expect(screen.getByText(/Encounter Stage/i)).toBeInTheDocument();
    expect(screen.getByText(/Attending Clinician/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Patient reports good adherence to Metformin/i).length).toBeGreaterThanOrEqual(1);
  });

  it('4. displays Before stage details: Pre-Consultation intake checklist & Chief Complaint', () => {
    render(
      <VisitsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        visits={mockVisits}
        vitals={mockVitals}
      />
    );

    // Open first visit modal
    fireEvent.click(screen.getByText('Routine Endocrine Follow-up'));

    // Switch to Before stage
    const beforeTabBtn = screen.getByRole('button', { name: /^before$/i });
    fireEvent.click(beforeTabBtn);

    expect(screen.getByText(/Pre-Consultation Clinical Intake & Triage/i)).toBeInTheDocument();
    expect(screen.getAllByText(/HbA1c optimization and Metformin/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Pre-visit Checklist:/i)).toBeInTheDocument();
    expect(screen.getByText(/Identification & MRN validated/i)).toBeInTheDocument();
  });

  it('5. displays During stage details: objective vitals telemetry and SOAP notes editor', () => {
    render(
      <VisitsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        visits={mockVisits}
        vitals={mockVitals}
      />
    );

    fireEvent.click(screen.getByText('Routine Endocrine Follow-up'));

    // Switch to During stage
    const duringTabBtn = screen.getByRole('button', { name: /^during$/i });
    fireEvent.click(duringTabBtn);

    expect(screen.getByText(/Vitals Taken at Visit/i)).toBeInTheDocument();
    expect(screen.getByText('124/82')).toBeInTheDocument();
    expect(screen.getByText('72')).toBeInTheDocument();
    expect(screen.getByText(/SOAP Format/i)).toBeInTheDocument();
  });

  it('6. invokes onUpdateVisitNotes when clinical notes are edited and saved', async () => {
    const onUpdateVisitNotes = vi.fn().mockResolvedValue(undefined);

    render(
      <VisitsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        visits={mockVisits}
        vitals={mockVitals}
        onUpdateVisitNotes={onUpdateVisitNotes}
      />
    );

    fireEvent.click(screen.getByText('Routine Endocrine Follow-up'));
    fireEvent.click(screen.getByRole('button', { name: /^during$/i }));

    const textarea = screen.getByPlaceholderText(/Enter subjective history/i);
    fireEvent.change(textarea, { target: { value: 'Updated SOAP documentation for diabetes' } });

    const saveBtn = screen.getByRole('button', { name: /save clinical notes/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(onUpdateVisitNotes).toHaveBeenCalledWith('vst-1', expect.objectContaining({
        notes: 'Updated SOAP documentation for diabetes',
      }));
    });
  });

  it('7. advances stage and invokes onUpdateVisitStage when stage button is clicked', async () => {
    const onUpdateVisitStage = vi.fn().mockResolvedValue(undefined);

    render(
      <VisitsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        visits={mockVisits}
        vitals={mockVitals}
        onUpdateVisitStage={onUpdateVisitStage}
      />
    );

    fireEvent.click(screen.getByText('Routine Endocrine Follow-up'));
    fireEvent.click(screen.getByRole('button', { name: /^before$/i }));

    const advanceBtn = screen.getByRole('button', { name: /advance to encounter \(during\)/i });
    fireEvent.click(advanceBtn);

    await waitFor(() => {
      expect(onUpdateVisitStage).toHaveBeenCalledWith('vst-1', 'during', expect.any(String));
    });
  });

  it('8. renders baseline empty state when no visits exist (p-007 baseline)', () => {
    render(
      <VisitsTabView
        patientId="p-007"
        patientName="Nour El-Sayed"
        visits={[]}
      />
    );

    expect(screen.getByText('No clinical encounters recorded')).toBeInTheDocument();
    expect(screen.getByText(/No past or scheduled visits on file/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /new visit/i })[0]).toBeInTheDocument();
  });
});

describe('Visits Repository Integration (Slice S9)', () => {
  it('9. getPatientVisits returns seeded visits for hero patient p-001', async () => {
    const visits = await getPatientVisits('p-001');
    expect(visits).toBeDefined();
    expect(visits.length).toBeGreaterThanOrEqual(17);
    expect(visits[0].patientId).toBe('p-001');
    // Sorted chronologically descending
    const firstDate = new Date(visits[0].occurredAt).getTime();
    const secondDate = new Date(visits[1].occurredAt).getTime();
    expect(firstDate).toBeGreaterThanOrEqual(secondDate);
  });

  it('10. getVisitById and getVisitVitals return specific encounter details and telemetry', async () => {
    const visit = await getVisitById('vst-1');
    expect(visit).not.toBeNull();
    expect(visit?.id).toBe('vst-1');
    expect(visit?.patientId).toBe('p-001');

    const vitals = await getVisitVitals('vst-1');
    expect(vitals).toBeDefined();
    expect(vitals.length).toBeGreaterThanOrEqual(1);
    expect(vitals[0].visitId).toBe('vst-1');
  });
});
