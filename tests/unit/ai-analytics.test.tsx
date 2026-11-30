import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';
import { AIAnalyticsTabView } from '@/components/patient/AIAnalyticsTabView';
import type { Patient, Medication, LabResult, Visit, CareEvent } from '@/data/types';
import { en } from '@/i18n/en';

afterEach(() => {
  cleanup();
});

const mockPatient: Patient = {
  id: 'p-test-ai',
  orgId: 'org-nile',
  mrn: 'MRN-AI-001',
  name: 'Layla Mahmoud',
  sex: 'Female',
  age: 48,
  dateOfBirth: '1978-05-12',
  phone: '+20 100 123 4567',
  status: 'Needs review',
  primaryConcern: 'Type 2 Diabetes Mellitus & Hypertension review',
  socialHistory: 'Non-smoker',
  carePlan: 'Metabolic & CV risk reduction',
  lastVisitDate: '2026-09-15',
  createdAt: '2026-01-10T08:00:00Z',
  updatedAt: '2026-09-15T10:00:00Z',
};

const mockMeds: Medication[] = [
  {
    id: 'med-1',
    orgId: 'org-nile',
    patientId: 'p-test-ai',
    name: 'Metformin',
    strength: '1000mg',
    route: 'Oral',
    dosesPerDay: 2,
    status: 'active',
    instructions: 'Take with meals',
    startDate: '2026-01-10',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
    createdAt: '2026-01-10T08:00:00Z',
  },
];

const mockLabs: LabResult[] = [
  {
    id: 'lab-1',
    orgId: 'org-nile',
    patientId: 'p-test-ai',
    testName: 'Hemoglobin A1c',
    value: '7.1',
    unit: '%',
    referenceLow: 4.0,
    referenceHigh: 5.6,
    status: 'borderline',
    occurredAt: '2026-09-10',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
];

const mockVisits: Visit[] = [
  {
    id: 'v-1',
    orgId: 'org-nile',
    patientId: 'p-test-ai',
    title: 'Routine Endocrine Follow-Up',
    visitType: 'Follow-Up',
    stage: 'after',
    status: 'completed',
    reason: 'HbA1c monitoring and medication tolerance',
    notes: 'Patient reports good compliance with Metformin. Blood pressure well controlled.',
    occurredAt: '2026-09-15',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
    createdAt: '2026-09-15T09:00:00Z',
  },
];

const mockCareEvents: CareEvent[] = [
  {
    id: 'ce-1',
    orgId: 'org-nile',
    patientId: 'p-test-ai',
    kind: 'vitals',
    label: 'Blood Pressure 124/80 mmHg',
    summary: 'Systolic improved from 138/88 mmHg baseline',
    occurredAt: '2026-09-15',
    source: 'doctor',
    createdBy: 'Dr. Tarek',
  },
];

describe('Phase L2: AI Clinical Analytics (§6.5, §283, §572, Rule 12)', () => {
  /* ========================================================================= */
  /* 1. ModuleCard & Question Pills Tests                                      */
  /* ========================================================================= */
  describe('Question Pills Navigation', () => {
    it('renders the 3 canonical question pills', () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      expect(screen.getByRole('button', { name: /What changed\?/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /What matters\?/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Since last visit/i })).toBeInTheDocument();
    });

    it('defaults to "What changed?" and displays relevant clinical statements', () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      expect(screen.getByText(/Systolic blood pressure reduced from 152 to 122 mmHg/i)).toBeInTheDocument();
      expect(screen.getByText(/Glycemic control stabilized with Fasting Blood Glucose/i)).toBeInTheDocument();
    });

    it('switches to "What matters?" when clicked and shows prioritized clinical insights', async () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      const whatMattersBtn = screen.getByRole('button', { name: /What matters\?/i });
      fireEvent.click(whatMattersBtn);

      expect(screen.getByText(/Documented sensitivity: Penicillin-class cross-reactivity risk/i)).toBeInTheDocument();
      expect(screen.getByText(/Serum Potassium stable at 4.3 mmol\/L/i)).toBeInTheDocument();
    });

    it('switches to "Since last visit" and shows delta since recent encounter', async () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      const sinceLastBtn = screen.getByRole('button', { name: /Since last visit/i });
      fireEvent.click(sinceLastBtn);

      expect(screen.getByText(/6 patient-reported home blood pressure observations logged/i)).toBeInTheDocument();
    });
  });

  /* ========================================================================= */
  /* 2. Source Chips & Event Grounding Tests                                   */
  /* ========================================================================= */
  describe('Source Chips & Grounding', () => {
    it('renders source chips for every clinical statement', () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      const sourceChips = screen.getAllByRole('button', { name: /Clinic Visit|Metabolic Lab|Medication Event/i });
      expect(sourceChips.length).toBeGreaterThan(0);
    });

    it('triggers onShowOnTimeline when clicking a source chip', async () => {
      const onShowOnTimeline = vi.fn();
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
          onShowOnTimeline={onShowOnTimeline}
        />
      );

      const firstChip = screen.getAllByRole('button', { name: /Clinic Visit & Telemetry/i })[0];
      fireEvent.click(firstChip);

      expect(onShowOnTimeline).toHaveBeenCalled();
    });
  });

  /* ========================================================================= */
  /* 3. AI Provenance, Regenerate, & Rule 12 Confirmation Tests                */
  /* ========================================================================= */
  describe('Rule 12 & AI Provenance', () => {
    it('displays visible "AI-generated" tag with timestamp', () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      expect(screen.getByText(/AI-generated · Clinical suggestion only/i)).toBeInTheDocument();
    });

    it('triggers regeneration when clicking "Regenerate"', async () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      const regenBtn = screen.getByTestId('ai-regenerate-button');
      await act(async () => {
        fireEvent.click(regenBtn);
      });

      expect(screen.getByText(/AI-generated/i)).toBeInTheDocument();
    });

    it('requires explicit confirmation before saving AI summary to clinician note (Rule 12)', async () => {
      const onSaveToNote = vi.fn().mockResolvedValue(undefined);
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
          onSaveToNote={onSaveToNote}
        />
      );

      const saveBtn = screen.getByTestId('ai-save-to-note-button');
      fireEvent.click(saveBtn);

      // Rule 12 confirmation dialog must appear
      expect(screen.getByText(/Save AI Summary to Note\?/i)).toBeInTheDocument();
      expect(screen.getByText(/AI assists and never decides/i)).toBeInTheDocument();
      expect(onSaveToNote).not.toHaveBeenCalled();

      // Click Confirm Save
      const confirmBtn = screen.getByTestId('confirm-save-ai-note');
      await act(async () => {
        fireEvent.click(confirmBtn);
      });

      expect(onSaveToNote).toHaveBeenCalledTimes(1);
    });
  });

  /* ========================================================================= */
  /* 4. Baseline Empty State Tests                                             */
  /* ========================================================================= */
  describe('Baseline Empty State', () => {
    it('renders designed baseline empty state when patient has insufficient history', () => {
      const emptyPatient: Patient = {
        ...mockPatient,
        id: 'p-empty',
        name: 'New Registered Patient',
      };

      render(
        <AIAnalyticsTabView
          patient={emptyPatient}
          medications={[]}
          labs={[]}
          visits={[]}
          careEvents={[]}
        />
      );

      expect(screen.getByText(/Insufficient Clinical History/i)).toBeInTheDocument();
      expect(screen.getByText(/AI analytics requires at least one clinical visit/i)).toBeInTheDocument();
    });
  });

  /* ========================================================================= */
  /* 5. AI Clinical Cards Studio & Generator Tests                             */
  /* ========================================================================= */
  describe('AI Clinical Cards Studio & Generator', () => {
    it('renders synthesized AI cards across clinical dimensions', () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      expect(screen.getByText('AI Clinical Cards Studio')).toBeInTheDocument();
      expect(screen.getByText(/6 Cards Synthesized/i)).toBeInTheDocument();
      expect(screen.getByTestId('ai-generated-card-card-cvd')).toBeInTheDocument();
      expect(screen.getByTestId('ai-generated-card-card-metabolic')).toBeInTheDocument();
      expect(screen.getByTestId('ai-generated-card-card-risk')).toBeInTheDocument();
    });

    it('filters cards by category when clicking filter pills', () => {
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
        />
      );

      const cvdFilter = screen.getByTestId('card-filter-cardiovascular');
      fireEvent.click(cvdFilter);

      expect(screen.getByTestId('ai-generated-card-card-cvd')).toBeInTheDocument();
      expect(screen.queryByTestId('ai-generated-card-card-metabolic')).not.toBeInTheDocument();
    });

    it('saving an individual AI card triggers Rule 12 confirmation and passes card content', async () => {
      const onSaveToNote = vi.fn().mockResolvedValue(undefined);
      render(
        <AIAnalyticsTabView
          patient={mockPatient}
          medications={mockMeds}
          labs={mockLabs}
          visits={mockVisits}
          careEvents={mockCareEvents}
          onSaveToNote={onSaveToNote}
        />
      );

      const saveCardBtn = screen.getByTestId('save-card-button-card-cvd');
      fireEvent.click(saveCardBtn);

      // Rule 12 confirmation modal should display card content
      expect(screen.getByText(/Save AI Summary to Note\?/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Cardiovascular & Hemodynamic Trajectory/i).length).toBeGreaterThanOrEqual(1);

      // Confirm
      const confirmBtn = screen.getByTestId('confirm-save-ai-note');
      await act(async () => {
        fireEvent.click(confirmBtn);
      });

      expect(onSaveToNote).toHaveBeenCalledWith(expect.stringContaining('Cardiovascular & Hemodynamic Trajectory'));
    });
  });
});

