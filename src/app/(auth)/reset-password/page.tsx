'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { authClient } from '@/lib/auth/client';
import { getDictionary, type Locale } from '@/i18n';
import { getClientLocale, setClientLocale } from '@/i18n/client';

export default function ResetPasswordPage() {
  const [locale, setLocale] = useState<Locale>(() => getClientLocale());
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dict = getDictionary(locale);

  const toggleLocale = () => {
    const next: Locale = locale === 'ar' ? 'en' : 'ar';
    setLocale(next);
    setClientLocale(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      const client = authClient as unknown as {
        requestPasswordReset?: (opts: { email: string; redirectTo: string }) => Promise<{ error?: { message?: string } }>;
        forgetPassword?: (opts: { email: string; redirectTo: string }) => Promise<{ error?: { message?: string } }>;
      };
      const redirectTo = `${window.location.origin}/login`;
      const fn = client.requestPasswordReset || client.forgetPassword;
      if (fn) {
        const res = await fn({ email: email.trim(), redirectTo });
        if (res?.error?.message) {
          setError(res.error.message);
          setIsSubmitting(false);
          return;
        }
      }
      setSent(true);
    } catch {
      setError(locale === 'ar' ? 'تعذر إرسال رابط الاستعادة. حاول مرة أخرى.' : 'Could not send recovery link. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AppFrame margin>
      <NotchHeader
        title={dict.auth.resetPassword}
        controls={
          <button
            type="button"
            onClick={toggleLocale}
            className="px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        }
      />
      <main className="flex-1 flex items-center justify-center p-6">
        <ModuleCard className="w-full max-w-[420px] p-6 sm:p-8">
          <div className="text-center mb-6">
            <h1 className="text-2xl font-bold text-[var(--color-ink)] tracking-tight">
              {dict.common.appName}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--color-ink-muted)] mt-1">
              {dict.auth.resetPassword}
            </p>
          </div>

          {sent ? (
            <div className="text-center space-y-4">
              <p className="text-sm text-[var(--color-ink)]">
                {locale === 'ar'
                  ? `إذا كان هناك حساب مرتبط بـ ${email}، تم إرسال رابط إعادة تعيين كلمة المرور.`
                  : `If an account exists for ${email}, a recovery link has been sent.`}
              </p>
              <Link
                href="/login"
                className="inline-block py-2 px-6 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold text-sm shadow-xs hover:bg-[var(--color-primary-hover)] transition-colors"
              >
                {dict.common.back} — {dict.auth.signIn}
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)] mb-1">
                  {dict.auth.email}
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@clinic.com"
                  required
                  className="w-full px-4 py-2.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/40 text-sm text-[var(--color-ink)] focus:outline-2 focus:outline-[var(--color-ink)]"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold text-sm shadow-xs hover:bg-[var(--color-primary-hover)] active:scale-95 transition-all mt-2 disabled:opacity-50"
              >
                {isSubmitting ? dict.common.loading : dict.auth.submit}
              </button>

              <div className="text-center text-xs pt-2">
                <Link href="/login" className="text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] underline">
                  {dict.common.cancel}
                </Link>
              </div>
            </form>
          )}
        </ModuleCard>
      </main>
    </AppFrame>
  );
}
