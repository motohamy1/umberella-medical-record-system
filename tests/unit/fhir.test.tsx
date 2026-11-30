import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import {
  toFHIRPatient,
  toFHIRObservation,
  toFHIRLabObservation,
  toFHIRMedicationRequest,
  toFHIREncounter,
  toFHIRAllergyIntolerance,
  exportPatientToFHIRBundle,
  importPatientFromFHIRBundle,
  type FHIRBundle,
} from '@/lib/fhir';
import { FHIRInteroperabilityModal } from '@/components/fhir/FHIRInteroperabilityModal';
import { readStore, writeStore, getDb } from '@/data/db';
import type { Patient, VitalObservation, LabResult, Medication, Visit, Allergy } from '@/data/types';

afterEach(() => {
  cleanup();
});

const mockPatient: Patient = {
  id: 'p-test-001',
  orgId: 'org-nile',
  mrn: 'MRN-2026-9999',
  name: 'Ahmed Mansour',
  sex: 'Male',
  age: 52,
  dateOfBirth: '1974-05-12',
  phone: '+20 100 123 4567',
  status: 'Stable',
  primaryConcern: 'Essential Hypertension',
  socialHistory: 'Non-smoker',
  carePlan: 'Daily blood pressure monitoring and ACE inhibitor',
  lastVisitDate: '14 Oct 2026',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-10-14T10:00:00Z',
};

const mockVitalBP: VitalObservation = {
  id: 'vit-001',
  orgId: 'org-nile',
  patientId: 'p-test-001',
  metric: 'pressure',
  value: '135/88',
  unit: 'mmHg',
  measuredAt: '2026-10-14T09:00:00Z',
  source: 'doctor',
};

const mockVitalPulse: VitalObservation = {
  id: 'vit-002',
  orgId: 'org-nile',
  patientId: 'p-test-001',
  metric: 'pulse',
  value: '72',
  unit: 'bpm',
  measuredAt: '2026-10-14T09:00:00Z',
  source: 'doctor',
};

const mockLab: LabResult = {
  id: 'lab-001',
  orgId: 'org-nile',
  patientId: 'p-test-001',
  testName: 'Hemoglobin A1c',
  value: '5.8',
  unit: '%',
  referenceLow: 4.0,
  referenceHigh: 5.6,
  status: 'abnormal',
  occurredAt: '2026-10-12T08:30:00Z',
  source: 'staff',
  createdBy: 'Lab Technician',
};

const mockMed: Medication = {
  id: 'med-001',
  orgId: 'org-nile',
  patientId: 'p-test-001',
  name: 'Concor AM',
  strength: '5/5mg',
  dosesPerDay: 1,
  route: 'Oral',
  instructions: 'Take one tablet every morning after breakfast',
  status: 'active',
  startDate: '2026-09-01T00:00:00Z',
  source: 'doctor',
  createdBy: 'Dr. Tarek',
};

const mockVisit: Visit = {
  id: 'vis-001',
  orgId: 'org-nile',
  patientId: 'p-test-001',
  title: 'Hypertension Follow-Up',
  visitType: 'Follow-up Consultation',
  stage: 'after',
  status: 'completed',
  reason: 'Routine quarterly cardiovascular review',
  notes: 'Blood pressure controlled. Tolerating medication well.',
  occurredAt: '2026-10-14T10:00:00Z',
  source: 'doctor',
  createdBy: 'Dr. Tarek',
};

const mockAllergy: Allergy = {
  id: 'all-001',
  orgId: 'org-nile',
  patientId: 'p-test-001',
  substance: 'Penicillin',
  reaction: 'Urticaria & Bronchospasm',
  severity: 'severe',
  status: 'active',
  createdAt: '2025-04-10T11:00:00Z',
  source: 'doctor',
  createdBy: 'Dr. Tarek',
};

describe('Phase L7: HL7 FHIR Release 4 (R4) Interoperability & Mapping', () => {
  /* ========================================================================= */
  /* 1. Converter Unit Tests (Umbrella -> FHIR R4)                              */
  /* ========================================================================= */
  describe('Resource Converters (toFHIR)', () => {
    it('converts Umbrella Patient to FHIR R4 Patient', () => {
      const fhirPt = toFHIRPatient(mockPatient);
      expect(fhirPt.resourceType).toBe('Patient');
      expect(fhirPt.id).toBe('p-test-001');
      expect(fhirPt.active).toBe(true);
      expect((fhirPt.identifier as any)[0].value).toBe('MRN-2026-9999');
      expect((fhirPt.telecom as any)[0].value).toBe('+20 100 123 4567');
      expect(fhirPt.gender).toBe('male');
      expect(fhirPt.birthDate).toBe('1974-05-12');

      const extensions = fhirPt.extension as Array<{ url: string; valueString: string }>;
      const concernExt = extensions.find((e) => e.url.includes('primary-concern'));
      expect(concernExt?.valueString).toBe('Essential Hypertension');
    });

    it('converts VitalObservation with blood pressure to FHIR Observation with 2 components', () => {
      const fhirObs = toFHIRObservation(mockVitalBP, 'p-test-001');
      expect(fhirObs.resourceType).toBe('Observation');
      expect((fhirObs.category as any)[0].coding[0].code).toBe('vital-signs');
      expect(fhirObs.component).toBeDefined();
      expect((fhirObs.component as any).length).toBe(2);
      expect((fhirObs.component as any)[0].valueQuantity.value).toBe(135);
      expect((fhirObs.component as any)[1].valueQuantity.value).toBe(88);
    });

    it('converts single VitalObservation (pulse) to FHIR Observation with valueQuantity', () => {
      const fhirObs = toFHIRObservation(mockVitalPulse, 'p-test-001');
      expect(fhirObs.resourceType).toBe('Observation');
      expect((fhirObs.valueQuantity as any).value).toBe(72);
      expect((fhirObs.valueQuantity as any).unit).toBe('bpm');
    });

    it('converts LabResult to FHIR Observation with laboratory category and reference range', () => {
      const fhirLab = toFHIRLabObservation(mockLab, 'p-test-001');
      expect(fhirLab.resourceType).toBe('Observation');
      expect((fhirLab.category as any)[0].coding[0].code).toBe('laboratory');
      expect((fhirLab.valueQuantity as any).value).toBe(5.8);
      expect((fhirLab.referenceRange as any)[0].low.value).toBe(4.0);
      expect((fhirLab.referenceRange as any)[0].high.value).toBe(5.6);
      expect((fhirLab.interpretation as any)[0].coding[0].code).toBe('A'); // abnormal
    });

    it('converts Medication to FHIR MedicationRequest with dosage instructions', () => {
      const fhirMed = toFHIRMedicationRequest(mockMed, 'p-test-001');
      expect(fhirMed.resourceType).toBe('MedicationRequest');
      expect(fhirMed.status).toBe('active');
      expect((fhirMed.medicationCodeableConcept as any).text).toBe('Concor AM 5/5mg');
      expect((fhirMed.dosageInstruction as any)[0].text).toBe(mockMed.instructions);
    });

    it('converts Visit to FHIR Encounter with status and reason', () => {
      const fhirEnc = toFHIREncounter(mockVisit, 'p-test-001');
      expect(fhirEnc.resourceType).toBe('Encounter');
      expect(fhirEnc.status).toBe('finished');
      expect((fhirEnc.reasonCode as any)[0].text).toBe(mockVisit.reason);
      expect((fhirEnc.period as any).start).toBe(mockVisit.occurredAt);
    });

    it('converts Allergy to FHIR AllergyIntolerance with criticality', () => {
      const fhirAllergy = toFHIRAllergyIntolerance(mockAllergy, 'p-test-001');
      expect(fhirAllergy.resourceType).toBe('AllergyIntolerance');
      expect(fhirAllergy.criticality).toBe('high');
      expect((fhirAllergy.code as any).text).toBe('Penicillin');
      expect((fhirAllergy.reaction as any)[0].manifestation[0].text).toBe('Urticaria & Bronchospasm');
    });
  });

  /* ========================================================================= */
  /* 2. Bundle Exporter & Importer Tests                                        */
  /* ========================================================================= */
  describe('FHIR R4 Bundle Export & Import', () => {
    it('exports a valid FHIR R4 collection Bundle', async () => {
      const bundle = await exportPatientToFHIRBundle('p-001');
      expect(bundle.resourceType).toBe('Bundle');
      expect(bundle.type).toBe('collection');
      expect(bundle.entry.length).toBeGreaterThan(0);

      const ptEntry = bundle.entry.find((e) => e.resource.resourceType === 'Patient');
      expect(ptEntry).toBeDefined();
    });

    it('imports an existing FHIR R4 Bundle creating patient and entities', async () => {
      const sampleBundle: FHIRBundle = {
        resourceType: 'Bundle',
        id: 'bundle-import-test',
        type: 'collection',
        timestamp: new Date().toISOString(),
        entry: [
          {
            fullUrl: 'urn:uuid:pt-import-1',
            resource: {
              resourceType: 'Patient',
              id: 'pt-import-1',
              identifier: [{ use: 'official', value: 'MRN-EXT-5555' }],
              name: [{ text: 'Dr. Karima Hassan', family: 'Hassan', given: ['Karima'] }],
              telecom: [{ system: 'phone', value: '+20 111 222 3333' }],
              gender: 'female',
              birthDate: '1985-03-20',
            },
          },
          {
            fullUrl: 'urn:uuid:obs-import-1',
            resource: {
              resourceType: 'Observation',
              id: 'obs-import-1',
              category: [{ coding: [{ code: 'vital-signs' }] }],
              code: { text: 'pulse' },
              valueQuantity: { value: 78, unit: 'bpm' },
            },
          },
          {
            fullUrl: 'urn:uuid:med-import-1',
            resource: {
              resourceType: 'MedicationRequest',
              id: 'med-import-1',
              status: 'active',
              medicationCodeableConcept: { text: 'Metformin 500mg' },
              dosageInstruction: [{ text: '1 tablet twice daily with meals' }],
            },
          },
          {
            fullUrl: 'urn:uuid:all-import-1',
            resource: {
              resourceType: 'AllergyIntolerance',
              id: 'all-import-1',
              criticality: 'high',
              code: { text: 'Sulfa Drugs' },
              reaction: [{ manifestation: [{ text: 'Skin Rash' }] }],
            },
          },
        ],
      };

      const result = await importPatientFromFHIRBundle(sampleBundle);
      expect(result.patient).toBeDefined();
      expect(result.patient.name).toBe('Dr. Karima Hassan');
      expect(result.patient.sex).toBe('Female');
      expect(result.importedCounts.vitals).toBe(1);
      expect(result.importedCounts.medications).toBe(1);
      expect(result.importedCounts.allergies).toBe(1);

      // Clean up imported patient to preserve canonical 8-patient directory
      const store = readStore();
      store.patients = (store.patients || []).filter((p: any) => p.id !== result.patient.id);
      writeStore(store);
      const sql = getDb();
      if (sql) {
        try {
          await (sql as any).query(`DELETE FROM patients WHERE id = $1`, [result.patient.id]);
        } catch {}
      }
    });

    it('throws error when importing invalid bundle without Patient', async () => {
      const invalidBundle = {
        resourceType: 'Bundle',
        id: 'b-err',
        type: 'collection',
        timestamp: new Date().toISOString(),
        entry: [],
      } as FHIRBundle;

      await expect(importPatientFromFHIRBundle(invalidBundle)).rejects.toThrow(
        'FHIR bundle does not contain a Patient resource'
      );
    });
  });

  /* ========================================================================= */
  /* 3. FHIR Modal UI Tests                                                    */
  /* ========================================================================= */
  describe('FHIRInteroperabilityModal UI Component', () => {
    it('renders Export and Import tabs with standard headers', () => {
      render(
        <FHIRInteroperabilityModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      expect(screen.getByText(/HL7 FHIR Release 4/i)).toBeInTheDocument();
      expect(screen.getByTestId('fhir-tab-export')).toBeInTheDocument();
      expect(screen.getByTestId('fhir-tab-import')).toBeInTheDocument();
    });

    it('switches to Import tab and displays file drop & paste textarea', () => {
      render(
        <FHIRInteroperabilityModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      const importTabBtn = screen.getByTestId('fhir-tab-import');
      fireEvent.click(importTabBtn);

      expect(screen.getByTestId('fhir-import-textarea')).toBeInTheDocument();
      expect(screen.getByTestId('fhir-import-submit-btn')).toBeInTheDocument();
      expect(screen.getByText(/Import Clinical Bundle/i)).toBeInTheDocument();
    });
  });
});
