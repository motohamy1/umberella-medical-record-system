'use client';

/**
 * Login Page — inside AppFrame with NotchHeader (§6.1).
 * Centered ModuleCard with wordmark, pill inputs, accent button.
 * Language toggle in header. NO role selector anywhere.
 */

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { getDictionary, type Locale } from '@/i18n';
import { getClientLocale, setClientLocale } from '@/i18n/client';
import { sanitizeNextPath } from '@/lib/auth/role';
import { signInAction } from './actions';
import { authClient } from '@/lib/auth/client';

function LoginContent() {
  const searchParams = useSearchParams();
  const safeNext = sanitizeNextPath(searchParams.get('next'));
  const [locale, setLocale] = useState<Locale>(() =>
    typeof window !== 'undefined' ? getClientLocale() : 'ar'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGooglePending, setIsGooglePending] = useState(false);
  const dict = getDictionary(locale);
  const isAr = locale === 'ar';

  const handleGoogle = async () => {
    setError('');
    setIsGooglePending(true);
    try {
      const callbackUrl = safeNext
        ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`
        : `${window.location.origin}/auth/callback`;
      const { error: googleErr } = await authClient.signIn.social({
        provider: 'google',
        callbackURL: callbackUrl,
        errorCallbackURL: `${window.location.origin}/login`,
      });
      if (googleErr) {
        setError(
          googleErr.message ||
            (isAr
              ? 'تسجيل الدخول عبر Google غير متاح حالياً.'
              : 'Google sign-in is not available right now.')
        );
        setIsGooglePending(false);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذر تسجيل الدخول عبر Google.'
            : 'Google sign-in failed.'
      );
      setIsGooglePending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError(
        isAr
          ? 'يرجى إدخال البريد الإلكتروني وكلمة المرور.'
          : 'Please fill in both email and password.'
      );
      return;
    }
    setIsSubmitting(true);
    setError('');
    const formData = new FormData();
    formData.set('email', email);
    formData.set('password', password);
    if (safeNext) {
      formData.set('next', safeNext);
    }
    const result = await signInAction(formData);
    if (result?.error) {
      setError(result.error);
      setIsSubmitting(false);
    }
  };

  const toggleLocale = () => {
    const next: Locale = locale === 'en' ? 'ar' : 'en';
    setLocale(next);
    setClientLocale(next);
  };

  return (
    <div dir={locale === 'ar' ? 'rtl' : 'ltr'}>
      <AppFrame margin>
        <NotchHeader
          title={dict.auth.signIn}
          controls={
            <button
              type="button"
              onClick={toggleLocale}
              className="px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-[var(--color-ink)] text-xs font-semibold hover:bg-[var(--color-white)] transition-colors"
            >
              {locale === 'en' ? 'العربية' : 'English'}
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
                {dict.auth.signIn}
              </p>
            </div>

            {error && (
              <div className="mb-4 p-3 text-xs rounded-xl bg-[var(--color-status-critical)]/15 border border-[var(--color-status-critical)]/40 text-[var(--color-ink)]">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogle}
              disabled={isGooglePending || isSubmitting}
              className="w-full py-2.5 px-4 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] font-bold text-sm shadow-xs hover:bg-[var(--color-primary-hover)] active:scale-95 transition-all flex items-center justify-center gap-2.5 disabled:opacity-60"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.98h5.24c-.23 1.48-1.69 4.35-5.24 4.35-3.15 0-5.72-2.61-5.72-5.83s2.57-5.83 5.72-5.83c1.8 0 3 .77 3.69 1.43l2.51-2.42C16.77 4.28 14.68 3.4 12.18 3.4 7.1 3.4 3 7.5 3 12.6s4.1 9.2 9.18 9.2c5.3 0 8.81-3.73 8.81-8.98 0-.6-.06-1.06-.14-1.72z"
                />
              </svg>
              <span>
                {isGooglePending
                  ? isAr
                    ? 'جاري التحويل إلى Google…'
                    : 'Connecting to Google…'
                  : isAr
                    ? 'المتابعة باستخدام Google'
                    : 'Continue with Google'}
              </span>
            </button>

            <div className="relative my-5 flex items-center">
              <div className="flex-1 border-t border-[var(--color-ink-soft)]/25" />
              <span className="px-3 text-[11px] font-medium text-[var(--color-ink-muted)]">
                {isAr ? 'أو بالبريد الإلكتروني' : 'or continue with email'}
              </span>
              <div className="flex-1 border-t border-[var(--color-ink-soft)]/25" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)] mb-1">
                  {dict.auth.email}
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="doctor@nilecare.clinic"
                  required
                  className="w-full px-4 py-2.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/40 text-sm text-[var(--color-ink)] focus:outline-2 focus:outline-[var(--color-ink)] transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)] mb-1">
                  {dict.auth.password}
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full px-4 py-2.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/40 text-sm text-[var(--color-ink)] focus:outline-2 focus:outline-[var(--color-ink)] transition-all"
                />
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <Link
                  href="/reset-password"
                  className="text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] underline"
                >
                  {dict.auth.forgotPassword}
                </Link>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || isGooglePending}
                className="w-full py-2.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-ink-soft)]/40 text-[var(--color-ink)] font-semibold text-sm hover:bg-[var(--color-white)] active:scale-95 transition-all mt-2 disabled:opacity-60"
              >
                {isSubmitting
                  ? isAr
                    ? 'جاري تسجيل الدخول…'
                    : 'Signing in…'
                  : dict.auth.submit}
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-[var(--color-ink-soft)]/20 text-center text-xs text-[var(--color-ink-muted)]">
              <span>{isAr ? 'تحتاج إلى حساب جديد؟ ' : 'Need an account? '}</span>
              <Link href="/signup" className="text-[var(--color-ink)] font-semibold underline">
                {dict.auth.createAccount}
              </Link>
            </div>
          </ModuleCard>
        </main>
      </AppFrame>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
