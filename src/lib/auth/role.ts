export type StaffRole = 'owner' | 'admin' | 'doctor' | 'secretary' | 'nurse';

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
