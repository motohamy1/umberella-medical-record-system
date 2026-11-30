import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';
import { NextUpCard } from '@/components/patient/home/NextUpCard';
import { HealthSnapshotCard } from '@/components/patient/home/HealthSnapshotCard';
import { QuickLogCard } from '@/components/patient/home/QuickLogCard';
import { MyCarePlanCard } from '@/components/patient/home/MyCarePlanCard';
import {
  getPatientHomeData,
  recordPatientObservation,
  recordPatientMedicationTaken,
} from '@/data/repository';
import type { Medication } from '@/data/types';
import { en } from '@/i18n/en';

afterEach(() => {
  cleanup();
});

const mockMedication: Medication = {
  id: 'med-001',
  orgId: 'org-nile',
  patientId: 'p-001',
  name: 'Amlodipine',
  strength: '10 mg',
  route: 'oral',
  dosesPerDay: 1,
  startDate: '2025-09-01T08:00:00.000Z',
  status: 'active',
  instructions: 'Take 1 tablet daily in the morning with water',
  source: 'doctor',
  createdBy: 'Dr. Tarek',
  createdAt: '2025-09-01T08:00:00.000Z',
};

describe('S13: Patient Home Unit Tests', () => {
  /* ========================================================================= */
  /* 1. NextUpCard Tests                                                       */
  /* ========================================================================= */
  describe('NextUpCard', () => {
    it('renders active due medication with instruction and Log taken button', () => {
      render(
        <NextUpCard
          medication={mockMedication}
          dict={en.patientHome}
        />
      );

      expect(screen.getByTestId('next-up-card')).toBeInTheDocument();
      expect(screen.getByText('Next up')).toBeInTheDocument();
      expect(screen.getByText(/Amlodipine/)).toBeInTheDocument();
      expect(screen.getByText('10 mg')).toBeInTheDocument();
      expect(screen.getByText('Take 1 tablet daily in the morning with water')).toBeInTheDocument();
      expect(screen.getByTestId('log-taken-button')).toBeInTheDocument();
      expect(screen.getByText('Log taken')).toBeInTheDocument();
    });

    it('clicking Log taken button invokes onLogTaken callback and updates UI state', async () => {
      const onLogTakenMock = vi.fn().mockResolvedValue(undefined);
      render(
        <NextUpCard
          medication={mockMedication}
          onLogTaken={onLogTakenMock}
          dict={en.patientHome}
        />
      );

      const logButton = screen.getByTestId('log-taken-button');
      await act(async () => {
        fireEvent.click(logButton);
      });

      expect(onLogTakenMock).toHaveBeenCalledTimes(1);
      expect(onLogTakenMock).toHaveBeenCalledWith('med-001', 'Amlodipine 10 mg');
      expect(screen.getByText('Dose logged successfully')).toBeInTheDocument();
    });

    it('displays designed empty state "Nothing due right now" when no medication is due', () => {
      render(
        <NextUpCard
          medication={null}
          dict={en.patientHome}
        />
      );

      expect(screen.getByText('Nothing due right now')).toBeInTheDocument();
      expect(screen.queryByTestId('log-taken-button')).not.toBeInTheDocument();
    });
  });

  /* ========================================================================= */
  /* 2. HealthSnapshotCard Tests                                               */
  /* ========================================================================= */
  describe('HealthSnapshotCard', () => {
    it('renders Blood Pressure module with monochrome sparkline and target range', () => {
      render(
        <HealthSnapshotCard
          latestBp="122/81"
          bpTarget="Target 110–130 / 70–90"
          dict={en.patientHome}
        />
      );

      expect(screen.getByTestId('health-snapshot-card')).toBeInTheDocument();
      expect(screen.getByText('Health snapshot')).toBeInTheDocument();
      expect(screen.getByText('Blood pressure')).toBeInTheDocument();
      expect(screen.getByTestId('latest-bp-value')).toHaveTextContent('122/81');
      expect(screen.getByText('Target 110–130 / 70–90')).toBeInTheDocument();

      // Sparkline SVG is rendered
      const svg = document.querySelector('svg');
      expect(svg).toBeInTheDocument();
    });

    it('renders Blood Glucose module with target range and RangeBar strip', () => {
      render(
        <HealthSnapshotCard
          latestGlucose="83"
          glucoseTarget="Target 80–120 mg/dL"
          dict={en.patientHome}
        />
      );

      expect(screen.getByText('Blood glucose')).toBeInTheDocument();
      expect(screen.getByTestId('latest-glucose-value')).toHaveTextContent('83');
      expect(screen.getByText('Target 80–120 mg/dL')).toBeInTheDocument();
    });
  });

  /* ========================================================================= */
  /* 3. QuickLogCard Tests                                                     */
  /* ========================================================================= */
  describe('QuickLogCard', () => {
    it('renders symptom and vital button groups and quick note input', () => {
      render(
        <QuickLogCard
          patientId="p-001"
          patientName="Mostafa Ibrahim"
          dict={en.patientHome}
        />
      );

      expect(screen.getByTestId('quick-log-card')).toBeInTheDocument();
      expect(screen.getByText('Quick log')).toBeInTheDocument();
      expect(screen.getByText('Symptoms')).toBeInTheDocument();
      expect(screen.getByTestId('quick-log-symptom-fever')).toBeInTheDocument();
      expect(screen.getByTestId('quick-log-symptom-cough')).toBeInTheDocument();
      expect(screen.getByTestId('quick-log-symptom-headache')).toBeInTheDocument();

      expect(screen.getByText('Vitals')).toBeInTheDocument();
      expect(screen.getByTestId('quick-log-vital-pulse')).toBeInTheDocument();
      expect(screen.getByTestId('quick-log-vital-weight')).toBeInTheDocument();
      expect(screen.getByTestId('quick-log-vital-mood')).toBeInTheDocument();

      expect(screen.getByTestId('input-quick-note')).toBeInTheDocument();
    });

    it('opens symptom entry sheet on tap and submits observation', async () => {
      const onSaveMock = vi.fn().mockResolvedValue(undefined);
      render(
        <QuickLogCard
          patientId="p-001"
          patientName="Mostafa Ibrahim"
          onSaveObservation={onSaveMock}
          dict={en.patientHome}
        />
      );

      // Open Fever symptom modal
      fireEvent.click(screen.getByTestId('quick-log-symptom-fever'));
      expect(screen.getByText('Report Symptom: Fever')).toBeInTheDocument();

      // Change severity to Moderate
      fireEvent.click(screen.getByText('Moderate'));

      // Submit observation
      const submitBtn = screen.getByTestId('submit-observation');
      await act(async () => {
        fireEvent.click(submitBtn);
      });

      expect(onSaveMock).toHaveBeenCalledWith({
        patientId: 'p-001',
        kind: 'symptom',
        symptomName: 'Fever',
        severity: 'moderate',
        notes: undefined,
      });
    });

    it('submits quick note via pill field', async () => {
      const onSaveMock = vi.fn().mockResolvedValue(undefined);
      render(
        <QuickLogCard
          patientId="p-001"
          patientName="Mostafa Ibrahim"
          onSaveObservation={onSaveMock}
          dict={en.patientHome}
        />
      );

      const noteInput = screen.getByTestId('input-quick-note');
      fireEvent.change(noteInput, { target: { value: 'Feeling mild dizziness after morning dose' } });

      const form = noteInput.closest('form');
      expect(form).not.toBeNull();
      await act(async () => {
        fireEvent.submit(form!);
      });

      expect(onSaveMock).toHaveBeenCalledWith({
        patientId: 'p-001',
        kind: 'note',
        notes: 'Feeling mild dizziness after morning dose',
      });
    });
  });

  /* ========================================================================= */
  /* 4. MyCarePlanCard Tests                                                   */
  /* ========================================================================= */
  describe('MyCarePlanCard', () => {
    it('renders daily checklist with dynamic counter and toggles tasks', () => {
      render(
        <MyCarePlanCard
          dict={en.patientHome}
          goal="Goal: Maintain fasting blood glucose < 100 mg/dL"
        />
      );

      expect(screen.getByTestId('care-plan-card')).toBeInTheDocument();
      expect(screen.getByText('My care plan')).toBeInTheDocument();
      expect(screen.getByTestId('checklist-counter')).toHaveTextContent('2 of 3 done');

      // Toggle the 3rd item (currently not done)
      const item3 = screen.getByTestId('checklist-item-chk-3');
      fireEvent.click(item3);

      expect(screen.getByTestId('checklist-counter')).toHaveTextContent('3 of 3 done');

      // Toggle it back
      fireEvent.click(item3);
      expect(screen.getByTestId('checklist-counter')).toHaveTextContent('2 of 3 done');
    });

    it('displays next appointment details and care plan goal', () => {
      render(
        <MyCarePlanCard
          dict={en.patientHome}
          nextAppointment={{
            doctorName: 'Dr. Tarek',
            scheduledTime: 'Tomorrow, 09:00 AM',
            visitType: 'Follow-up Consultation',
          }}
          goal="Goal: Maintain fasting blood glucose < 100 mg/dL & BP < 130/80 mmHg"
        />
      );

      expect(screen.getByText(/Dr\. Tarek/)).toBeInTheDocument();
      expect(screen.getByText(/Tomorrow, 09:00 AM/)).toBeInTheDocument();
      expect(screen.getByText('Follow-up Consultation')).toBeInTheDocument();
      expect(
        screen.getByText(/Goal: Maintain fasting blood glucose/)
      ).toBeInTheDocument();
    });
  });

  /* ========================================================================= */
  /* 5. Repository Integration Tests                                           */
  /* ========================================================================= */
  describe('Repository Integration: Patient Home Data', () => {
    it('getPatientHomeData loads hero patient p-001 with active care plan data', async () => {
      const data = await getPatientHomeData('p-001');

      expect(data).not.toBeNull();
      expect(data?.patient?.name).toBe('Mostafa Ibrahim');
      expect(data?.nextDueMedication).not.toBeNull();
      expect(data?.latestBp).toBeTruthy();
      expect(data?.bpReadings.length).toBeGreaterThan(0);
      expect(data?.latestGlucose).toBeTruthy();
      expect(data?.carePlanGoal).toBeTruthy();
    });

    it('getPatientHomeData handles baseline patient p-007 (empty states)', async () => {
      const data = await getPatientHomeData('p-007');

      expect(data).not.toBeNull();
      expect(data?.patient?.name).toBe('Nour El-Sayed');
      expect(data?.nextDueMedication).toBeNull();
      expect(data?.bpReadings.length).toBe(0);
    });

    it('recordPatientObservation persists with source="patient" and null verification', async () => {
      const event = await recordPatientObservation({
        patientId: 'p-001',
        kind: 'symptom',
        symptomName: 'Headache',
        severity: 'mild',
        notes: 'Mild tension headache in the afternoon',
      });

      expect(event).toBeDefined();
      expect(event.source).toBe('patient');
      expect(event.verifiedBy).toBeNull();
      expect(event.verifiedAt).toBeNull();
      expect(event.label).toContain('Headache');
      expect(event.summary).toContain('mild');
    });

    it('recordPatientMedicationTaken records care event with source="patient"', async () => {
      const event = await recordPatientMedicationTaken({
        patientId: 'p-001',
        medicationId: 'med-001',
        medicationName: 'Amlodipine 10 mg',
      });

      expect(event).toBeDefined();
      expect(event.source).toBe('patient');
      expect(event.verifiedBy).toBeNull();
      expect(event.verifiedAt).toBeNull();
      expect(event.label).toContain('Amlodipine 10 mg');
    });
  });
});
