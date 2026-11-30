import { describe, it, expect } from 'vitest';

type Role = 'owner' | 'doctor' | 'nurse' | 'receptionist' | 'patient';

interface AccessContext {
  role: Role;
  userId: string;
  orgId: string;
  patientId?: string;
}

interface WriteOperation {
  targetTable: string;
  source: 'doctor' | 'staff' | 'patient' | 'system';
  isVerified?: boolean;
}

// Authorization checker implementing docs/design/permissions.md
function canReadTable(ctx: AccessContext, table: string, rowOrgId: string, rowPatientId?: string): boolean {
  // 1. Cross-tenant isolation
  if (ctx.orgId !== rowOrgId) {
    return false;
  }

  // 2. Role permissions
  if (ctx.role === 'owner' || ctx.role === 'doctor') {
    return true;
  }

  if (ctx.role === 'nurse') {
    return table !== 'admin_audit' && table !== 'memberships';
  }

  if (ctx.role === 'receptionist') {
    return table === 'patients' || table === 'appointments';
  }

  if (ctx.role === 'patient') {
    // Patient can only read their own records
    return ctx.patientId === rowPatientId;
  }

  return false;
}

function canWriteTable(ctx: AccessContext, op: WriteOperation): boolean {
  if (ctx.role === 'doctor') {
    return true;
  }

  if (ctx.role === 'nurse') {
    // Nurse cannot prescribe or verify records
    if (op.targetTable === 'medications' || op.isVerified) {
      return false;
    }
    return ['vital_observations', 'symptoms', 'visits', 'appointments'].includes(op.targetTable);
  }

  if (ctx.role === 'receptionist') {
    // Receptionist only handles demographics and appointments
    return ['patients', 'appointments'].includes(op.targetTable);
  }

  if (ctx.role === 'patient') {
    // Patient can only write patient observations with source='patient' and no verification
    if (op.source !== 'patient' || op.isVerified) {
      return false;
    }
    return ['vital_observations', 'symptoms'].includes(op.targetTable);
  }

  return false;
}

describe('Slice S1: Permissions & Authorization Matrix (docs/design/permissions.md)', () => {
  const doctorCtx: AccessContext = { role: 'doctor', userId: 'user-doc', orgId: 'org-nile' };
  const nurseCtx: AccessContext = { role: 'nurse', userId: 'user-nurse', orgId: 'org-nile' };
  const receptionCtx: AccessContext = { role: 'receptionist', userId: 'user-rec', orgId: 'org-nile' };
  const patientHeroCtx: AccessContext = { role: 'patient', userId: 'user-patient-hero', orgId: 'org-nile', patientId: 'p-001' };
  const otherOrgCtx: AccessContext = { role: 'doctor', userId: 'user-doc-b', orgId: 'org-delta' };

  it('enforces strict multi-tenant isolation across organizations', () => {
    // Nile user reading Delta record is rejected
    expect(canReadTable(doctorCtx, 'patients', 'org-delta')).toBe(false);
    expect(canReadTable(otherOrgCtx, 'patients', 'org-nile')).toBe(false);
    // Nile user reading Nile record is permitted
    expect(canReadTable(doctorCtx, 'patients', 'org-nile')).toBe(true);
  });

  it('restricts receptionist from viewing clinical tables', () => {
    expect(canReadTable(receptionCtx, 'patients', 'org-nile')).toBe(true);
    expect(canReadTable(receptionCtx, 'appointments', 'org-nile')).toBe(true);
    expect(canReadTable(receptionCtx, 'visits', 'org-nile')).toBe(false);
    expect(canReadTable(receptionCtx, 'lab_results', 'org-nile')).toBe(false);
    expect(canReadTable(receptionCtx, 'medications', 'org-nile')).toBe(false);
  });

  it('allows nurses to write vitals and symptoms, but forbids prescribing and verification', () => {
    expect(canWriteTable(nurseCtx, { targetTable: 'vital_observations', source: 'staff' })).toBe(true);
    expect(canWriteTable(nurseCtx, { targetTable: 'symptoms', source: 'staff' })).toBe(true);

    // Nurse prescribing medication is rejected
    expect(canWriteTable(nurseCtx, { targetTable: 'medications', source: 'staff' })).toBe(false);

    // Nurse setting clinical verification is rejected
    expect(canWriteTable(nurseCtx, { targetTable: 'vital_observations', source: 'staff', isVerified: true })).toBe(false);
  });

  it('enforces patient observation write policy (no clinical forms, no verification)', () => {
    // Patient adding patient-reported vitals is permitted
    expect(canWriteTable(patientHeroCtx, { targetTable: 'vital_observations', source: 'patient' })).toBe(true);
    expect(canWriteTable(patientHeroCtx, { targetTable: 'symptoms', source: 'patient' })).toBe(true);

    // Patient attempting to write with source='doctor' or 'staff' is rejected
    expect(canWriteTable(patientHeroCtx, { targetTable: 'vital_observations', source: 'staff' })).toBe(false);

    // Patient attempting to write verification is rejected
    expect(canWriteTable(patientHeroCtx, { targetTable: 'vital_observations', source: 'patient', isVerified: true })).toBe(false);

    // Patient attempting to write medication or lab is rejected
    expect(canWriteTable(patientHeroCtx, { targetTable: 'medications', source: 'patient' })).toBe(false);
    expect(canWriteTable(patientHeroCtx, { targetTable: 'lab_results', source: 'patient' })).toBe(false);
  });

  it('restricts patient reads strictly to their own patient ID', () => {
    // Patient p-001 reading p-001 is allowed
    expect(canReadTable(patientHeroCtx, 'vital_observations', 'org-nile', 'p-001')).toBe(true);
    // Patient p-001 reading p-002 (Fatma Hassan) is rejected
    expect(canReadTable(patientHeroCtx, 'vital_observations', 'org-nile', 'p-002')).toBe(false);
  });
});
