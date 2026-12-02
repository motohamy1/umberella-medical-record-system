'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Building2, CheckCircle2, ShieldCheck, UserCheck } from 'lucide-react';
import { acceptStaffInvitationAction, stashPendingInviteCookieAction } from '@/modules/team/actions';
import type { InvitationPreview } from '@/modules/team/repository';

const ROLE_LABELS: Record<string, { ar: string; en: string }> = {
  owner: { ar: 'مالك العيادة', en: 'Clinic Owner' },
  doctor: { ar: 'طبيب مشارك', en: 'Associate Doctor' },
  admin: { ar: 'مدير فرع', en: 'Branch Manager' },
  secretary: { ar: 'سكرتارية / استقبال', en: 'Secretary / Reception' },
  nurse: { ar: 'تمريض', en: 'Nurse' },
};

export function InviteAcceptClient({
  rawToken,
  preview,
  isSignedIn,
  userEmail,
}: {
  rawToken: string;
  preview: InvitationPreview | null;
  isSignedIn: boolean;
  userEmail: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!preview) {
    return (
      <div className="max-w-md w-full rounded-[24px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-7 shadow-sm text-center space-y-3">
        <h1 className="text-lg font-bold text-[var(--color-ink)]">الرابط غير صالح / Invalid Invitation</h1>
        <p className="text-xs text-[var(--color-ink-muted)]">
          تأكد من رابط الدعوة أو اطلب من الطبيب إرسال دعوة جديدة.
        </p>
        <Link
          href="/login"
          className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
        >
          تسجيل الدخول / Sign In
        </Link>
      </div>
    );
  }

  const isActive = preview.status === 'pending';
  const roleLabel = ROLE_LABELS[preview.role] || { ar: preview.role, en: preview.role };

  const handleAccept = async () => {
    setBusy(true);
    setError(null);
    const res = await acceptStaffInvitationAction(rawToken);
    setBusy(false);
    if (res.success) {
      router.replace('/clinic');
    } else {
      setError(res.error || 'Failed to accept invitation');
    }
  };

  const handleSignInRedirect = async () => {
    setBusy(true);
    await stashPendingInviteCookieAction(rawToken);
    router.push(`/login?next=${encodeURIComponent(`/invite/${rawToken}`)}`);
  };

  return (
    <div
      dir="rtl"
      className="max-w-md w-full rounded-[24px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-7 shadow-sm space-y-5"
    >
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] flex items-center justify-center shrink-0">
          <Building2 className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-[var(--color-primary-ink)]">دعوة فريق العمل</div>
          <h1 className="text-lg font-bold text-[var(--color-ink)] truncate">{preview.orgName}</h1>
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[var(--color-ink-muted)]">الاسم المدعو</span>
          <span className="font-bold text-[var(--color-ink)]">{preview.inviteeName}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--color-ink-muted)]">الصلاحية</span>
          <span className="px-2.5 py-0.5 rounded-full bg-[var(--color-accent)] font-bold text-[var(--color-ink)]">
            {roleLabel.ar} · {roleLabel.en}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--color-ink-muted)]">نطاق الفروع</span>
          <span className="font-semibold text-[var(--color-ink)]">
            {preview.branchScopeIds ? `${preview.branchScopeIds.length} فرع محدد` : 'كل الفروع'}
          </span>
        </div>
      </div>

      {!isActive ? (
        <div className="p-3.5 rounded-xl bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] text-xs font-semibold text-center">
          {preview.status === 'accepted'
            ? 'تم قبول هذه الدعوة بالفعل.'
            : 'انتهت صلاحية هذه الدعوة أو تم إلغاؤها.'}
        </div>
      ) : isSignedIn ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-[var(--color-ink-muted)]">
            <ShieldCheck className="w-4 h-4 text-[var(--color-status-success-ink)] shrink-0" />
            <span>
              مسجل الدخول بحساب: <strong className="text-[var(--color-ink)]">{userEmail}</strong>
            </span>
          </div>
          {error && (
            <div className="p-3 rounded-xl bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
              {error}
            </div>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleAccept}
            className="w-full py-3 rounded-xl bg-[var(--color-primary)] text-[var(--color-on-primary)] text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-[var(--color-primary-hover)] cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{busy ? 'جاري الانضمام...' : 'قبول الدعوة والدخول للعيادة'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed">
            سجّل الدخول بحساب Google أو البريد الإلكتروني الخاص بك لإتمام الانضمام للعيادة.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleSignInRedirect}
            className="w-full py-3 rounded-xl bg-[var(--color-ink)] text-[var(--color-white)] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <UserCheck className="w-4 h-4" />
            <span>تسجيل الدخول لقبول الدعوة</span>
          </button>
        </div>
      )}
    </div>
  );
}
