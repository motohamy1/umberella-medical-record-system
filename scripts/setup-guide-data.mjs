import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { Client } from '@neondatabase/serverless';

// Load .env.local if present, then fallback to .env
const envLocal = path.join(process.cwd(), '.env.local');
const envDefault = path.join(process.cwd(), '.env');

if (fs.existsSync(envLocal)) {
  dotenv.config({ path: envLocal });
} else if (fs.existsSync(envDefault)) {
  dotenv.config({ path: envDefault });
}

const connectionString = process.env.DATABASE_URL;

const GUIDE_PATIENT = {
  id: 'p-guide-001',
  orgId: 'org-nile',
  mrn: 'GUIDE-SAMPLE-001',
  name: 'Sample Patient (System Walkthrough)',
  sex: 'Other',
  age: 38,
  dateOfBirth: '1988-06-15',
  phone: '+1 555-0199',
  status: 'Follow-up',
  primaryConcern: 'System exploration & clinical walkthrough template',
  socialHistory: 'Placeholder record demonstrating lifestyle annotations, non-clinical background, and family history.',
  carePlan: 'Explore timeline events, AI clinical consensus tabs, and vital trend graphs. Remove this sample record when you are ready.',
  lastVisitDate: '14 Oct 2026',
  createdAt: '2026-10-14T10:00:00Z',
  updatedAt: '2026-10-14T10:00:00Z',
};

const GUIDE_CARE_EVENTS = [
  {
    id: 'ce-guide-1',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    kind: 'visit',
    label: 'Introductory Clinic Walkthrough',
    summary: 'Clinical consultation demonstrating note formatting, diagnosis tagging, and timeline chronology.',
    occurredAt: '2026-10-14T10:00:00Z',
    sourceTable: 'visits',
    sourceId: 'v-guide-1',
    source: 'doctor',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'ce-guide-2',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    kind: 'lab',
    label: 'Comprehensive Metabolic Panel',
    summary: 'Demonstrates lab trend tracking with normal fasting glucose (92 mg/dL) and HbA1c (5.4%).',
    occurredAt: '2026-10-12T08:00:00Z',
    sourceTable: 'lab_results',
    sourceId: 'lab-guide-1',
    source: 'doctor',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'ce-guide-3',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    kind: 'medication',
    label: 'Prescription Regimen Initiated',
    summary: 'Active preventative supplements logged to showcase drug interaction checking and refill scheduling.',
    occurredAt: '2026-10-10T09:00:00Z',
    sourceTable: 'medications',
    sourceId: 'med-guide-1',
    source: 'doctor',
    createdBy: 'System Walkthrough',
  },
];

const GUIDE_VITALS = [
  {
    id: 'vo-guide-1',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    metric: 'pressure',
    value: '120/80',
    unit: 'mmHg',
    measuredAt: '2026-10-14T10:30:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'vo-guide-2',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    metric: 'pulse',
    value: '72',
    unit: 'bpm',
    measuredAt: '2026-10-14T10:30:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'vo-guide-3',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    metric: 'temp',
    value: '37.0',
    unit: '°C',
    measuredAt: '2026-10-14T10:30:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'vo-guide-4',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    metric: 'oxygen',
    value: '98',
    unit: '%',
    measuredAt: '2026-10-14T10:30:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'vo-guide-5',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    metric: 'glucose',
    value: '92',
    unit: 'mg/dL',
    measuredAt: '2026-10-14T08:00:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'vo-guide-6',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    metric: 'weight',
    value: '70.0',
    unit: 'kg',
    measuredAt: '2026-10-14T10:30:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
];

const GUIDE_MEDICATIONS = [
  {
    id: 'med-guide-1',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    name: 'Sample Preventative Capsule',
    strength: '1 tablet daily',
    dosesPerDay: 1,
    route: 'oral',
    instructions: 'Take 1 tablet orally each morning with breakfast.',
    status: 'active',
    startDate: '2026-10-10T09:00:00Z',
    source: 'doctor',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'med-guide-2',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    name: 'Sample Therapeutic Tablet',
    strength: '500 mg',
    dosesPerDay: 2,
    route: 'oral',
    instructions: 'Take 500 mg orally twice daily with meals.',
    status: 'active',
    startDate: '2026-10-10T09:00:00Z',
    source: 'doctor',
    createdBy: 'System Walkthrough',
  },
];

const GUIDE_LABS = [
  {
    id: 'lab-guide-1',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    testName: 'Fasting Blood Glucose',
    value: '92',
    unit: 'mg/dL',
    referenceLow: 70,
    referenceHigh: 99,
    range: '70 - 99',
    status: 'normal',
    occurredAt: '2026-10-12T08:00:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'lab-guide-2',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    testName: 'Hemoglobin A1c (HbA1c)',
    value: '5.4',
    unit: '%',
    referenceLow: 4.0,
    referenceHigh: 5.6,
    range: '< 5.7',
    status: 'normal',
    occurredAt: '2026-10-12T08:00:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
  {
    id: 'lab-guide-3',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    testName: 'Total Cholesterol',
    value: '185',
    unit: 'mg/dL',
    referenceLow: 125,
    referenceHigh: 200,
    range: '< 200',
    status: 'normal',
    occurredAt: '2026-10-12T08:00:00Z',
    source: 'staff',
    createdBy: 'System Walkthrough',
  },
];

const GUIDE_APPOINTMENTS = [
  {
    id: 'apt-guide-1',
    orgId: 'org-nile',
    patientId: 'p-guide-001',
    patientName: 'Sample Patient (System Walkthrough)',
    scheduledTime: '10:00 AM',
    visitType: 'Walkthrough Consultation',
    status: 'completed',
  },
];

async function setupGuideData() {
  console.log('🧹 1. Resetting local file store (.data/store.json)...');
  const dataDir = path.join(process.cwd(), '.data');
  const storeFilePath = path.join(dataDir, 'store.json');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const cleanStore = {
    patients: [GUIDE_PATIENT],
    careEvents: GUIDE_CARE_EVENTS,
    vitals: GUIDE_VITALS,
    appointments: GUIDE_APPOINTMENTS.map(a => ({
      ...a,
      time: a.scheduledTime,
      scheduledAt: '2026-10-14T10:00:00Z',
      notes: 'Sample appointment demonstrating scheduling blocks and patient notes.',
    })),
    visits: [],
    medications: GUIDE_MEDICATIONS.map(m => ({
      ...m,
      dose: m.strength,
      prescribedAt: m.startDate,
    })),
    labs: GUIDE_LABS,
    imaging: [],
  };
  fs.writeFileSync(storeFilePath, JSON.stringify(cleanStore, null, 2), 'utf8');
  console.log('✅ Local store updated with single Guide Patient.');

  if (!connectionString) {
    console.log('⚠️ DATABASE_URL not set, completed local store only.');
    return;
  }

  console.log('🔄 2. Connecting to Neon PostgreSQL...');
  const client = new Client(connectionString);
  await client.connect();

  try {
    console.log('🧹 Clearing legacy demo patient data...');
    // Tables from schema.sql
    const tablesToClean = [
      'care_events',
      'vital_observations',
      'medication_events',
      'medications',
      'lab_results',
      'imaging_studies',
      'allergies',
      'genetic_findings',
      'symptoms',
      'documents',
      'diagnoses',
      'hospitalizations',
      'procedures',
      'ecg_waveforms',
      'appointments',
      'visits',
      'patients',
    ];

    for (const table of tablesToClean) {
      try {
        await client.query(`DELETE FROM ${table};`);
      } catch (err) {
        // Table might not exist or already clean
      }
    }

    // Ensure primary organization exists
    await client.query(`
      INSERT INTO organizations (id, name)
      VALUES ('org-nile', 'Primary Clinic')
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;
    `);

    console.log('🌱 Inserting single Guide Patient template...');
    await client.query(`
      INSERT INTO patients (
        id, org_id, mrn, name, sex, age, date_of_birth, phone,
        status, primary_concern, social_history, care_plan,
        last_visit_date, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15);
    `, [
      GUIDE_PATIENT.id,
      GUIDE_PATIENT.orgId,
      GUIDE_PATIENT.mrn,
      GUIDE_PATIENT.name,
      GUIDE_PATIENT.sex,
      GUIDE_PATIENT.age,
      GUIDE_PATIENT.dateOfBirth,
      GUIDE_PATIENT.phone,
      GUIDE_PATIENT.status,
      GUIDE_PATIENT.primaryConcern,
      GUIDE_PATIENT.socialHistory,
      GUIDE_PATIENT.carePlan,
      GUIDE_PATIENT.lastVisitDate,
      GUIDE_PATIENT.createdAt,
      GUIDE_PATIENT.updatedAt,
    ]);

    for (const ev of GUIDE_CARE_EVENTS) {
      await client.query(`
        INSERT INTO care_events (id, org_id, patient_id, kind, label, summary, occurred_at, source_table, source_id, source, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);
      `, [ev.id, ev.orgId, ev.patientId, ev.kind, ev.label, ev.summary, ev.occurredAt, ev.sourceTable, ev.sourceId, ev.source, ev.createdBy]);
    }

    for (const v of GUIDE_VITALS) {
      await client.query(`
        INSERT INTO vital_observations (
          id, org_id, patient_id, metric, value, unit, measured_at, source, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);
      `, [
        v.id, v.orgId, v.patientId, v.metric, v.value, v.unit, v.measuredAt, v.source, v.createdBy
      ]);
    }

    for (const m of GUIDE_MEDICATIONS) {
      await client.query(`
        INSERT INTO medications (
          id, org_id, patient_id, name, strength, doses_per_day, route, instructions, status, start_date, source, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);
      `, [
        m.id, m.orgId, m.patientId, m.name, m.strength, m.dosesPerDay, m.route, m.instructions, m.status, m.startDate, m.source, m.createdBy
      ]);
    }

    for (const l of GUIDE_LABS) {
      await client.query(`
        INSERT INTO lab_results (
          id, org_id, patient_id, test_name, value, unit, reference_low, reference_high, status, occurred_at, source, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);
      `, [
        l.id, l.orgId, l.patientId, l.testName, l.value, l.unit, l.referenceLow, l.referenceHigh, l.status, l.occurredAt, l.source, l.createdBy
      ]);
    }

    for (const a of GUIDE_APPOINTMENTS) {
      await client.query(`
        INSERT INTO appointments (
          id, org_id, patient_id, patient_name, scheduled_time, visit_type, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7);
      `, [
        a.id, a.orgId, a.patientId, a.patientName, a.scheduledTime, a.visitType, a.status
      ]);
    }

    console.log('🎉 Single Guide Patient created successfully in Neon database!');
  } catch (err) {
    console.error('❌ Failed setting up guide data:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

setupGuideData();
