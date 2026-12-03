import { describe, it, expect } from 'vitest';
import { computeStaffPermissions, sanitizeNextPath } from '@/lib/auth/role';
import { hashInviteToken } from '@/modules/team/repository';

describe('V3 Auth & RBAC Matrix', () => {
  it('grants full permissions to clinic owners', () => {
    const p = computeStaffPermissions('owner');
    expect(p.canManageSchedule).toBe(true);
    expect(p.canManageReception).toBe(true);
    expect(p.canAccessClinical).toBe(true);
    expect(p.canManageSettings).toBe(true);
    expect(p.canManageTeam).toBe(true);
    expect(p.canCustomizeClinicRules).toBe(true);
  });

  it('hides clinical records and settings from secretaries by default', () => {
    const p = computeStaffPermissions('secretary', false);
    expect(p.canManageSchedule).toBe(true);
    expect(p.canManageReception).toBe(true);
    expect(p.canEditPatients).toBe(true);
    expect(p.canAccessClinical).toBe(false);
    expect(p.canManageSettings).toBe(false);
    expect(p.canManageTeam).toBe(false);
    expect(p.canCustomizeClinicRules).toBe(false);
  });

  it('allows clinical read when secretaryCanViewClinical is explicitly enabled', () => {
    const p = computeStaffPermissions('secretary', true);
    expect(p.canAccessClinical).toBe(true);
    expect(p.canManageSettings).toBe(false);
  });

  it('grants clinical access to associate doctors without exposing org settings or team admin', () => {
    const p = computeStaffPermissions('doctor');
    expect(p.canAccessClinical).toBe(true);
    expect(p.canUseCopilotSchedule).toBe(true);
    expect(p.canManageSettings).toBe(false);
    expect(p.canManageTeam).toBe(false);
  });

  it('hashes invitation tokens deterministically using SHA-256 without storing raw token', () => {
    const raw = 'sample-invite-token-xyz';
    const hashA = hashInviteToken(raw);
    const hashB = hashInviteToken(raw);
    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(raw);
    expect(hashA).toHaveLength(64);
  });

  it('allows safe local redirect paths and blocks open-redirect payloads', () => {
    expect(sanitizeNextPath('/clinic')).toBe('/clinic');
    expect(sanitizeNextPath('  /clinic/patients?tab=labs  ')).toBe('/clinic/patients?tab=labs');
    expect(sanitizeNextPath('//evil.com/phish')).toBeNull();
    expect(sanitizeNextPath('/\\evil.com')).toBeNull();
    expect(sanitizeNextPath('https://evil.com/clinic')).toBeNull();
    expect(sanitizeNextPath('/clinic?next=https://evil.com')).toBeNull();
    expect(sanitizeNextPath('javascript:alert(1)')).toBeNull();
    expect(sanitizeNextPath('/clinic\r\nLocation: https://evil.com')).toBeNull();
    expect(sanitizeNextPath('')).toBeNull();
    expect(sanitizeNextPath(null)).toBeNull();
  });
});
