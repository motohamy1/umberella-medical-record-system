import React, { Suspense } from 'react';
import { getPublicAppointmentStatus } from '@/modules/bot/service';
import { formatCairoTime } from '@/lib/timezone';
import { Clock, MapPin, Stethoscope, AlertTriangle, CheckCircle2 } from 'lucide-react';

const STATUS_LABELS_AR: Record<string, string> = {
  booked: 'محجوز ومؤكد',
  arrived: 'تم تسجيل حضورك',
  waiting: 'في غرفة الانتظار',
  in_visit: 'داخل الكشف الآن',
  completed: 'تم الكشف',
  no_show: 'لم يتم الحضور',
  cancelled: 'تم إلغاء الموعد',
};

async function StatusContent({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const status = await getPublicAppointmentStatus(token);

  if (!status) {
    return (
      <div className="max-w-md w-full p-6 rounded-3xl bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-center space-y-2">
        <AlertTriangle className="w-8 h-8 mx-auto text-[var(--color-status-warning-ink)]" />
        <h1 className="text-lg font-bold text-[var(--color-ink)]">الرابط غير صالح أو منتهي</h1>
        <p className="text-xs text-[var(--color-ink-muted)]">
          تأكد من رابط متابعة الموعد أو تواصل مع العيادة.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-md w-full p-6 rounded-3xl bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-sm space-y-4">
      <div className="text-center space-y-1">
        <div className="text-xs font-bold text-[var(--color-primary-ink)]">{status.orgName}</div>
        <h1 className="text-xl font-bold text-[var(--color-ink)]">متابعة حالة موعدك</h1>
      </div>

      <div className="p-4 rounded-2xl bg-[var(--color-primary-soft)] text-center space-y-1">
        <div className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--color-primary-ink)]">
          <CheckCircle2 className="w-4 h-4" />
          <span>{STATUS_LABELS_AR[status.status] || status.status}</span>
        </div>
        {status.queueNumber && (
          <div className="text-2xl font-bold font-mono text-[var(--color-ink)]">
            دورك رقم #{status.queueNumber}
          </div>
        )}
      </div>

      {status.delayMin > 0 && (
        <div className="p-3 rounded-xl bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] text-xs font-bold flex items-center gap-2">
          <Clock className="w-4 h-4 shrink-0" />
          <span>يوجد تأخير حالي حوالي {status.delayMin} دقيقة — الموعد المتوقع محدث بالأسفل.</span>
        </div>
      )}

      <div className="space-y-2.5 text-xs text-[var(--color-ink)]">
        <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--color-surface)]">
          <span className="text-[var(--color-ink-muted)] inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" /> الوقت المتوقع
          </span>
          <span className="font-bold font-mono">
            {status.sessionDate} · {formatCairoTime(status.expectedStartAt, 'ar')}
          </span>
        </div>

        <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--color-surface)]">
          <span className="text-[var(--color-ink-muted)] inline-flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5" /> الطبيب
          </span>
          <span className="font-bold">{status.providerNameAr}</span>
        </div>

        <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--color-surface)]">
          <span className="text-[var(--color-ink-muted)] inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" /> الفرع
          </span>
          <span className="font-bold">{status.branchNameAr}</span>
        </div>
      </div>

      <p className="text-[11px] text-center text-[var(--color-ink-muted)]">
        صفحة متابعة فورية بدون تسجيل دخول · لا تحتوي على أي بيانات طبية.
      </p>
    </div>
  );
}

export default function PatientStatusPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <main
      dir="rtl"
      className="min-h-[100dvh] bg-[var(--color-canvas)] flex items-center justify-center p-4"
    >
      <Suspense
        fallback={
          <div className="text-xs text-[var(--color-ink-muted)]">جاري تحميل حالة الموعد...</div>
        }
      >
        <StatusContent params={params} />
      </Suspense>
    </main>
  );
}
