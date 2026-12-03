export type StaffRole = 'owner' | 'admin' | 'doctor' | 'secretary' | 'nurse';

export interface StaffPermissions {
  canManageSchedule: boolean;
  canManageReception: boolean;
  canEditPatients: boolean;
  canAccessClinical: boolean;
  canUseCopilotSchedule: boolean;
  canUseCopilotBriefs: boolean;
  canCustomizeClinicRules: boolean;
  canManageSettings: boolean;
  canManageTeam: boolean;
}

export function computeStaffPermissions(
  role: StaffRole,
  secretaryCanViewClinical = false
): StaffPermissions {
  if (role === 'owner') {
    return {
      canManageSchedule: true,
      canManageReception: true,
      canEditPatients: true,
      canAccessClinical: true,
      canUseCopilotSchedule: true,
      canUseCopilotBriefs: true,
      canCustomizeClinicRules: true,
      canManageSettings: true,
      canManageTeam: true,
    };
  }
  if (role === 'doctor') {
    return {
      canManageSchedule: true,
      canManageReception: true,
      canEditPatients: true,
      canAccessClinical: true,
      canUseCopilotSchedule: true,
      canUseCopilotBriefs: true,
      canCustomizeClinicRules: false,
      canManageSettings: false,
      canManageTeam: false,
    };
  }
  if (role === 'admin') {
    return {
      canManageSchedule: true,
      canManageReception: true,
      canEditPatients: true,
      canAccessClinical: secretaryCanViewClinical,
      canUseCopilotSchedule: true,
      canUseCopilotBriefs: true,
      canCustomizeClinicRules: false,
      canManageSettings: true,
      canManageTeam: true,
    };
  }
  if (role === 'nurse') {
    return {
      canManageSchedule: true,
      canManageReception: false,
      canEditPatients: true,
      canAccessClinical: true,
      canUseCopilotSchedule: false,
      canUseCopilotBriefs: true,
      canCustomizeClinicRules: false,
      canManageSettings: false,
      canManageTeam: false,
    };
  }
  return {
    canManageSchedule: true,
    canManageReception: true,
    canEditPatients: true,
    canAccessClinical: secretaryCanViewClinical,
    canUseCopilotSchedule: true,
    canUseCopilotBriefs: true,
    canCustomizeClinicRules: false,
    canManageSettings: false,
    canManageTeam: false,
  };
}

export const STAFF_HOME_PATH = '/clinic';
export const ONBOARDING_PATH = '/onboarding';

export function isStaffRole(role: string | null | undefined): role is StaffRole {
  return (
    role === 'owner' ||
    role === 'admin' ||
    role === 'doctor' ||
    role === 'secretary' ||
    role === 'nurse'
  );
}

export function homePathForStaff(): string {
  return STAFF_HOME_PATH;
}

/** Ensures redirect `next` parameters stay strictly on the local origin (no `//evil.com` or `https://`). */
export function sanitizeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null;
  if (trimmed.includes('://') || /[\r\n\0]/.test(trimmed)) return null;
  return trimmed;
}
