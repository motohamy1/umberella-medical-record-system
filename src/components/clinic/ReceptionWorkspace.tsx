'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChipToggle,
  SegmentedControl,
  TextInput,
} from '@/components/primitives/FormControls';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { fetchClinicConfigAction } from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  decidePendingActionAction,
  fetchAutomationSnapshotAction,
} from '@/modules/automation/actions';
import type { PendingActionRecord } from '@/modules/automation/disruptions';
import {
  fetchInboxConversationsAction,
  fetchReceptionBookingsAndLogsAction,
  sendStaffInboxReplyAction,
  toggleConversationStateAction,
  type InboxConversation,
  type ReceptionBookingRow,
  type ReceptionNotificationRow,
} from '@/modules/bot/actions';
import { formatCairoTime } from '@/lib/timezone';
import { getDictionary, type Locale } from '@/i18n';
import {
  AlertTriangle,
  Bell,
  Bot,
  CalendarCheck,
  Check,
  MessageCircle,
  Send,
  UserCheck,
  X,
} from 'lucide-react';

type ReceptionView = 'needs_action' | 'conversations' | 'bookings';
type ChannelFilter = 'all' | 'whatsapp' | 'telegram';

export function ReceptionWorkspace({
  locale,
  onMutated,
}: {
  locale: Locale;
  onMutated?: () => void;
}) {
  const dict = getDictionary(locale);
  const t = dict.inbox;
  const isAr = locale === 'ar';

  const [view, setView] = useState<ReceptionView>('needs_action');
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [config, setConfig] = useState<ClinicConfigurationSnapshot | null>(null);
  const [pending, setPending] = useState<PendingActionRecord[]>([]);
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  const [bookings, setBookings] = useState<ReceptionBookingRow[]>([]);
  const [notifications, setNotifications] = useState<ReceptionNotificationRow[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    fetchClinicConfigAction()
      .then((res) => {
        if (res.success && res.data) setConfig(res.data);
      })
      .finally(() => setIsLoading(false));
  }, []);

  const orgId = config?.organization.id || '';

  const refresh = useCallback(async () => {
    if (!orgId) return;
    const [autoRes, convRes, logRes] = await Promise.all([
      fetchAutomationSnapshotAction(orgId),
      fetchInboxConversationsAction(orgId),
      fetchReceptionBookingsAndLogsAction(orgId),
    ]);
    if (autoRes.success && autoRes.data) {
      setPending(autoRes.data.pendingActions);
    }
    if (convRes.success && convRes.data) {
      setConversations(convRes.data);
      setSelectedConvId((prev) => prev || convRes.data?.[0]?.id || null);
    }
    if (logRes.success && logRes.data) {
      setBookings(logRes.data.bookings);
      setNotifications(logRes.data.notifications);
    }
  }, [orgId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  const handoffs = useMemo(
    () => conversations.filter((c) => c.state === 'handed_off'),
    [conversations]
  );

  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      if (channelFilter !== 'all' && c.channel !== channelFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          (c.contactName || '').toLowerCase().includes(q) ||
          (c.contactPhone || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [conversations, channelFilter, searchQuery]);

  const filteredBookings = useMemo(() => {
    if (!searchQuery.trim()) return bookings;
    const q = searchQuery.toLowerCase();
    return bookings.filter(
      (b) =>
        b.contactName.toLowerCase().includes(q) ||
        b.contactPhone.toLowerCase().includes(q) ||
        (b.dependentName || '').toLowerCase().includes(q)
    );
  }, [bookings, searchQuery]);

  const selectedConv = conversations.find((c) => c.id === selectedConvId) || null;
  const needsActionCount = pending.length + handoffs.length;

  const handleDecide = async (id: string, decision: 'approved' | 'rejected') => {
    if (!orgId || isBusy) return;
    setIsBusy(true);
    await decidePendingActionAction({ orgId, pendingActionId: id, decision });
    setIsBusy(false);
    refresh();
    onMutated?.();
  };

  if (isLoading || !config) {
    return <LoadingSkeleton />;
  }

  return (
    <div className="space-y-4">
      {/* Top Bar: 3-Segment View Switcher + Search */}
      <div className="rounded-[var(--radius-card)] glass-card p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <SegmentedControl
          value={view}
          onChange={setView}
          options={[
            {
              id: 'needs_action',
              label: isAr ? 'يحتاج إجراء' : 'Needs Action',
              icon: <AlertTriangle className="w-3.5 h-3.5" />,
              badge: needsActionCount,
            },
            {
              id: 'conversations',
              label: isAr ? 'المحادثات (واتساب وتيليجرام)' : 'Conversations',
              icon: <MessageCircle className="w-3.5 h-3.5" />,
              badge: handoffs.length,
            },
            {
              id: 'bookings',
              label: isAr ? 'الحجوزات وسجل التنبيهات' : 'Bookings & Alerts',
              icon: <CalendarCheck className="w-3.5 h-3.5" />,
            },
          ]}
        />

        <div className="w-full md:w-64">
          <TextInput
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isAr ? 'بحث بالاسم أو الرقم...' : 'Search patient or phone…'}
          />
        </div>
      </div>

      {/* VIEW 1: NEEDS ACTION */}
      {view === 'needs_action' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Pending Approvals */}
          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--color-ink)]">
                {isAr ? 'طلبات حجز وتعديلات بانتظار الموافقة' : 'Pending Approvals'}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--color-brand-yellow-soft)] text-[var(--color-status-warning-ink)] text-xs font-mono font-bold">
                {pending.length}
              </span>
            </div>

            {pending.length === 0 ? (
              <p className="text-xs text-[var(--color-ink-muted)] py-6 text-center">
                {isAr ? 'لا توجد موافقات معلّقة حالياً.' : 'All pending approvals cleared.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {pending.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-[14px] bg-[var(--color-brand-yellow-soft)]/60 border border-[var(--color-status-warning-border)]/70 space-y-2.5 text-xs transition-[background-color,box-shadow] duration-150 ease-out hover:ring-2 hover:ring-[var(--color-primary)]/85 hover:bg-[var(--color-white)]"
                  >
                    <div className="font-bold text-[var(--color-ink)]">
                      {isAr ? item.summaryAr : item.summaryEn}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecide(item.id, 'approved')}
                        className="px-3.5 py-1.5 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] font-bold inline-flex items-center gap-1 cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isAr ? 'موافقة وتأكيد' : 'Approve'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecide(item.id, 'rejected')}
                        className="px-3.5 py-1.5 rounded-[var(--radius-pill)] pill-bevel text-[var(--color-status-critical-ink)] font-bold inline-flex items-center gap-1 cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{isAr ? 'رفض' : 'Reject'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Escalated Conversations */}
          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--color-ink)]">
                {isAr ? 'محادثات محوّلة للسكرتيرة' : 'Bot Escalations & Handoffs'}
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--color-brand-coral-soft)] text-[var(--color-status-critical-ink)] text-xs font-mono font-bold">
                {handoffs.length}
              </span>
            </div>

            {handoffs.length === 0 ? (
              <p className="text-xs text-[var(--color-ink-muted)] py-6 text-center">
                {isAr ? 'البوت يتعامل مع جميع الاستفسارات بسلاسة.' : 'No escalated conversations right now.'}
              </p>
            ) : (
              <div className="space-y-2.5">
                {handoffs.map((c) => (
                  <div
                    key={c.id}
                    className="p-3.5 rounded-[14px] bg-[var(--color-brand-coral-soft)]/60 border border-[var(--color-status-critical-border)]/70 flex items-center justify-between gap-3 text-xs transition-[background-color,box-shadow] duration-150 ease-out hover:ring-2 hover:ring-[var(--color-primary)]/85 hover:bg-[var(--color-white)]"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--color-ink)] truncate">
                        {c.contactName || c.contactPhone || c.externalChatId}
                      </div>
                      <div className="text-[11px] text-[var(--color-ink-muted)] truncate">
                        {c.channel.toUpperCase()} · {c.handoffReason || 'Staff requested'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedConvId(c.id);
                        setView('conversations');
                      }}
                      className="px-3.5 py-1.5 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] font-bold shrink-0 cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
                    >
                      {isAr ? 'رد الآن' : 'Open Chat'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* VIEW 2: UNIFIED WHATSAPP & TELEGRAM INBOX */}
      {view === 'conversations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-4 rounded-[var(--radius-card)] glass-card p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'whatsapp', 'telegram'] as ChannelFilter[]).map((ch) => (
                <ChipToggle
                  key={ch}
                  selected={channelFilter === ch}
                  onClick={() => setChannelFilter(ch)}
                >
                  {ch === 'all' ? (isAr ? 'الكل' : 'All') : ch === 'whatsapp' ? 'WhatsApp' : 'Telegram'}
                </ChipToggle>
              ))}
            </div>

            <div className="space-y-2 max-h-[480px] overflow-y-auto">
              {filteredConversations.length === 0 ? (
                <p className="text-xs text-[var(--color-ink-muted)] py-6 text-center">{t.emptyConversations}</p>
              ) : (
                filteredConversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedConvId(c.id)}
                    className={`w-full p-3 rounded-[14px] border text-start cursor-pointer transition-colors ${
                      selectedConvId === c.id
                        ? 'bg-[var(--color-primary-soft)] border-[var(--color-primary-ink)]'
                        : 'bg-[var(--color-surface)] border-[var(--color-border-hairline)] hover:bg-[var(--color-white)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[var(--color-ink)] truncate">
                        {c.contactName || c.externalChatId}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          c.state === 'handed_off'
                            ? 'bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)]'
                            : 'bg-[var(--color-white)] text-[var(--color-primary-ink)]'
                        }`}
                      >
                        {c.state === 'handed_off' ? t.handedOffBadge : t.botActiveBadge}
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--color-ink-muted)] mt-0.5 truncate">
                      {c.channel.toUpperCase()} · {c.contactPhone || '—'}
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className="lg:col-span-8 rounded-[var(--radius-card)] glass-card p-5">
            {selectedConv ? (
              <div className="flex flex-col h-[500px] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--color-border-grid)]">
                  <div>
                    <div className="text-sm font-bold text-[var(--color-ink)]">
                      {selectedConv.contactName || selectedConv.externalChatId}
                    </div>
                    <div className="text-[11px] text-[var(--color-ink-muted)]">
                      {selectedConv.channel.toUpperCase()} · {selectedConv.contactPhone || selectedConv.externalChatId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await toggleConversationStateAction({
                        orgId,
                        conversationId: selectedConv.id,
                        state: selectedConv.state === 'handed_off' ? 'bot' : 'handed_off',
                      });
                      refresh();
                    }}
                    className="px-3.5 py-1.5 rounded-[10px] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {selectedConv.state === 'handed_off' ? (
                      <>
                        <Bot className="w-3.5 h-3.5" />
                        <span>{t.returnToBot}</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{t.takeOver}</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2.5 p-3 rounded-[16px] surface-recessed">
                  {selectedConv.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-[14px] text-xs whitespace-pre-wrap max-w-[85%] ${
                        m.direction === 'inbound'
                          ? 'bg-[var(--color-white)] text-[var(--color-ink)] border border-[var(--color-border-hairline)] me-auto'
                          : 'bg-[var(--color-primary-soft)] text-[var(--color-ink)] ms-auto'
                      }`}
                    >
                      <div className="text-[10px] font-bold text-[var(--color-ink-muted)] mb-1">
                        {m.senderType}
                      </div>
                      {m.text}
                    </div>
                  ))}
                </div>

                <form
                  className="flex gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!replyText.trim()) return;
                    await sendStaffInboxReplyAction({
                      orgId,
                      conversationId: selectedConv.id,
                      text: replyText,
                    });
                    setReplyText('');
                    refresh();
                  }}
                >
                  <TextInput
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={t.replyPlaceholder}
                  />
                  <button
                    type="submit"
                    className="h-10 px-4 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-[0.96] transition-[transform,filter] duration-150 ease-out hover:brightness-95"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t.sendReply}</span>
                  </button>
                </form>
              </div>
            ) : (
              <p className="text-xs text-[var(--color-ink-muted)] py-12 text-center">
                {t.emptyConversations}
              </p>
            )}
          </section>
        </div>
      )}

      {/* VIEW 3: BOOKINGS & NOTIFICATION TRAIL */}
      {view === 'bookings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 rounded-[var(--radius-card)] glass-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">
              {isAr ? 'أحدث الحجوزات وحالة التأكيد' : 'Recent Bookings & Confirmation Trail'}
            </h2>
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {filteredBookings.map((b) => (
                <div
                  key={b.id}
                  className="p-3.5 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--color-ink)]">
                      {b.dependentName ? `${b.dependentName} (${b.contactName})` : b.contactName}
                    </div>
                    <div className="text-[11px] text-[var(--color-ink-muted)] font-mono">
                      {b.sessionDate} · {formatCairoTime(b.startAt, locale)} · {b.source} · {b.contactPhone}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                    {b.patientConfirmedAt && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)]">
                        {isAr ? '✓ مؤكد' : '✓ Confirmed'}
                      </span>
                    )}
                    {b.reminder24hSentAt && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--color-white)] border border-[var(--color-border-hairline)]">
                        24h
                      </span>
                    )}
                    {b.reminder2hSentAt && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)]">
                        2h
                      </span>
                    )}
                    {b.nextTurnNotifiedAt && (
                      <span className="px-2 py-0.5 rounded-full bg-[var(--color-brand-yellow-soft)] text-[var(--color-status-warning-ink)]">
                        {isAr ? 'دوره الجاي' : 'Next'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5 rounded-[var(--radius-card)] glass-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--color-ink)] flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-[var(--color-primary-ink)]" />
              <span>{isAr ? 'سجل الإشعارات المرسلة' : 'Notification Delivery Log'}</span>
            </h2>
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="text-xs text-[var(--color-ink-muted)] py-6 text-center">
                  {isAr ? 'لم يتم إرسال تنبيهات بعد.' : 'No notifications logged yet.'}
                </p>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-[12px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-[var(--color-ink)]">
                        {n.channel.toUpperCase()} · {n.recipient}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--color-white)] text-[10px] font-bold">
                        {n.reason}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--color-ink-muted)] line-clamp-2">{n.messageText}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
