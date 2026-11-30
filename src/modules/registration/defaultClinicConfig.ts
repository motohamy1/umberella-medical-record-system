import type {
  ClinicConfig,
  VisitCycleTrack,
  ClinicDayBlock,
  PatientCycleState,
} from './types';
import { getCairoDateKey } from '@/lib/timezone';

export function getTodayDateKey(): string {
  return getCairoDateKey();
}

export function getDefaultClinics(orgId: string = 'org-demo-main'): ClinicConfig[] {
  return [
    {
      id: 'clinic-main',
      orgId,
      nameEn: 'Main Clinic',
      nameAr: 'العيادة الرئيسية',
      specialtyEn: 'General Practice',
      specialtyAr: 'عيادة عامة',
      doctorNameEn: 'Attending Physician',
      doctorNameAr: 'الطبيب المعالج',
      startHour: 17,
      endHour: 21,
      urgentBufferMinPerHour: 10,
      maxUrgentPerHour: 2,
      maxMedRepsPerDay: 2,
    },
  ];
}

export function getDefaultVisitCycleTracks(
  orgId: string = 'org-demo-main',
  clinicId: string = 'clinic-main'
): VisitCycleTrack[] {
  return [
    {
      id: 'track-standard',
      orgId,
      clinicId,
      nameEn: 'Standard Visit (1 Consult + 1 Free Follow-up within 14d)',
      nameAr: 'مسار الكشف العادي (1 كشف + استشارة مجانية خلال 14 يوم)',
      isDefault: true,
      steps: [
        {
          index: 0,
          labelEn: 'New Consultation',
          labelAr: 'كشف جديد',
          durationMin: 15,
          feeEgp: 450,
          maxDaysWindow: null,
        },
        {
          index: 1,
          labelEn: 'Free Revisit (14d)',
          labelAr: 'استشارة مجانية (14 يوم)',
          durationMin: 10,
          feeEgp: 0,
          maxDaysWindow: 14,
        },
      ],
    },
    {
      id: 'track-followup',
      orgId,
      clinicId,
      nameEn: 'Extended Follow-up (1 Consult + 2 Follow-ups)',
      nameAr: 'مسار المتابعة الممتد (1 كشف + 2 إعادة)',
      isDefault: false,
      steps: [
        {
          index: 0,
          labelEn: 'Full Consultation',
          labelAr: 'كشف شامل',
          durationMin: 15,
          feeEgp: 500,
          maxDaysWindow: null,
        },
        {
          index: 1,
          labelEn: 'Follow-up 1 of 2',
          labelAr: 'إعادة أولى (1 من 2)',
          durationMin: 10,
          feeEgp: 0,
          maxDaysWindow: 30,
        },
        {
          index: 2,
          labelEn: 'Follow-up 2 of 2',
          labelAr: 'إعادة ثانية (2 من 2)',
          durationMin: 10,
          feeEgp: 0,
          maxDaysWindow: 30,
        },
      ],
    },
  ];
}

export function getDefaultPatientCycleStates(): PatientCycleState[] {
  return [];
}

export function getDefaultClinicDayBlocks(_dateKey: string): ClinicDayBlock[] {
  return [];
}
