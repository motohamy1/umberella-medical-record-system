/**
 * Smart Questionnaire Bot (Pre-Visit Clinical Intake) Types.
 * Bridges patient symptom intake directly to Schedule (Tab 1) and Patient Folders (Tab 2).
 */

export type IntakeTemplateId = 'general' | 'obgyn' | 'pediatrics' | 'chronic';

export type IntakeUrgency = 'routine' | 'priority' | 'urgent';

export interface IntakeQuestion {
  id: string;
  field: 'patientName' | 'chiefComplaint' | 'duration' | 'severity' | 'redFlags' | 'medications';
  promptEn: string;
  promptAr: string;
  quickRepliesEn?: string[];
  quickRepliesAr?: string[];
}

export interface IntakeChatMessage {
  id: string;
  role: 'bot' | 'patient';
  text: string;
  timestamp: string;
}

export interface IntakeSubmission {
  id: string;
  templateId: IntakeTemplateId;
  patientName: string;
  patientId?: string | null;
  chiefComplaint: string;
  duration: string;
  severity: number; // 1..10
  redFlags: string[];
  medicationsAndAllergies: string;
  urgency: IntakeUrgency;
  recommendedDurationMin: number;
  aiSummaryEn: string;
  aiSummaryAr: string;
  submittedAt: string;
  linkedBlockId?: string | null;
}
