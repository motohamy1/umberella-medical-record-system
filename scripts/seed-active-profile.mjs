import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required in environment (.env).');
  process.exit(1);
}

const sql = neon(databaseUrl);

const CAIRO_OFFSET = '+02:00';

function getCairoTodayKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftDateKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function weekdayOfDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function cairoIso(dateKey, hh, mm = 0) {
  return `${dateKey}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00${CAIRO_OFFSET}`;
}

function addMinutesIso(isoStr, minutes) {
  return new Date(new Date(isoStr).getTime() + minutes * 60_000).toISOString();
}

const PATIENTS_FIXTURES = [
  {
    idx: 1,
    name: 'مريم أحمد محمود',
    age: 31,
    dob: '1995-04-12',
    phoneSuffix: '101',
    status: 'Critical',
    primaryConcern: 'متابعة حمل عالية الخطورة - ارتفاع ضغط الدم الحملي (الأسبوع ٣٤)',
    socialHistory: 'غير مدخنة، ولادة قيصرية سابقة واحدة، تقيم بالمنصورة',
    carePlan: 'متابعة ضغط الدم يومياً، ألدوميت 250 مجم مرتين، سونار دوبلر كل أسبوعين، تجنب المسكنات NSAIDs',
    visitTitle: 'متابعة ضغط الحمل - الأسبوع ٣٤',
    visitReason: 'تورم خفيف بالقدمين وارتفاع طفيف بالضغط (145/92)',
    visitNotes: 'نبض الجنين منتظم 144 ن/د، حركة الجنين جيدة، تقييم دوبلر الحبل السري طبيعي.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '145/92', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '86', unit: 'bpm' },
      { metric: 'weight', label: 'Weight', value: '74', unit: 'kg' },
      { metric: 'oxygen', label: 'SpO2', value: '98', unit: '%' },
    ],
    meds: [
      { name: 'Aldomet', strength: '250mg', dosesPerDay: 2, instructions: 'قرص صباحاً ومساءً لضبط الضغط' },
      { name: 'Feroglobin', strength: 'Capsules', dosesPerDay: 1, instructions: 'كبسولة واحدة بعد الغداء يومياً' },
      { name: 'Calcium + Vit D3', strength: '600mg', dosesPerDay: 1, instructions: 'قرص مساءً بعد العشاء' },
    ],
    labs: [
      { testName: 'Hemoglobin (CBC)', value: '11.4', unit: 'g/dL', low: 11.5, high: 15.0, status: 'borderline' },
      { testName: 'Urine Protein (Spot)', value: '+1', unit: 'dipstick', low: null, high: null, status: 'abnormal' },
    ],
    imaging: {
      modality: 'Obstetric Ultrasound',
      title: 'سونار متابعة ونمو الجنين + دوبلر',
      reportText: 'Single viable fetus in cephalic presentation. Estimated fetal weight 2280g. Normal amniotic fluid index (AFI 13 cm). Normal umbilical artery Doppler.',
    },
    allergies: [
      { substance: 'Penicillin', reaction: 'طفح جلدي شديد وضيق تنفس', severity: 'severe' },
      { substance: 'NSAIDs (Ibuprofen)', reaction: 'تهيج شديد بالمعدة', severity: 'moderate' },
    ],
  },
  {
    idx: 2,
    name: 'سارة حسن علي',
    age: 27,
    dob: '1999-08-21',
    phoneSuffix: '102',
    status: 'Stable',
    primaryConcern: 'متابعة حمل طبيعي - الثلث الثاني (الأسبوع ٢٢)',
    socialHistory: 'حمل أول، تعمل مهندسة برمجيات، التزام منتظم بالفيتامينات',
    carePlan: 'الاستمرار على الفيتامينات والحديد، عمل سونار رباعي الأبعاد بعد أسبوعين',
    visitTitle: 'متابعة الحمل الروتينية',
    visitReason: 'فحص دوري بالشهر الخامس واطمئنان على حركة الجنين',
    visitNotes: 'القياسات مطابقة تماماً لعمر الحمل، الضغط مستقر 115/75.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '115/75', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '78', unit: 'bpm' },
      { metric: 'weight', label: 'Weight', value: '63', unit: 'kg' },
    ],
    meds: [
      { name: 'Folic Acid', strength: '5mg', dosesPerDay: 1, instructions: 'قرص يومياً صباحاً' },
      { name: 'Osteocare', strength: 'Tablets', dosesPerDay: 1, instructions: 'قرص بعد الغداء' },
    ],
    labs: [
      { testName: 'Hemoglobin (CBC)', value: '12.1', unit: 'g/dL', low: 11.5, high: 15.0, status: 'normal' },
    ],
    imaging: {
      modality: '4D Fetal Scan',
      title: 'سونار تفصيلي لسلامة الأعضاء',
      reportText: 'Normal fetal anatomy survey at 22 weeks. Placenta anterior high. Normal cardiac four-chamber view.',
    },
    allergies: [],
  },
  {
    idx: 3,
    name: 'نور الهدى مصطفى',
    age: 34,
    dob: '1992-01-19',
    phoneSuffix: '103',
    status: 'Needs review',
    primaryConcern: 'سكري الحمل - متابعة سكر صائم وفاطر (الأسبوع ٢٨)',
    socialHistory: 'ولادتان سابقتان، تاريخ عائلي لمرض السكري من النوع الثاني',
    carePlan: 'نظام غذائي قليل الكربوهيدرات البسيطة، متابعة قراءات السكر 4 مرات يومياً، جلوكوفاج 500 مجم',
    visitTitle: 'مراجعة تحاليل منحنى السكر OGTT',
    visitReason: 'ارتفاع طفيف بسكر الصائم (104 مجم/دل)',
    visitNotes: 'تم تعديل الجدول الغذائي ووصف متابعة أسبوعية لقياسات النمو.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '122/78', unit: 'mmHg' },
      { metric: 'glucose', label: 'Blood Glucose', value: '104', unit: 'mg/dL' },
      { metric: 'weight', label: 'Weight', value: '79', unit: 'kg' },
    ],
    meds: [
      { name: 'Glucophage', strength: '500mg', dosesPerDay: 2, instructions: 'قرص وسط الغداء والعشاء' },
      { name: 'Ferrotron', strength: 'Capsules', dosesPerDay: 1, instructions: 'كبسولة يومياً' },
    ],
    labs: [
      { testName: 'Fasting Blood Glucose', value: '104', unit: 'mg/dL', low: 70, high: 95, status: 'abnormal' },
      { testName: 'HbA1c', value: '6.1', unit: '%', low: 4.0, high: 5.7, status: 'borderline' },
    ],
    imaging: {
      modality: 'Obstetric Ultrasound',
      title: 'سونار تقييم السائل الأمنيوسي ووزن الجنين',
      reportText: 'Appropriate fetal growth for 28 weeks. Mildly upper-normal AFI (17 cm). Normal fetal activity.',
    },
    allergies: [
      { substance: 'Sulfa Drugs', reaction: 'حكة واحمرار جلدي', severity: 'mild' },
    ],
  },
  {
    idx: 4,
    name: 'دينا طارق إبراهيم',
    age: 29,
    dob: '1997-11-04',
    phoneSuffix: '104',
    status: 'Stable',
    primaryConcern: 'استشارة تأخر حمل أولي ومتابعة التبويض',
    socialHistory: 'متزوجة منذ عام ونصف، دورتها منتظمة غالباً',
    carePlan: 'متابعة التبويض بالسونار المهبلي في اليوم 12 من الدورة + تحليل AMH وTSH',
    visitTitle: 'متابعة التبويض بالسونار',
    visitReason: 'فحص حجم البويضة باليوم ١٢',
    visitNotes: 'بويضة ناضجة بالمبيض الأيمن مقاس 19 مم، سمك بطانة الرحم 9.5 مم ممتاز.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '112/72', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '74', unit: 'bpm' },
      { metric: 'weight', label: 'Weight', value: '60', unit: 'kg' },
    ],
    meds: [
      { name: 'Folic Acid', strength: '5mg', dosesPerDay: 1, instructions: 'قرص يومياً' },
      { name: 'Utrogestan', strength: '200mg', dosesPerDay: 1, instructions: 'قرص مساءً بعد التبويض' },
    ],
    labs: [
      { testName: 'TSH', value: '2.1', unit: 'mIU/L', low: 0.4, high: 4.0, status: 'normal' },
      { testName: 'Prolactin', value: '14.5', unit: 'ng/mL', low: 4.0, high: 23.0, status: 'normal' },
    ],
    imaging: {
      modality: 'Pelvic Ultrasound',
      title: 'سونار حوض لمتابعة التبويض',
      reportText: 'Dominant follicle in right ovary measuring 19.2 mm. Trilaminar endometrium thickness 9.5 mm. No free fluid.',
    },
    allergies: [],
  },
  {
    idx: 5,
    name: 'ياسمين خالد السيد',
    age: 26,
    dob: '2000-03-15',
    phoneSuffix: '105',
    status: 'Needs review',
    primaryConcern: 'آلام أسفل البطن خلال الثلث الأول (الأسبوع ١٠)',
    socialHistory: 'حمل أول، مجهود بدني مرتفع مؤخراً',
    carePlan: 'راحة تامة لمدة أسبوع، مثبتات حمل يومياً، تجنب حمل الأشياء الثقيلة ومراجعة فورية لو ظهر نزيف',
    visitTitle: 'كشف طارئ - مغص أسفل البطن',
    visitReason: 'تقلصات متقطعة أسفل البطن بدون نزيف',
    visitNotes: 'كيس الحمل داخل الرحم والنبض إيجابي وقوي 162 ن/د، عنق الرحم مغلق.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '108/68', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '90', unit: 'bpm' },
      { metric: 'weight', label: 'Weight', value: '58', unit: 'kg' },
    ],
    meds: [
      { name: 'Duphaston', strength: '10mg', dosesPerDay: 2, instructions: 'قرص كل 12 ساعة بانتظام' },
      { name: 'Spasmo-Digestin', strength: 'Tablets', dosesPerDay: 2, instructions: 'عند اللزوم للمغص' },
    ],
    labs: [
      { testName: 'Hemoglobin (CBC)', value: '10.6', unit: 'g/dL', low: 11.5, high: 15.0, status: 'borderline' },
    ],
    imaging: {
      modality: 'Obstetric Ultrasound',
      title: 'سونار اطمئنان بالثلث الأول',
      reportText: 'Single intrauterine gestational sac with positive fetal cardiac activity (FHR 162 bpm). CRL consistent with 10w2d. Small subchorionic hematoma noted (8mm).',
    },
    allergies: [
      { substance: 'Latex', reaction: 'حساسية تلامسية', severity: 'mild' },
    ],
  },
  {
    idx: 6,
    name: 'رانيا عبد الرحمن',
    age: 38,
    dob: '1988-09-29',
    phoneSuffix: '106',
    status: 'Stable',
    primaryConcern: 'تضخم ليفي حميد بالرحم - متابعة دورية كل 6 أشهر',
    socialHistory: 'أم لثلاثة أطفال، لا توجد أمراض مزمنة',
    carePlan: 'متابعة بالسونار بعد 6 أشهر، مكملات الحديد لتجنب الأنيميا الناتجة عن غزارة الدورة',
    visitTitle: 'متابعة الورم الليفي',
    visitReason: 'مراجعة حجم الورم الليفي ونسبة الهيموجلوبين',
    visitNotes: 'ثبات في حجم الورم الليفي (2.4 سم) بدون نمو ملحوظ وتحسن نسبة الهيموجلوبين.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '124/80', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '76', unit: 'bpm' },
      { metric: 'temp', label: 'Temperature', value: '36.8', unit: '°C' },
    ],
    meds: [
      { name: 'Tardyferon', strength: '80mg', dosesPerDay: 1, instructions: 'قرص واحد بعد الغداء لمدة 3 شهور' },
    ],
    labs: [
      { testName: 'Serum Ferritin', value: '32', unit: 'ng/mL', low: 15, high: 150, status: 'normal' },
    ],
    imaging: {
      modality: 'Pelvic Ultrasound',
      title: 'سونار رحم ومبايض',
      reportText: 'Anteverted uterus with stable 24mm intramural fibroid. Both ovaries normal. Endometrial thickness 7mm.',
    },
    allergies: [],
  },
  {
    idx: 7,
    name: 'هدير محمد فتحي',
    age: 24,
    dob: '2002-06-08',
    phoneSuffix: '107',
    status: 'New',
    primaryConcern: 'كشف متابعة حمل جديد بالشهر الثالث',
    socialHistory: 'حمل أول، تشعر بغثيان صباحي خفيف',
    carePlan: 'مضاد للغثيان قبل النوم، حمض الفوليك بانتظام، تحاليل بداية الحمل الكاملة',
    visitTitle: 'زيارة التأسيس والمتابعة الأولى',
    visitReason: 'تأكيد نبض الجنين وفتح ملف الحمل',
    visitNotes: 'تم سماع النبض وطمأنة الأم وشرح علامات الخطر.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '110/70', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '82', unit: 'bpm' },
      { metric: 'weight', label: 'Weight', value: '55', unit: 'kg' },
    ],
    meds: [
      { name: 'Navoproxin', strength: 'Tablets', dosesPerDay: 1, instructions: 'قرص قبل النوم للغثيان' },
      { name: 'Folic Acid', strength: '5mg', dosesPerDay: 1, instructions: 'قرص صباحاً' },
    ],
    labs: [
      { testName: 'Hemoglobin (CBC)', value: '11.8', unit: 'g/dL', low: 11.5, high: 15.0, status: 'normal' },
    ],
    imaging: null,
    allergies: [],
  },
  {
    idx: 8,
    name: 'آية سامي الشناوي',
    age: 32,
    dob: '1994-12-17',
    phoneSuffix: '108',
    status: 'Needs review',
    primaryConcern: 'متابعة أنيميا الحمل ونقص الحديد (الأسبوع ٣٠)',
    socialHistory: 'ولادة طبيعية سابقة، تعاني من دوخة وإجهاد',
    carePlan: 'رفع جرعة الحديد أو جلسات حديد وريدي لو لم يرتفع الهيموجلوبين خلال أسبوعين',
    visitTitle: 'مراجعة صورة الدم وتحديد جرعة الحديد',
    visitReason: 'إرهاق عام وهبوط الهيموجلوبين إلى 9.4',
    visitNotes: 'نوصي بجلسة حديد وريدي (Ferinject) بعد أسبوع حال عدم الاستجابة.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '105/65', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '94', unit: 'bpm' },
      { metric: 'oxygen', label: 'SpO2', value: '97', unit: '%' },
    ],
    meds: [
      { name: 'Haemajet', strength: '100mg', dosesPerDay: 2, instructions: 'كبسولة قبل الغداء وقبل العشاء بساعة' },
    ],
    labs: [
      { testName: 'Hemoglobin (CBC)', value: '9.4', unit: 'g/dL', low: 11.5, high: 15.0, status: 'critical' },
      { testName: 'Serum Ferritin', value: '9', unit: 'ng/mL', low: 15, high: 150, status: 'abnormal' },
    ],
    imaging: {
      modality: 'Obstetric Ultrasound',
      title: 'سونار نمو الجنين (الأسبوع ٣٠)',
      reportText: 'Normal fetal growth at 30 weeks. EFW 1540g. Normal biophysical profile score 8/8.',
    },
    allergies: [
      { substance: 'Aspirin (High Dose)', reaction: 'نزيف أنفي خفيف', severity: 'moderate' },
    ],
  },
  {
    idx: 9,
    name: 'منة الله علاء',
    age: 28,
    dob: '1998-05-23',
    phoneSuffix: '109',
    status: 'Stable',
    primaryConcern: 'متابعة تكيس المبايض وتنظيم الدورة الشهرية',
    socialHistory: 'غير متزوجة، ترغب في تنظيم الدورة وتحسين الوزن',
    carePlan: 'نظام غذائي متوازن وممارسة المشي يومياً + متابعة هرمونات بعد 3 أشهر',
    visitTitle: 'استشارة تنظيم الدورة الشهرية',
    visitReason: 'تأخر الدورة الشهرية وعدم انتظامها',
    visitNotes: 'التحسن ملحوظ مقارنة بالزيارة السابقة مع نقص 4 كجم في الوزن.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '118/76', unit: 'mmHg' },
      { metric: 'weight', label: 'Weight', value: '71', unit: 'kg' },
    ],
    meds: [
      { name: 'Glucophage XR', strength: '750mg', dosesPerDay: 1, instructions: 'قرص بعد العشاء' },
      { name: 'Inofolic', strength: 'Sachet', dosesPerDay: 1, instructions: 'كيس يذاب في ماء يومياً' },
    ],
    labs: [
      { testName: 'LH / FSH Ratio', value: '1.8', unit: 'ratio', low: 0.5, high: 2.0, status: 'borderline' },
    ],
    imaging: null,
    allergies: [],
  },
  {
    idx: 10,
    name: 'نهى شريف الجندي',
    age: 35,
    dob: '1991-02-11',
    phoneSuffix: '110',
    status: 'Stable',
    primaryConcern: 'متابعة ما بعد الولادة القيصرية وتحديد وسيلة تنظيم الأسرة',
    socialHistory: 'طفلان، ولادة قيصرية منذ 40 يوماً',
    carePlan: 'الجرح التئم تماماً، تم الاتفاق على تركيب اللولب النحاسي في خامس يوم للدورة القادمة',
    visitTitle: 'فحص الأربعين بعد القيصرية',
    visitReason: 'الاطمئنان على التئام الجرح ومناقشة وسائل منع الحمل',
    visitNotes: 'الرحم عاد لحجمه الطبيعي والتئام الجرح ممتاز.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '120/78', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '76', unit: 'bpm' },
      { metric: 'weight', label: 'Weight', value: '68', unit: 'kg' },
    ],
    meds: [
      { name: 'Calcium + Vit D3', strength: '600mg', dosesPerDay: 1, instructions: 'قرص يومياً أثناء الرضاعة' },
    ],
    labs: [
      { testName: 'Hemoglobin (CBC)', value: '11.6', unit: 'g/dL', low: 11.5, high: 15.0, status: 'normal' },
    ],
    imaging: null,
    allergies: [],
  },
  {
    idx: 11,
    name: 'إسراء أشرف كامل',
    age: 30,
    dob: '1996-07-02',
    phoneSuffix: '111',
    status: 'Stable',
    primaryConcern: 'متابعة حمل بالشهر الثامن (الأسبوع ٣٢) - تخطيط الولادة',
    socialHistory: 'حمل ثانٍ، ترغب في ولادة طبيعية إن أمكن',
    carePlan: 'متابعة أسبوعية من الأسبوع ٣٦، عمل مسحة GBS عند الأسبوع ٣٥',
    visitTitle: 'متابعة الحمل - الأسبوع ٣٢',
    visitReason: 'الاطمئنان على وضع الرأس وتغذية الجنين',
    visitNotes: 'رأس الجنين متجه لأسفل، المشيمة بعيدة عن عنق الرحم.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '116/74', unit: 'mmHg' },
      { metric: 'weight', label: 'Weight', value: '72', unit: 'kg' },
    ],
    meds: [
      { name: 'Pregnacare Max', strength: 'Tablets', dosesPerDay: 1, instructions: 'قرص مع وجبة الغداء' },
    ],
    labs: [
      { testName: 'Urine Culture', value: 'No Growth', unit: 'CFU/mL', low: null, high: null, status: 'normal' },
    ],
    imaging: {
      modality: 'Obstetric Ultrasound',
      title: 'سونار الشهر الثامن',
      reportText: 'Single live fetus, cephalic presentation, posterior high placenta, EFW 1950g, AFI normal.',
    },
    allergies: [],
  },
  {
    idx: 12,
    name: 'فاطمة الزهراء ناصر',
    age: 25,
    dob: '2001-10-14',
    phoneSuffix: '112',
    status: 'Needs review',
    primaryConcern: 'عدوى المسالك البولية أثناء الحمل (الأسبوع ١٨)',
    socialHistory: 'حمل أول، حرقان خفيف بالبول',
    carePlan: 'مضاد حيوي آمن للحمل لمدة 7 أيام، شرب 3 لتر ماء يومياً، إعادة تحليل البول بعد أسبوع',
    visitTitle: 'علاج التهاب المسالك البولية',
    visitReason: 'ظهور صديد بتحليل البول (Pus cells 30-35)',
    visitNotes: 'تم وصف مضاد حيوي آمن ومراجعة النتيجة الأسبوع القادم.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '114/70', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '80', unit: 'bpm' },
    ],
    meds: [
      { name: 'Cefixime (Suprax)', strength: '400mg', dosesPerDay: 1, instructions: 'قرص واحد يومياً لمدة 7 أيام' },
      { name: 'Urinary Alkalizer', strength: 'Sachet', dosesPerDay: 2, instructions: 'فوار في نصف كوب ماء' },
    ],
    labs: [
      { testName: 'Urine Pus Cells', value: '32', unit: '/HPF', low: 0, high: 5, status: 'abnormal' },
    ],
    imaging: null,
    allergies: [],
  },
  {
    idx: 13,
    name: 'شروق وائل بدر',
    age: 33,
    dob: '1993-01-27',
    phoneSuffix: '113',
    status: 'Stable',
    primaryConcern: 'كشف التهابات نسائية متكررة وفحص عنق الرحم',
    socialHistory: 'متزوجة، أم لطفل واحد',
    carePlan: 'الالتزام بالعلاج الموضعي، تجنب الغسول القلوي، متابعة عند اللزوم',
    visitTitle: 'كشف وفحص نسائي',
    visitReason: 'إفرازات متكررة بدون حرارة',
    visitNotes: 'تم أخذ مسحة والفحص مطمئن.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '118/75', unit: 'mmHg' },
      { metric: 'weight', label: 'Weight', value: '64', unit: 'kg' },
    ],
    meds: [
      { name: 'Gyno-Daktarin', strength: 'Ovules', dosesPerDay: 1, instructions: 'لبوس مهبلي قبل النوم لمدة 7 ليالٍ' },
    ],
    labs: [
      { testName: 'Pap Smear Cytology', value: 'Negative', unit: 'NILM', low: null, high: null, status: 'normal' },
    ],
    imaging: null,
    allergies: [],
  },
  {
    idx: 14,
    name: 'ندى هاني صلاح',
    age: 29,
    dob: '1997-09-05',
    phoneSuffix: '114',
    status: 'Stable',
    primaryConcern: 'متابعة خمول الغدة الدرقية مع الحمل (الأسبوع ١٦)',
    socialHistory: 'تتناول التروكسين منذ 3 سنوات',
    carePlan: 'ضبط جرعة التروكسين وإعادة تحليل TSH شهرياً طوال فترة الحمل',
    visitTitle: 'ضبط جرعة الغدة الدرقية',
    visitReason: 'مراجعة تحليل TSH للثلث الثاني',
    visitNotes: 'النتيجة 2.3 مجم مثالية للحمل، يستمر على نفس الجرعة.',
    vitals: [
      { metric: 'pressure', label: 'Blood Pressure', value: '115/74', unit: 'mmHg' },
      { metric: 'pulse', label: 'Heart Rate', value: '75', unit: 'bpm' },
      { metric: 'weight', label: 'Weight', value: '62', unit: 'kg' },
    ],
    meds: [
      { name: 'Eltroxin', strength: '100mcg', dosesPerDay: 1, instructions: 'قرص على الريق قبل الإفطار بنصف ساعة' },
    ],
    labs: [
      { testName: 'TSH', value: '2.3', unit: 'mIU/L', low: 0.2, high: 3.0, status: 'normal' },
    ],
    imaging: null,
    allergies: [
      { substance: 'Codeine', reaction: 'دوار شديد وقيء', severity: 'mild' },
    ],
  },
];

const UNLINKED_CONTACTS = [
  { idx: 15, name: 'سلمى وليد عبد الله', phoneSuffix: '215', complaint: 'كشف متابعة حمل أول مرة' },
  { idx: 16, name: 'حبيبة عماد راشد', phoneSuffix: '216', complaint: 'تأخر دورة واستشارة سونار' },
  { idx: 17, name: 'طارق نبيل حسان', phoneSuffix: '217', complaint: 'كشف لابنته لينا - اضطراب الدورة', dependentName: 'لينا طارق (ابنة)', dependentRelation: 'child' },
  { idx: 18, name: 'تسنيم عمرو زكي', phoneSuffix: '218', complaint: 'استفسار عن باقة المتابعة وحجز مبدئي' },
];

async function cleanupPreviousSeed(orgId, seedPrefix) {
  const likePattern = `${seedPrefix}%`;
  await sql.query(`DELETE FROM notification_logs WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM pending_actions WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM bot_messages WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM bot_conversations WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM appointments WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM care_events WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM allergies WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM imaging_studies WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM lab_results WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM medications WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM vital_observations WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM visits WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM contacts WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM patients WHERE org_id = $1 AND id LIKE $2`, [orgId, likePattern]);
  await sql.query(`DELETE FROM working_hours WHERE org_id = $1 AND id LIKE $2`, [orgId, `wh-${seedPrefix}%`]);
  await sql.query(`DELETE FROM visit_types WHERE org_id = $1 AND id LIKE $2`, [orgId, `vt-${seedPrefix}%`]);
}

async function seedOrganization(org, orgIndex, todayKey) {
  const orgTag = org.id.replace(/[^a-z0-9]/gi, '').slice(-6);
  const seedPrefix = `seedv3-${orgTag}-`;

  await cleanupPreviousSeed(org.id, seedPrefix);

  const branchRows = await sql.query(
    `SELECT id, name_ar, name_en FROM branches WHERE org_id = $1 AND is_active = true ORDER BY created_at ASC LIMIT 1`,
    [org.id]
  );
  const providerRows = await sql.query(
    `SELECT id, display_name_ar, display_name_en FROM providers WHERE org_id = $1 AND is_active = true ORDER BY created_at ASC LIMIT 1`,
    [org.id]
  );
  if (branchRows.length === 0 || providerRows.length === 0) {
    console.warn(`[skip] Org ${org.id} (${org.name}) missing active branch or provider.`);
    return null;
  }

  const branch = branchRows[0];
  const provider = providerRows[0];
  const doctorActor = provider.display_name_ar || provider.display_name_en || 'Dr. Clinic';

  await sql.query(
    `INSERT INTO provider_branches (org_id, provider_id, branch_id)
     VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [org.id, provider.id, branch.id]
  );

  // Ensure additional Ultrasound visit type + find consultation & followup visit types
  const usVisitTypeId = `vt-${seedPrefix}us`;
  await sql.query(
    `INSERT INTO visit_types (id, org_id, provider_id, name_ar, name_en, duration_min, price_egp, color, requires_prior_visit, bookable_by_bot, is_active)
     VALUES ($1, $2, NULL, $3, $4, 20, 350, '#00C2CB', false, true, true)
     ON CONFLICT (id) DO NOTHING`,
    [usVisitTypeId, org.id, 'سونار / فحص', 'Ultrasound Exam']
  );

  const vtRows = await sql.query(
    `SELECT id, name_ar, duration_min, price_egp, requires_prior_visit FROM visit_types WHERE org_id = $1 AND is_active = true ORDER BY created_at ASC`,
    [org.id]
  );
  const consultVt = vtRows.find((v) => !v.requires_prior_visit && v.id !== usVisitTypeId) || vtRows[0];
  const followupVt = vtRows.find((v) => v.requires_prior_visit) || consultVt;
  const usVt = vtRows.find((v) => v.id === usVisitTypeId) || consultVt;

  // Ensure working hours cover Sat-Thu (16:00-22:00) so today + tomorrow always have active shifts
  const existingWh = await sql.query(
    `SELECT weekday, start_time, end_time FROM working_hours WHERE org_id = $1 AND branch_id = $2 AND provider_id = $3 AND is_active = true`,
    [org.id, branch.id, provider.id]
  );
  const todayWd = weekdayOfDateKey(todayKey);
  const targetWeekdays = [6, 0, 1, 2, 3, 4];
  if (!targetWeekdays.includes(todayWd)) targetWeekdays.push(todayWd);

  let addedShifts = 0;
  for (const wd of targetWeekdays) {
    const existingForWd = existingWh.filter((w) => Number(w.weekday) === wd);
    const hasEveningCoverage = existingForWd.some((w) => Number(String(w.end_time).split(':')[0]) >= 21);
    if (existingForWd.length === 0 || (wd === todayWd && !hasEveningCoverage)) {
      await sql.query(
        `INSERT INTO working_hours (id, org_id, provider_id, branch_id, weekday, start_time, end_time, booking_mode, capacity, is_active)
         VALUES ($1, $2, $3, $4, $5, '16:00', '22:00', 'hybrid', 24, true)`,
        [`wh-${seedPrefix}${wd}`, org.id, provider.id, branch.id, wd]
      );
      addedShifts++;
    }
  }

  // Upsert / configure automation settings with flexible follow-up pricing & dynamic notifications
  await sql.query(
    `INSERT INTO automation_settings (
       id, org_id, bot_autonomy_level, reminders_enabled, reminder_hours_before,
       notify_on_delay, delay_threshold_min, followup_policy_mode, followup_price_egp,
       reminder_24h_enabled, reminder_2h_enabled, queue_two_ahead_enabled, queue_next_enabled,
       staff_mobile_brief_enabled, staff_end_of_shift_digest_enabled, secretary_can_view_clinical
     ) VALUES ($1, $2, 2, true, 24, true, 15, 'custom_price', 150, true, true, true, true, true, true, false)
     ON CONFLICT (org_id) DO UPDATE SET
       followup_policy_mode = EXCLUDED.followup_policy_mode,
       followup_price_egp = EXCLUDED.followup_price_egp,
       reminder_24h_enabled = EXCLUDED.reminder_24h_enabled,
       reminder_2h_enabled = EXCLUDED.reminder_2h_enabled,
       queue_two_ahead_enabled = EXCLUDED.queue_two_ahead_enabled,
       queue_next_enabled = EXCLUDED.queue_next_enabled,
       updated_at = NOW()`,
    [`auto-${org.id}`, org.id]
  );

  // Seed 14 patients + clinical EHR + 14 linked contacts
  const patientMap = new Map();
  const contactMap = new Map();
  const phonePrefix = `+20109${orgIndex + 1}`;

  for (const fx of PATIENTS_FIXTURES) {
    const pid = `${seedPrefix}pat-${String(fx.idx).padStart(2, '0')}`;
    const mrn = `MRN-${orgTag}-${100 + fx.idx}`;
    const phone = `${phonePrefix}${fx.phoneSuffix}00`;
    const lastVisit = fx.idx <= 10 ? todayKey : shiftDateKey(todayKey, -fx.idx + 8);
    const visitOccIso = cairoIso(shiftDateKey(todayKey, fx.idx === 1 ? -14 : -fx.idx), 17, 0);

    await sql.query(
      `INSERT INTO patients (
         id, org_id, mrn, name, sex, age, date_of_birth, phone, status,
         primary_concern, social_history, care_plan, last_visit_date, relationship
       ) VALUES ($1, $2, $3, $4, 'Female', $5, $6::date, $7, $8, $9, $10, $11, $12, 'self')`,
      [
        pid,
        org.id,
        mrn,
        fx.name,
        fx.age,
        fx.dob,
        phone,
        fx.status,
        fx.primaryConcern,
        fx.socialHistory,
        fx.carePlan,
        lastVisit,
      ]
    );

    // Visit
    const visitId = `${seedPrefix}vis-${fx.idx}-1`;
    await sql.query(
      `INSERT INTO visits (
         id, org_id, patient_id, title, visit_type, reason, notes, status, stage, occurred_at, source, created_by, ai_generated
       ) VALUES ($1, $2, $3, $4, 'Clinic Consultation', $5, $6, 'completed', 'after', $7::timestamptz, 'doctor', $8, false)`,
      [visitId, org.id, pid, fx.visitTitle, fx.visitReason, fx.visitNotes, visitOccIso, doctorActor]
    );
    await sql.query(
      `INSERT INTO care_events (id, org_id, patient_id, kind, occurred_at, visit_id, source_table, source_id, label, summary, source, created_by)
       VALUES ($1, $2, $3, 'visit', $4::timestamptz, $5, 'visits', $5, $6, $7, 'doctor', $8)`,
      [`${seedPrefix}ce-v-${fx.idx}`, org.id, pid, visitOccIso, visitId, fx.visitTitle, fx.visitNotes, doctorActor]
    );

    // Vitals
    for (let vi = 0; vi < fx.vitals.length; vi++) {
      const vt = fx.vitals[vi];
      const vitId = `${seedPrefix}vit-${fx.idx}-${vi + 1}`;
      await sql.query(
        `INSERT INTO vital_observations (id, org_id, patient_id, visit_id, metric, value, unit, measured_at, source, created_by, ai_generated)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, 'doctor', $9, false)`,
        [vitId, org.id, pid, visitId, vt.metric, vt.value, vt.unit, visitOccIso, doctorActor]
      );
      if (vi === 0) {
        await sql.query(
          `INSERT INTO care_events (id, org_id, patient_id, kind, occurred_at, visit_id, source_table, source_id, label, summary, source, created_by)
           VALUES ($1, $2, $3, 'vitals', $4::timestamptz, $5, 'vital_observations', $6, $7, $8, 'doctor', $9)`,
          [`${seedPrefix}ce-vt-${fx.idx}`, org.id, pid, visitOccIso, visitId, vitId, `${vt.label}: ${vt.value} ${vt.unit}`, `${vt.label} recorded`, doctorActor]
        );
      }
    }

    // Medications
    for (let mi = 0; mi < fx.meds.length; mi++) {
      const m = fx.meds[mi];
      const medId = `${seedPrefix}med-${fx.idx}-${mi + 1}`;
      await sql.query(
        `INSERT INTO medications (id, org_id, patient_id, name, strength, doses_per_day, route, instructions, status, start_date, source, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'Oral', $7, 'active', $8::timestamptz, 'doctor', $9)`,
        [medId, org.id, pid, m.name, m.strength, m.dosesPerDay, m.instructions, visitOccIso, doctorActor]
      );
      if (mi === 0) {
        await sql.query(
          `INSERT INTO care_events (id, org_id, patient_id, kind, occurred_at, visit_id, source_table, source_id, label, summary, source, created_by)
           VALUES ($1, $2, $3, 'medication', $4::timestamptz, $5, 'medications', $6, $7, $8, 'doctor', $9)`,
          [`${seedPrefix}ce-md-${fx.idx}`, org.id, pid, visitOccIso, visitId, medId, `${m.name} ${m.strength}`, m.instructions, doctorActor]
        );
      }
    }

    // Labs
    for (let li = 0; li < fx.labs.length; li++) {
      const lb = fx.labs[li];
      const labId = `${seedPrefix}lab-${fx.idx}-${li + 1}`;
      await sql.query(
        `INSERT INTO lab_results (id, org_id, patient_id, visit_id, test_name, value, unit, reference_low, reference_high, status, occurred_at, source, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, 'doctor', $12)`,
        [labId, org.id, pid, visitId, lb.testName, lb.value, lb.unit, lb.low, lb.high, lb.status, visitOccIso, doctorActor]
      );
      if (li === 0) {
        await sql.query(
          `INSERT INTO care_events (id, org_id, patient_id, kind, occurred_at, visit_id, source_table, source_id, label, summary, source, created_by)
           VALUES ($1, $2, $3, 'lab', $4::timestamptz, $5, 'lab_results', $6, $7, $8, 'doctor', $9)`,
          [`${seedPrefix}ce-lb-${fx.idx}`, org.id, pid, visitOccIso, visitId, labId, `${lb.testName}: ${lb.value} ${lb.unit}`, `Result status: ${lb.status}`, doctorActor]
        );
      }
    }

    // Imaging
    if (fx.imaging) {
      const imgId = `${seedPrefix}img-${fx.idx}-1`;
      await sql.query(
        `INSERT INTO imaging_studies (id, org_id, patient_id, visit_id, modality, title, report_text, occurred_at, source, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, 'doctor', $9)`,
        [imgId, org.id, pid, visitId, fx.imaging.modality, fx.imaging.title, fx.imaging.reportText, visitOccIso, doctorActor]
      );
      await sql.query(
        `INSERT INTO care_events (id, org_id, patient_id, kind, occurred_at, visit_id, source_table, source_id, label, summary, source, created_by)
         VALUES ($1, $2, $3, 'imaging', $4::timestamptz, $5, 'imaging_studies', $6, $7, $8, 'doctor', $9)`,
        [`${seedPrefix}ce-im-${fx.idx}`, org.id, pid, visitOccIso, visitId, imgId, fx.imaging.title, fx.imaging.reportText, doctorActor]
      );
    }

    // Allergies
    for (let ai = 0; ai < fx.allergies.length; ai++) {
      const alg = fx.allergies[ai];
      const algId = `${seedPrefix}alg-${fx.idx}-${ai + 1}`;
      await sql.query(
        `INSERT INTO allergies (id, org_id, patient_id, substance, reaction, severity, status, source, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', 'doctor', $7)`,
        [algId, org.id, pid, alg.substance, alg.reaction, alg.severity, doctorActor]
      );
    }

    // Linked contact
    const cid = `${seedPrefix}cnt-${String(fx.idx).padStart(2, '0')}`;
    const channelIds =
      fx.idx % 4 === 0
        ? { telegram: `tg_${orgTag}_${fx.idx}`, whatsapp: phone }
        : { whatsapp: phone };
    await sql.query(
      `INSERT INTO contacts (id, org_id, phone, name, channel_ids, patient_id, pdpl_consent_at, pdpl_consent_channel)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, NOW() - INTERVAL '10 days', $7)`,
      [cid, org.id, phone, fx.name, JSON.stringify(channelIds), pid, fx.idx % 4 === 0 ? 'telegram' : 'whatsapp']
    );

    patientMap.set(fx.idx, pid);
    contactMap.set(fx.idx, { id: cid, phone, name: fx.name });
  }

  // Seed 4 unlinked contacts (patient_id IS NULL, file_prompt_dismissed_at IS NULL)
  for (const uc of UNLINKED_CONTACTS) {
    const cid = `${seedPrefix}cnt-${String(uc.idx).padStart(2, '0')}`;
    const phone = `${phonePrefix}${uc.phoneSuffix}00`;
    const isTg = uc.idx === 16;
    const channelIds = isTg ? { telegram: `tg_${orgTag}_${uc.idx}` } : { whatsapp: phone };
    await sql.query(
      `INSERT INTO contacts (id, org_id, phone, name, channel_ids, patient_id, file_prompt_dismissed_at, pdpl_consent_at, pdpl_consent_channel)
       VALUES ($1, $2, $3, $4, $5::jsonb, NULL, NULL, NOW() - INTERVAL '2 days', $6)`,
      [cid, org.id, phone, uc.name, JSON.stringify(channelIds), isTg ? 'telegram' : 'whatsapp']
    );
    contactMap.set(uc.idx, {
      id: cid,
      phone,
      name: uc.name,
      dependentName: uc.dependentName || null,
      dependentRelation: uc.dependentRelation || null,
      complaint: uc.complaint,
    });
  }

  // Helper to insert an appointment cleanly
  async function insertAppt({
    code,
    contactIdx,
    patientIdx = null,
    vt,
    sessionDate,
    hour,
    minute,
    durationMin,
    queueNumber = null,
    status = 'booked',
    confirmationState = 'confirmed',
    isUrgent = false,
    source = 'whatsapp',
    actualStartIso = null,
    actualEndIso = null,
    confirmed = false,
    rem24h = false,
    rem2h = false,
    twoAhead = false,
    nextTurn = false,
    dependentName = null,
    dependentRelation = null,
    chiefComplaint = null,
    notes = null,
  }) {
    const startAt = cairoIso(sessionDate, hour, minute);
    const endAt = addMinutesIso(startAt, durationMin);
    const cnt = contactMap.get(contactIdx);
    const pid = patientIdx ? patientMap.get(patientIdx) : null;
    const apptId = `${seedPrefix}apt-${code}`;
    const statusToken = crypto.randomBytes(8).toString('hex');

    await sql.query(
      `INSERT INTO appointments (
         id, org_id, patient_id, branch_id, provider_id, visit_type_id, contact_id,
         booking_mode, session_date, start_at, end_at, duration_min, queue_number,
         status, confirmation_state, is_urgent, source, created_by_actor, notes,
         actual_start, actual_end, status_token,
         patient_confirmed_at, reminder_24h_sent_at, reminder_2h_sent_at,
         two_ahead_notified_at, next_turn_notified_at,
         dependent_name, dependent_relation, chief_complaint
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         'hybrid', $8, $9::timestamptz, $10::timestamptz, $11, $12,
         $13, $14, $15, $16, 'seed-script', $17,
         $18::timestamptz, $19::timestamptz, $20,
         $21::timestamptz, $22::timestamptz, $23::timestamptz,
         $24::timestamptz, $25::timestamptz,
         $26, $27, $28
       )`,
      [
        apptId,
        org.id,
        pid,
        branch.id,
        provider.id,
        vt.id,
        cnt.id,
        sessionDate,
        startAt,
        endAt,
        durationMin,
        queueNumber,
        status,
        confirmationState,
        isUrgent,
        source,
        notes,
        actualStartIso,
        actualEndIso,
        statusToken,
        confirmed ? cairoIso(shiftDateKey(sessionDate, -1), 19, 0) : null,
        rem24h ? cairoIso(shiftDateKey(sessionDate, -1), 18, 0) : null,
        rem2h ? cairoIso(sessionDate, Math.max(8, hour - 2), minute) : null,
        twoAhead ? new Date(Date.now() - 15 * 60_000).toISOString() : null,
        nextTurn ? new Date(Date.now() - 5 * 60_000).toISOString() : null,
        dependentName,
        dependentRelation,
        chiefComplaint,
      ]
    );
    return { apptId, cnt, startAt };
  }

  // TODAY: 14 rich appointments covering completed (linked + unlinked prompt), in_visit, arrived, urgent waiting, dependent, booked, pending_approval
  const todayCompleted1Start = cairoIso(todayKey, 16, 0);
  await insertAppt({
    code: 't01',
    contactIdx: 2,
    patientIdx: 2,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 16,
    minute: 0,
    durationMin: 15,
    queueNumber: 1,
    status: 'completed',
    source: 'whatsapp',
    actualStartIso: todayCompleted1Start,
    actualEndIso: addMinutesIso(todayCompleted1Start, 18),
    confirmed: true,
    rem24h: true,
    rem2h: true,
    chiefComplaint: 'متابعة حمل بالشهر الخامس',
  });

  // Completed UNLINKED #15 -> surfaces "Open Patient Folder?" prompt
  const todayCompleted2Start = cairoIso(todayKey, 16, 20);
  const t02 = await insertAppt({
    code: 't02',
    contactIdx: 15,
    patientIdx: null,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 16,
    minute: 20,
    durationMin: 15,
    queueNumber: 2,
    status: 'completed',
    source: 'whatsapp',
    actualStartIso: todayCompleted2Start,
    actualEndIso: addMinutesIso(todayCompleted2Start, 21),
    confirmed: true,
    rem24h: true,
    chiefComplaint: UNLINKED_CONTACTS[0].complaint,
  });

  const todayCompleted3Start = cairoIso(todayKey, 16, 40);
  await insertAppt({
    code: 't03',
    contactIdx: 3,
    patientIdx: 3,
    vt: usVt,
    sessionDate: todayKey,
    hour: 16,
    minute: 40,
    durationMin: 20,
    queueNumber: 3,
    status: 'completed',
    source: 'secretary',
    actualStartIso: todayCompleted3Start,
    actualEndIso: addMinutesIso(todayCompleted3Start, 22),
    confirmed: true,
    chiefComplaint: 'سونار تقييم السائل الأمنيوسي',
  });

  // Completed UNLINKED #16 -> surfaces 2nd "Open Patient Folder?" prompt
  const todayCompleted4Start = cairoIso(todayKey, 17, 5);
  await insertAppt({
    code: 't04',
    contactIdx: 16,
    patientIdx: null,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 17,
    minute: 5,
    durationMin: 15,
    queueNumber: 4,
    status: 'completed',
    source: 'telegram',
    actualStartIso: todayCompleted4Start,
    actualEndIso: addMinutesIso(todayCompleted4Start, 19),
    confirmed: true,
    chiefComplaint: UNLINKED_CONTACTS[1].complaint,
  });

  // IN_VISIT: Patient #1 (Maryam) -> activates "Now in Room" + Case Brief with Penicillin allergy warning!
  await insertAppt({
    code: 't05',
    contactIdx: 1,
    patientIdx: 1,
    vt: followupVt,
    sessionDate: todayKey,
    hour: 17,
    minute: 30,
    durationMin: 20,
    queueNumber: 5,
    status: 'in_visit',
    source: 'whatsapp',
    actualStartIso: new Date(Date.now() - 10 * 60_000).toISOString(),
    confirmed: true,
    rem24h: true,
    rem2h: true,
    chiefComplaint: 'مراجعة ضغط الدم ونتائج الدوبلر',
  });

  // ARRIVED (Next turn!)
  const t06 = await insertAppt({
    code: 't06',
    contactIdx: 4,
    patientIdx: 4,
    vt: followupVt,
    sessionDate: todayKey,
    hour: 17,
    minute: 50,
    durationMin: 15,
    queueNumber: 6,
    status: 'arrived',
    source: 'whatsapp',
    confirmed: true,
    rem24h: true,
    rem2h: true,
    nextTurn: true,
    chiefComplaint: 'متابعة التبويض باليوم ١٤',
  });

  // WAITING URGENT
  const t07 = await insertAppt({
    code: 't07',
    contactIdx: 5,
    patientIdx: 5,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 18,
    minute: 5,
    durationMin: 15,
    queueNumber: 7,
    status: 'waiting',
    isUrgent: true,
    source: 'secretary',
    confirmed: true,
    twoAhead: true,
    chiefComplaint: 'ألم شديد أسفل البطن - طوارئ',
  });

  // ARRIVED DEPENDENT booking
  await insertAppt({
    code: 't08',
    contactIdx: 17,
    patientIdx: null,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 18,
    minute: 20,
    durationMin: 15,
    queueNumber: 8,
    status: 'arrived',
    source: 'whatsapp',
    confirmed: true,
    dependentName: 'لينا طارق (ابنة)',
    dependentRelation: 'child',
    chiefComplaint: 'اضطراب الدورة الشهرية عند المراهقة',
  });

  // Intentional free gap 18:35 - 18:50, then 6 upcoming booked appointments
  const t09 = await insertAppt({
    code: 't09',
    contactIdx: 6,
    patientIdx: 6,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 18,
    minute: 50,
    durationMin: 15,
    queueNumber: 9,
    status: 'booked',
    source: 'whatsapp',
    confirmed: true,
    rem24h: true,
    rem2h: true,
    chiefComplaint: 'متابعة حجم الورم الليفي',
  });

  await insertAppt({
    code: 't10',
    contactIdx: 7,
    patientIdx: 7,
    vt: followupVt,
    sessionDate: todayKey,
    hour: 19,
    minute: 10,
    durationMin: 10,
    queueNumber: 10,
    status: 'booked',
    source: 'whatsapp',
    confirmed: true,
    rem24h: true,
    chiefComplaint: 'مراجعة تحاليل بداية الحمل',
  });

  await insertAppt({
    code: 't11',
    contactIdx: 8,
    patientIdx: 8,
    vt: usVt,
    sessionDate: todayKey,
    hour: 19,
    minute: 30,
    durationMin: 20,
    queueNumber: 11,
    status: 'booked',
    source: 'telegram',
    confirmed: true,
    rem24h: true,
    chiefComplaint: 'سونار نمو الجنين ومتابعة الأنيميا',
  });

  await insertAppt({
    code: 't12',
    contactIdx: 9,
    patientIdx: 9,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 20,
    minute: 0,
    durationMin: 15,
    queueNumber: 12,
    status: 'booked',
    source: 'whatsapp',
    confirmed: false,
    rem24h: true,
    chiefComplaint: 'مراجعة هرمونات تكيس المبايض',
  });

  await insertAppt({
    code: 't13',
    contactIdx: 18,
    patientIdx: null,
    vt: consultVt,
    sessionDate: todayKey,
    hour: 20,
    minute: 25,
    durationMin: 15,
    queueNumber: 13,
    status: 'booked',
    confirmationState: 'pending_approval',
    source: 'whatsapp',
    chiefComplaint: UNLINKED_CONTACTS[3].complaint,
  });

  await insertAppt({
    code: 't14',
    contactIdx: 10,
    patientIdx: 10,
    vt: followupVt,
    sessionDate: todayKey,
    hour: 20,
    minute: 50,
    durationMin: 10,
    queueNumber: 14,
    status: 'booked',
    source: 'secretary',
    confirmed: true,
    chiefComplaint: 'استشارة وسيلة تنظيم الأسرة',
  });

  // TOMORROW: 8 booked appointments
  const tomorrowKey = shiftDateKey(todayKey, 1);
  const tomorrowPlan = [
    { code: 'm01', c: 11, p: 11, vt: usVt, h: 16, m: 0, d: 20, src: 'whatsapp', conf: true },
    { code: 'm02', c: 12, p: 12, vt: followupVt, h: 16, m: 30, d: 10, src: 'whatsapp', conf: true },
    { code: 'm03', c: 13, p: 13, vt: consultVt, h: 17, m: 0, d: 15, src: 'telegram', conf: true },
    { code: 'm04', c: 14, p: 14, vt: followupVt, h: 17, m: 30, d: 10, src: 'whatsapp', conf: false },
    { code: 'm05', c: 2, p: 2, vt: usVt, h: 18, m: 0, d: 20, src: 'whatsapp', conf: true },
    { code: 'm06', c: 6, p: 6, vt: followupVt, h: 18, m: 30, d: 10, src: 'secretary', conf: true },
    { code: 'm07', c: 8, p: 8, vt: consultVt, h: 19, m: 0, d: 15, src: 'whatsapp', conf: false },
    { code: 'm08', c: 3, p: 3, vt: followupVt, h: 19, m: 30, d: 10, src: 'telegram', conf: true },
  ];
  for (let i = 0; i < tomorrowPlan.length; i++) {
    const tp = tomorrowPlan[i];
    await insertAppt({
      code: tp.code,
      contactIdx: tp.c,
      patientIdx: tp.p,
      vt: tp.vt,
      sessionDate: tomorrowKey,
      hour: tp.h,
      minute: tp.m,
      durationMin: tp.d,
      queueNumber: i + 1,
      status: 'booked',
      source: tp.src,
      confirmed: tp.conf,
      rem24h: tp.conf,
    });
  }

  // PAST 7 DAYS: 8 completed (actual durations 21-24m to feed duration calibration insight) + 2 no_shows for patient 14
  const pastOffsets = [-1, -1, -2, -2, -3, -4, -5, -6];
  for (let i = 0; i < pastOffsets.length; i++) {
    const dk = shiftDateKey(todayKey, pastOffsets[i]);
    const pIdx = (i % 10) + 1;
    const h = 17 + (i % 3);
    const startIso = cairoIso(dk, h, 0);
    await insertAppt({
      code: `p${String(i + 1).padStart(2, '0')}`,
      contactIdx: pIdx,
      patientIdx: pIdx,
      vt: consultVt,
      sessionDate: dk,
      hour: h,
      minute: 0,
      durationMin: consultVt.durationMin || 15,
      queueNumber: i + 1,
      status: 'completed',
      source: i % 2 === 0 ? 'whatsapp' : 'secretary',
      actualStartIso: startIso,
      actualEndIso: addMinutesIso(startIso, 22 + (i % 3)),
      confirmed: true,
    });
  }

  for (const [idx, delta] of [[-2, 1], [-5, 2]]) {
    const dk = shiftDateKey(todayKey, idx);
    await insertAppt({
      code: `ns${delta}`,
      contactIdx: 14,
      patientIdx: 14,
      vt: consultVt,
      sessionDate: dk,
      hour: 20,
      minute: 0,
      durationMin: 15,
      status: 'no_show',
      source: 'whatsapp',
    });
  }

  // OMNICHANNEL RECEPTION: 4 bot_conversations + bot_messages
  const conversationsSpec = [
    {
      id: `${seedPrefix}conv-1`,
      channel: 'whatsapp',
      contactIdx: 5,
      state: 'handed_off',
      handoffReason: 'حالة طوارئ — ألم ومغص شديد في الثلث الأول وتحتاج تواصل سريع',
      messages: [
        { dir: 'inbound', sender: 'contact', text: 'لو سمحتي أنا حامل في الشهر الثالث وعندي مغص جامد من الصبح، ممكن أدخل النهارده بدري؟', minsAgo: 28 },
        { dir: 'outbound', sender: 'bot', text: 'أهلاً بحضرتك يا أستاذة ياسمين. سلامتك ألف سلامة. الأعراض دي بتحتاج مراجعة سريعة مع السكرتارية والطبيب. حوّلت رسالتك فوراً وهيتواصلوا معاكي حالاً.', minsAgo: 27 },
        { dir: 'inbound', sender: 'contact', text: 'تمام شكراً، أنا في طريقي للعيادة دلوقتي.', minsAgo: 18 },
      ],
    },
    {
      id: `${seedPrefix}conv-2`,
      channel: 'telegram',
      contactIdx: 16,
      state: 'handed_off',
      handoffReason: 'استفسار عن باقات متابعة الحمل وتكلفة السونار الرباعي',
      messages: [
        { dir: 'inbound', sender: 'contact', text: 'مساء الخير، كنت عايزة أعرف تكلفة السونار الرباعي وهل الدكتور موجود يوم الخميس؟', minsAgo: 45 },
        { dir: 'outbound', sender: 'bot', text: 'أهلاً بيكي يا أستاذة حبيبة! شيفت الخميس من 4 مساءً لـ 10 مساءً. حوّلت سؤالك بخصوص تفاصيل باقة السونار لفريق الاستقبال للرد الدقيق.', minsAgo: 44 },
      ],
    },
    {
      id: `${seedPrefix}conv-3`,
      channel: 'whatsapp',
      contactIdx: 18,
      state: 'bot',
      handoffReason: null,
      messages: [
        { dir: 'inbound', sender: 'contact', text: 'ممكن أحجز كشف النهارده الساعة 8:25 بالليل؟', minsAgo: 12 },
        { dir: 'outbound', sender: 'bot', text: 'أهلاً أستاذة تسنيم! متاح ميعاد اليوم الساعة 08:25 م (كشف شامل 500 ج.م). ممكن تأكيد الحجز؟', minsAgo: 11, buttons: [{ id: 'confirm_booking', label: 'تأكيد الحجز' }, { id: 'change_time', label: 'اختيار ميعاد آخر' }] },
        { dir: 'inbound', sender: 'contact', text: 'أيوه تمام، في انتظار تأكيد الميعاد منكم.', minsAgo: 9 },
      ],
    },
    {
      id: `${seedPrefix}conv-4`,
      channel: 'whatsapp',
      contactIdx: 4,
      state: 'closed',
      handoffReason: null,
      messages: [
        { dir: 'inbound', sender: 'contact', text: 'صباح الخير، تأكيد حضور ميعاد النهارده الساعة 5:50 م.', minsAgo: 120 },
        { dir: 'outbound', sender: 'bot', text: 'شكراً يا أستاذة دينا! تم تأكيد حضورك في الميعاد. دورك الآن في الانتظار (#6) وهنبعتلك إشعار قبل الدخول مباشرة.', minsAgo: 119 },
      ],
    },
  ];

  for (const cv of conversationsSpec) {
    const cnt = contactMap.get(cv.contactIdx);
    const extChatId =
      cv.channel === 'telegram' ? `tg_chat_${orgTag}_${cv.contactIdx}` : cnt.phone.replace('+', '');
    await sql.query(
      `INSERT INTO bot_conversations (
         id, org_id, channel, external_chat_id, contact_id, contact_name, contact_phone,
         state, handoff_reason, context, last_message_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, '{}'::jsonb, NOW() - INTERVAL '5 minutes')`,
      [cv.id, org.id, cv.channel, extChatId, cnt.id, cnt.name, cnt.phone, cv.state, cv.handoffReason]
    );

    for (let mi = 0; mi < cv.messages.length; mi++) {
      const msg = cv.messages[mi];
      await sql.query(
        `INSERT INTO bot_messages (
           id, org_id, conversation_id, direction, sender_type, text, buttons, metadata, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, '{}'::jsonb, NOW() - ($8 || ' minutes')::interval)`,
        [
          `${seedPrefix}bm-${cv.contactIdx}-${mi + 1}`,
          org.id,
          cv.id,
          msg.dir,
          msg.sender,
          msg.text,
          JSON.stringify(msg.buttons || []),
          String(msg.minsAgo),
        ]
      );
    }
  }

  // PENDING APPROVAL ACTIONS (2)
  await sql.query(
    `INSERT INTO pending_actions (id, org_id, action_type, status, summary_ar, summary_en, payload, requested_by, expires_at)
     VALUES ($1, $2, 'bulk_reschedule', 'pending', $3, $4, $5::jsonb, $6, NOW() + INTERVAL '24 hours')`,
    [
      `${seedPrefix}pa-delay`,
      org.id,
      'تأخير متوقع 20 دقيقة في مواعيد المساء — إرسال تنبيه واتساب لـ 5 مرضى؟',
      '20m delay detected in evening shift — send WhatsApp notice to 5 upcoming patients?',
      JSON.stringify({ delayMin: 20, dateKey: todayKey, branchId: branch.id, providerId: provider.id }),
      doctorActor,
    ]
  );

  await sql.query(
    `INSERT INTO pending_actions (id, org_id, action_type, status, summary_ar, summary_en, payload, requested_by, expires_at)
     VALUES ($1, $2, 'approve_booking', 'pending', $3, $4, $5::jsonb, $6, NOW() + INTERVAL '24 hours')`,
    [
      `${seedPrefix}pa-urgent`,
      org.id,
      'طلب حجز مبدئي من واتساب: تسنيم عمرو زكي (20:25 م — كشف شامل 500 ج.م)',
      'WhatsApp booking approval: Tasneem Amr Zaki (20:25 — Full Consultation 500 EGP)',
      JSON.stringify({ contactId: contactMap.get(18).id, dateKey: todayKey, time: '20:25' }),
      'whatsapp-bot',
    ]
  );

  // OUTBOUND NOTIFICATION LOGS (10 across WhatsApp & Telegram)
  const notifItems = [
    { id: 'n1', ch: 'whatsapp', cnt: t06.cnt, apptId: t06.apptId, reason: 'queue_next', minsAgo: 5, text: 'دورك التالي مباشرة عند د. العيادة — برجاء التوجه لباب غرفة الكشف.' },
    { id: 'n2', ch: 'whatsapp', cnt: t07.cnt, apptId: t07.apptId, reason: 'queue_two_ahead', minsAgo: 15, text: 'تذكير الدور: متبقي مريضان قبلك حالياً (حالة طارئة أولوية).' },
    { id: 'n3', ch: 'whatsapp', cnt: t09.cnt, apptId: t09.apptId, reason: 'reminder_2h', minsAgo: 35, text: 'تذكير: موعدك اليوم الساعة 06:50 م بعيادة النساء والتوليد. في انتظار تشريفك.' },
    { id: 'n4', ch: 'whatsapp', cnt: contactMap.get(6), apptId: t09.apptId, reason: 'reminder_24h', minsAgo: 1440, text: 'تذكير بموعد الغد الساعة 06:50 م — برجاء الرد بـ تأكيد أو تعديل الموعد.' },
    { id: 'n5', ch: 'telegram', cnt: contactMap.get(8), apptId: `${seedPrefix}apt-t11`, reason: 'reminder_24h', minsAgo: 1420, text: 'تذكير: موعد السونار غداً الساعة 07:30 م. نتمنى لك دوام الصحة.' },
    { id: 'n6', ch: 'whatsapp', cnt: contactMap.get(7), apptId: `${seedPrefix}apt-t10`, reason: 'booking_confirmation', minsAgo: 180, text: 'تم تأكيد حجز المتابعة اليوم الساعة 07:10 م (الرسوم: 150 ج.م).' },
    { id: 'n7', ch: 'whatsapp', cnt: t02.cnt, apptId: t02.apptId, reason: 'booking_confirmation', minsAgo: 360, text: 'تم تأكيد حجز الكشف اليوم الساعة 04:20 م.' },
    { id: 'n8', ch: 'telegram', cnt: contactMap.get(16), apptId: `${seedPrefix}apt-t04`, reason: 'booking_confirmation', minsAgo: 300, text: 'تم تأكيد حجزك عبر تليجرام اليوم الساعة 05:05 م.' },
    { id: 'n9', ch: 'whatsapp', cnt: contactMap.get(1), apptId: `${seedPrefix}apt-t05`, reason: 'reminder_2h', minsAgo: 110, text: 'تذكير: موعد المتابعة اليوم الساعة 05:30 م — يرجى إحضار آخر قياسات الضغط.' },
    { id: 'n10', ch: 'whatsapp', cnt: contactMap.get(12), apptId: `${seedPrefix}apt-m02`, reason: 'reminder_24h', minsAgo: 20, text: 'تذكير بموعد المتابعة غداً الساعة 04:30 م. للرد بالتأكيد اضغط تأكيد.' },
  ];

  for (const n of notifItems) {
    await sql.query(
      `INSERT INTO notification_logs (id, org_id, appointment_id, contact_id, channel, recipient, message_text, reason, delivery_status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'sent', NOW() - ($9 || ' minutes')::interval)`,
      [
        `${seedPrefix}${n.id}`,
        org.id,
        n.apptId,
        n.cnt.id,
        n.ch,
        n.cnt.phone,
        n.text,
        n.reason,
        String(n.minsAgo),
      ]
    );
  }

  return {
    orgId: org.id,
    orgName: org.name,
    branch: branch.name_en || branch.name_ar,
    provider: provider.display_name_en || provider.display_name_ar,
    addedShifts,
    patients: PATIENTS_FIXTURES.length,
    contacts: PATIENTS_FIXTURES.length + UNLINKED_CONTACTS.length,
    appointments: 14 + tomorrowPlan.length + pastOffsets.length + 2,
    conversations: conversationsSpec.length,
    pendingActions: 2,
    notificationLogs: notifItems.length,
  };
}

async function main() {
  const orgArg = process.argv.find((a) => a.startsWith('--org='));
  const specificOrgId = orgArg ? orgArg.slice('--org='.length).trim() : null;
  const todayKey = getCairoTodayKey();

  const orgs = specificOrgId
    ? await sql.query(`SELECT id, name FROM organizations WHERE id = $1`, [specificOrgId])
    : await sql.query(
        `SELECT id, name FROM organizations WHERE onboarding_completed_at IS NOT NULL ORDER BY created_at DESC`
      );

  if (orgs.length === 0) {
    console.log('No matching onboarded organizations found.');
    process.exit(0);
  }

  const summaries = [];
  for (let i = 0; i < orgs.length; i++) {
    const res = await seedOrganization(orgs[i], i, todayKey);
    if (res) summaries.push(res);
  }

  console.log(JSON.stringify({ todayCairo: todayKey, seededOrgs: summaries }, null, 2));
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
