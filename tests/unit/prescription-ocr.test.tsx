import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';
import {
  EGYPTIAN_DRUG_CATALOG,
  matchEgyptianDrug,
} from '@/data/drugCatalog';
import {
  processPrescriptionOCR,
  SAMPLE_PRESCRIPTIONS,
} from '@/data/ocrService';
import {
  confirmAndPrescribeOCRItem,
  getPatientMedications,
} from '@/data/repository';
import { PrescriptionOCRModal } from '@/components/patient/PrescriptionOCRModal';
import { en } from '@/i18n/en';

afterEach(() => {
  cleanup();
});

describe('Phase L1: Prescription OCR & Clinician Verification', () => {
  /* ========================================================================= */
  /* 1. Egyptian Drug Authority (EDA) Catalog Tests                            */
  /* ========================================================================= */
  describe('Egyptian Drug Catalog (D8)', () => {
    it('contains standard Egyptian medications and brand names', () => {
      expect(EGYPTIAN_DRUG_CATALOG.length).toBeGreaterThanOrEqual(10);
      const brands = EGYPTIAN_DRUG_CATALOG.map((d) => d.brandName);
      expect(brands).toContain('Alkapress');
      expect(brands).toContain('Cidophage');
      expect(brands).toContain('Concor');
      expect(brands).toContain('Lipitor');
      expect(brands).toContain('Panadol');
    });

    it('matches exact and high-confidence drug brand names', () => {
      const match1 = matchEgyptianDrug('Alkapress 10 mg tab');
      expect(match1.matchedEntry?.brandName).toBe('Alkapress');
      expect(match1.confidence).toBeGreaterThanOrEqual(0.9);

      const match2 = matchEgyptianDrug('Concor 5mg daily');
      expect(match2.matchedEntry?.brandName).toBe('Concor');
      expect(match2.confidence).toBeGreaterThanOrEqual(0.9);
    });

    it('flags uncatalogued or ambiguous drugs with lower confidence', () => {
      const match = matchEgyptianDrug('UnknownElixir 500mg');
      expect(match.confidence).toBeLessThan(0.85);
    });
  });

  /* ========================================================================= */
  /* 2. OCR Engine & Patient Consent Tests (D9 & Rule 12)                      */
  /* ========================================================================= */
  describe('OCR Extraction & Consent Enforcement (D9, Rule 12)', () => {
    it('rejects processing if patient consent is not obtained', async () => {
      await expect(
        processPrescriptionOCR({
          patientId: 'p-001',
          sampleId: 'rx-sample-01',
          consentObtained: false,
        })
      ).rejects.toThrow(/consent/i);
    });

    it('extracts prescription items with catalog matches and confidence scoring', async () => {
      const result = await processPrescriptionOCR({
        patientId: 'p-001',
        sampleId: 'rx-sample-01',
        consentObtained: true,
      });

      expect(result.patientConsentObtained).toBe(true);
      expect(result.items.length).toBe(3);
      expect(result.items[0].medicationName).toBe('Alkapress');
      expect(result.items[0].confidence).toBeGreaterThanOrEqual(0.85);
      expect(result.items[0].isUncertain).toBe(false);
    });

    it('flags uncertain fields when confidence is below 0.85 (Rule 12)', async () => {
      const result = await processPrescriptionOCR({
        patientId: 'p-001',
        sampleId: 'rx-sample-02', // Faint handwritten prescription
        consentObtained: true,
      });

      const uncertainItem = result.items.find((item) => item.isUncertain);
      expect(uncertainItem).toBeDefined();
      expect(uncertainItem?.confidence).toBeLessThan(0.85);
      expect(uncertainItem?.medicationName).toBe('Micardis');
    });
  });

  /* ========================================================================= */
  /* 3. Repository Integration & Provenance Tests                              */
  /* ========================================================================= */
  describe('Clinician Verification & Repository Commit', () => {
    it('confirmAndPrescribeOCRItem records medication with source="ocr" and clinician provenance', async () => {
      const med = await confirmAndPrescribeOCRItem({
        patientId: 'p-001',
        item: {
          medicationName: 'Concor',
          strength: '5 mg',
          route: 'Oral',
          dosesPerDay: 1,
          instructions: 'Take 1 tablet after breakfast',
          catalogMatch: 'Concor (Bisoprolol Fumarate)',
        },
        doctorName: 'Dr. Tarek',
      });

      expect(med).toBeDefined();
      expect(med.name).toBe('Concor');
      expect(med.strength).toBe('5 mg');
      expect(med.source).toBe('ocr'); // Provenance audit!
      expect(med.createdBy).toBe('Dr. Tarek');

      const allMeds = await getPatientMedications('p-001');
      const found = allMeds.find((m) => m.name === 'Concor' && m.source === 'ocr');
      expect(found).toBeDefined();
    });
  });

  /* ========================================================================= */
  /* 4. UI Modal Component Tests                                               */
  /* ========================================================================= */
  describe('PrescriptionOCRModal UI', () => {
    it('renders consent checkbox, sample selector, and Rule 12 disclaimer', () => {
      render(
        <PrescriptionOCRModal
          isOpen={true}
          onClose={vi.fn()}
          patientId="p-001"
          dict={en.ocr}
        />
      );

      expect(screen.getByText('Prescription OCR & Verification')).toBeInTheDocument();
      expect(screen.getByTestId('ocr-consent-checkbox')).toBeInTheDocument();
      expect(screen.getByTestId('select-sample-rx-sample-01')).toBeInTheDocument();
      expect(screen.getByTestId('start-ocr-button')).toBeInTheDocument();
      expect(screen.getByText(/AI never decides/)).toBeInTheDocument();
    });

    it('extracts prescription on button click and renders confidence badges', async () => {
      render(
        <PrescriptionOCRModal
          isOpen={true}
          onClose={vi.fn()}
          patientId="p-001"
          dict={en.ocr}
        />
      );

      // Click scan button
      const scanBtn = screen.getByTestId('start-ocr-button');
      await act(async () => {
        fireEvent.click(scanBtn);
      });

      // Verify extracted items are rendered
      expect(await screen.findByText('Alkapress 10 mg')).toBeInTheDocument();
      expect(screen.getByText('Cidophage 850 mg')).toBeInTheDocument();
      expect(screen.getByTestId('confirm-prescribe-button-rx-item-1')).toBeInTheDocument();
    });

    it('confirming an item updates button to Added to Active', async () => {
      const onAddedMock = vi.fn();
      render(
        <PrescriptionOCRModal
          isOpen={true}
          onClose={vi.fn()}
          patientId="p-001"
          onMedicationAdded={onAddedMock}
          dict={en.ocr}
        />
      );

      // Start scan
      await act(async () => {
        fireEvent.click(screen.getByTestId('start-ocr-button'));
      });

      // Confirm item
      const confirmBtn = await screen.findByTestId('confirm-prescribe-button-rx-item-1');
      await act(async () => {
        fireEvent.click(confirmBtn);
      });

      expect(await screen.findByText('Added to Active')).toBeInTheDocument();
      expect(onAddedMock).toHaveBeenCalled();
    });
  });
});
