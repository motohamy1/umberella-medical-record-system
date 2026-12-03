import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { getDrizzle, requireDb } from '@/data/db';
import {
  automationSettings,
  bookingRules,
  branches,
  memberships,
  onboardingSessions,
  organizations,
  providerBranches,
  providers,
  specialties,
  specialtyTemplates,
  visitTypes,
  workingHours,
} from '@/data/drizzle-schema';
import type { TemplateVisitType } from '@/modules/config/schemas';
import { extractOnboardingWithGemini } from './extractor';
import {
  ClinicOperatingProfileSchema,
  computeTrialStatus,
  createEmptyDraftProfile,
  type ClinicOperatingProfile,
  type OnboardingMode,
  type OnboardingStep,
  type OnboardingTranscriptTurn,
  type TrialStatus,
} from './schemas';

export interface OnboardingSessionRecord {
  id: string;
  userId: string;
  orgId: string | null;
  mode: OnboardingMode;
  step: OnboardingStep;
  draftProfile: ClinicOperatingProfile;
  transcript: OnboardingTranscriptTurn[];
  isSandbox: boolean;
  status: 'draft' | 'sandbox' | 'published';
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function mapSession(row: typeof onboardingSessions.$inferSelect): OnboardingSessionRecord {
  return {
    id: row.id,
    userId: row.userId,
    orgId: row.orgId,
    mode: row.mode === 'conversational' ? 'conversational' : 'guided',
    step: (row.step as OnboardingStep) || 'specialty',
    draftProfile: ClinicOperatingProfileSchema.parse(row.draftProfile ?? {}),
    transcript: Array.isArray(row.transcript)
      ? (row.transcript as OnboardingTranscriptTurn[])
      : [],
    isSandbox: row.isSandbox,
    status: (row.status as 'draft' | 'sandbox' | 'published') || 'draft',
  };
}

export async function getOrCreateOnboardingSession(
  userId: string,
  createNew = false
): Promise<OnboardingSessionRecord> {
  const db = getDrizzle();
  if (!createNew) {
    const existing = await db
      .select()
      .from(onboardingSessions)
      .where(eq(onboardingSessions.userId, userId))
      .orderBy(desc(onboardingSessions.updatedAt))
      .limit(1);

    if (existing[0] && existing[0].status !== 'published') {
      return mapSession(existing[0]);
    }
  }

  const id = makeId('onb');
  const draft = createEmptyDraftProfile();
  const [created] = await db
    .insert(onboardingSessions)
    .values({
      id,
      userId,
      mode: 'guided',
      step: 'specialty',
      draftProfile: draft,
      transcript: [],
      isSandbox: false,
      status: 'draft',
    })
    .returning();

  return mapSession(created);
}

export async function saveOnboardingDraft(params: {
  sessionId: string;
  userId: string;
  draftProfile: ClinicOperatingProfile;
  mode?: OnboardingMode;
  step?: OnboardingStep;
}): Promise<OnboardingSessionRecord> {
  const db = getDrizzle();
  const validated = ClinicOperatingProfileSchema.parse(params.draftProfile);

  const [updated] = await db
    .update(onboardingSessions)
    .set({
      draftProfile: validated,
      ...(params.mode ? { mode: params.mode } : {}),
      ...(params.step ? { step: params.step } : {}),
      updatedAt: new Date(),
    })
    .where(eq(onboardingSessions.id, params.sessionId))
    .returning();

  if (!updated) throw new Error('Onboarding session not found');
  return mapSession(updated);
}

export async function applySpecialtyTemplateToDraft(params: {
  sessionId: string;
  userId: string;
  specialtyKey: string;
}): Promise<OnboardingSessionRecord> {
  const db = getDrizzle();
  const session = await getOrCreateOnboardingSession(params.userId);
  const specRows = await db
    .select()
    .from(specialties)
    .where(eq(specialties.key, params.specialtyKey))
    .limit(1);
  const spec = specRows[0];
  if (!spec) throw new Error(`Unknown specialty: ${params.specialtyKey}`);

  const tplRows = await db
    .select()
    .from(specialtyTemplates)
    .where(eq(specialtyTemplates.specialtyId, spec.id))
    .limit(1);
  const tpl = tplRows[0];

  const defaultVts = (tpl?.defaultVisitTypes as TemplateVisitType[] | undefined) ?? [];
  const nextProfile: ClinicOperatingProfile = {
    ...session.draftProfile,
    specialtyKey: spec.key,
    visitTypes: defaultVts.map((vt, idx) => ({
      tempId: `vt-${idx + 1}`,
      nameAr: vt.nameAr,
      nameEn: vt.nameEn,
      durationMin: vt.durationMin,
      priceEgp: vt.priceEgp,
      color: vt.color || 'oklch(0.662 0.203 77.336)',
      requiresPriorVisit: vt.requiresPriorVisit,
      bookableByBot: vt.bookableByBot,
    })),
    bookingRules: {
      ...session.draftProfile.bookingRules,
      ...((tpl?.defaultBookingRules as Record<string, unknown>) || {}),
    },
  };

  return saveOnboardingDraft({
    sessionId: session.id,
    userId: params.userId,
    draftProfile: nextProfile,
  });
}

export async function processOnboardingChatTurn(params: {
  sessionId: string;
  userId: string;
  message: string;
  locale: 'ar' | 'en';
}): Promise<{ session: OnboardingSessionRecord; usedModel: string }> {
  const db = getDrizzle();
  const rows = await db
    .select()
    .from(onboardingSessions)
    .where(eq(onboardingSessions.id, params.sessionId))
    .limit(1);
  const current = rows[0] ? mapSession(rows[0]) : await getOrCreateOnboardingSession(params.userId);

  const extraction = await extractOnboardingWithGemini(
    current.draftProfile,
    params.message,
    params.locale
  );

  const nowIso = new Date().toISOString();
  const nextTranscript: OnboardingTranscriptTurn[] = [
    ...current.transcript,
    { id: makeId('msg'), role: 'user', text: params.message.trim(), at: nowIso },
    { id: makeId('msg'), role: 'assistant', text: extraction.reply, at: new Date().toISOString() },
  ];

  const [updated] = await db
    .update(onboardingSessions)
    .set({
      mode: 'conversational',
      draftProfile: extraction.updatedProfile,
      transcript: nextTranscript,
      updatedAt: new Date(),
    })
    .where(eq(onboardingSessions.id, current.id))
    .returning();

  return { session: mapSession(updated), usedModel: extraction.usedModel };
}

export async function publishOnboardingProfile(params: {
  sessionId: string;
  userId: string;
  isSandbox: boolean;
}): Promise<{ orgId: string; session: OnboardingSessionRecord }> {
  const db = getDrizzle();
  const rows = await db
    .select()
    .from(onboardingSessions)
    .where(eq(onboardingSessions.id, params.sessionId))
    .limit(1);
  if (!rows[0]) throw new Error('Onboarding session not found');

  const session = mapSession(rows[0]);
  const profile = ClinicOperatingProfileSchema.parse(session.draftProfile);

  if (!profile.orgName.trim()) throw new Error('Clinic name is required before going live');
  if (profile.branches.length === 0) throw new Error('Add at least one branch before going live');
  if (profile.providers.length === 0) throw new Error('Add at least one provider before going live');

  const orgId = session.orgId || makeId('org');
  const trialEndsAt = new Date(Date.now() + 7 * 86_400_000);

  await db
    .insert(organizations)
    .values({
      id: orgId,
      name: params.isSandbox ? `${profile.orgName.trim()} (Sandbox)` : profile.orgName.trim(),
      type: profile.orgType,
      trialEndsAt,
      defaultLocale: profile.defaultLocale,
      timezone: 'Africa/Cairo',
      onboardingCompletedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: organizations.id,
      set: {
        name: params.isSandbox ? `${profile.orgName.trim()} (Sandbox)` : profile.orgName.trim(),
        type: profile.orgType,
        defaultLocale: profile.defaultLocale,
        onboardingCompletedAt: new Date(),
      },
    });

  await db
    .insert(memberships)
    .values({
      id: makeId('mem'),
      userId: params.userId,
      orgId,
      role: 'owner',
    })
    .onConflictDoNothing();

  // Resolve specialty ID from key if present
  let specialtyId: string | null = null;
  if (profile.specialtyKey) {
    const spRows = await db
      .select()
      .from(specialties)
      .where(eq(specialties.key, profile.specialtyKey))
      .limit(1);
    specialtyId = spRows[0]?.id ?? null;
  }

  // Create branches
  const branchIdMap = new Map<string, string>();
  for (const b of profile.branches) {
    const realId = makeId('br');
    branchIdMap.set(b.tempId, realId);
    await db.insert(branches).values({
      id: realId,
      orgId,
      nameAr: b.nameAr,
      nameEn: b.nameEn,
      area: b.area || null,
      address: b.address || null,
      phone: b.phone || null,
    });
  }

  // Create providers + link to branches
  const providerIdMap = new Map<string, string>();
  for (const p of profile.providers) {
    const realId = makeId('prv');
    providerIdMap.set(p.tempId, realId);
    await db.insert(providers).values({
      id: realId,
      orgId,
      displayNameAr: p.displayNameAr,
      displayNameEn: p.displayNameEn,
      specialtyId,
      languages: ['ar', 'en'],
    });
    const assigned = p.branchTempIds.length > 0 ? p.branchTempIds : profile.branches.map((b) => b.tempId);
    for (const bTemp of assigned) {
      const realBranchId = branchIdMap.get(bTemp);
      if (realBranchId) {
        await db
          .insert(providerBranches)
          .values({ orgId, providerId: realId, branchId: realBranchId })
          .onConflictDoNothing();
      }
    }
  }

  // Create visit types
  for (const vt of profile.visitTypes) {
    await db.insert(visitTypes).values({
      id: makeId('vt'),
      orgId,
      providerId: null,
      nameAr: vt.nameAr,
      nameEn: vt.nameEn,
      durationMin: vt.durationMin,
      priceEgp: vt.priceEgp,
      color: vt.color,
      requiresPriorVisit: vt.requiresPriorVisit,
      bookableByBot: vt.bookableByBot,
    });
  }

  // Create working hours
  for (const wh of profile.workingHours) {
    const realPrv = providerIdMap.get(wh.providerTempId) || Array.from(providerIdMap.values())[0];
    const realBr = branchIdMap.get(wh.branchTempId) || Array.from(branchIdMap.values())[0];
    if (realPrv && realBr) {
      await db.insert(workingHours).values({
        id: makeId('wh'),
        orgId,
        providerId: realPrv,
        branchId: realBr,
        weekday: wh.weekday,
        startTime: wh.startTime,
        endTime: wh.endTime,
        bookingMode: wh.bookingMode,
        capacity: wh.capacity ?? null,
      });
    }
  }

  // Booking rules & automation settings
  await db
    .insert(bookingRules)
    .values({
      id: makeId('brul'),
      orgId,
      scopeType: 'org',
      scopeId: orgId,
      rules: profile.bookingRules,
    })
    .onConflictDoNothing();

  await db
    .insert(automationSettings)
    .values({
      id: makeId('auto'),
      orgId,
      botAutonomyLevel: profile.automationSettings.botAutonomyLevel,
      remindersEnabled: profile.automationSettings.remindersEnabled,
      reminderHoursBefore: profile.automationSettings.reminderHoursBefore,
      notifyOnDelay: profile.automationSettings.notifyOnDelay,
      delayThresholdMin: profile.automationSettings.delayThresholdMin,
      followupPolicyMode: profile.automationSettings.followupPolicyMode ?? 'custom_price',
      followupPriceEgp: profile.automationSettings.followupPriceEgp ?? 0,
    })
    .onConflictDoNothing();

  const [updated] = await db
    .update(onboardingSessions)
    .set({
      orgId,
      isSandbox: params.isSandbox,
      status: params.isSandbox ? 'sandbox' : 'published',
      updatedAt: new Date(),
    })
    .where(eq(onboardingSessions.id, session.id))
    .returning();

  return { orgId, session: mapSession(updated) };
}

export async function resetSandboxOrgData(orgId: string): Promise<void> {
  if (orgId.startsWith('org-demo-')) {
    throw new Error('Cannot reset shared demo organizations.');
  }
  const sql = requireDb() as unknown as {
    query: (q: string, p: unknown[]) => Promise<unknown>;
  };
  await sql.query(`DELETE FROM appointments WHERE org_id = $1`, [orgId]);
  await sql.query(`DELETE FROM contacts WHERE org_id = $1`, [orgId]);
}

export async function getUserPrimaryOrgId(userId: string): Promise<string | null> {
  const db = getDrizzle();
  const rows = await db
    .select({ orgId: memberships.orgId })
    .from(memberships)
    .where(eq(memberships.userId, userId))
    .orderBy(desc(memberships.createdAt))
    .limit(1);

  return rows[0]?.orgId ?? null;
}

export async function getOrgTrialStatus(orgId: string): Promise<TrialStatus> {
  if (orgId.startsWith('org-demo-')) {
    return {
      isExpired: false,
      isReadOnly: false,
      daysRemaining: 7,
      trialEndsAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    };
  }
  const db = getDrizzle();
  const rows = await db
    .select({ trialEndsAt: organizations.trialEndsAt })
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);

  if (!rows[0]) {
    return computeTrialStatus(new Date(Date.now() + 7 * 86_400_000));
  }
  return computeTrialStatus(rows[0].trialEndsAt);
}
