import crypto from 'node:crypto';
import { requireDb } from '@/data/db';
import { withDbRetry } from '@/lib/resilience/dbRetry';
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
  applyCopilotOperations,
  planStaffCopilotTurn,
} from '@/modules/ai-copilot/service';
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
  const base = requireDb() as unknown as SqlRunner;
  return {
    query: (text, params) => withDbRetry(() => base.query(text, params)),
  };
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
  awaitingConfirmation?: boolean;
  dependentName?: string | null;
  dependentRelation?: string | null;
  chiefComplaint?: string | null;
  rescheduleAppointmentId?: string | null;
}

export function computeBotQuotedPriceEgp(
  config: Awaited<ReturnType<typeof getClinicConfigurationSnapshot>>,
  visitTypeId: string | null | undefined
): { visitTypeNameAr: string; visitTypeNameEn: string; priceEgp: number } {
  const vt =
    config.visitTypes.find((v) => v.id === visitTypeId) ||
    config.visitTypes.find((v) => !v.requiresPriorVisit) ||
    config.visitTypes[0];
  if (!vt) {
    return { visitTypeNameAr: 'كشف', visitTypeNameEn: 'Consultation', priceEgp: 0 };
  }
  const auto = config.automationSettings;
  let priceEgp = vt.priceEgp;
  if (vt.requiresPriorVisit) {
    if (auto.followupPolicyMode === 'free_within_days') {
      priceEgp = 0;
    } else if (
      auto.followupPolicyMode === 'custom_price' ||
      auto.followupPolicyMode === 'reduced_fee'
    ) {
      priceEgp = auto.followupPriceEgp ?? vt.priceEgp;
    } else if (auto.followupPolicyMode === 'same_as_consultation') {
      const consult = config.visitTypes.find((v) => !v.requiresPriorVisit);
      priceEgp = consult?.priceEgp ?? vt.priceEgp;
    }
  }
  return { visitTypeNameAr: vt.nameAr, visitTypeNameEn: vt.nameEn, priceEgp };
}

export interface BotHandleResult {
  conversationId: string;
  handedOff: boolean;
  reply: OutboundMessage | null;
  statusUrl?: string | null;
  duplicate?: boolean;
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
}): Promise<boolean> {
  const extId = params.externalMessageId?.trim() || null;
  if (params.direction === 'inbound' && extId) {
    const rows = await runner().query(
      `INSERT INTO bot_messages (id, org_id, conversation_id, direction, sender_type, text, buttons, external_message_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       ON CONFLICT (org_id, external_message_id)
       WHERE direction = 'inbound' AND external_message_id IS NOT NULL
       DO NOTHING
       RETURNING id`,
      [
        makeId('bmsg'),
        params.orgId,
        params.conversationId,
        params.direction,
        params.senderType,
        params.text,
        JSON.stringify(params.buttons || []),
        extId,
      ]
    );
    return rows.length > 0;
  }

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
      extId,
    ]
  );
  return true;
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

  const inserted = await saveMessage({
    orgId,
    conversationId,
    direction: 'inbound',
    senderType: 'contact',
    text: msg.text,
    externalMessageId: msg.externalMessageId,
  });

  if (!inserted) {
    return {
      conversationId,
      handedOff: convState === 'handed_off',
      reply: null,
      duplicate: true,
    };
  }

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

  // 0. Handle Interactive Reminder Callbacks (rem_confirm / rem_cancel / rem_resched)
  if (msg.callbackData?.startsWith('rem_confirm:')) {
    const aptId = msg.callbackData.split(':')[1];
    await runner().query(
      `UPDATE appointments SET patient_confirmed_at = NOW(), updated_at = NOW() WHERE id = $1 AND org_id = $2`,
      [aptId, orgId]
    );
    return respond({
      text: 'تم تأكيد حضورك يا فندم! في انتظارك في العيادة، وهنبعتلك تنبيه قبل دورك.',
    });
  }

  if (msg.callbackData?.startsWith('rem_cancel:')) {
    const aptId = msg.callbackData.split(':')[1];
    await transitionAppointment({
      orgId,
      appointmentId: aptId,
      to: 'cancelled',
      actor: `patient:${msg.channel}`,
      reason: 'patient_cancelled_via_reminder',
    });
    return respond({
      text: 'تم إلغاء الموعد وإتاحة المكان لغيرك. لو حابب تحجز ميعاد جديد ابعتلنا في أي وقت.',
    });
  }

  if (msg.callbackData?.startsWith('rem_resched:')) {
    const aptId = msg.callbackData.split(':')[1];
    if (defaultBranch && defaultProvider) {
      const nextDate = addDaysToDateKey(getCairoDateKey(), 1);
      const avail = await findAvailability({
        orgId,
        providerId: defaultProvider.id,
        branchId: defaultBranch.id,
        dateKey: nextDate,
      });
      const choices = (avail.options.length > 0 ? avail.options : avail.alternatives).slice(0, 3);
      if (choices.length > 0) {
        await updateConversation(conversationId, {
          context: {
            ...context,
            pendingOptions: choices,
            providerId: defaultProvider.id,
            branchId: defaultBranch.id,
            rescheduleAppointmentId: aptId,
          },
        });
        return respond({
          text: 'اختار الميعاد الجديد المناسب لحضرتك:',
          buttons: choices.map((opt, idx) => ({
            id: `slot:${idx}`,
            label: `${opt.dateKey} · ${formatCairoTime(opt.startAt, 'ar')}`.slice(0, 20),
          })),
        });
      }
    }
  }

  // 1A. Handle Mandatory Booking Confirmation Step (`confirm_book:yes` / `confirm_book:change`)
  if (msg.callbackData === 'confirm_book:yes' && context.selectedOption && contactPhone) {
    if (context.rescheduleAppointmentId) {
      await transitionAppointment({
        orgId,
        appointmentId: context.rescheduleAppointmentId,
        to: 'cancelled',
        actor: `patient:${msg.channel}`,
        reason: 'rescheduled_to_new_slot',
      });
    }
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
      dependentName: context.dependentName ?? null,
      dependentRelation: context.dependentRelation ?? null,
      chiefComplaint: context.chiefComplaint ?? null,
      channel: msg.channel,
      baseUrl,
      respond,
    });
  }

  if (msg.callbackData === 'confirm_book:change') {
    const choices = context.pendingOptions || [];
    await updateConversation(conversationId, {
      context: { ...context, selectedOption: null, awaitingConfirmation: false },
    });
    if (choices.length > 0) {
      return respond({
        text: 'مفيش مشكلة، اختار ميعاد تاني يناسبك:',
        buttons: choices.slice(0, 3).map((opt, idx) => ({
          id: `slot:${idx}`,
          label: `${opt.dateKey} · ${formatCairoTime(opt.startAt, 'ar')}`.slice(0, 20),
        })),
      });
    }
    return respond({ text: 'قولي تحب تحجز يوم إيه وأعرضلك المواعيد المتاحة.' });
  }

  // 1B. Handle inline button slot selection (`slot:<index>`) -> ALWAYS confirm before booking!
  if (msg.callbackData?.startsWith('slot:') && context.pendingOptions) {
    const idx = Number(msg.callbackData.split(':')[1]);
    const picked = context.pendingOptions[idx];
    if (picked) {
      if (!contactPhone) {
        await updateConversation(conversationId, {
          context: { ...context, selectedOption: picked, awaitingPhone: true },
        });
        return respond({
          text: 'ممتاز! ابعتلي رقم موبايلك (مثلاً 010...) عشان أراجعلك تفاصيل الحجز قبل التأكيد.',
        });
      }
      return sendBookingConfirmationPrompt({
        conversationId,
        context,
        config,
        option: picked,
        providerId: context.providerId || defaultProvider?.id || '',
        branchId: context.branchId || defaultBranch?.id || '',
        visitTypeId: context.visitTypeId ?? null,
        respond,
      });
    }
  }

  // 2. If bot was waiting for phone number to complete a selected slot -> go to confirmation step!
  if (context.awaitingPhone && context.selectedOption) {
    const parsedPhone = normalizeEgyptPhone(msg.text);
    if (parsedPhone) {
      contactPhone = parsedPhone;
      await updateConversation(conversationId, {
        contactPhone,
        context: { ...context, awaitingPhone: false },
      });
      return sendBookingConfirmationPrompt({
        conversationId,
        context: { ...context, awaitingPhone: false },
        config,
        option: context.selectedOption,
        providerId: context.providerId || defaultProvider?.id || '',
        branchId: context.branchId || defaultBranch?.id || '',
        visitTypeId: context.visitTypeId ?? null,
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

  // 4. Doctor voice-note or text timeline commands (registered provider phone or simulator)
  const matchingDoctor = config.providers.find(
    (p) => p.phone && contactPhone && normalizeEgyptPhone(p.phone) === contactPhone
  );
  if (matchingDoctor && msg.audioBase64) {
    const proposal = await planStaffCopilotTurn({
      orgId,
      role: 'owner',
      audioBase64: msg.audioBase64,
      audioMimeType: msg.audioMimeType || 'audio/ogg',
      locale: 'ar',
    });
    if (proposal.operations.length > 0) {
      const applied = await applyCopilotOperations({
        orgId,
        role: 'owner',
        actor: `doctor_voice:${matchingDoctor.displayNameEn}`,
        operations: proposal.operations,
        branchId: defaultBranch?.id,
      });
      return respond({
        text: applied.messagesAr.join('\n') || proposal.replyAr,
      });
    }
  }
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
        dependentName: intent.dependentName ?? context.dependentName ?? null,
        dependentRelation: intent.dependentRelation ?? context.dependentRelation ?? null,
        chiefComplaint: intent.chiefComplaint ?? context.chiefComplaint ?? null,
      },
    });

    const buttons: QuickReplyButton[] = choices.slice(0, 3).map((opt, idx) => ({
      id: `slot:${idx}`,
      label: `${opt.dateKey.slice(5)} ${formatCairoTime(opt.startAt, isAr ? 'ar' : 'en')}`.slice(0, 20),
    }));

    return respond({
      text: isAr
        ? `أقرب المواعيد المتاحة عند ${defaultProvider.displayNameAr} (${defaultBranch.nameAr}) — اختار الموعد المناسب:`
        : `Available slots with ${defaultProvider.displayNameEn} (${defaultBranch.nameEn}) — pick one:`,
      buttons,
    });
  }

  // 9. Greeting or fallback
  const customWelcome = isAr
    ? config.automationSettings.botWelcomeAr
    : config.automationSettings.botWelcomeEn;
  return respond({
    text:
      customWelcome ||
      (isAr
        ? `أهلاً بحضرتك في ${config.organization.name}! أقدر أساعدك في:\n• حجز أو تعديل أو إلغاء موعد\n• معرفة سعر الكشف أو العنوان أو المواعيد\n• متابعة دورك ("دوري امتى؟")`
        : `Welcome to ${config.organization.name}! I can help you book or cancel an appointment, check fees/address/hours, or check your turn.`),
  });
}

async function sendBookingConfirmationPrompt(params: {
  conversationId: string;
  context: BotConversationContext;
  config: Awaited<ReturnType<typeof getClinicConfigurationSnapshot>>;
  option: SerializedOption;
  providerId: string;
  branchId: string;
  visitTypeId: string | null;
  respond: (reply: OutboundMessage, handedOff?: boolean, statusUrl?: string | null) => Promise<BotHandleResult>;
}): Promise<BotHandleResult> {
  const provider = params.config.providers.find((p) => p.id === params.providerId) || params.config.providers[0];
  const branch = params.config.branches.find((b) => b.id === params.branchId) || params.config.branches[0];
  const quote = computeBotQuotedPriceEgp(params.config, params.visitTypeId);
  const timeStr = formatCairoTime(params.option.startAt, 'ar');
  const priceLine = quote.priceEgp === 0 ? 'مجاناً' : `${quote.priceEgp} جنيه`;

  await updateConversation(params.conversationId, {
    context: {
      ...params.context,
      selectedOption: params.option,
      awaitingConfirmation: true,
    },
  });

  return params.respond({
    text: `مراجعة تفاصيل الحجز قبل التأكيد:\n• العيادة: ${params.config.organization.name} (${branch?.nameAr || ''})\n• الطبيب: ${provider?.displayNameAr || ''}\n• نوع الزيارة: ${quote.visitTypeNameAr} (${priceLine})\n• الموعد: ${params.option.dateKey} الساعة ${timeStr}${params.context.dependentName ? `\n• للمريض: ${params.context.dependentName}` : ''}`,
    buttons: [
      { id: 'confirm_book:yes', label: 'تأكيد الحجز' },
      { id: 'confirm_book:change', label: 'تغيير الميعاد' },
    ],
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
  dependentName?: string | null;
  dependentRelation?: string | null;
  chiefComplaint?: string | null;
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
    dependentName: params.dependentName ?? null,
    dependentRelation: params.dependentRelation ?? null,
    chiefComplaint: params.chiefComplaint ?? null,
    source,
    actor: `bot:${params.channel}`,
    override: false,
  });

  if (!result.created || !result.appointmentId) {
    return params.respond({
      text: 'الموعد ده اتحجز للتو أو غير متاح. قولي "أحجز" عشان أعرضلك أقرب مواعيد بديلة.',
    });
  }

  if (autonomy === 1 || result.outcome === 'pending_approval') {
    await runner().query(
      `UPDATE appointments SET confirmation_state = 'pending_approval' WHERE id = $1`,
      [result.appointmentId]
    );
    await createBookingApprovalAction({
      orgId: params.orgId,
      appointmentId: result.appointmentId,
      contactName: params.dependentName ? `${params.dependentName} (${params.contactName})` : params.contactName,
      dateKey: params.option.dateKey,
      startAt: params.option.startAt,
      requestedBy: `bot:${params.channel}`,
    });
  } else {
    await runner().query(
      `UPDATE appointments SET patient_confirmed_at = NOW() WHERE id = $1`,
      [result.appointmentId]
    );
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
        text: `تم تسجيل طلب حجزك يوم ${params.option.dateKey} الساعة ${timeStr} وبانتظار تأكيد السكرتيرة. هنبعتلك رسالة فور التأكيد!`,
      },
      false,
      link
    );
  }

  return params.respond(
    {
      text: `تم تأكيد حجزك بنجاح يوم ${params.option.dateKey} الساعة ${timeStr}${result.queueNumber ? ` (رقم الدور #${result.queueNumber})` : ''}!\nهنبعتلك تذكير قبل الموعد وتنبيه تلقائي لما يقرب دورك هنا على نفس المحادثة.`,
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
