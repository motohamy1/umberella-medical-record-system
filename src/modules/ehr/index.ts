/**
 * Service 2 Boundary — Longitudinal Clinical EHR Module.
 * Encapsulates patient workspace records, unified care-events timeline,
 * medications, visits, vitals, labs, imaging, allergies, genetics, OCR & AI analytics.
 */

export {
  getPatients,
  getPatientById,
  getTimeline,
  getPatientCareEvents,
  createCareEvent,
  getPatientVitals,
  createVital,
  getPatientAllergies,
  createAllergy,
  updateAllergy,
  deleteAllergy,
  getPatientLabs,
  createLabResult,
  markLabReviewed,
  getLabTrends,
  getPatientMedications,
  getPatientMedicationEvents,
  createMedication,
  updateMedicationStatus,
  updateMedicationDose,
  updateMedication,
  getPatientVisits,
  getVisitById,
  getVisitVitals,
  createVisit,
  updateVisitStage,
  updateVisitNotes,
  getPatientImaging,
  getImagingStudyById,
  createImagingStudy,
  getPatientGenetics,
  createGeneticFinding,
  confirmAndPrescribeOCRItem,
} from '@/data/repository';

export { processPrescriptionOCR } from '@/data/ocrService';
export type { PrescriptionScanResult, ExtractedPrescriptionItem } from '@/data/ocrService';
export { generateEnsembleAIAnalytics } from '@/data/aiEnsembleEngine';
export type { EnsembleAIAnalyticsResult } from '@/data/aiEnsembleEngine';
export type {
  Patient,
  CareEvent,
  TimelineData,
  VitalObservation,
  Allergy,
  LabResult,
  Medication,
  MedicationEvent,
  Visit,
  ImagingStudy,
  GeneticFinding,
} from '@/data/types';
