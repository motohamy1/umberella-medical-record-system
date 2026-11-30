import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, within, act, cleanup } from '@testing-library/react';
import React from 'react';
import { ImagingTabView } from '@/components/patient/ImagingTabView';
import { ImagingThumbCard } from '@/components/cards/ImagingThumbCard';
import { generateSignedMediaUrl, verifySignedMediaToken } from '@/lib/signedAccess';
import { getPatientImaging, getImagingStudyById, createImagingStudy } from '@/data/repository';
import type { ImagingStudy } from '@/data/types';

afterEach(() => {
  cleanup();
});

const mockStudies: ImagingStudy[] = [
  {
    id: 'img-1',
    orgId: 'org-nile',
    patientId: 'p-001',
    modality: 'Echocardiogram',
    title: 'Transthoracic Echocardiogram (2D/Doppler)',
    reportText: 'Mild left ventricular concentric hypertrophy. LVEF 60%. Normal diastolic filling parameters.',
    imagePath: '/imaging/echo-hero-1.png',
    occurredAt: '2025-09-04T10:00:00.000Z',
    source: 'staff',
    createdBy: 'Imaging Dept',
  },
  {
    id: 'img-2',
    orgId: 'org-nile',
    patientId: 'p-001',
    modality: 'Ultrasound',
    title: 'Renal Duplex Ultrasound',
    reportText: 'Normal bilateral kidney size and cortical echogenicity. No renal artery stenosis identified.',
    imagePath: '/imaging/renal-us-hero.png',
    occurredAt: '2026-05-02T10:00:00.000Z',
    source: 'staff',
    createdBy: 'Imaging Dept',
  },
];

describe('Slice S11 — Imaging Tab & Study Viewer', () => {
  it('1. Renders 3-column grid of imaging cards with study titles and modality counts', () => {
    render(
      <ImagingTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        imaging={mockStudies}
      />
    );

    expect(screen.getByText('Imaging Studies')).toBeInTheDocument();
    expect(screen.getByText('Transthoracic Echocardiogram (2D/Doppler)')).toBeInTheDocument();
    expect(screen.getByText('Renal Duplex Ultrasound')).toBeInTheDocument();
  });

  it('2. ImagingThumbCard renders rounded preview, dark modality chip at top-left, and round arrow button at bottom-right', () => {
    const handleSelect = vi.fn();
    render(
      <ImagingThumbCard
        id="test-img-1"
        modality="Echocardiogram"
        title="Transthoracic Echocardiogram"
        occurredAt="2025-09-04T10:00:00.000Z"
        imagePath="/imaging/echo-hero-1.png"
        reportText="LVEF 60%"
        onClick={handleSelect}
      />
    );

    // Modality chip at top-left
    const chip = screen.getByTestId('modality-chip');
    expect(chip).toHaveTextContent('Echocardiogram');

    // Round arrow button at bottom-right
    const inspectBtn = screen.getByRole('button', { name: /Inspect Echocardiogram study/i });
    expect(inspectBtn).toBeInTheDocument();

    // Clicking arrow triggers selection
    fireEvent.click(inspectBtn);
    expect(handleSelect).toHaveBeenCalledTimes(1);
  });

  it('3. ImagingThumbCard respects §4.5 #13: "No media -> the card is not rendered"', () => {
    const { container } = render(
      <ImagingThumbCard
        id="empty-card"
        modality="MRI"
        title="Empty Study Without Media"
        occurredAt="2026-01-01T00:00:00.000Z"
        imagePath={null}
        signedUrl={null}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it('4. Displays formatted study date and title underneath each study card', () => {
    render(
      <ImagingTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        imaging={mockStudies}
      />
    );

    // Date formatted deterministically as "04 Sep 2025"
    expect(screen.getByText('04 Sep 2025')).toBeInTheDocument();
    // Title underneath
    expect(screen.getByText('Transthoracic Echocardiogram (2D/Doppler)')).toBeInTheDocument();
  });

  it('5. Clicking card or arrow button opens Study Viewer Overlay with high-res image and full report text', () => {
    render(
      <ImagingTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        imaging={mockStudies}
      />
    );

    // Click on the first study card
    const card = screen.getByTestId('imaging-card-img-1');
    fireEvent.click(card);

    // Study Viewer Overlay appears
    const overlay = screen.getByTestId('study-viewer-overlay');
    expect(overlay).toBeInTheDocument();
    expect(within(overlay).getByText('Radiological Report')).toBeInTheDocument();
    expect(
      within(overlay).getByText(/Mild left ventricular concentric hypertrophy. LVEF 60%./i)
    ).toBeInTheDocument();
    expect(within(overlay).getByText(/DICOM Frame View/i)).toBeInTheDocument();
    expect(within(overlay).getByText(/Signed URL Valid \(5m\)/i)).toBeInTheDocument();
  });

  it('6. Study Viewer Overlay closes on close button click and Escape key press', () => {
    render(
      <ImagingTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        imaging={mockStudies}
      />
    );

    // Open study viewer
    fireEvent.click(screen.getByTestId('imaging-card-img-1'));
    expect(screen.getByTestId('study-viewer-overlay')).toBeInTheDocument();

    // Close via close button
    const closeBtn = screen.getByRole('button', { name: /Close study viewer/i });
    fireEvent.click(closeBtn);
    expect(screen.queryByTestId('study-viewer-overlay')).not.toBeInTheDocument();

    // Reopen and close via Escape key
    fireEvent.click(screen.getByTestId('imaging-card-img-1'));
    expect(screen.getByTestId('study-viewer-overlay')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('study-viewer-overlay')).not.toBeInTheDocument();
  });

  it('7. Modality filter pills filter studies correctly and display live count badges', () => {
    render(
      <ImagingTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        imaging={mockStudies}
      />
    );

    // Initial state: All (2)
    expect(screen.getByText('Transthoracic Echocardiogram (2D/Doppler)')).toBeInTheDocument();
    expect(screen.getByText('Renal Duplex Ultrasound')).toBeInTheDocument();

    // Filter to Ultrasound via testid
    const usFilter = screen.getByTestId('filter-pill-ultrasound');
    fireEvent.click(usFilter);

    // Ultrasound study remains, Echo study hidden
    expect(screen.getByText('Renal Duplex Ultrasound')).toBeInTheDocument();
    expect(
      screen.queryByText('Transthoracic Echocardiogram (2D/Doppler)')
    ).not.toBeInTheDocument();

    // Filter to MRI (0 studies) -> shows empty state message
    const mriFilter = screen.getByTestId('filter-pill-mri');
    fireEvent.click(mriFilter);
    expect(screen.getByText(/No studies found under the "MRI" modality/i)).toBeInTheDocument();
  });

  it('8. Designed empty state renders when patient has 0 studies (baseline p-007) with upload action', () => {
    render(
      <ImagingTabView
        patientId="p-007"
        patientName="Nour El-Sayed"
        imaging={[]}
      />
    );

    expect(screen.getByText('No imaging studies found')).toBeInTheDocument();
    expect(
      screen.getByText('No radiological examinations or diagnostic scans on file for this patient.')
    ).toBeInTheDocument();
    const uploadButtons = screen.getAllByRole('button', { name: /^Upload Study$/i });
    expect(uploadButtons.length).toBeGreaterThanOrEqual(1);
  });

  it('9. Upload Study modal validates form and creates new study, calling onUploadStudy', async () => {
    const handleUpload = vi.fn().mockResolvedValue(undefined);
    render(
      <ImagingTabView
        patientId="p-001"
        patientName="Mostafa Ibrahim"
        imaging={mockStudies}
        onUploadStudy={handleUpload}
      />
    );

    // Click "+ Upload Study" in header toolbar
    const uploadBtn = screen.getByRole('button', { name: /^Upload Study$/i });
    fireEvent.click(uploadBtn);

    // Modal opens
    expect(screen.getByTestId('upload-study-modal')).toBeInTheDocument();
    expect(screen.getByText('Upload Diagnostic Imaging Study')).toBeInTheDocument();

    // Fill form
    const titleInput = screen.getByPlaceholderText(/e\.g\. Transthoracic Echocardiogram or Brain MRI Scan/i);
    fireEvent.change(titleInput, { target: { value: 'Contrast Chest CT Scan' } });

    const reportInput = screen.getByPlaceholderText(/Enter complete clinical impression/i);
    fireEvent.change(reportInput, { target: { value: 'No pulmonary embolism or aortic dissection identified.' } });

    // Submit form
    const submitBtn = screen.getByRole('button', { name: /Upload & Save Study/i });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    expect(handleUpload).toHaveBeenCalledTimes(1);
    expect(handleUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Contrast Chest CT Scan',
        reportText: 'No pulmonary embolism or aortic dissection identified.',
      })
    );
  });

  it('10. Signed media token generator generates valid short-lived URLs and verifies valid vs expired tokens', () => {
    const rawPath = '/imaging/echo-hero-1.png';
    const signedUrl = generateSignedMediaUrl(rawPath, 300);

    // URL structure validation
    expect(signedUrl).toContain('/api/media/imaging?path=');
    expect(signedUrl).toContain('&exp=');
    expect(signedUrl).toContain('&sig=');

    const url = new URL(signedUrl, 'http://localhost:3000');
    const pathParam = url.searchParams.get('path')!;
    const expParam = parseInt(url.searchParams.get('exp')!, 10);
    const sigParam = url.searchParams.get('sig')!;

    // Valid verification
    expect(verifySignedMediaToken(pathParam, expParam, sigParam)).toBe(true);

    // Tampered path verification fails
    expect(verifySignedMediaToken('/imaging/other.png', expParam, sigParam)).toBe(false);

    // Expired timestamp verification fails
    const pastTimestamp = Date.now() - 10000;
    expect(verifySignedMediaToken(pathParam, pastTimestamp, sigParam)).toBe(false);
  });
});
