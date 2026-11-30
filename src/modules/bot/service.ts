import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { getClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  bookAppointment,
  findAvailability,
  transitionAppointment,
  type SerializedOption,
} from '@/modules/scheduling/repository';
import { normalizeEgyptPhone } from '@/modules/scheduling/phone';
import { addDaysToDateKey, formatCairoTime, getCairoDateKey, weekdayOfDateKey } from '@/lib/timezone';
import type {
  NormalizedInboundMessage,
  OutboundMessage,
  QuickReplyButton,
} from '@/modules/channels/types';
import { extractBotIntent } from './intent';
import {
  createBookingApprovalAction,
  reportDoctorDelay,
  requestCancelDay,
} from '@/modules/automation/disruptions';

type Row = Record<string, unknown>;
interface SqlRunner {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
}
function runner(): SqlRunner {
  return requireDb() as unknown as SqlRunner;
}
function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

interface BotConversationContext {
  pendingOptions?: SerializedOption[];
  selectedOption?: SerializedOption | null;
  providerId?: string;
  branchId?: string;
  visitTypeId?: string | null;
  awaitingPhone?: boolean;
  awaitingName?: boolean;
}

export interface BotHandleResult {
  conversationId: string;
  handedOff: boolean;
  reply: OutboundMessage | null;
  statusUrl?: string | null;
}

function nextDateForWeekday(targetWeekday: number | null): string {
  const today = getCairoDateKey();
  if (targetWeekday === null) return today;
  for (let i = 0; i < 7; i++) {
    const candidate = addDaysToDateKey(today, i);
    if (weekdayOfDateKey(candidate) === targetWeekday) return candidate;
  }
  return today;
}

async function ensureConversation(orgId: string, msg: NormalizedInboundMessage) {
  const db = runner();
  const normalizedPhone = msg.senderPhone ? normalizeEgyptPhone(msg.senderPhone) : null;
  const rows = await db.query(
    `INSERT INTO bot_conversations (id, org_id, channel, external_chat_id, contact_name, contact_phone, last_message_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (org_id, channel, external_chat_id)
     DO UPDATE SET
       contact_name = COALESCE(bot_conversations.contact_name, EXCLUDED.contact_name),
       contact_phone = COALESCE(bot_conversations.contact_phone, EXCLUDED.contact_phone),
       last_message_at = NOW()
     RETURNING *`,
    [makeId('conv'), orgId, msg.channel, msg.externalChatId, msg.senderName, normalizedPhone]
  );
  return rows[0];
}

async function saveMessage(params: {
  orgId: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  senderType: 'contact' | 'bot' | 'staff' | 'doctor';
  text: string;
  buttons?: QuickReplyButton[];
  externalMessageId?: string | null;
}) {
  await runner().query(
    `INSERT INTO bot_messages (id, org_id, conversation_id, direction, sender_type, text, buttons, external_message_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
    [
      makeId('bmsg'),
      params.orgId,
      params.conversationId,
      params.direction,
      params.senderType,
      params.text,
      JSON.stringify(params.buttons || []),
      params.externalMessageId || null,
    ]
  );
}

async function updateConversation(
  conversationId: string,
  patch: {
    state?: 'bot' | 'handed_off' | 'closed';
    handoffReason?: string | null;
    contactPhone?: string | null;
    contactName?: string | null;
    context?: BotConversationContext;
  }
) {
  const db = runner();
  await db.query(
    `UPDATE bot_conversations
     SET state = COALESCE($2, state),
         handoff_reason = COALESCE($3, handoff_reason),
         contact_phone = COALESCE($4, contact_phone),
         contact_name = COALESCE($5, contact_name),
         context = COALESCE($6::jsonb, context),
         last_message_at = NOW()
     WHERE id = $1`,
    [
      conversationId,
      patch.state ?? null,
      patch.handoffReason ?? null,
      patch.contactPhone ?? null,
      patch.contactName ?? null,
      patch.context ? JSON.stringify(patch.context) : null,
    ]
  );
}

async function attachStatusToken(appointmentId: string): Promise<string> {
  const token = crypto.randomBytes(9).toString('base64url');
  await runner().query(
    `UPDATE appointments SET status_token = $2 WHERE id = $1`,
    [appointmentId, token]
  );
  return token;
}

export async function handleInboundMessage(
  orgId: string,
  msg: NormalizedInboundMessage,
  baseUrl: string = ''
): Promise<BotHandleResult> {
  const conv = await ensureConversation(orgId, msg);
  const conversationId = conv.id as string;
  const convState = conv.state as string;
  const context = ((conv.context as BotConversationContext) || {}) as BotConversationContext;
  let contactPhone = (conv.contact_phone as string | null) ?? null;
  let contactName = (conv.contact_name as string | null) ?? msg.senderName ?? null;

  await saveMessage({
    orgId,
    conversationId,
    direction: 'inbound',
    senderType: 'contact',
    text: msg.text,
    externalMessageId: msg.externalMessageId,
  });

  // If already handed off to a human secretary, store silently for Staff Inbox
  if (convState === 'handed_off') {
    return { conversationId, handedOff: true, reply: null };
  }

  const config = await getClinicConfigurationSnapshot(orgId);
  const defaultBranch = config.branches[0];
  const defaultProvider = config.providers[0];
  const clinicPhone = defaultBranch?.phone || '';

  const respond = async (
    reply: OutboundMessage,
    handedOff = false,
    statusUrl: string | null = null
  ): Promise<BotHandleResult> => {
    await saveMessage({
      orgId,
      conversationId,
      direction: 'outbound',
      senderType: 'bot',
      text: reply.text,
      buttons: reply.buttons,
    });
    return { conversationId, handedOff, reply, statusUrl };
  };

  // 1. Handle inline button slot selection (`slot:<index>`)
  if (msg.callbackData?.startsWith('slot:') && context.pendingOptions) {
    const idx = Number(msg.callbackData.split(':')[1]);
    const picked = context.pendingOptions[idx];
    if (picked) {
      if (!contactPhone) {
        await updateConversation(conversationId, {
          context: { ...context, selectedOption: picked, awaitingPhone: true },
        });
        return respond({
          text: 'ممتاز! ابعتلي رقم موبايلك (مثلاً 010...) لتأكيد الحجز وإرسال رابط متابعة دورك.',
        });
      }
      return finalizeSlotBooking({
        orgId,
        conversationId,
        config,
        option: picked,
        providerId: context.providerId || defaultProvider?.id || '',
        branchId: context.branchId || defaultBranch?.id || '',
        visitTypeId: context.visitTypeId ?? null,
        contactName: contactName || 'ضيف العيادة',
        contactPhone,
        channel: msg.channel,
        baseUrl,
        respond,
      });
    }
  }

  // 2. If bot was waiting for phone number to complete a selected slot
  if (context.awaitingPhone && context.selectedOption) {
    const parsedPhone = normalizeEgyptPhone(msg.text);
    if (parsedPhone) {
      contactPhone = parsedPhone;
      await updateConversation(conversationId, {
        contactPhone,
        context: { ...context, awaitingPhone: false },
      });
      return finalizeSlotBooking({
        orgId,
        conversationId,
        config,
        option: context.selectedOption,
        providerId: context.providerId || defaultProvider?.id || '',
        branchId: context.branchId || defaultBranch?.id || '',
        visitTypeId: context.visitTypeId ?? null,
        contactName: contactName || 'ضيف العيادة',
        contactPhone,
        channel: msg.channel,
        baseUrl,
        respond,
      });
    }
  }

  // 3. Extract intent + slots (data minimized: zero medical history sent to LLM)
  const intent = await extractBotIntent(msg.text, {
    branchNames: config.branches.map((b) => `${b.nameAr} (${b.nameEn})`),
    visitTypeNames: config.visitTypes.map((v) => `${v.nameAr} (${v.nameEn})`),
  });
  const isAr = intent.language === 'ar';

  if (intent.extractedPhone && !contactPhone) {
    contactPhone = intent.extractedPhone;
    await updateConversation(conversationId, { contactPhone });
  }
  if (intent.extractedName && !contactName) {
    contactName = intent.extractedName;
    await updateConversation(conversationId, { contactName });
  }

  // 4. Doctor commands (recognized by registered provider phone or explicit simulator doctor command)
  const matchingDoctor = config.providers.find(
    (p) => p.phone && contactPhone && normalizeEgyptPhone(p.phone) === contactPhone
  );
  if (
    (intent.intent === 'doctor_delay' || intent.intent === 'doctor_cancel_day' || intent.intent === 'doctor_arrived') &&
    (matchingDoctor || msg.channel === 'simulator')
  ) {
    const provider = matchingDoctor || defaultProvider;
    const branch = defaultBranch;
    if (provider && branch) {
      const todayKey = getCairoDateKey();
      if (intent.intent === 'doctor_delay') {
        const delayMin = intent.delayMinutes || 30;
        const { notifiedCount } = await reportDoctorDelay({
          orgId,
          branchId: branch.id,
          providerId: provider.id,
          dateKey: todayKey,
          delayMin,
          actor: `doctor:${provider.displayNameEn}`,
        });
        return respond({
          text: isAr
            ? `تم تسجيل تأخير ${delayMin} دقيقة لـ ${provider.displayNameAr} وتحديث لوحة اليوم الحية وإشعار ${notifiedCount} مريض متأثر.`
            : `Recorded a ${delayMin}-minute delay for ${provider.displayNameEn}, updated the Live Day Board, and notified ${notifiedCount} affected patients.`,
        });
      }
      if (intent.intent === 'doctor_arrived') {
        await runner().query(
          `INSERT INTO day_sessions (id, org_id, provider_id, branch_id, session_date, actual_start, delay_min, state, updated_at)
           VALUES ($1, $2, $3, $4, $5, NOW(), 0, 'running', NOW())
           ON CONFLICT (provider_id, branch_id, session_date)
           DO UPDATE SET actual_start = COALESCE(day_sessions.actual_start, NOW()), state = 'running', updated_at = NOW()`,
          [makeId('ds'), orgId, provider.id, branch.id, todayKey]
        );
        return respond({
          text: isAr
            ? `أهلاً ${provider.displayNameAr}! تم تحديث حالة الجلسة إلى "شغالة الآن" على لوحة اليوم.`
            : `Welcome ${provider.displayNameEn}! Today's session is now marked as running.`,
        });
      }
      if (intent.intent === 'doctor_cancel_day') {
        const targetDate = nextDateForWeekday(intent.preferredWeekday);
        await requestCancelDay({
          orgId,
          branchId: branch.id,
          providerId: provider.id,
          dateKey: targetDate,
          reason: 'Doctor requested cancellation via bot',
          requestedBy: provider.displayNameEn,
        });
        return respond(
          {
            text: isAr
              ? `إلغاء يوم ${targetDate} يتطلب موافقة الإدارة قبل إرسال بدائل للمرضى. تم إنشاء طلب موافقة فوري على لوحة اليوم.`
              : `Cancelling ${targetDate} requires human approval before notifying patients. An approval request has been added to the Live Day Board.`,
          },
          false
        );
      }
    }
  }

  // 5. Safety & Handoff (emergencies, medical questions, complaints, low confidence)
  if (intent.intent === 'emergency') {
    await updateConversation(conversationId, { state: 'handed_off', handoffReason: 'emergency' });
    return respond(
      {
        text: isAr
          ? `لو في حالة طوارئ طبية يرجى التوجه لأقرب مستشفى طوارئ فوراً أو الاتصال بالإسعاف (123). رقم العيادة: ${clinicPhone || 'متاح بالاستقبال'}. تم تحويل رسالتك للسكرتيرة فوراً.`
          : `If this is a medical emergency, please go to the nearest ER immediately or call 123. Clinic phone: ${clinicPhone || 'reception'}. Your message has been escalated to staff.`,
      },
      true
    );
  }

  if (intent.intent === 'medical_question' || intent.intent === 'human_handoff') {
    await updateConversation(conversationId, {
      state: 'handed_off',
      handoffReason: intent.intent,
    });
    return respond(
      {
        text: isAr
          ? 'أنا مساعد حجز المواعيد ومقدرش أقدم استشارة طبية. حوّلت رسالتك فوراً للسكرتيرة وهترد عليك في أقرب وقت.'
          : 'I am a booking assistant and cannot provide medical advice. I have handed your conversation to our clinic staff.',
      },
      true
    );
  }

  // 6. FAQs directly from DB config (never hardcoded!)
  if (intent.intent === 'faq_fee') {
    const lines = config.visitTypes
      .filter((v) => v.bookableByBot)
      .map((v) =>
        isAr
          ? `• ${v.nameAr}: ${v.priceEgp === 0 ? 'مجاناً' : `${v.priceEgp} جنيه`} (${v.durationMin} دقيقة)`
          : `• ${v.nameEn}: ${v.priceEgp === 0 ? 'Free' : `${v.priceEgp} EGP`} (${v.durationMin} min)`
      );
    return respond({
      text:
        lines.length > 0
          ? (isAr ? `أسعار الكشف في ${config.organization.name}:\n` : `Fees at ${config.organization.name}:\n`) +
            lines.join('\n')
          : isAr
          ? 'يرجى التواصل مع العيادة لمعرفة تفاصيل الأسعار.'
          : 'Please contact the clinic for fee details.',
    });
  }

  if (intent.intent === 'faq_address') {
    const lines = config.branches.map((b) =>
      isAr
        ? `• ${b.nameAr}${b.area ? ` (${b.area})` : ''}${b.address ? ` — ${b.address}` : ''}${b.phone ? ` | ${b.phone}` : ''}`
        : `• ${b.nameEn}${b.area ? ` (${b.area})` : ''}${b.address ? ` — ${b.address}` : ''}${b.phone ? ` | ${b.phone}` : ''}`
    );
    return respond({
      text:
        lines.length > 0
          ? (isAr ? 'عناوين الفروع:\n' : 'Clinic branches:\n') + lines.join('\n')
          : isAr
          ? 'لا توجد عناوين مسجلة حالياً.'
          : 'No branch addresses configured yet.',
    });
  }

  if (intent.intent === 'faq_hours') {
    const daysAr = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
    const daysEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const lines = config.workingHours.slice(0, 8).map((w) => {
      const br = config.branches.find((b) => b.id === w.branchId);
      return isAr
        ? `• ${daysAr[w.weekday]}: ${w.startTime}–${w.endTime} (${br?.nameAr || ''})`
        : `• ${daysEn[w.weekday]}: ${w.startTime}–${w.endTime} (${br?.nameEn || ''})`;
    });
    return respond({
      text:
        lines.length > 0
          ? (isAr ? 'مواعيد العمل:\n' : 'Working hours:\n') + lines.join('\n')
          : isAr
          ? 'مواعيد العمل غير محددة حالياً.'
          : 'Working hours are not set yet.',
    });
  }

  // 7. "What's my turn?" / Cancel existing appointment
  if (intent.intent === 'my_turn' || intent.intent === 'cancel') {
    if (!contactPhone) {
      return respond({
        text: isAr
          ? 'ابعتلي رقم الموبايل اللي حجزت بيه عشان أشوفلك موعدك.'
          : 'Please share the phone number you booked with so I can check your appointment.',
      });
    }
    const rows = await runner().query(
      `SELECT a.id, a.start_at, a.status, a.queue_number, a.status_token
       FROM appointments a
       JOIN contacts c ON c.id = a.contact_id
       WHERE a.org_id = $1 AND c.phone = $2 AND a.status IN ('booked', 'arrived', 'waiting', 'in_visit')
       ORDER BY a.start_at ASC LIMIT 1`,
      [orgId, contactPhone]
    );
    const active = rows[0];
    if (!active) {
      return respond({
        text: isAr ? 'مفيش حجز نشط مسجل بالرقم ده حالياً.' : 'No active appointment found for this phone number.',
      });
    }
    if (intent.intent === 'cancel') {
      await transitionAppointment({
        orgId,
        appointmentId: active.id as string,
        to: 'cancelled',
        actor: `bot:${msg.channel}`,
        reason: 'patient_requested',
      });
      return respond({
        text: isAr ? 'تم إلغاء موعدك بنجاح. لو حبيت تحجز ميعاد تاني ابعتلي في أي وقت.' : 'Your appointment has been cancelled. Message us anytime to rebook.',
      });
    }
    const token = (active.status_token as string) || (await attachStatusToken(active.id as string));
    const link = `${baseUrl}/status/${token}`;
    return respond(
      {
        text: isAr
          ? `موعدك القادم الساعة ${formatCairoTime(active.start_at as string, 'ar')}${active.queue_number ? ` (دورك رقم #${active.queue_number})` : ''}.\nتابع دورك لحظة بلحظة من هنا: ${link}`
          : `Your next appointment is at ${formatCairoTime(active.start_at as string, 'en')}${active.queue_number ? ` (Queue #${active.queue_number})` : ''}.\nLive status link: ${link}`,
      },
      false,
      link
    );
  }

  // 8. Booking flow — ALWAYS goes through SchedulingEngine (never invents slots!)
  if (intent.intent === 'book' || intent.intent === 'reschedule') {
    if (!defaultBranch || !defaultProvider) {
      return respond({
        text: isAr ? 'العيادة لسه بتجهز مواعيدها، تواصل مع السكرتيرة.' : 'Clinic schedule is not configured yet.',
      });
    }
    const targetDate = nextDateForWeekday(intent.preferredWeekday);
    const avail = await findAvailability({
      orgId,
      providerId: defaultProvider.id,
      branchId: defaultBranch.id,
      dateKey: targetDate,
    });

    const choices = (avail.options.length > 0 ? avail.options : avail.alternatives).slice(0, 4);
    if (choices.length === 0) {
      return respond({
        text: isAr
          ? 'للأسف مفيش مواعيد فاضية خلال الأسبوعين الجايين. تقدر تسيب رسالتك للسكرتيرة.'
          : 'No open slots found in the next 14 days.',
      });
    }

    await updateConversation(conversationId, {
      context: {
        ...context,
        pendingOptions: choices,
        providerId: defaultProvider.id,
        branchId: defaultBranch.id,
        visitTypeId: null,
      },
    });

    const buttons: QuickReplyButton[] = choices.map((opt, idx) => ({
      id: `slot:${idx}`,
      label: `${opt.dateKey} · ${formatCairoTime(opt.startAt, isAr ? 'ar' : 'en')}`,
    }));

    return respond({
      text: isAr
        ? `أقرب المواعيد المتاحة عند ${defaultProvider.displayNameAr} (${defaultBranch.nameAr}) — اختار الموعد المناسب:`
        : `Available slots with ${defaultProvider.displayNameEn} (${defaultBranch.nameEn}) — pick one:`,
      buttons,
    });
  }

  // 9. Greeting or fallback
  return respond({
    text: isAr
      ? `أهلاً بك في ${config.organization.name}! أقدر أساعدك في:\n• حجز أو إلغاء موعد\n• معرفة سعر الكشف أو العنوان أو المواعيد\n• متابعة دورك ("دوري امتى؟")`
      : `Welcome to ${config.organization.name}! I can help you book or cancel an appointment, check fees/address/hours, or check your turn.`,
  });
}

async function finalizeSlotBooking(params: {
  orgId: string;
  conversationId: string;
  config: Awaited<ReturnType<typeof getClinicConfigurationSnapshot>>;
  option: SerializedOption;
  providerId: string;
  branchId: string;
  visitTypeId: string | null;
  contactName: string;
  contactPhone: string;
  channel: NormalizedInboundMessage['channel'];
  baseUrl: string;
  respond: (reply: OutboundMessage, handedOff?: boolean, statusUrl?: string | null) => Promise<BotHandleResult>;
}): Promise<BotHandleResult> {
  const autonomy = params.config.automationSettings.botAutonomyLevel;
  const source = params.channel === 'telegram' ? 'telegram' : params.channel === 'whatsapp' ? 'whatsapp' : 'bot';

  const result = await bookAppointment({
    orgId: params.orgId,
    branchId: params.branchId,
    providerId: params.providerId,
    visitTypeId: params.visitTypeId,
    startAt: params.option.startAt,
    contactName: params.contactName,
    contactPhone: params.contactPhone,
    source,
    actor: `bot:${params.channel}`,
    override: false,
  });

  if (!result.created || !result.appointmentId) {
    return params.respond({
      text: 'الموعد ده اتحجز للتو أو غير متاح. قولي "أحجز" عشان أعرضلك أقرب مواعيد بديلة.',
    });
  }

  // Autonomy level 1: force pending_approval so staff approves before final confirmation
  if (autonomy === 1 || result.outcome === 'pending_approval') {
    await runner().query(
      `UPDATE appointments SET confirmation_state = 'pending_approval' WHERE id = $1`,
      [result.appointmentId]
    );
    await createBookingApprovalAction({
      orgId: params.orgId,
      appointmentId: result.appointmentId,
      contactName: params.contactName,
      dateKey: params.option.dateKey,
      startAt: params.option.startAt,
      requestedBy: `bot:${params.channel}`,
    });
  }

  const token = await attachStatusToken(result.appointmentId);
  const link = `${params.baseUrl}/status/${token}`;

  await updateConversation(params.conversationId, {
    context: {},
  });

  const timeStr = formatCairoTime(params.option.startAt, 'ar');
  if (autonomy === 1 || result.outcome === 'pending_approval') {
    return params.respond(
      {
        text: `تم تسجيل طلب حجزك يوم ${params.option.dateKey} الساعة ${timeStr} وبانتظار تأكيد السكرتيرة.\nرابط متابعة حالتك: ${link}`,
      },
      false,
      link
    );
  }

  return params.respond(
    {
      text: `تم تأكيد حجزك بنجاح يوم ${params.option.dateKey} الساعة ${timeStr}${result.queueNumber ? ` (رقم الدور #${result.queueNumber})` : ''}!\nتابع دورك في أي وقت بدون تسجيل دخول: ${link}`,
    },
    false,
    link
  );
}

export interface PublicAppointmentStatus {
  orgName: string;
  branchNameAr: string;
  branchNameEn: string;
  providerNameAr: string;
  providerNameEn: string;
  visitTypeAr: string | null;
  visitTypeEn: string | null;
  sessionDate: string;
  startAt: string;
  expectedStartAt: string;
  queueNumber: number | null;
  status: string;
  confirmationState: string;
  delayMin: number;
}

export async function getPublicAppointmentStatus(
  token: string
): Promise<PublicAppointmentStatus | null> {
  if (!token || token.length < 6) return null;
  const rows = await runner().query(
    `SELECT o.name AS org_name,
            b.name_ar AS br_ar, b.name_en AS br_en,
            p.display_name_ar AS prv_ar, p.display_name_en AS prv_en,
            v.name_ar AS vt_ar, v.name_en AS vt_en,
            a.session_date, a.start_at, a.queue_number, a.status, a.confirmation_state,
            COALESCE(ds.delay_min, 0) AS delay_min
     FROM appointments a
     JOIN organizations o ON o.id = a.org_id
     JOIN branches b ON b.id = a.branch_id
     JOIN providers p ON p.id = a.provider_id
     LEFT JOIN visit_types v ON v.id = a.visit_type_id
     LEFT JOIN day_sessions ds
       ON ds.provider_id = a.provider_id
       AND ds.branch_id = a.branch_id
       AND ds.session_date = a.session_date
     WHERE a.status_token = $1
     LIMIT 1`,
    [token]
  );
  const r = rows[0];
  if (!r) return null;
  const delayMin = Number(r.delay_min || 0);
  const startMs = new Date(r.start_at as string).getTime();
  return {
    orgName: r.org_name as string,
    branchNameAr: r.br_ar as string,
    branchNameEn: r.br_en as string,
    providerNameAr: r.prv_ar as string,
    providerNameEn: r.prv_en as string,
    visitTypeAr: (r.vt_ar as string | null) ?? null,
    visitTypeEn: (r.vt_en as string | null) ?? null,
    sessionDate: r.session_date as string,
    startAt: new Date(startMs).toISOString(),
    expectedStartAt: new Date(startMs + delayMin * 60000).toISOString(),
    queueNumber: r.queue_number === null ? null : Number(r.queue_number),
    status: r.status as string,
    confirmationState: r.confirmation_state as string,
    delayMin,
  };
}
