import React from 'react';
import Link from 'next/link';

export default function PrivacyPolicyPage() {
  return (
    <main dir="rtl" className="min-h-[100dvh] bg-[var(--color-canvas)] py-10 px-4">
      <div className="max-w-2xl mx-auto p-6 sm:p-8 rounded-3xl bg-[var(--color-white)] border border-[var(--color-border-hairline)] space-y-5 text-sm text-[var(--color-ink)]">
        <div className="space-y-1">
          <div className="text-xs font-bold text-[var(--color-primary-ink)]">
            Umbrella Clinic Platform · Egypt PDPL Law 151/2020
          </div>
          <h1 className="text-2xl font-bold">سياسة الخصوصية وحماية البيانات</h1>
        </div>

        <section className="space-y-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">
          <h2 className="text-sm font-bold text-[var(--color-ink)]">1. البيانات التي نجمعها عند الحجز</h2>
          <p>
            عند حجز موعد عبر تيليجرام أو واتساب أو السكرتيرة، نجمع فقط الاسم ورقم الموبايل وتفاصيل الموعد لتنظيم الدور وإرسال التذكيرات وإشعارات التأخير. لا يتم إنشاء ملف طبي إلا بعد حضورك وإتمام الكشف بموافقة الطبيب.
          </p>
        </section>

        <section className="space-y-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">
          <h2 className="text-sm font-bold text-[var(--color-ink)]">2. تقليل البيانات وحماية السجل الطبي</h2>
          <p>
            لا يتم إرسال أي سجل طبي أو تاريخ مرضي إلى خدمات الذكاء الاصطناعي المستخدمة في فهم رسائل الحجز. كما أن رابط متابعة الدور (/status) لا يعرض أي معلومات طبية.
          </p>
        </section>

        <section className="space-y-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">
          <h2 className="text-sm font-bold text-[var(--color-ink)]">3. حقوقك بموجب قانون حماية البيانات المصري 151 لسنة 2020</h2>
          <p>
            يحق لك في أي وقت طلب الاطلاع على بياناتك، تصحيحها، سحب موافقتك على الرسائل الخارجية، أو طلب حذف بيانات التواصل الخاصة بك عبر التواصل مع إدارة العيادة.
          </p>
        </section>

        <hr className="border-[var(--color-border-grid)]" />

        <section dir="ltr" className="space-y-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">
          <h2 className="text-sm font-bold text-[var(--color-ink)]">Privacy Summary (English)</h2>
          <p>
            Booking via Telegram, WhatsApp, or clinic staff collects only your name, phone number, and appointment slot to manage scheduling, reminders, and delay notices. Medical history is never shared with booking AI models, and patient files are created only after a completed visit. You may request access, consent revocation, or deletion at any time under Egypt Law 151/2020.
          </p>
        </section>

        <div className="pt-2">
          <Link
            href="/login"
            className="text-xs font-bold text-[var(--color-primary-ink)] underline"
          >
            العودة إلى المنصة
          </Link>
        </div>
      </div>
    </main>
  );
}
