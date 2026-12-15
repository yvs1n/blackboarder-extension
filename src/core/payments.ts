import type { DeadlineTask, PaymentCategory, PaymentItem, UiLanguage } from '../types';
import type { TombstoneMap } from '../utils/tasks/taskMerge';

const SAFE_PAYMENT_ID = /^[^\u0000-\u001f\u007f<>"`\\]{1,160}$/;
const VALID_CATEGORIES: PaymentCategory[] = ['tuition', 'installment', 'registration', 'housing', 'late_fee', 'other'];

export const DEFAULT_PAYMENT_COLOR = '#ffffff';
export const PAYMENT_COLOR_SWATCHES = [
  '#ffffff',
  '#3b82f6',
  '#8b5cf6',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#06b6d4'
];

export interface PaymentColorTheme {
  hex: string;
  isLight: boolean;
  cardBorder: string;
  chipBg: string;
  chipText: string;
  chipBorder: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  dotBg: string;
  dotBorder: string;
}

/** Validates and expands 3/6-digit hex colors, defaulting to crisp white (`#ffffff`). */
export function normalizePaymentColor(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_PAYMENT_COLOR;
  const trimmed = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  const short = trimmed.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return DEFAULT_PAYMENT_COLOR;
}

/**
 * Returns contrast-safe badge, chip, dot, and border styling for all tuition/fee deadlines so
 * every fee item shares one chosen color (white by default) across both dark and light themes.
 */
export function paymentColorTheme(rawColor?: unknown, isDark = false): PaymentColorTheme {
  const hex = normalizePaymentColor(rawColor);
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isLight = lum > 0.78;

  if (isLight) {
    return {
      hex,
      isLight: true,
      cardBorder: isDark ? hex : 'rgba(0, 0, 0, 0.28)',
      chipBg: hex,
      chipText: '#111115',
      chipBorder: isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(0, 0, 0, 0.28)',
      badgeBg: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.05)',
      badgeBorder: isDark ? 'rgba(255, 255, 255, 0.28)' : 'rgba(0, 0, 0, 0.22)',
      badgeText: isDark ? hex : '#141417',
      dotBg: hex,
      dotBorder: isDark ? 'none' : '1px solid rgba(0, 0, 0, 0.35)'
    };
  }

  return {
    hex,
    isLight: false,
    cardBorder: hex,
    chipBg: hex,
    chipText: lum > 0.58 ? '#111115' : '#ffffff',
    chipBorder: 'rgba(0, 0, 0, 0.18)',
    badgeBg: `${hex}18`,
    badgeBorder: `${hex}45`,
    badgeText: hex,
    dotBg: hex,
    dotBorder: 'none'
  };
}

export const PAYMENT_CATEGORY_LABELS: Record<PaymentCategory, string> = {
  tuition: 'Tuition Fee',
  installment: 'Installment',
  registration: 'Registration / Deposit',
  housing: 'Housing / Dorms',
  late_fee: 'Cutoff / Late Fine',
  other: 'University Fee'
};

export const PAYMENT_CATEGORY_LABELS_AR: Record<PaymentCategory, string> = {
  tuition: 'رسوم دراسية',
  installment: 'قسط دراسي',
  registration: 'تسجيل / عربون',
  housing: 'سكن جامعي',
  late_fee: 'غرامة تأخير',
  other: 'رسوم جامعية'
};

export interface PaymentGuidePortal {
  title: string;
  url: string;
  description: string;
}

export interface PaymentPresetTerm {
  id: string;
  label: string;
  items: Array<{
    id: string;
    title: string;
    category: PaymentCategory;
    dueDate: string;
    amount?: number;
    currency: string;
    termName: string;
    methodNote: string;
    portalUrl?: string;
  }>;
}

export interface UniversityPaymentGuide {
  universityId: string;
  headline: string;
  defaultCurrency: string;
  steps: string[];
  methods: string[];
  portals: PaymentGuidePortal[];
  presetTerms: PaymentPresetTerm[];
}

export function paymentCategoryLabel(cat?: PaymentCategory, lang: UiLanguage = 'en'): string {
  if (lang === 'ar') {
    return (cat && PAYMENT_CATEGORY_LABELS_AR[cat]) || PAYMENT_CATEGORY_LABELS_AR.other;
  }
  return (cat && PAYMENT_CATEGORY_LABELS[cat]) || PAYMENT_CATEGORY_LABELS.other;
}

export function formatPaymentAmount(amount?: number, currency = 'AED'): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return '';
  const rounded = Math.round(amount * 100) / 100;
  const formatted = Number.isInteger(rounded)
    ? rounded.toLocaleString('en-US')
    : rounded.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${(currency || 'AED').toUpperCase()} ${formatted}`;
}

export function safePaymentUrl(raw?: string): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch {}
  return undefined;
}

export function sanitizePayments(raw: unknown): PaymentItem[] {
  if (!Array.isArray(raw)) return [];
  const out: PaymentItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, any>;
    if (typeof p.id !== 'string' || !SAFE_PAYMENT_ID.test(p.id) || seen.has(p.id)) continue;
    const title = typeof p.title === 'string' ? p.title.trim().slice(0, 160) : '';
    const dueMs = typeof p.dueDate === 'string' ? Date.parse(p.dueDate) : NaN;
    if (!title || isNaN(dueMs)) continue;
    seen.add(p.id);
    const amountRaw = typeof p.amount === 'number' ? p.amount : (typeof p.amount === 'string' && p.amount.trim() ? Number(p.amount) : NaN);
    const amount = Number.isFinite(amountRaw) && amountRaw >= 0 ? Math.round(amountRaw * 100) / 100 : undefined;
    const status = p.status === 'paid' ? 'paid' : 'pending';
    const currency = typeof p.currency === 'string' && /^[A-Za-z]{2,5}$/.test(p.currency.trim())
      ? p.currency.trim().toUpperCase()
      : 'AED';
    const updatedAt = typeof p.updatedAt === 'string' && !isNaN(Date.parse(p.updatedAt))
      ? p.updatedAt
      : new Date().toISOString();

    out.push({
      id: p.id,
      title,
      category: VALID_CATEGORIES.includes(p.category) ? p.category : 'other',
      ...(amount !== undefined ? { amount } : {}),
      currency,
      dueDate: new Date(dueMs).toISOString(),
      status,
      ...(status === 'paid' && typeof p.paidAt === 'string' && !isNaN(Date.parse(p.paidAt)) ? { paidAt: p.paidAt } : {}),
      ...(typeof p.termName === 'string' && p.termName.trim() ? { termName: p.termName.trim().slice(0, 80) } : {}),
      ...(typeof p.methodNote === 'string' && p.methodNote.trim() ? { methodNote: p.methodNote.trim().slice(0, 320) } : {}),
      ...(safePaymentUrl(p.portalUrl) ? { portalUrl: safePaymentUrl(p.portalUrl) } : {}),
      source: p.source === 'preset' || p.source === 'portal' ? p.source : 'manual',
      ...(typeof p.createdAt === 'string' && !isNaN(Date.parse(p.createdAt)) ? { createdAt: p.createdAt } : {}),
      updatedAt
    });
  }
  return sortPayments(out);
}

/** Pending payments soonest-first (overdue first), then paid items newest-paid first. */
export function sortPayments(items: PaymentItem[]): PaymentItem[] {
  return [...items].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    const ta = Date.parse(a.dueDate) || 0;
    const tb = Date.parse(b.dueDate) || 0;
    if (a.status === 'pending') return ta - tb;
    return tb - ta;
  });
}

function paymentTime(p: PaymentItem): number {
  const t = Date.parse(p.updatedAt || p.createdAt || '');
  return isNaN(t) ? 0 : t;
}

/** Merges local and cloud payment deadlines per item id using newest `updatedAt` + deletion tombstones. */
export function mergeCloudPayments(
  localItems: PaymentItem[] = [],
  cloudItems: PaymentItem[] = [],
  tombstones: TombstoneMap = {}
): PaymentItem[] {
  const map = new Map<string, PaymentItem>();
  const cleanLocal = sanitizePayments(localItems);
  const cleanCloud = sanitizePayments(cloudItems);

  const isDeleted = (item: PaymentItem) => {
    const tomb = tombstones[item.id];
    if (!tomb) return false;
    const tombMs = Date.parse(tomb);
    return !isNaN(tombMs) && tombMs >= paymentTime(item);
  };

  for (const item of cleanLocal) {
    if (!isDeleted(item)) map.set(item.id, item);
  }
  for (const cloud of cleanCloud) {
    if (isDeleted(cloud)) continue;
    const local = map.get(cloud.id);
    if (!local) {
      map.set(cloud.id, cloud);
      continue;
    }
    const lt = paymentTime(local);
    const ct = paymentTime(cloud);
    if (ct > lt) {
      map.set(cloud.id, {
        ...local,
        ...cloud,
        amount: cloud.amount !== undefined ? cloud.amount : local.amount,
        methodNote: cloud.methodNote || local.methodNote,
        portalUrl: cloud.portalUrl || local.portalUrl,
        termName: cloud.termName || local.termName
      });
    } else if (lt > ct) {
      map.set(cloud.id, {
        ...cloud,
        ...local,
        amount: local.amount !== undefined ? local.amount : cloud.amount,
        methodNote: local.methodNote || cloud.methodNote,
        portalUrl: local.portalUrl || cloud.portalUrl,
        termName: local.termName || cloud.termName
      });
    } else {
      map.set(cloud.id, cloud.status === 'paid' ? cloud : local);
    }
  }
  return sortPayments(Array.from(map.values()));
}

export interface PaymentsSummary {
  pendingCount: number;
  overdueCount: number;
  dueSoonCount: number;
  paidCount: number;
  totalsByCurrency: Array<{ currency: string; amount: number }>;
  nextDue?: PaymentItem;
  nextDueDays?: number;
}

export function summarizePayments(items: PaymentItem[], nowMs = Date.now()): PaymentsSummary {
  const clean = sortPayments(sanitizePayments(items));
  const pending = clean.filter(p => p.status === 'pending');
  const paid = clean.filter(p => p.status === 'paid');
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const startMs = todayStart.getTime();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  let overdueCount = 0;
  let dueSoonCount = 0;
  const currencyTotals = new Map<string, number>();

  for (const p of pending) {
    const dueMs = Date.parse(p.dueDate);
    if (dueMs < nowMs) overdueCount++;
    if (dueMs <= nowMs + sevenDaysMs) dueSoonCount++;
    if (typeof p.amount === 'number' && Number.isFinite(p.amount)) {
      currencyTotals.set(p.currency, (currencyTotals.get(p.currency) || 0) + p.amount);
    }
  }

  const nextDue = pending[0];
  let nextDueDays: number | undefined;
  if (nextDue) {
    const dueDay = new Date(nextDue.dueDate);
    dueDay.setHours(0, 0, 0, 0);
    nextDueDays = Math.round((dueDay.getTime() - startMs) / (24 * 60 * 60 * 1000));
  }

  const totalsByCurrency = Array.from(currencyTotals.entries()).map(([currency, amount]) => ({
    currency,
    amount: Math.round(amount * 100) / 100
  }));

  return {
    pendingCount: pending.length,
    overdueCount,
    dueSoonCount,
    paidCount: paid.length,
    totalsByCurrency,
    nextDue,
    nextDueDays
  };
}

/** Converts a pending payment item into a virtual calendar/deadline object (never stored in academic tasks or GPA). */
export function paymentToDeadlineTask(p: PaymentItem): DeadlineTask {
  const amtText = formatPaymentAmount(p.amount, p.currency);
  const details = [
    amtText ? `Amount Due: ${amtText}` : '',
    p.termName ? `Term: ${p.termName}` : '',
    p.methodNote || '',
    p.portalUrl ? `Portal: ${p.portalUrl}` : ''
  ].filter(Boolean).join('\n');

  return {
    id: `pay_${p.id}`,
    courseCode: 'FINANCE',
    courseName: p.termName ? `Payments · ${p.termName}` : 'Payments & Fees',
    title: p.title,
    description: details,
    dueDate: p.dueDate,
    hasSpecificTime: false,
    type: 'other',
    priority: 'high',
    status: p.status === 'paid' ? 'completed' : 'pending',
    sourceSnippet: details || paymentCategoryLabel(p.category),
    confidence: 1,
    extractedBy: 'manual',
    notes: p.methodNote,
    isPayment: true,
    paymentId: p.id,
    paymentAmountText: amtText || undefined,
    paymentCategory: p.category,
    createdAt: p.createdAt || p.updatedAt,
    updatedAt: p.updatedAt
  };
}

/** Projects only unpaid pending payments onto Calendar, Deadlines, and Reminders. */
export function paymentsAsDeadlineTasks(items: PaymentItem[]): DeadlineTask[] {
  return sortPayments(sanitizePayments(items))
    .filter(p => p.status === 'pending')
    .map(paymentToDeadlineTask);
}

/** Returns guided instructions, verified portal links, and term installment presets per university. */
export function universityPaymentGuide(universityId?: string, lang: UiLanguage = 'en'): UniversityPaymentGuide {
  const id = (universityId || 'uos').toLowerCase();
  const isAr = lang === 'ar';
  if (id === 'uos') {
    if (isAr) {
      return {
        universityId: 'uos',
        headline: 'دليل الدفع المالي لطلبة جامعة الشارقة (UOS)',
        defaultCurrency: 'AED',
        steps: [
          'سجّل الدخول إلى بوابة MyUoS وافتح نظام Banner Self-Service (MyUDC).',
          'انتقل إلى الخدمات الإلكترونية -> الطالب -> حساب الطالب -> ملخص الحساب لعرض الأرصدة ومواعيد الاستحقاق.',
          'افتح الدفع بالبطاقة داخل حساب الطالب لسداد المبلغ كاملاً أو دفع الدفعة الأولى 50% أو التقسيط عبر Tabby / Tamara.',
          'عند الدفع بالشيكات المؤجلة (PDC)، يجب تسليم الشيكات للإدارة المالية قبل الموعد لتجنب غرامة التأخير 500 درهم.'
        ],
        methods: [
          'الدفع الإلكتروني والمحافظ: Visa و MasterCard و Apple Pay و Google Pay (بوابة تحصيل)',
          'الأقساط الفورية: خيارات Tabby و Tamara داخل بوابة الدفع في Banner',
          'مصرف الشارقة الإسلامي (SIB): الإيداع عبر أجهزة الصراف أو الفروع باستخدام الرقم الجامعي',
          'الشيكات المؤجلة (PDC): 50% مقدماً + شيكان بقيمة 25% و 25% تُسلم في الحرم الجامعي'
        ],
        portals: [
          { title: 'حساب الطالب في Banner (MyUDC)', url: 'https://banner.sharjah.ac.ae', description: 'عرض ملخص الحساب والقيود والدفع الإلكتروني' },
          { title: 'الموقع الرسمي لجامعة الشارقة', url: 'https://www.sharjah.ac.ae', description: 'التقويم الأكاديمي وسياسات الرسوم المعتمدة' }
        ],
        presetTerms: [
          {
            id: 'uos-fall-2026',
            label: 'مواعيد خريف 2026/27',
            items: [
              { id: 'uos_fall26_initial', title: 'الدفعة الأولى لخريف 2026 (50% / آخر موعد للشيكات)', category: 'tuition', dueDate: '2026-09-03T19:59:00.000Z', currency: 'AED', termName: 'خريف 2026/27', methodNote: 'سداد المبلغ كاملاً أو 50% على الأقل. تُفرض غرامة تأخير 500 درهم بعد الموعد.', portalUrl: 'https://banner.sharjah.ac.ae' },
              { id: 'uos_fall26_census', title: 'آخر موعد للسحب والإضافة واسترداد الرسوم (خريف)', category: 'registration', dueDate: '2026-09-13T19:59:00.000Z', currency: 'AED', termName: 'خريف 2026/27', methodNote: 'آخر يوم لتعديل التسجيل دون احتساب كامل الرسوم.', portalUrl: 'https://banner.sharjah.ac.ae' },
              { id: 'uos_fall26_inst2', title: 'القسط الثاني لخريف 2026 (25%)', category: 'installment', dueDate: '2026-10-01T19:59:00.000Z', currency: 'AED', termName: 'خريف 2026/27', methodNote: 'سداد القسط الثاني عبر حساب الطالب أو مصرف الشارقة الإسلامي.', portalUrl: 'https://banner.sharjah.ac.ae' },
              { id: 'uos_fall26_inst3', title: 'القسط الثالث والأخير لخريف 2026 (25%)', category: 'installment', dueDate: '2026-11-01T19:59:00.000Z', currency: 'AED', termName: 'خريف 2026/27', methodNote: 'سداد المتبقي من رسوم الفصل الدراسي.', portalUrl: 'https://banner.sharjah.ac.ae' }
            ]
          },
          {
            id: 'uos-spring-2027',
            label: 'مواعيد ربيع 2026/27',
            items: [
              { id: 'uos_spring27_initial', title: 'الدفعة الأولى لربيع 2027 (50%)', category: 'tuition', dueDate: '2027-01-21T19:59:00.000Z', currency: 'AED', termName: 'ربيع 2026/27', methodNote: 'الحد الأدنى 50% أو شيكات مؤجلة لتجنب غرامة التأخير.', portalUrl: 'https://banner.sharjah.ac.ae' },
              { id: 'uos_spring27_inst2', title: 'القسط الثاني لربيع 2027 (25%)', category: 'installment', dueDate: '2027-03-01T19:59:00.000Z', currency: 'AED', termName: 'ربيع 2026/27', methodNote: 'القسط الثاني via حساب الطالب أو SIB.', portalUrl: 'https://banner.sharjah.ac.ae' },
              { id: 'uos_spring27_inst3', title: 'القسط الثالث والأخير لربيع 2027 (25%)', category: 'installment', dueDate: '2027-04-01T19:59:00.000Z', currency: 'AED', termName: 'ربيع 2026/27', methodNote: 'المتبقي من رسوم فصل الربيع.', portalUrl: 'https://banner.sharjah.ac.ae' }
            ]
          }
        ]
      };
    }
    return {
      universityId: 'uos',
      headline: 'University of Sharjah (UOS) Student Finance Guide',
      defaultCurrency: 'AED',
      steps: [
        'Sign in to MyUoS Portal and open Banner Self-Service (MyUDC).',
        'Go to E-Services -> Student -> Student Account -> Account Summary to view exact tuition balances and due dates.',
        'Open Credit Card Payment inside Student Account to settle in full, pay the 50% initial installment, or split via Tabby / Tamara.',
        'When paying by Post-Dated Cheques (PDCs), submit cheques to UOS Finance before the initial semester due date to avoid the AED 500 late fee.'
      ],
      methods: [
        'Online Card & Wallets: Visa, MasterCard, Apple Pay, Google Pay, Samsung Pay (Tahseel gateway)',
        'Installments: Tabby & Tamara options inside the Banner online payment portal',
        'Sharjah Islamic Bank (SIB): Deposit directly at SIB ATMs or tellers using your UOS Student ID',
        'Post-Dated Cheques (PDCs): 50% upfront + 25% & 25% scheduled monthly cheques submitted on campus'
      ],
      portals: [
        {
          title: 'Banner Student Account (MyUDC)',
          url: 'https://banner.sharjah.ac.ae',
          description: 'View Account Summary, holds, and pay online'
        },
        {
          title: 'University of Sharjah Official Site',
          url: 'https://www.sharjah.ac.ae',
          description: 'Academic calendar and published fee policies'
        }
      ],
      presetTerms: [
        {
          id: 'uos-fall-2026',
          label: 'Fall 2026/27 Dates',
          items: [
            {
              id: 'uos_fall26_initial',
              title: 'Fall Initial Tuition (50% / PDC Cutoff)',
              category: 'tuition',
              dueDate: '2026-09-03T19:59:00.000Z',
              currency: 'AED',
              termName: 'Fall 2026/27',
              methodNote: 'Pay full or minimum 50% initial installment (or submit PDCs). Late fine of AED 500 applies after this deadline.',
              portalUrl: 'https://banner.sharjah.ac.ae'
            },
            {
              id: 'uos_fall26_census',
              title: 'Fall Add/Drop & Refund Cutoff',
              category: 'registration',
              dueDate: '2026-09-13T19:59:00.000Z',
              currency: 'AED',
              termName: 'Fall 2026/27',
              methodNote: 'Last day to drop/withdraw with tuition adjustment; full semester fees apply afterward.',
              portalUrl: 'https://banner.sharjah.ac.ae'
            },
            {
              id: 'uos_fall26_inst2',
              title: 'Fall 2nd Installment (25%)',
              category: 'installment',
              dueDate: '2026-10-01T19:59:00.000Z',
              currency: 'AED',
              termName: 'Fall 2026/27',
              methodNote: 'Second 25% installment or scheduled PDC clearance via Student Account / SIB.',
              portalUrl: 'https://banner.sharjah.ac.ae'
            },
            {
              id: 'uos_fall26_inst3',
              title: 'Fall 3rd Installment (Final 25%)',
              category: 'installment',
              dueDate: '2026-11-01T19:59:00.000Z',
              currency: 'AED',
              termName: 'Fall 2026/27',
              methodNote: 'Final 25% semester balance due via Student Account, Tahseel, Tabby/Tamara, or PDC.',
              portalUrl: 'https://banner.sharjah.ac.ae'
            }
          ]
        },
        {
          id: 'uos-spring-2027',
          label: 'Spring 2026/27 Dates',
          items: [
            {
              id: 'uos_spring27_initial',
              title: 'Spring Initial Tuition (50% / PDC Cutoff)',
              category: 'tuition',
              dueDate: '2027-01-21T19:59:00.000Z',
              currency: 'AED',
              termName: 'Spring 2026/27',
              methodNote: 'Minimum 50% upfront payment or Post-Dated Cheques required before deadline to avoid late fee.',
              portalUrl: 'https://banner.sharjah.ac.ae'
            },
            {
              id: 'uos_spring27_inst2',
              title: 'Spring 2nd Installment (25%)',
              category: 'installment',
              dueDate: '2027-03-01T19:59:00.000Z',
              currency: 'AED',
              termName: 'Spring 2026/27',
              methodNote: 'Second 25% tuition installment via Banner Student Account, SIB, or PDC.',
              portalUrl: 'https://banner.sharjah.ac.ae'
            },
            {
              id: 'uos_spring27_inst3',
              title: 'Spring 3rd Installment (Final 25%)',
              category: 'installment',
              dueDate: '2027-04-01T19:59:00.000Z',
              currency: 'AED',
              termName: 'Spring 2026/27',
              methodNote: 'Final 25% Spring tuition balance due.',
              portalUrl: 'https://banner.sharjah.ac.ae'
            }
          ]
        }
      ]
    };
  }

  if (isAr) {
    return {
      universityId: id,
      headline: 'دليل الدفع المالي والأقساط الجامعية',
      defaultCurrency: 'AED',
      steps: [
        'افتح نظام معلومات الطلبة بجامعتك (Banner / PeopleSoft) وانتقل إلى حساب الطالب -> ملخص الحساب.',
        'تحقق من إجمالي الرسوم ومواعيد الأقساط ومهل إيقاف التسجيل.',
        'أضف كل قسط أو رسوم هنا لتصلك تنبيهات مسبقة قبل مواعيد الاستحقاق.'
      ],
      methods: [
        'أضف الرسوم والأقساط يدوياً عبر زر + إضافة رسم.',
        'حدد العملة الدقيقة (AED أو USD أو SAR) وملاحظات الدفع لكل قسط.'
      ],
      portals: [],
      presetTerms: []
    };
  }

  return {
    universityId: id,
    headline: 'Student Finance & Installment Guide',
    defaultCurrency: 'AED',
    steps: [
      'Open your university Student Information System (Banner / PeopleSoft / Self-Service) and go to Student Account -> Account Summary.',
      'Check total term balance, installment split due dates, and registration hold cutoffs.',
      'Add each installment or deposit due date here so Courseboarder alerts you before late fees or registration blocks trigger.'
    ],
    methods: [
      'Add tuition, housing, registration deposit, or installment due dates manually via + Add Payment.',
      'Include your exact currency (AED, USD, EUR, SAR) and receipt notes for every installment.'
    ],
    portals: [],
    presetTerms: []
  };
}

/** Appends a term's preset payment milestones without duplicating existing or tombstoned ids. */
export function buildPresetPaymentsForTerm(
  universityId: string,
  termId: string,
  existing: PaymentItem[],
  tombstones: TombstoneMap = {},
  nowIso = new Date().toISOString()
): { added: number; items: PaymentItem[] } {
  const guide = universityPaymentGuide(universityId);
  const term = guide.presetTerms.find(t => t.id === termId);
  if (!term) return { added: 0, items: sanitizePayments(existing) };

  const clean = sanitizePayments(existing);
  const existingIds = new Set(clean.map(p => p.id));
  const nowMs = Date.now();
  const additions: PaymentItem[] = [];

  for (const p of term.items) {
    if (existingIds.has(p.id) || tombstones[p.id]) continue;
    const dueMs = Date.parse(p.dueDate);
    additions.push({
      id: p.id,
      title: p.title,
      category: p.category,
      currency: p.currency,
      dueDate: p.dueDate,
      status: !isNaN(dueMs) && dueMs < nowMs - 60 * 24 * 60 * 60 * 1000 ? 'paid' : 'pending',
      termName: p.termName,
      methodNote: p.methodNote,
      portalUrl: p.portalUrl,
      source: 'preset',
      createdAt: nowIso,
      updatedAt: nowIso
    });
  }

  return {
    added: additions.length,
    items: sortPayments([...clean, ...additions])
  };
}
