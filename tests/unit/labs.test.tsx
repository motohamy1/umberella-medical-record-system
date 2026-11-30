import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { LabsTabView } from '@/components/patient/LabsTabView';
import { getPatientLabs, getLabTrends, markLabReviewed, createLabResult } from '@/data/repository';
import type { LabResult } from '@/data/types';

afterEach(() => {
  cleanup();
});

const mockLabs: LabResult[] = [
  {
    id: 'lab-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    testName: 'Hemoglobin A1c',
    value: '6.7',
    unit: '%',
    referenceLow: 4.0,
    referenceHigh: 5.6,
    status: 'normal',
    occurredAt: '2026-10-14T10:00:00.000Z',
    reviewedBy: 'Dr. Tarek',
    reviewedAt: '2026-10-14T10:00:00.000Z',
    source: 'staff',
    createdBy: 'Central Lab',
  },
  {
    id: 'lab-2',
    orgId: 'org-nile',
    patientId: 'p-001',
    testName: 'Fasting Blood Glucose',
    value: '112',
    unit: 'mg/dL',
    referenceLow: 70,
    referenceHigh: 99,
    status: 'borderline',
    occurredAt: '2026-10-14T10:00:00.000Z',
    reviewedBy: 'Dr. Tarek',
    reviewedAt: '2026-10-14T10:00:00.000Z',
    source: 'staff',
    createdBy: 'Central Lab',
  },
  {
    id: 'lab-3',
    orgId: 'org-nile',
    patientId: 'p-001',
    testName: 'LDL Cholesterol',
    value: '128',
    unit: 'mg/dL',
    referenceLow: 0,
    referenceHigh: 100,
    status: 'abnormal',
    occurredAt: '2026-06-14T10:00:00.000Z',
    reviewedBy: undefined,
    reviewedAt: undefined,
    source: 'staff',
    createdBy: 'Central Lab',
  },
  {
    id: 'lab-4',
    orgId: 'org-nile',
    patientId: 'p-001',
    testName: 'Hemoglobin A1c',
    value: '8.2',
    unit: '%',
    referenceLow: 4.0,
    referenceHigh: 5.6,
    status: 'abnormal',
    occurredAt: '2025-10-04T10:00:00.000Z',
    reviewedBy: 'Dr. Tarek',
    reviewedAt: '2025-10-04T10:00:00.000Z',
    source: 'staff',
    createdBy: 'Central Lab',
  },
];

describe('LabsTabView Component (Slice S10)', () => {
  it('1. renders date group headings and test cards with test name and value', () => {
    render(
      <LabsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        labs={mockLabs}
      />
    );

    // Date headings
    expect(screen.getByText('14 Oct 2026')).toBeInTheDocument();
    expect(screen.getByText('14 Jun 2026')).toBeInTheDocument();

    // Lab test names
    expect(screen.getAllByText('Hemoglobin A1c').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Fasting Blood Glucose')).toBeInTheDocument();
    expect(screen.getByText('LDL Cholesterol')).toBeInTheDocument();

    // Values & units
    expect(screen.getByText('112')).toBeInTheDocument();
    expect(screen.getByText('128')).toBeInTheDocument();
  });

  it('2. filters lab cards by status filter pills', () => {
    render(
      <LabsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        labs={mockLabs}
      />
    );

    // Filter by Abnormal
    const abnormalBtn = screen.getByRole('button', { name: /^abnormal/i });
    fireEvent.click(abnormalBtn);

    expect(screen.getByText('LDL Cholesterol')).toBeInTheDocument();
    expect(screen.queryByText('Fasting Blood Glucose')).not.toBeInTheDocument();

    // Filter by Unreviewed
    const unreviewedBtn = screen.getByRole('button', { name: /^unreviewed/i });
    fireEvent.click(unreviewedBtn);

    expect(screen.getByText('LDL Cholesterol')).toBeInTheDocument();
    expect(screen.queryByText('Fasting Blood Glucose')).not.toBeInTheDocument();

    // Switch back to All
    const allBtn = screen.getByRole('button', { name: /^all/i });
    fireEvent.click(allBtn);

    expect(screen.getByText('Fasting Blood Glucose')).toBeInTheDocument();
  });

  it('3. renders unreviewed status and calls onMarkReviewed when Mark Reviewed is clicked', async () => {
    const onMarkReviewed = vi.fn().mockResolvedValue(undefined);

    render(
      <LabsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        labs={mockLabs}
        onMarkReviewed={onMarkReviewed}
      />
    );

    expect(screen.getByText('Awaiting Review')).toBeInTheDocument();

    const markBtn = screen.getByRole('button', { name: /^mark reviewed$/i });
    fireEvent.click(markBtn);

    await waitFor(() => {
      expect(onMarkReviewed).toHaveBeenCalledWith('lab-3');
    });
  });

  it('4. opens Longitudinal Biomarker Trend Overlay when a lab card is clicked', () => {
    render(
      <LabsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        labs={mockLabs}
      />
    );

    const fbgCard = screen.getByText('Fasting Blood Glucose');
    fireEvent.click(fbgCard);

    expect(screen.getByText(/Fasting Blood Glucose Trend Analysis/i)).toBeInTheDocument();
    expect(screen.getByText(/Longitudinal Progression/i)).toBeInTheDocument();
    expect(screen.getByText(/Historical Results/i)).toBeInTheDocument();
  });

  it('5. displays trend chart and historical readings for multi-reading biomarkers (HbA1c)', () => {
    render(
      <LabsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        labs={mockLabs}
      />
    );

    // Click the first Hemoglobin A1c test card
    const hba1cCard = screen.getAllByText('Hemoglobin A1c')[0];
    fireEvent.click(hba1cCard);

    expect(screen.getByText(/Hemoglobin A1c Trend Analysis/i)).toBeInTheDocument();
    expect(screen.getByText(/Target Range \(4 - 5.6 %\)/i)).toBeInTheDocument();
    expect(screen.getByText('-1.5 %')).toBeInTheDocument();
    expect(screen.getByText(/Historical Results/i)).toBeInTheDocument();
  });

  it('6. opens Record Result modal when Record Result button is clicked', () => {
    render(
      <LabsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        labs={mockLabs}
      />
    );

    const recordBtn = screen.getByRole('button', { name: /record result/i });
    fireEvent.click(recordBtn);

    expect(screen.getByText('Record Diagnostic Laboratory Result')).toBeInTheDocument();
    expect(screen.getByText(/Test \/ Biomarker Name/i)).toBeInTheDocument();
    expect(screen.getByText(/Observed Value/i)).toBeInTheDocument();
  });

  it('7. calls onRecordLab with input values when submitting new lab result', async () => {
    const onRecordLab = vi.fn().mockResolvedValue(undefined);

    render(
      <LabsTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        labs={mockLabs}
        onRecordLab={onRecordLab}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /record result/i }));

    const valInput = screen.getByPlaceholderText(/e\.g\. 6\.5/i);
    fireEvent.change(valInput, { target: { value: '6.4' } });

    const submitBtn = screen.getByRole('button', { name: /save result/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(onRecordLab).toHaveBeenCalledWith(expect.objectContaining({
        testName: 'Hemoglobin A1c',
        value: '6.4',
        unit: '%',
      }));
    });
  });

  it('8. renders baseline empty state when no labs exist (p-007 baseline)', () => {
    render(
      <LabsTabView
        patientId="p-007"
        patientName="Nour El-Sayed"
        labs={[]}
      />
    );

    expect(screen.getByText('No laboratory results recorded')).toBeInTheDocument();
    expect(screen.getByText(/No diagnostic panels on file for this patient/i)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /record result/i })[0]).toBeInTheDocument();
  });
});

describe('Labs Repository Integration (Slice S10)', () => {
  it('9. getPatientLabs returns seeded lab results for hero patient p-001 sorted descending', async () => {
    const labs = await getPatientLabs('p-001');
    expect(labs).toBeDefined();
    expect(labs.length).toBeGreaterThanOrEqual(25);
    expect(labs[0].patientId).toBe('p-001');

    // Chronologically descending order
    const firstDate = new Date(labs[0].occurredAt).getTime();
    const secondDate = new Date(labs[1].occurredAt).getTime();
    expect(firstDate).toBeGreaterThanOrEqual(secondDate);
  });

  it('10. getLabTrends returns longitudinal chronological trajectory for Hemoglobin A1c', async () => {
    const trends = await getLabTrends('p-001', 'Hemoglobin A1c');
    expect(trends).toBeDefined();
    expect(trends.length).toBe(5);

    // Sorted ascending over time
    const firstDate = new Date(trends[0].at).getTime();
    const lastDate = new Date(trends[trends.length - 1].at).getTime();
    expect(lastDate).toBeGreaterThan(firstDate);

    // Hero patient trajectory (declining from ~9.1% to ~6.7%)
    expect(trends[0].value).toBe(9.1);
    expect(trends[trends.length - 1].value).toBe(6.7);
  });
});
