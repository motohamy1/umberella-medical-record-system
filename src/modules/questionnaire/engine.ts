import type {
  IntakeQuestion,
  IntakeSubmission,
  IntakeTemplateId,
  IntakeUrgency,
} from './types';

export const INTAKE_QUESTIONS: IntakeQuestion[] = [
  {
    id: 'q-name',
    field: 'patientName',
    promptEn: 'Welcome! What is the patient’s full name?',
    promptAr: 'أهلاً بك! ما هو الاسم الكامل للمريض؟',
  },
  {
    id: 'q-complaint',
    field: 'chiefComplaint',
    promptEn: 'What is the main symptom or reason for today’s visit?',
    promptAr: 'ما هي الشكوى الرئيسية أو سبب الزيارة اليوم؟',
    quickRepliesEn: ['Routine Follow-up', 'Headache & Fatigue', 'Abdominal Pain', 'Fever / Cough'],
    quickRepliesAr: ['متابعة دورية', 'صداع وإرهاق', 'ألم بالبطن', 'حرارة / كحة'],
  },
  {
    id: 'q-duration',
    field: 'duration',
    promptEn: 'How long have these symptoms been present?',
    promptAr: 'منذ متى بدأت هذه الأعراض؟',
    quickRepliesEn: ['Today', '2–3 days', '1 week', 'More than a month'],
    quickRepliesAr: ['اليوم', '٢-٣ أيام', 'أسبوع', 'أكثر من شهر'],
  },
  {
    id: 'q-severity',
    field: 'severity',
    promptEn: 'On a scale from 1 to 10, how severe is the discomfort right now?',
    promptAr: 'على مقياس من ١ إلى ١٠، ما هي شدة الأعراض حالياً؟',
    quickRepliesEn: ['2 (Mild)', '5 (Moderate)', '8 (Severe)', '9 (Critical)'],
    quickRepliesAr: ['٢ (بسيط)', '٥ (متوسط)', '٨ (شديد)', '٩ (حرج)'],
  },
  {
    id: 'q-redflags',
    field: 'redFlags',
    promptEn: 'Any urgent warning signs (chest pain, shortness of breath, high fever, bleeding, or fainting)?',
    promptAr: 'هل توجد أي علامات خطر عاجلة (ألم بالصدر، ضيق تنفس، حرارة عالية، نزيف، أو إغماء)؟',
    quickRepliesEn: ['None', 'Shortness of breath', 'High fever', 'Severe dizziness'],
    quickRepliesAr: ['لا يوجد', 'ضيق تنفس', 'حرارة عالية', 'دوخة شديدة'],
  },
  {
    id: 'q-meds',
    field: 'medications',
    promptEn: 'Any current medications or known drug allergies?',
    promptAr: 'هل تتناول أدوية حالياً أو لديك حساسية من أي دواء؟',
    quickRepliesEn: ['No medications or allergies', 'Penicillin allergy', 'Blood pressure meds'],
    quickRepliesAr: ['لا توجد أدوية أو حساسية', 'حساسية بنسلين', 'أدوية ضغط'],
  },
];

const RED_FLAG_KEYWORDS = [
  'chest',
  'breath',
  'bleeding',
  'faint',
  'fever',
  'critical',
  'صدر',
  'تنفس',
  'نزيف',
  'إغماء',
  'حرارة',
  'حرج',
];

export function evaluateIntakeTriage(answers: {
  templateId: IntakeTemplateId;
  patientName: string;
  chiefComplaint: string;
  duration: string;
  severityRaw: string;
  redFlagsRaw: string;
  medications: string;
}): IntakeSubmission {
  const numMatch = answers.severityRaw.match(/\d+/);
  const severity = numMatch ? Math.min(10, Math.max(1, parseInt(numMatch[0], 10))) : 4;

  const lowerFlags = answers.redFlagsRaw.toLowerCase();
  const hasExplicitNone =
    lowerFlags.includes('none') || lowerFlags.includes('لا يوجد') || lowerFlags.trim() === 'no';

  const detectedFlags = hasExplicitNone
    ? []
    : RED_FLAG_KEYWORDS.filter((kw) => lowerFlags.includes(kw) || answers.chiefComplaint.toLowerCase().includes(kw));

  let urgency: IntakeUrgency = 'routine';
  let recommendedDurationMin = 15;

  if (severity >= 8 || detectedFlags.length > 0) {
    urgency = 'urgent';
    recommendedDurationMin = 25;
  } else if (severity >= 5) {
    urgency = 'priority';
    recommendedDurationMin = 20;
  }

  const flagTextEn = detectedFlags.length > 0 ? detectedFlags.join(', ') : 'None reported';
  const flagTextAr = detectedFlags.length > 0 ? answers.redFlagsRaw : 'لا توجد علامات خطر';

  return {
    id: `intake-${Date.now()}`,
    templateId: answers.templateId,
    patientName: answers.patientName.trim() || 'مريض جديد',
    patientId: null,
    chiefComplaint: answers.chiefComplaint.trim(),
    duration: answers.duration.trim(),
    severity,
    redFlags: detectedFlags.length > 0 ? [answers.redFlagsRaw] : [],
    medicationsAndAllergies: answers.medications.trim(),
    urgency,
    recommendedDurationMin,
    aiSummaryEn: `Complaint: ${answers.chiefComplaint} (${answers.duration}). Severity ${severity}/10. Red flags: ${flagTextEn}. Meds/Allergies: ${answers.medications}. Suggested slot: ${recommendedDurationMin} min.`,
    aiSummaryAr: `الشكوى: ${answers.chiefComplaint} (${answers.duration}). الشدة ${severity}/10. علامات الخطر: ${flagTextAr}. الأدوية/الحساسية: ${answers.medications}. المدة المقترحة: ${recommendedDurationMin} دقيقة.`,
    submittedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

export const INITIAL_DEMO_INTAKES: IntakeSubmission[] = [
  {
    id: 'intake-seed-1',
    templateId: 'obgyn',
    patientName: 'نادية المصري',
    patientId: null,
    chiefComplaint: 'متابعة حمل بالشهر الثامن وتورم بسيط بالقدمين',
    duration: '٣ أيام',
    severity: 4,
    redFlags: [],
    medicationsAndAllergies: 'فيتامينات حمل · لا توجد حساسية',
    urgency: 'routine',
    recommendedDurationMin: 15,
    aiSummaryEn: '3rd trimester routine check & mild ankle swelling (3 days). Severity 4/10. No red flags. Suggested slot: 15 min.',
    aiSummaryAr: 'متابعة حمل بالشهر الثامن مع تورم بسيط بالقدمين (٣ أيام). الشدة ٤/١٠. لا توجد علامات خطر. المدة المقترحة: ١٥ دقيقة.',
    submittedAt: '17:10',
  },
  {
    id: 'intake-seed-2',
    templateId: 'general',
    patientName: 'كريم منصور',
    patientId: null,
    chiefComplaint: 'دوخة مستمرة وارتفاع بضغط الدم في المنزل',
    duration: 'اليوم',
    severity: 8,
    redFlags: ['دوخة شديدة'],
    medicationsAndAllergies: 'أملوديبين 5 مجم · حساسية بنسلين',
    urgency: 'urgent',
    recommendedDurationMin: 25,
    aiSummaryEn: 'Persistent dizziness & elevated BP today. Severity 8/10. Red flag: Severe dizziness. Penicillin allergy noted. Suggested slot: 25 min.',
    aiSummaryAr: 'دوخة مستمرة وارتفاع بضغط الدم اليوم. الشدة ٨/١٠. علامة خطر: دوخة شديدة. حساسية بنسلين. المدة المقترحة: ٢٥ دقيقة.',
    submittedAt: '17:24',
  },
];
