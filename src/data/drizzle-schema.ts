import {
  pgTable,
  text,
  timestamp,
  boolean,
  jsonb,
  integer,
  primaryKey,
} from 'drizzle-orm/pg-core';

export const organizations = pgTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  type: text('type').default('solo').notNull(),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }).defaultNow().notNull(),
  defaultLocale: text('default_locale').default('ar').notNull(),
  timezone: text('timezone').default('Africa/Cairo').notNull(),
  onboardingCompletedAt: timestamp('onboarding_completed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const memberships = pgTable('memberships', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  branchScopeIds: text('branch_scope_ids').array(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const specialties = pgTable('specialties', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  icon: text('icon').default('stethoscope').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const specialtyTemplates = pgTable('specialty_templates', {
  id: text('id').primaryKey(),
  specialtyId: text('specialty_id')
    .notNull()
    .unique()
    .references(() => specialties.id, { onDelete: 'cascade' }),
  defaultVisitTypes: jsonb('default_visit_types').default([]).notNull(),
  defaultBookingRules: jsonb('default_booking_rules').default({}).notNull(),
  defaultRules: jsonb('default_rules').default([]).notNull(),
  defaultCustomFields: jsonb('default_custom_fields').default([]).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const branches = pgTable('branches', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  area: text('area'),
  address: text('address'),
  mapUrl: text('map_url'),
  phone: text('phone'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const providers = pgTable('providers', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  userId: text('user_id'),
  displayNameAr: text('display_name_ar').notNull(),
  displayNameEn: text('display_name_en').notNull(),
  specialtyId: text('specialty_id').references(() => specialties.id, { onDelete: 'set null' }),
  languages: text('languages').array().notNull(),
  phone: text('phone'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const providerBranches = pgTable(
  'provider_branches',
  {
    orgId: text('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    providerId: text('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'cascade' }),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.providerId, table.branchId] })]
);

export const visitTypes = pgTable('visit_types', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  providerId: text('provider_id').references(() => providers.id, { onDelete: 'cascade' }),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  durationMin: integer('duration_min').default(15).notNull(),
  priceEgp: integer('price_egp').default(0).notNull(),
  color: text('color').default('oklch(0.662 0.203 77.336)').notNull(),
  requiresPriorVisit: boolean('requires_prior_visit').default(false).notNull(),
  bookableByBot: boolean('bookable_by_bot').default(true).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workingHours = pgTable('working_hours', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  providerId: text('provider_id')
    .notNull()
    .references(() => providers.id, { onDelete: 'cascade' }),
  branchId: text('branch_id')
    .notNull()
    .references(() => branches.id, { onDelete: 'cascade' }),
  weekday: integer('weekday').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  bookingMode: text('booking_mode').default('slots').notNull(),
  capacity: integer('capacity'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const scheduleExceptions = pgTable('schedule_exceptions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  providerId: text('provider_id').references(() => providers.id, { onDelete: 'cascade' }),
  branchId: text('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  exceptionType: text('exception_type').notNull(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bookingRules = pgTable('booking_rules', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  scopeType: text('scope_type').notNull(),
  scopeId: text('scope_id').notNull(),
  rules: jsonb('rules').default({}).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const automationSettings = pgTable('automation_settings', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .unique()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  botAutonomyLevel: integer('bot_autonomy_level').default(2).notNull(),
  remindersEnabled: boolean('reminders_enabled').default(true).notNull(),
  reminderHoursBefore: integer('reminder_hours_before').default(24).notNull(),
  notifyOnDelay: boolean('notify_on_delay').default(true).notNull(),
  delayThresholdMin: integer('delay_threshold_min').default(20).notNull(),
  followupPolicyMode: text('followup_policy_mode').default('custom_price').notNull(),
  followupPriceEgp: integer('followup_price_egp').default(0).notNull(),
  reminder24hEnabled: boolean('reminder_24h_enabled').default(true).notNull(),
  reminder2hEnabled: boolean('reminder_2h_enabled').default(true).notNull(),
  queueTwoAheadEnabled: boolean('queue_two_ahead_enabled').default(true).notNull(),
  queueNextEnabled: boolean('queue_next_enabled').default(true).notNull(),
  staffMobileBriefEnabled: boolean('staff_mobile_brief_enabled').default(false).notNull(),
  staffEndOfShiftDigestEnabled: boolean('staff_end_of_shift_digest_enabled').default(true).notNull(),
  secretaryCanViewClinical: boolean('secretary_can_view_clinical').default(false).notNull(),
  botWelcomeAr: text('bot_welcome_ar'),
  botWelcomeEn: text('bot_welcome_en'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const staffInvitations = pgTable('staff_invitations', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  inviteeName: text('invitee_name').notNull(),
  email: text('email'),
  phone: text('phone'),
  role: text('role').notNull(),
  branchScopeIds: text('branch_scope_ids').array(),
  tokenHash: text('token_hash').notNull().unique(),
  status: text('status').default('pending').notNull(),
  invitedBy: text('invited_by').notNull(),
  acceptedBy: text('accepted_by'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const customFields = pgTable('custom_fields', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  entity: text('entity').notNull(),
  fieldKey: text('field_key').notNull(),
  labelAr: text('label_ar').notNull(),
  labelEn: text('label_en').notNull(),
  schema: jsonb('schema').default({}).notNull(),
  scopeType: text('scope_type').default('org').notNull(),
  scopeId: text('scope_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ocrSessions = pgTable('ocr_sessions', {
  sessionId: text('session_id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  ready: boolean('ready').default(false).notNull(),
  storageKey: text('storage_key'),
  imageDataUri: text('image_data_uri'),
  fileName: text('file_name'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const complianceConsents = pgTable('compliance_consents', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  patientId: text('patient_id').notNull(),
  purpose: text('purpose').notNull(),
  status: text('status').notNull(),
  legalBasis: text('legal_basis').notNull(),
  grantedAt: timestamp('granted_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  notes: text('notes'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const complianceAuditLogs = pgTable('compliance_audit_logs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  timestamp: timestamp('timestamp', { withTimezone: true }).defaultNow().notNull(),
  actorId: text('actor_id').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: text('resource_id').notNull(),
  patientId: text('patient_id'),
  details: text('details').notNull(),
  metadata: jsonb('metadata'),
  prevHash: text('prev_hash').notNull(),
  hash: text('hash').notNull(),
});

export const onboardingSessions = pgTable('onboarding_sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  orgId: text('org_id').references(() => organizations.id, { onDelete: 'set null' }),
  mode: text('mode').default('guided').notNull(),
  step: text('step').default('specialty').notNull(),
  draftProfile: jsonb('draft_profile').default({}).notNull(),
  transcript: jsonb('transcript').default([]).notNull(),
  isSandbox: boolean('is_sandbox').default(false).notNull(),
  status: text('status').default('draft').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const channelAccounts = pgTable('channel_accounts', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),
  displayName: text('display_name').notNull(),
  externalId: text('external_id').notNull(),
  credentialsRef: text('credentials_ref').notNull(),
  webhookSecret: text('webhook_secret').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const botConversations = pgTable('bot_conversations', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),
  externalChatId: text('external_chat_id').notNull(),
  contactId: text('contact_id'),
  contactName: text('contact_name'),
  contactPhone: text('contact_phone'),
  state: text('state').default('bot').notNull(),
  handoffReason: text('handoff_reason'),
  context: jsonb('context').default({}).notNull(),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const botMessages = pgTable('bot_messages', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  conversationId: text('conversation_id')
    .notNull()
    .references(() => botConversations.id, { onDelete: 'cascade' }),
  direction: text('direction').notNull(),
  senderType: text('sender_type').notNull(),
  text: text('text').notNull(),
  buttons: jsonb('buttons').default([]).notNull(),
  externalMessageId: text('external_message_id'),
  metadata: jsonb('metadata').default({}).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const rules = pgTable('rules', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  event: text('event').notNull(),
  labelAr: text('label_ar').notNull(),
  labelEn: text('label_en').notNull(),
  condition: jsonb('condition').default({}).notNull(),
  action: jsonb('action').default({}).notNull(),
  enabled: boolean('enabled').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const pendingActions = pgTable('pending_actions', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  actionType: text('action_type').notNull(),
  status: text('status').default('pending').notNull(),
  summaryAr: text('summary_ar').notNull(),
  summaryEn: text('summary_en').notNull(),
  payload: jsonb('payload').default({}).notNull(),
  requestedBy: text('requested_by').notNull(),
  decidedBy: text('decided_by'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notificationLogs = pgTable('notification_logs', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  appointmentId: text('appointment_id'),
  contactId: text('contact_id'),
  channel: text('channel').notNull(),
  recipient: text('recipient').notNull(),
  messageText: text('message_text').notNull(),
  reason: text('reason').notNull(),
  deliveryStatus: text('delivery_status').default('queued').notNull(),
  externalMessageId: text('external_message_id'),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const channelOutbox = pgTable('channel_outbox', {
  id: text('id').primaryKey(),
  orgId: text('org_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' }),
  notificationLogId: text('notification_log_id').references(() => notificationLogs.id, {
    onDelete: 'set null',
  }),
  channel: text('channel').notNull(),
  recipient: text('recipient').notNull(),
  payload: jsonb('payload').default({}).notNull(),
  reason: text('reason').notNull(),
  status: text('status').default('pending').notNull(),
  attempts: integer('attempts').default(0).notNull(),
  maxAttempts: integer('max_attempts').default(5).notNull(),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
  lastError: text('last_error'),
  externalMessageId: text('external_message_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
