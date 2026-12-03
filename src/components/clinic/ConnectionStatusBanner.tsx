'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CloudOff,
  RefreshCw,
  Trash2,
  Wifi,
} from 'lucide-react';
import type { OfflineOutboxItem } from '@/lib/resilience/offlineClinicStore';
import type { Locale } from '@/i18n';

export interface ConnectionStatusBannerProps {
  locale: Locale;
  connectionState: 'online' | 'reconnecting' | 'offline';
  lastSyncedAt: number | null;
  outboxItems: OfflineOutboxItem[];
  isSyncingOutbox: boolean;
  onSyncNow: () => void;
  onDiscardItem: (id: string) => void;
}

function formatSyncAge(lastSyncedAt: number | null, isAr: boolean): string {
  if (!lastSyncedAt) {
    return isAr ? 'لم تتم المزامنة بعد' : 'Not synced yet';
  }
  const diffMin = Math.max(0, Math.floor((Date.now() - lastSyncedAt) / 60000));
  if (diffMin < 1) {
    return isAr ? 'الآن' : 'just now';
  }
  if (diffMin < 60) {
    return isAr ? `منذ ${diffMin} د` : `${diffMin}m ago`;
  }
  const hours = Math.floor(diffMin / 60);
  return isAr ? `منذ ${hours} س` : `${hours}h ago`;
}

export function ConnectionStatusBanner({
  locale,
  connectionState,
  lastSyncedAt,
  outboxItems,
  isSyncingOutbox,
  onSyncNow,
  onDiscardItem,
}: ConnectionStatusBannerProps) {
  const isAr = locale === 'ar';
  const [expanded, setExpanded] = useState(false);

  const conflictItems = useMemo(
    () => outboxItems.filter((i) => i.status === 'conflict' || i.status === 'failed'),
    [outboxItems]
  );

  if (connectionState === 'online' && outboxItems.length === 0) {
    return null;
  }

  const isOffline = connectionState === 'offline';
  const isReconnecting = connectionState === 'reconnecting';
  const hasConflicts = conflictItems.length > 0;
  const syncAge = formatSyncAge(lastSyncedAt, isAr);

  const toneClass = hasConflicts || isOffline
    ? 'bg-[var(--color-status-warning)]/15 border-[var(--color-status-warning)]/40 text-[var(--color-ink)]'
    : 'bg-[var(--color-surface)] border-[var(--color-ink-soft)]/30 text-[var(--color-ink)]';

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className={`rounded-2xl border px-3.5 py-2.5 text-xs shadow-2xs transition-colors ${toneClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isOffline ? (
            <CloudOff className="w-4 h-4 shrink-0 text-[var(--color-status-critical)]" />
          ) : isReconnecting ? (
            <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-[var(--color-ink)]" />
          ) : (
            <Wifi className="w-4 h-4 shrink-0 text-[var(--color-status-ok)]" />
          )}

          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="font-bold">
              {isOffline
                ? isAr
                  ? 'وضع عدم الاتصال'
                  : 'Offline Mode'
                : isReconnecting
                  ? isAr
                    ? 'جاري استعادة الاتصال…'
                    : 'Reconnecting…'
                  : isAr
                    ? 'بانتظار مزامنة إجراءات الاستقبال'
                    : 'Pending reception sync'}
            </span>
            <span className="text-[var(--color-ink-muted)]">
              • {isAr ? `آخر مزامنة: ${syncAge}` : `Last synced: ${syncAge}`}
            </span>
            {isOffline && (
              <span className="text-[var(--color-ink-muted)] hidden sm:inline">
                •{' '}
                {isAr
                  ? 'تسجيل الوصول والحجوزات تُحفظ محلياً وتُرفع تلقائياً عند عودة الشبكة'
                  : 'Check-ins & bookings save locally and sync automatically on reconnect'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {outboxItems.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-white)]/80 border border-[var(--color-ink-soft)]/30 font-semibold hover:bg-[var(--color-white)] transition-colors flex items-center gap-1"
            >
              {hasConflicts && (
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--color-status-critical)]" />
              )}
              <span>
                {isAr
                  ? `${outboxItems.length} قيد الانتظار`
                  : `${outboxItems.length} queued`}
              </span>
            </button>
          )}

          {outboxItems.length > 0 && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={isSyncingOutbox}
              className="px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3 h-3 ${isSyncingOutbox ? 'animate-spin' : ''}`} />
              <span>
                {isSyncingOutbox
                  ? isAr
                    ? 'جاري المزامنة…'
                    : 'Syncing…'
                  : isAr
                    ? 'مزامنة الآن'
                    : 'Sync now'}
              </span>
            </button>
          )}
        </div>
      </div>

      {(expanded || hasConflicts) && outboxItems.length > 0 && (
        <div className="mt-2 pt-2 border-t border-[var(--color-ink-soft)]/20 space-y-1.5">
          {outboxItems.map((item) => {
            const label =
              item.type === 'book'
                ? `${item.payload.contactName} (${item.payload.contactPhone})`
                : `${item.payload.patientLabel} → ${item.payload.to}`;
            const isItemConflict = item.status === 'conflict' || item.status === 'failed';
            return (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-[var(--color-white)]/75 px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{label}</div>
                  {item.lastError && (
                    <div
                      className={`text-[11px] truncate ${
                        isItemConflict
                          ? 'text-[var(--color-status-critical)] font-medium'
                          : 'text-[var(--color-ink-muted)]'
                      }`}
                    >
                      {item.lastError}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onDiscardItem(item.id)}
                  title={isAr ? 'تجاهل وحذف من قائمة الانتظار' : 'Dismiss queued action'}
                  className="px-2 py-1 rounded-[var(--radius-pill)] text-[11px] font-semibold text-[var(--color-ink-muted)] hover:text-[var(--color-status-critical)] hover:bg-[var(--color-status-critical)]/10 transition-colors flex items-center gap-1 shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{isAr ? 'تجاهل' : 'Dismiss'}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
