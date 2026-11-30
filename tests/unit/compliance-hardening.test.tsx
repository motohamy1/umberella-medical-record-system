import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import {
  checkProductionComplianceGate,
  verifyPatientConsent,
  recordPatientConsent,
  getPatientConsents,
  recordAuditLog,
  verifyAuditTrailIntegrity,
  getAuditLogs,
  generateDataSubjectAccessReport,
  maskNationalId,
  maskPhoneNumber,
  redactPatientName,
  type AuditLogEntry,
} from '@/lib/compliance';
import { ComplianceCenterModal } from '@/components/compliance/ComplianceCenterModal';
import { readStore, writeStore } from '@/data/db';
import type { Patient } from '@/data/types';

const mockPatient: Patient = {
  id: 'p-comp-001',
  orgId: 'org-nile',
  mrn: 'MRN-2026-8888',
  name: 'Samira Soliman',
  sex: 'Female',
  age: 49,
  dateOfBirth: '1977-09-14',
  phone: '+20 102 345 6789',
  status: 'Stable',
  primaryConcern: 'Cardiovascular Hypertension',
  socialHistory: 'Non-smoker',
  carePlan: 'Dietary sodium restriction and ACE inhibitor',
  lastVisitDate: '14 Oct 2026',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-10-14T10:00:00Z',
};

beforeEach(() => {
  const store = readStore();
  (store as any).patientConsents = [];
  (store as any).auditLogs = [];
  writeStore(store);
});

afterEach(() => {
  cleanup();
});

describe('Phase L8: Security, Egypt PDPL Law 151/2020 Compliance Hardening & Audit Trail', () => {
  /* ========================================================================= */
  /* 1. D10 Production Compliance Gate Tests                                   */
  /* ========================================================================= */
  describe('D10 Compliance Gate', () => {
    it('passes compliance gate with sovereign cloud residency and registered DPO', () => {
      const status = checkProductionComplianceGate('development');
      expect(status.isCompliant).toBe(true);
      expect(status.sovereignResidencyVerified).toBe(true);
      expect(status.dpoRegistered).toBe(true);
      expect(status.crossBorderTransferBlocked).toBe(true);
      expect(status.issues.length).toBe(0);
    });

    it('blocks production when hosting region is outside Egyptian sovereign boundary', () => {
      const originalRegion = process.env.EGYPT_SOVEREIGN_REGION;
      try {
        process.env.EGYPT_SOVEREIGN_REGION = 'us-east-1';
        const status = checkProductionComplianceGate('production');
        expect(status.isCompliant).toBe(false);
        expect(status.sovereignResidencyVerified).toBe(false);
        expect(status.issues.some((i) => i.includes('Egyptian sovereign boundary'))).toBe(true);
      } finally {
        process.env.EGYPT_SOVEREIGN_REGION = originalRegion;
      }
    });

    it('blocks production when DPO is missing or invalid', () => {
      const originalDpo = process.env.DPO_CONTACT;
      try {
        process.env.DPO_CONTACT = '';
        const status = checkProductionComplianceGate('production');
        expect(status.isCompliant).toBe(false);
        expect(status.dpoRegistered).toBe(false);
        expect(status.issues.some((i) => i.includes('Data Protection Officer'))).toBe(true);
      } finally {
        process.env.DPO_CONTACT = originalDpo;
      }
    });
  });

  /* ========================================================================= */
  /* 2. Patient Consent Lifecycle (Egypt Law 151/2020 Art. 3, 5, 12, 13)       */
  /* ========================================================================= */
  describe('Patient Consent Lifecycle (Law 151/2020)', () => {
    it('defaults to true for direct clinical treatment, false for secondary purposes', () => {
      expect(verifyPatientConsent('p-comp-001', 'treatment')).toBe(true);
      expect(verifyPatientConsent('p-comp-001', 'telehealth')).toBe(false);
      expect(verifyPatientConsent('p-comp-001', 'external_messaging')).toBe(false);
      expect(verifyPatientConsent('p-comp-001', 'ai_assistance')).toBe(false);
    });

    it('records explicit consent with legal basis and retrieves active consent', () => {
      const record = recordPatientConsent('p-comp-001', 'telehealth', true, 'Dr. Tarek');
      expect(record.patientId).toBe('p-comp-001');
      expect(record.purpose).toBe('telehealth');
      expect(record.granted).toBe(true);
      expect(record.legalBasis).toContain('Egypt PDPL Law 151/2020');

      expect(verifyPatientConsent('p-comp-001', 'telehealth')).toBe(true);
    });

    it('enforces Right of Revocation (Art. 12/13) and blocks subsequent access', () => {
      // First grant consent
      recordPatientConsent('p-comp-001', 'external_messaging', true, 'Dr. Tarek');
      expect(verifyPatientConsent('p-comp-001', 'external_messaging')).toBe(true);

      // Now patient revokes consent
      const revoked = recordPatientConsent('p-comp-001', 'external_messaging', false, 'Patient');
      expect(revoked.granted).toBe(false);
      expect(revoked.revokedAt).toBeDefined();

      expect(verifyPatientConsent('p-comp-001', 'external_messaging')).toBe(false);
    });

    it('records an audit log entry whenever consent status is modified', () => {
      recordPatientConsent('p-comp-001', 'ai_assistance', true, 'Dr. Tarek');
      const logs = getAuditLogs('p-comp-001');
      const consentLog = logs.find((l) => l.action === 'CONSENT_CHANGE');
      expect(consentLog).toBeDefined();
      expect(consentLog?.details).toContain('ai_assistance');
    });
  });

  /* ========================================================================= */
  /* 3. Tamper-Evident SHA-256 Audit Trail                                     */
  /* ========================================================================= */
  describe('Tamper-Evident SHA-256 Audit Trail', () => {
    it('appends audit log entries with valid cryptographic hash chaining', () => {
      const entry1 = recordAuditLog({
        actorId: 'usr-101',
        actorRole: 'doctor',
        action: 'READ',
        resourceType: 'patient',
        resourceId: 'p-comp-001',
        patientId: 'p-comp-001',
        details: 'Clinician viewed patient workspace Overview',
      });

      expect(entry1.prevHash).toBe('0000000000000000000000000000000000000000000000000000000000000000');
      expect(entry1.hash).toHaveLength(64);

      const entry2 = recordAuditLog({
        actorId: 'usr-101',
        actorRole: 'doctor',
        action: 'WRITE',
        resourceType: 'medication',
        resourceId: 'med-999',
        patientId: 'p-comp-001',
        details: 'Prescribed Concor 5mg',
      });

      expect(entry2.prevHash).toBe(entry1.hash);
      expect(entry2.hash).toHaveLength(64);
    });

    it('verifies integrity of untampered audit trail', () => {
      recordAuditLog({
        actorId: 'doc-1',
        actorRole: 'doctor',
        action: 'LOGIN',
        resourceType: 'auth',
        resourceId: 'session-1',
        details: 'Doctor authenticated',
      });
      recordAuditLog({
        actorId: 'doc-1',
        actorRole: 'doctor',
        action: 'READ',
        resourceType: 'patient',
        resourceId: 'p-comp-001',
        patientId: 'p-comp-001',
        details: 'Reviewed labs',
      });

      const integrity = verifyAuditTrailIntegrity();
      expect(integrity.isValid).toBe(true);
      expect(integrity.checkedCount).toBe(2);
    });

    it('detects tampering when audit log content has been altered or deleted', () => {
      recordAuditLog({
        actorId: 'doc-1',
        actorRole: 'doctor',
        action: 'LOGIN',
        resourceType: 'auth',
        resourceId: 'session-1',
        details: 'Doctor login',
      });
      recordAuditLog({
        actorId: 'doc-1',
        actorRole: 'doctor',
        action: 'WRITE',
        resourceType: 'vital',
        resourceId: 'vit-1',
        details: 'Recorded BP 120/80',
      });

      // Malicious actor modifies entry details without updating hash chain
      const store = readStore();
      (store as any).auditLogs[1].details = 'Tampered log content';
      writeStore(store);

      const integrity = verifyAuditTrailIntegrity();
      expect(integrity.isValid).toBe(false);
      expect(integrity.error).toContain('Hash mismatch');
    });
  });

  /* ========================================================================= */
  /* 4. Data Subject Access Report (DSAR)                                      */
  /* ========================================================================= */
  describe('Data Subject Access Request (DSAR)', () => {
    it('generates a complete legal report under Law 151/2020 Art. 12 & 13', () => {
      recordPatientConsent('p-comp-001', 'treatment', true);
      recordPatientConsent('p-comp-001', 'telehealth', true);
      recordAuditLog({
        actorId: 'doc-1',
        actorRole: 'doctor',
        action: 'READ',
        resourceType: 'patient',
        resourceId: 'p-comp-001',
        patientId: 'p-comp-001',
        details: 'Consultation review',
      });

      const dsar = generateDataSubjectAccessReport('p-comp-001');
      expect(dsar.governingLaw).toContain('Egypt Personal Data Protection Law No. 151 of 2020');
      expect(dsar.patientId).toBe('p-comp-001');
      expect(dsar.activeConsents.length).toBeGreaterThan(0);
      expect(dsar.accessAuditCount).toBeGreaterThan(0);

      // Verify that DSAR generation itself is recorded in audit log
      const logs = getAuditLogs('p-comp-001');
      const dsarLog = logs.find((l) => l.action === 'EXPORT' && l.resourceType === 'DSAR');
      expect(dsarLog).toBeDefined();
    });
  });

  /* ========================================================================= */
  /* 5. Sensitive Data Masking & Redaction                                     */
  /* ========================================================================= */
  describe('Sensitive Data Masking Utilities', () => {
    it('masks Egyptian 14-digit National ID correctly', () => {
      const masked = maskNationalId('29010151234567');
      expect(masked).toBe('290********567');
      expect(masked.length).toBe(14);
    });

    it('masks phone numbers keeping country code and suffix', () => {
      const masked = maskPhoneNumber('+20 100 123 4567');
      expect(masked).toBe('+20 100 *** *567');
    });

    it('redacts patient full name for de-identified processing', () => {
      const redacted = redactPatientName('Ahmed Mansour');
      expect(redacted).toBe('A**** M******');
    });
  });

  /* ========================================================================= */
  /* 6. ComplianceCenterModal UI Component Tests                               */
  /* ========================================================================= */
  describe('ComplianceCenterModal UI Component', () => {
    it('renders D10 Compliance Gate tab with status badges', async () => {
      render(
        <ComplianceCenterModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      expect(screen.getByText(/Security & PDPL Law 151\/2020/i)).toBeInTheDocument();
      expect(screen.getByTestId('compliance-tab-gate')).toBeInTheDocument();
      expect(screen.getByTestId('compliance-tab-consent')).toBeInTheDocument();
      expect(screen.getByTestId('compliance-tab-audit')).toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText(/Sovereign Cloud Residency/i)).toBeInTheDocument();
      });
    });

    it('switches to Consent Lifecycle tab and displays consent rows', async () => {
      render(
        <ComplianceCenterModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      const consentTab = screen.getByTestId('compliance-tab-consent');
      fireEvent.click(consentTab);

      await waitFor(() => {
        expect(screen.getByTestId('consent-row-treatment')).toBeInTheDocument();
        expect(screen.getByTestId('consent-row-telehealth')).toBeInTheDocument();
        expect(screen.getByTestId('generate-dsar-btn')).toBeInTheDocument();
      });
    });

    it('switches to Audit Trail tab and displays audit log events', async () => {
      recordAuditLog({
        actorId: 'doc-tarek',
        actorRole: 'doctor',
        action: 'READ',
        resourceType: 'patient',
        resourceId: 'p-comp-001',
        patientId: 'p-comp-001',
        details: 'Viewed patient longitudinal timeline',
      });

      render(
        <ComplianceCenterModal
          isOpen={true}
          onClose={vi.fn()}
          patient={mockPatient}
        />
      );

      const auditTab = screen.getByTestId('compliance-tab-audit');
      fireEvent.click(auditTab);

      await waitFor(() => {
        expect(screen.getByText(/Hash Chain Verified/i)).toBeInTheDocument();
        expect(screen.getByTestId('audit-log-row')).toBeInTheDocument();
        expect(screen.getByText(/Viewed patient longitudinal timeline/i)).toBeInTheDocument();
      });
    });
  });
});
