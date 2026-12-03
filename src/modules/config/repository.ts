import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { getDrizzle, resolveTenantOrgId } from '@/data/db';
import {
  automationSettings,
  bookingRules,
  branches,
  customFields,
  memberships,
  organizations,
  providerBranches,
  providers,
  scheduleExceptions,
  specialties,
  specialtyTemplates,
  visitTypes,
  workingHours,
} from '@/data/drizzle-schema';
import {
  BookingRulesSchema,
  type BookingMode,
  type BookingRules,
  type BotAutonomyLevel,
  type BulkSetWorkingHoursInput,
  type ClinicOrgType,
  type CreateBranchInput,
  type CreateProviderInput,
  type CreateScheduleExceptionInput,
  type CreateVisitTypeInput,
  type CreateWorkingHoursInput,
  type ExceptionType,
  type FollowupPolicyMode,
  type TemplateVisitType,
  type UpdateAutomationSettingsInput,
  type UpdateOrganizationInput,
  type UpdateWorkingHoursInput,
} from './schemas';

export interface OrganizationSummary {
  id: string;
  name: string;
  type: ClinicOrgType;
  trialEndsAt: string;
  defaultLocale: 'ar' | 'en';
  timezone: string;
}

export interface SpecialtyOption {
  id: string;
  key: string;
  nameAr: string;
  nameEn: string;
  icon: string;
}

export interface BranchRecord {
  id: string;
  orgId: string;
  nameAr: string;
  nameEn: string;
  area: string | null;
  address: string | null;
  mapUrl: string | null;
  phone: string | null;
  isActive: boolean;
}

export interface ProviderRecord {
  id: string;
  orgId: string;
  displayNameAr: string;
  displayNameEn: string;
  specialtyId: string | null;
  languages: string[];
  phone: string | null;
  isActive: boolean;
  branchIds: string[];
}

export interface VisitTypeRecord {
  id: string;
  orgId: string;
  providerId: string | null;
  nameAr: string;
  nameEn: string;
  durationMin: number;
  priceEgp: number;
  color: string;
  requiresPriorVisit: boolean;
  bookableByBot: boolean;
}

export interface WorkingHoursRecord {
  id: string;
  orgId: string;
  providerId: string;
  branchId: string;
  weekday: number;
  startTime: string;
  endTime: string;
  bookingMode: BookingMode;
  capacity: number | null;
}

export interface ScheduleExceptionRecord {
  id: string;
  orgId: string;
  providerId: string | null;
  branchId: string | null;
  startsAt: string;
  endsAt: string;
  exceptionType: ExceptionType;
  reason: string | null;
}

export interface AutomationSettingsRecord {
  botAutonomyLevel: BotAutonomyLevel;
  remindersEnabled: boolean;
  reminderHoursBefore: number;
  notifyOnDelay: boolean;
  delayThresholdMin: number;
  followupPolicyMode: FollowupPolicyMode;
  followupPriceEgp: number;
  reminder24hEnabled: boolean;
  reminder2hEnabled: boolean;
  queueTwoAheadEnabled: boolean;
  queueNextEnabled: boolean;
  staffMobileBriefEnabled: boolean;
  staffEndOfShiftDigestEnabled: boolean;
  secretaryCanViewClinical: boolean;
  botWelcomeAr: string | null;
  botWelcomeEn: string | null;
}

export interface ClinicConfigurationSnapshot {
  organization: OrganizationSummary;
  availableOrganizations: OrganizationSummary[];
  specialties: SpecialtyOption[];
  branches: BranchRecord[];
  providers: ProviderRecord[];
  visitTypes: VisitTypeRecord[];
  workingHours: WorkingHoursRecord[];
  scheduleExceptions: ScheduleExceptionRecord[];
  bookingRules: BookingRules;
  automationSettings: AutomationSettingsRecord;
}

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function mapOrganizationRow(r: typeof organizations.$inferSelect): OrganizationSummary {
  return {
    id: r.id,
    name: r.name,
    type: (r.type as ClinicOrgType) || 'solo',
    trialEndsAt: r.trialEndsAt.toISOString(),
    defaultLocale: r.defaultLocale === 'en' ? 'en' : 'ar',
    timezone: r.timezone || 'Africa/Cairo',
  };
}

export async function listOrganizations(userId?: string): Promise<OrganizationSummary[]> {
  const db = getDrizzle();
  if (userId) {
    const memberRows = await db
      .select({ orgId: memberships.orgId })
      .from(memberships)
      .where(eq(memberships.userId, userId))
      .orderBy(desc(memberships.createdAt));

    const userOrgIds = memberRows.map((m) => m.orgId);
    if (userOrgIds.length > 0) {
      const orgRows = await db
        .select()
        .from(organizations)
        .where(inArray(organizations.id, userOrgIds));
      const byId = new Map(orgRows.map((r) => [r.id, mapOrganizationRow(r)]));
      return userOrgIds
        .map((id) => byId.get(id))
        .filter((o): o is OrganizationSummary => Boolean(o));
    }
  }

  const rows = await db.select().from(organizations).orderBy(asc(organizations.createdAt));
  return rows.map(mapOrganizationRow);
}

export async function getClinicConfigurationSnapshot(
  requestedOrgId?: string,
  userId?: string
): Promise<ClinicConfigurationSnapshot> {
  const db = getDrizzle();
  const allOrgs = await listOrganizations(userId);
  const orgId = requestedOrgId && allOrgs.some((o) => o.id === requestedOrgId)
    ? requestedOrgId
    : allOrgs[0]?.id || (await resolveTenantOrgId());

  const currentOrg =
    allOrgs.find((o) => o.id === orgId) || {
      id: orgId,
      name: 'Clinic Organization',
      type: 'solo' as ClinicOrgType,
      trialEndsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
      defaultLocale: 'ar' as const,
      timezone: 'Africa/Cairo',
    };

  const [
    specRows,
    branchRows,
    providerRows,
    pbRows,
    vtRows,
    whRows,
    exRows,
    ruleRows,
    autoRows,
  ] = await Promise.all([
    db.select().from(specialties).orderBy(asc(specialties.nameEn)),
    db.select().from(branches).where(eq(branches.orgId, orgId)).orderBy(asc(branches.createdAt)),
    db.select().from(providers).where(eq(providers.orgId, orgId)).orderBy(asc(providers.createdAt)),
    db.select().from(providerBranches).where(eq(providerBranches.orgId, orgId)),
    db.select().from(visitTypes).where(eq(visitTypes.orgId, orgId)).orderBy(asc(visitTypes.createdAt)),
    db
      .select()
      .from(workingHours)
      .where(eq(workingHours.orgId, orgId))
      .orderBy(asc(workingHours.weekday), asc(workingHours.startTime)),
    db
      .select()
      .from(scheduleExceptions)
      .where(eq(scheduleExceptions.orgId, orgId))
      .orderBy(asc(scheduleExceptions.startsAt)),
    db
      .select()
      .from(bookingRules)
      .where(and(eq(bookingRules.orgId, orgId), eq(bookingRules.scopeType, 'org'))),
    db.select().from(automationSettings).where(eq(automationSettings.orgId, orgId)),
  ]);

  const branchMap = new Map<string, string[]>();
  for (const pb of pbRows) {
    const list = branchMap.get(pb.providerId) || [];
    list.push(pb.branchId);
    branchMap.set(pb.providerId, list);
  }

  const parsedRules = BookingRulesSchema.parse(ruleRows[0]?.rules ?? {});
  const autoRow = autoRows[0];

  return {
    organization: currentOrg,
    availableOrganizations: allOrgs,
    specialties: specRows.map((s) => ({
      id: s.id,
      key: s.key,
      nameAr: s.nameAr,
      nameEn: s.nameEn,
      icon: s.icon,
    })),
    branches: branchRows.map((b) => ({
      id: b.id,
      orgId: b.orgId,
      nameAr: b.nameAr,
      nameEn: b.nameEn,
      area: b.area,
      address: b.address,
      mapUrl: b.mapUrl,
      phone: b.phone,
      isActive: b.isActive,
    })),
    providers: providerRows.map((p) => ({
      id: p.id,
      orgId: p.orgId,
      displayNameAr: p.displayNameAr,
      displayNameEn: p.displayNameEn,
      specialtyId: p.specialtyId,
      languages: p.languages || ['ar', 'en'],
      phone: p.phone,
      isActive: p.isActive,
      branchIds: branchMap.get(p.id) || [],
    })),
    visitTypes: vtRows.map((v) => ({
      id: v.id,
      orgId: v.orgId,
      providerId: v.providerId,
      nameAr: v.nameAr,
      nameEn: v.nameEn,
      durationMin: v.durationMin,
      priceEgp: v.priceEgp,
      color: v.color,
      requiresPriorVisit: v.requiresPriorVisit,
      bookableByBot: v.bookableByBot,
    })),
    workingHours: whRows.map((w) => ({
      id: w.id,
      orgId: w.orgId,
      providerId: w.providerId,
      branchId: w.branchId,
      weekday: w.weekday,
      startTime: w.startTime,
      endTime: w.endTime,
      bookingMode: (w.bookingMode as BookingMode) || 'slots',
      capacity: w.capacity,
    })),
    scheduleExceptions: exRows.map((e) => ({
      id: e.id,
      orgId: e.orgId,
      providerId: e.providerId,
      branchId: e.branchId,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      exceptionType: e.exceptionType as ExceptionType,
      reason: e.reason,
    })),
    bookingRules: parsedRules,
    automationSettings: autoRow
      ? {
          botAutonomyLevel: (autoRow.botAutonomyLevel as BotAutonomyLevel) || 2,
          remindersEnabled: autoRow.remindersEnabled,
          reminderHoursBefore: autoRow.reminderHoursBefore,
          notifyOnDelay: autoRow.notifyOnDelay,
          delayThresholdMin: autoRow.delayThresholdMin,
          followupPolicyMode: (autoRow.followupPolicyMode as FollowupPolicyMode) || 'custom_price',
          followupPriceEgp: autoRow.followupPriceEgp ?? 0,
          reminder24hEnabled: autoRow.reminder24hEnabled ?? true,
          reminder2hEnabled: autoRow.reminder2hEnabled ?? true,
          queueTwoAheadEnabled: autoRow.queueTwoAheadEnabled ?? true,
          queueNextEnabled: autoRow.queueNextEnabled ?? true,
          staffMobileBriefEnabled: autoRow.staffMobileBriefEnabled ?? false,
          staffEndOfShiftDigestEnabled: autoRow.staffEndOfShiftDigestEnabled ?? true,
          secretaryCanViewClinical: autoRow.secretaryCanViewClinical ?? false,
          botWelcomeAr: autoRow.botWelcomeAr ?? null,
          botWelcomeEn: autoRow.botWelcomeEn ?? null,
        }
      : {
          botAutonomyLevel: 2,
          remindersEnabled: true,
          reminderHoursBefore: 24,
          notifyOnDelay: true,
          delayThresholdMin: 20,
          followupPolicyMode: 'custom_price',
          followupPriceEgp: 0,
          reminder24hEnabled: true,
          reminder2hEnabled: true,
          queueTwoAheadEnabled: true,
          queueNextEnabled: true,
          staffMobileBriefEnabled: false,
          staffEndOfShiftDigestEnabled: true,
          secretaryCanViewClinical: false,
          botWelcomeAr: null,
          botWelcomeEn: null,
        },
  };
}

export async function updateOrganization(orgId: string, input: UpdateOrganizationInput) {
  const db = getDrizzle();
  await db
    .update(organizations)
    .set({
      name: input.name,
      type: input.type,
      defaultLocale: input.defaultLocale,
    })
    .where(eq(organizations.id, orgId));
  return getClinicConfigurationSnapshot(orgId);
}

export async function createBranch(orgId: string, input: CreateBranchInput) {
  const db = getDrizzle();
  const branchId = makeId('br');
  await db.insert(branches).values({
    id: branchId,
    orgId,
    nameAr: input.nameAr,
    nameEn: input.nameEn,
    area: input.area || null,
    address: input.address || null,
    mapUrl: input.mapUrl || null,
    phone: input.phone || null,
  });

  // Auto-link any clinicians in this organization who do not yet belong to any branch
  const [orgProviders, existingLinks] = await Promise.all([
    db
      .select({ id: providers.id })
      .from(providers)
      .where(and(eq(providers.orgId, orgId), eq(providers.isActive, true))),
    db
      .select({ providerId: providerBranches.providerId })
      .from(providerBranches)
      .where(eq(providerBranches.orgId, orgId)),
  ]);
  const assignedProviderIds = new Set(existingLinks.map((l) => l.providerId));
  const unassigned = orgProviders.filter((p) => !assignedProviderIds.has(p.id));
  if (unassigned.length > 0) {
    await db
      .insert(providerBranches)
      .values(unassigned.map((p) => ({ orgId, providerId: p.id, branchId })))
      .onConflictDoNothing();
  }

  return getClinicConfigurationSnapshot(orgId);
}

export async function deleteBranch(orgId: string, branchId: string) {
  const db = getDrizzle();
  await db.delete(branches).where(and(eq(branches.orgId, orgId), eq(branches.id, branchId)));
  return getClinicConfigurationSnapshot(orgId);
}

export async function createProvider(orgId: string, input: CreateProviderInput) {
  const db = getDrizzle();
  const providerId = makeId('prv');
  await db.insert(providers).values({
    id: providerId,
    orgId,
    displayNameAr: input.displayNameAr,
    displayNameEn: input.displayNameEn,
    specialtyId: input.specialtyId || null,
    languages: input.languages,
    phone: input.phone || null,
  });
  if (input.branchIds.length > 0) {
    await db
      .insert(providerBranches)
      .values(input.branchIds.map((branchId) => ({ orgId, providerId, branchId })))
      .onConflictDoNothing();
  }
  return getClinicConfigurationSnapshot(orgId);
}

export async function deleteProvider(orgId: string, providerId: string) {
  const db = getDrizzle();
  await db.delete(providers).where(and(eq(providers.orgId, orgId), eq(providers.id, providerId)));
  return getClinicConfigurationSnapshot(orgId);
}

export async function createVisitType(orgId: string, input: CreateVisitTypeInput) {
  const db = getDrizzle();
  await db.insert(visitTypes).values({
    id: makeId('vt'),
    orgId,
    providerId: input.providerId || null,
    nameAr: input.nameAr,
    nameEn: input.nameEn,
    durationMin: input.durationMin,
    priceEgp: input.priceEgp,
    color: input.color,
    requiresPriorVisit: input.requiresPriorVisit,
    bookableByBot: input.bookableByBot,
  });
  return getClinicConfigurationSnapshot(orgId);
}

export async function deleteVisitType(orgId: string, visitTypeId: string) {
  const db = getDrizzle();
  await db.delete(visitTypes).where(and(eq(visitTypes.orgId, orgId), eq(visitTypes.id, visitTypeId)));
  return getClinicConfigurationSnapshot(orgId);
}

export async function createWorkingHours(orgId: string, input: CreateWorkingHoursInput) {
  const db = getDrizzle();
  await db.insert(workingHours).values({
    id: makeId('wh'),
    orgId,
    providerId: input.providerId,
    branchId: input.branchId,
    weekday: input.weekday,
    startTime: input.startTime,
    endTime: input.endTime,
    bookingMode: input.bookingMode,
    capacity: input.capacity ?? null,
  });
  return getClinicConfigurationSnapshot(orgId);
}

export async function deleteWorkingHours(orgId: string, workingHoursId: string) {
  const db = getDrizzle();
  await db
    .delete(workingHours)
    .where(and(eq(workingHours.orgId, orgId), eq(workingHours.id, workingHoursId)));
  return getClinicConfigurationSnapshot(orgId);
}

export async function updateWorkingHours(
  orgId: string,
  workingHoursId: string,
  input: UpdateWorkingHoursInput
) {
  const db = getDrizzle();
  await db
    .update(workingHours)
    .set({
      weekday: input.weekday,
      startTime: input.startTime,
      endTime: input.endTime,
      bookingMode: input.bookingMode,
      capacity: input.capacity ?? null,
    })
    .where(and(eq(workingHours.orgId, orgId), eq(workingHours.id, workingHoursId)));
  return getClinicConfigurationSnapshot(orgId);
}

export async function bulkReplaceWorkingHours(orgId: string, input: BulkSetWorkingHoursInput) {
  const db = getDrizzle();
  const uniqueDays = Array.from(new Set(input.weekdays));
  await db
    .delete(workingHours)
    .where(
      and(
        eq(workingHours.orgId, orgId),
        eq(workingHours.providerId, input.providerId),
        eq(workingHours.branchId, input.branchId),
        inArray(workingHours.weekday, uniqueDays)
      )
    );

  if (uniqueDays.length > 0) {
    await db.insert(workingHours).values(
      uniqueDays.map((weekday) => ({
        id: makeId('wh'),
        orgId,
        providerId: input.providerId,
        branchId: input.branchId,
        weekday,
        startTime: input.startTime,
        endTime: input.endTime,
        bookingMode: input.bookingMode,
        capacity: input.capacity ?? null,
      }))
    );
  }
  return getClinicConfigurationSnapshot(orgId);
}

export async function createScheduleException(orgId: string, input: CreateScheduleExceptionInput) {
  const db = getDrizzle();
  await db.insert(scheduleExceptions).values({
    id: makeId('exc'),
    orgId,
    providerId: input.providerId || null,
    branchId: input.branchId || null,
    startsAt: new Date(input.startsAt),
    endsAt: new Date(input.endsAt),
    exceptionType: input.exceptionType,
    reason: input.reason || null,
  });
  return getClinicConfigurationSnapshot(orgId);
}

export async function deleteScheduleException(orgId: string, exceptionId: string) {
  const db = getDrizzle();
  await db
    .delete(scheduleExceptions)
    .where(and(eq(scheduleExceptions.orgId, orgId), eq(scheduleExceptions.id, exceptionId)));
  return getClinicConfigurationSnapshot(orgId);
}

export async function upsertOrgBookingRules(orgId: string, rules: BookingRules) {
  const db = getDrizzle();
  const existing = await db
    .select()
    .from(bookingRules)
    .where(and(eq(bookingRules.orgId, orgId), eq(bookingRules.scopeType, 'org')));

  if (existing[0]) {
    await db
      .update(bookingRules)
      .set({ rules, updatedAt: new Date() })
      .where(eq(bookingRules.id, existing[0].id));
  } else {
    await db.insert(bookingRules).values({
      id: makeId('brul'),
      orgId,
      scopeType: 'org',
      scopeId: orgId,
      rules,
    });
  }
  return getClinicConfigurationSnapshot(orgId);
}

export async function upsertAutomationSettings(
  orgId: string,
  input: UpdateAutomationSettingsInput
) {
  const db = getDrizzle();
  const existing = await db
    .select()
    .from(automationSettings)
    .where(eq(automationSettings.orgId, orgId));

  if (existing[0]) {
    await db
      .update(automationSettings)
      .set({
        botAutonomyLevel: input.botAutonomyLevel,
        remindersEnabled: input.remindersEnabled,
        reminderHoursBefore: input.reminderHoursBefore,
        notifyOnDelay: input.notifyOnDelay,
        delayThresholdMin: input.delayThresholdMin,
        followupPolicyMode: input.followupPolicyMode ?? 'custom_price',
        followupPriceEgp: input.followupPriceEgp ?? 0,
        reminder24hEnabled: input.reminder24hEnabled ?? true,
        reminder2hEnabled: input.reminder2hEnabled ?? true,
        queueTwoAheadEnabled: input.queueTwoAheadEnabled ?? true,
        queueNextEnabled: input.queueNextEnabled ?? true,
        staffMobileBriefEnabled: input.staffMobileBriefEnabled ?? false,
        staffEndOfShiftDigestEnabled: input.staffEndOfShiftDigestEnabled ?? true,
        secretaryCanViewClinical: input.secretaryCanViewClinical ?? false,
        botWelcomeAr: input.botWelcomeAr ?? null,
        botWelcomeEn: input.botWelcomeEn ?? null,
        updatedAt: new Date(),
      })
      .where(eq(automationSettings.id, existing[0].id));
  } else {
    await db.insert(automationSettings).values({
      id: makeId('auto'),
      orgId,
      botAutonomyLevel: input.botAutonomyLevel,
      remindersEnabled: input.remindersEnabled,
      reminderHoursBefore: input.reminderHoursBefore,
      notifyOnDelay: input.notifyOnDelay,
      delayThresholdMin: input.delayThresholdMin,
      followupPolicyMode: input.followupPolicyMode ?? 'custom_price',
      followupPriceEgp: input.followupPriceEgp ?? 0,
      reminder24hEnabled: input.reminder24hEnabled ?? true,
      reminder2hEnabled: input.reminder2hEnabled ?? true,
      queueTwoAheadEnabled: input.queueTwoAheadEnabled ?? true,
      queueNextEnabled: input.queueNextEnabled ?? true,
      staffMobileBriefEnabled: input.staffMobileBriefEnabled ?? false,
      staffEndOfShiftDigestEnabled: input.staffEndOfShiftDigestEnabled ?? true,
      secretaryCanViewClinical: input.secretaryCanViewClinical ?? false,
      botWelcomeAr: input.botWelcomeAr ?? null,
      botWelcomeEn: input.botWelcomeEn ?? null,
    });
  }
  return getClinicConfigurationSnapshot(orgId);
}

export async function applySpecialtyTemplate(orgId: string, specialtyKey: string) {
  const db = getDrizzle();
  const specRows = await db.select().from(specialties).where(eq(specialties.key, specialtyKey));
  const spec = specRows[0];
  if (!spec) {
    throw new Error(`Specialty not found: ${specialtyKey}`);
  }

  const tplRows = await db
    .select()
    .from(specialtyTemplates)
    .where(eq(specialtyTemplates.specialtyId, spec.id));
  const tpl = tplRows[0];
  if (!tpl) {
    throw new Error(`Specialty template not found for: ${specialtyKey}`);
  }

  const defaultVisitTypes = (tpl.defaultVisitTypes as TemplateVisitType[]) || [];
  const existingVts = await db.select().from(visitTypes).where(eq(visitTypes.orgId, orgId));
  const existingNames = new Set(existingVts.map((v) => v.nameEn.toLowerCase()));

  for (const vt of defaultVisitTypes) {
    if (!existingNames.has(vt.nameEn.toLowerCase())) {
      await db.insert(visitTypes).values({
        id: makeId('vt'),
        orgId,
        providerId: null,
        nameAr: vt.nameAr,
        nameEn: vt.nameEn,
        durationMin: vt.durationMin,
        priceEgp: vt.priceEgp,
        color: vt.color || 'oklch(0.662 0.203 77.336)',
        requiresPriorVisit: vt.requiresPriorVisit,
        bookableByBot: vt.bookableByBot,
      });
    }
  }

  const parsedRules = BookingRulesSchema.parse(tpl.defaultBookingRules ?? {});
  await upsertOrgBookingRules(orgId, parsedRules);

  const defaultFields = (tpl.defaultCustomFields as Array<{
    entity: string;
    fieldKey: string;
    labelAr: string;
    labelEn: string;
    schema: Record<string, unknown>;
  }>) || [];
  for (const f of defaultFields) {
    await db
      .insert(customFields)
      .values({
        id: makeId('cf'),
        orgId,
        entity: f.entity,
        fieldKey: f.fieldKey,
        labelAr: f.labelAr,
        labelEn: f.labelEn,
        schema: f.schema,
        scopeType: 'org',
        scopeId: orgId,
      })
      .onConflictDoNothing();
  }

  return getClinicConfigurationSnapshot(orgId);
}
