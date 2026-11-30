import crypto from 'node:crypto';
import { getDb, resolveTenantOrgId } from '@/data/db';

export type ConsentPurpose =
  | 'treatment'
  | 'telehealth'
  | 'external_messaging'
  | 'interoperability'
  | 'ai_assistance';

export interface PatientConsentRecord {
  id: string;
  patientId: string;
  purpose: ConsentPurpose;
  granted: boolean;
  grantedAt: string;
  revokedAt?: string | null;
  collectedBy: string;
  legalBasis: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorRole: string;
  action: 'READ' | 'WRITE' | 'EXPORT' | 'CONSENT_CHANGE' | 'DELETE' | 'LOGIN' | 'REVOCATION';
  resourceType: string;
  resourceId: string;
  patientId?: string | null;
  patientMrn?: string | null;
  details: string;
  ipAddress?: string;
  prevHash: string;
  hash: string;
}

export interface ComplianceGateStatus {
  isCompliant: boolean;
  environment: 'development' | 'staging' | 'production';
  sovereignResidencyVerified: boolean;
  hostingRegion: string;
  dpoRegistered: boolean;
  dpoContact: string;
  consentEnforcementActive: boolean;
  crossBorderTransferBlocked: boolean;
  issues: string[];
}

export interface DataSubjectAccessReport {
  generatedAt: string;
  governingLaw: string;
  patientId: string;
  mrn: string;
  name: string;
  activeConsents: PatientConsentRecord[];
  accessAuditCount: number;
  recentAccessors: Array<{ actorRole: string; action: string; timestamp: string }>;
  summary: string;
}

export function checkProductionComplianceGate(env = process.env.NODE_ENV): ComplianceGateStatus {
  const issues: string[] = [];

  const hostingRegion = process.env.EGYPT_SOVEREIGN_REGION || 'eg-cairo-1';
  const isSovereignRegion = hostingRegion.startsWith('eg-') || hostingRegion === 'local-onprem';

  if (!isSovereignRegion && env === 'production') {
    issues.push('Non-compliant hosting region: Medical data must reside in Egyptian sovereign boundary (Art. 14).');
  }

  const dpoContact = process.env.DPO_CONTACT !== undefined ? process.env.DPO_CONTACT : 'dpo@umbrella.health.eg';
  const dpoRegistered = Boolean(dpoContact && dpoContact.includes('@'));
  if (!dpoRegistered && env === 'production') {
    issues.push('Data Protection Officer (DPO) is not registered with Egyptian Data Protection Center (Art. 8).');
  }

  const crossBorderTransferBlocked = process.env.ALLOW_CROSS_BORDER !== 'true';

  return {
    isCompliant: issues.length === 0,
    environment: env === 'production' ? 'production' : env === 'test' ? 'staging' : 'development',
    sovereignResidencyVerified: isSovereignRegion,
    hostingRegion,
    dpoRegistered,
    dpoContact,
    consentEnforcementActive: true,
    crossBorderTransferBlocked,
    issues,
  };
}

export async function verifyPatientConsent(
  patientId: string,
  purpose: ConsentPurpose
): Promise<boolean> {
  const db = getDb();
  if (!db) {
    return purpose === 'treatment';
  }
  const rows = (await db`
    SELECT status, revoked_at
    FROM compliance_consents
    WHERE patient_id = ${patientId} AND purpose = ${purpose}
    LIMIT 1
  `) as Array<{ status: string; revoked_at: string | null }>;

  if (rows.length === 0) {
    return purpose === 'treatment';
  }
  return rows[0].status === 'granted' && !rows[0].revoked_at;
}

export async function recordPatientConsent(
  patientId: string,
  purpose: ConsentPurpose,
  granted: boolean,
  collectedBy = 'Clinic Staff'
): Promise<PatientConsentRecord> {
  const now = new Date().toISOString();
  const id = `cst-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const legalBasis = 'Egypt PDPL Law 151/2020 Art. 5 (Explicit Patient Consent)';
  const status = granted ? 'granted' : 'revoked';

  const db = getDb();
  if (db) {
    const orgId = await resolveTenantOrgId();
    await db`
      INSERT INTO compliance_consents (id, org_id, patient_id, purpose, status, legal_basis, granted_at, revoked_at, notes, updated_at)
      VALUES (${id}, ${orgId}, ${patientId}, ${purpose}, ${status}, ${legalBasis}, ${granted ? now : null}, ${granted ? null : now}, ${collectedBy}, NOW())
      ON CONFLICT (org_id, patient_id, purpose)
      DO UPDATE SET
        status = EXCLUDED.status,
        granted_at = COALESCE(EXCLUDED.granted_at, compliance_consents.granted_at),
        revoked_at = EXCLUDED.revoked_at,
        notes = EXCLUDED.notes,
        updated_at = NOW()
    `;
  }

  const record: PatientConsentRecord = {
    id,
    patientId,
    purpose,
    granted,
    grantedAt: now,
    revokedAt: granted ? null : now,
    collectedBy,
    legalBasis,
  };

  await recordAuditLog({
    actorId: collectedBy,
    actorRole: 'staff',
    action: 'CONSENT_CHANGE',
    resourceType: 'consent',
    resourceId: record.id,
    patientId,
    details: `Consent for "${purpose}" set to ${granted ? 'GRANTED' : 'REVOKED'} under Law 151/2020`,
  });

  return record;
}

export async function getPatientConsents(patientId: string): Promise<PatientConsentRecord[]> {
  const db = getDb();
  if (!db) return [];
  const rows = (await db`
    SELECT id, patient_id, purpose, status, legal_basis, granted_at, revoked_at, notes
    FROM compliance_consents
    WHERE patient_id = ${patientId}
    ORDER BY updated_at DESC
  `) as Array<{
    id: string;
    patient_id: string;
    purpose: ConsentPurpose;
    status: string;
    legal_basis: string;
    granted_at: string | null;
    revoked_at: string | null;
    notes: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    patientId: r.patient_id,
    purpose: r.purpose,
    granted: r.status === 'granted' && !r.revoked_at,
    grantedAt: r.granted_at ? new Date(r.granted_at).toISOString() : new Date().toISOString(),
    revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    collectedBy: r.notes || 'Clinic Staff',
    legalBasis: r.legal_basis,
  }));
}

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

function computeAuditHash(entry: Omit<AuditLogEntry, 'hash'>): string {
  const data = `${entry.id}:${entry.timestamp}:${entry.actorId}:${entry.actorRole}:${entry.action}:${entry.resourceType}:${entry.resourceId}:${entry.patientId || ''}:${entry.details}:${entry.prevHash}`;
  return crypto.createHash('sha256').update(data).digest('hex');
}

export async function recordAuditLog(params: {
  actorId: string;
  actorRole: string;
  action: AuditLogEntry['action'];
  resourceType: string;
  resourceId: string;
  patientId?: string | null;
  patientMrn?: string | null;
  details: string;
  ipAddress?: string;
}): Promise<AuditLogEntry> {
  const db = getDb();
  let prevHash = GENESIS_HASH;
  const orgId = db ? await resolveTenantOrgId() : 'org-demo-main';

  if (db) {
    const lastRows = (await db`
      SELECT hash FROM compliance_audit_logs
      WHERE org_id = ${orgId}
      ORDER BY timestamp DESC, id DESC
      LIMIT 1
    `) as Array<{ hash: string }>;
    if (lastRows[0]?.hash) {
      prevHash = lastRows[0].hash;
    }
  }

  const id = `aud-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const timestamp = new Date().toISOString();

  const entryCandidate: Omit<AuditLogEntry, 'hash'> = {
    id,
    timestamp,
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: params.action,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    patientId: params.patientId || null,
    patientMrn: params.patientMrn || null,
    details: params.details,
    ipAddress: params.ipAddress || '127.0.0.1',
    prevHash,
  };

  const hash = computeAuditHash(entryCandidate);
  const newEntry: AuditLogEntry = { ...entryCandidate, hash };

  if (db) {
    await db`
      INSERT INTO compliance_audit_logs (
        id, org_id, timestamp, actor_id, actor_role, action,
        resource_type, resource_id, patient_id, details, metadata, prev_hash, hash
      )
      VALUES (
        ${id}, ${orgId}, ${timestamp}, ${params.actorId}, ${params.actorRole}, ${params.action},
        ${params.resourceType}, ${params.resourceId}, ${params.patientId || null},
        ${params.details}, ${JSON.stringify({ patientMrn: params.patientMrn || null, ipAddress: entryCandidate.ipAddress })}::jsonb,
        ${prevHash}, ${hash}
      )
    `;
  }

  return newEntry;
}

export async function verifyAuditTrailIntegrity(): Promise<{
  isValid: boolean;
  checkedCount: number;
  error?: string;
}> {
  const db = getDb();
  if (!db) return { isValid: true, checkedCount: 0 };

  const orgId = await resolveTenantOrgId();
  const rows = (await db`
    SELECT id, timestamp, actor_id, actor_role, action, resource_type, resource_id,
           patient_id, details, prev_hash, hash
    FROM compliance_audit_logs
    WHERE org_id = ${orgId}
    ORDER BY timestamp ASC, id ASC
  `) as Array<{
    id: string;
    timestamp: string;
    actor_id: string;
    actor_role: string;
    action: AuditLogEntry['action'];
    resource_type: string;
    resource_id: string;
    patient_id: string | null;
    details: string;
    prev_hash: string;
    hash: string;
  }>;

  if (rows.length === 0) {
    return { isValid: true, checkedCount: 0 };
  }

  let expectedPrevHash = GENESIS_HASH;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.prev_hash !== expectedPrevHash) {
      return {
        isValid: false,
        checkedCount: i,
        error: `Broken hash chain at entry index ${i} (ID: ${r.id}).`,
      };
    }
    const candidate: Omit<AuditLogEntry, 'hash'> = {
      id: r.id,
      timestamp: new Date(r.timestamp).toISOString(),
      actorId: r.actor_id,
      actorRole: r.actor_role,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      patientId: r.patient_id,
      details: r.details,
      prevHash: r.prev_hash,
    };
    const computed = computeAuditHash(candidate);
    if (computed !== r.hash) {
      return {
        isValid: false,
        checkedCount: i,
        error: `Hash mismatch at entry index ${i} (ID: ${r.id}).`,
      };
    }
    expectedPrevHash = r.hash;
  }

  return { isValid: true, checkedCount: rows.length };
}

export async function getAuditLogs(patientId?: string, limit = 50): Promise<AuditLogEntry[]> {
  const db = getDb();
  if (!db) return [];

  const orgId = await resolveTenantOrgId();
  const rows = (patientId
    ? await db`
        SELECT id, timestamp, actor_id, actor_role, action, resource_type, resource_id,
               patient_id, details, prev_hash, hash
        FROM compliance_audit_logs
        WHERE org_id = ${orgId} AND patient_id = ${patientId}
        ORDER BY timestamp DESC
        LIMIT ${limit}
      `
    : await db`
        SELECT id, timestamp, actor_id, actor_role, action, resource_type, resource_id,
               patient_id, details, prev_hash, hash
        FROM compliance_audit_logs
        WHERE org_id = ${orgId}
        ORDER BY timestamp DESC
        LIMIT ${limit}
      `) as Array<{
    id: string;
    timestamp: string;
    actor_id: string;
    actor_role: string;
    action: AuditLogEntry['action'];
    resource_type: string;
    resource_id: string;
    patient_id: string | null;
    details: string;
    prev_hash: string;
    hash: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    timestamp: new Date(r.timestamp).toISOString(),
    actorId: r.actor_id,
    actorRole: r.actor_role,
    action: r.action,
    resourceType: r.resource_type,
    resourceId: r.resource_id,
    patientId: r.patient_id,
    details: r.details,
    prevHash: r.prev_hash,
    hash: r.hash,
  }));
}

export async function generateDataSubjectAccessReport(
  patientId: string
): Promise<DataSubjectAccessReport> {
  const db = getDb();
  let patient: { mrn?: string; name?: string } | null = null;
  if (db) {
    const rows = (await db`
      SELECT mrn, name FROM patients WHERE id = ${patientId} LIMIT 1
    `) as Array<{ mrn: string; name: string }>;
    patient = rows[0] || null;
  }

  const [consents, patientLogs] = await Promise.all([
    getPatientConsents(patientId),
    getAuditLogs(patientId, 100),
  ]);

  const recentAccessors = patientLogs.slice(0, 5).map((l) => ({
    actorRole: l.actorRole,
    action: l.action,
    timestamp: l.timestamp,
  }));

  await recordAuditLog({
    actorId: 'Clinic Compliance System',
    actorRole: 'compliance',
    action: 'EXPORT',
    resourceType: 'DSAR',
    resourceId: `dsar-${patientId}`,
    patientId,
    patientMrn: patient?.mrn,
    details: 'Data Subject Access Request (DSAR) export generated under Law 151/2020 Art. 12',
  });

  return {
    generatedAt: new Date().toISOString(),
    governingLaw: 'Egypt Personal Data Protection Law No. 151 of 2020 (Articles 12 & 13)',
    patientId,
    mrn: patient?.mrn || 'Unknown MRN',
    name: patient?.name || 'Unknown Patient',
    activeConsents: consents,
    accessAuditCount: patientLogs.length,
    recentAccessors,
    summary: 'Complete legal record of processing activities, access audit events, and consent status.',
  };
}

export function maskNationalId(nationalId: string): string {
  if (!nationalId || nationalId.length < 6) return '***';
  const prefix = nationalId.slice(0, 3);
  const suffix = nationalId.slice(-3);
  const maskedMiddle = '*'.repeat(Math.max(1, nationalId.length - 6));
  return `${prefix}${maskedMiddle}${suffix}`;
}

export function maskPhoneNumber(phone: string): string {
  if (!phone) return '';
  const clean = phone.trim();
  if (clean.length <= 6) return '***';
  const prefix = clean.slice(0, 7);
  const suffix = clean.slice(-3);
  return `${prefix} *** *${suffix}`;
}

export function redactPatientName(name: string): string {
  if (!name) return '';
  return name
    .split(' ')
    .map((part) => (part.length > 1 ? `${part[0]}${'*'.repeat(part.length - 1)}` : part))
    .join(' ');
}
