/**
 * Persian (RTL) translations for the RepoPulse dashboard.
 * English repository names, URLs, code identifiers, and technical labels remain LTR.
 */

export interface Translations {
  app: {
    title: string;
    subtitle: string;
    version: string;
  };
  header: {
    apiStatus: { connected: string; disconnected: string; checking: string };
    language: string;
    theme: string;
    languageNames: { fa: string; en: string };
    themeOptions: { dark: string; light: string };
  };
  search: {
    placeholder: string;
    button: string;
    loading: string;
    validationError: string;
    urlPlaceholder: string;
  };
  score: {
    overall: string;
    label: string;
    coverage: string;
    confidence: string;
    analyzedAt: string;
    repository: string;
    language: string;
    description: string;
    insufficientEvidence: string;
    insufficientCoverage: string;
    noData: string;
    labels: {
      excellent: string;
      good: string;
      fair: string;
      needsImprovement: string;
      atRisk: string;
      insufficient: string;
    };
  };
  factors: {
    title: string;
    developmentActivity: string;
    maintenance: string;
    documentation: string;
    testingAndCi: string;
    developerCommunity: string;
    weight: string;
    available: string;
    unavailable: string;
    confidence: string;
    explanation: string;
    evidence: string;
    strengths: string;
    weaknesses: string;
    noStrengths: string;
    noWeaknesses: string;
    score: string;
    na: string;
  };
  recommendations: {
    title: string;
    priority: { critical: string; high: string; medium: string; low: string; informational: string };
    category: string;
    reason: string;
    evidence: string;
    evidenceIds: string;
    severity: { info: string; low: string; medium: string; high: string };
    noRecommendations: string;
  };
  limitations: {
    title: string;
    disclaimer: string;
  };
  risks: {
    title: string;
    category: string;
    dataAvailability: string;
    rationale: string;
    evidence: string;
    confidence: string;
    noRisks: string;
    unavailable: string;
    reason: string;
    inferred: string;
    levels: { low: string; moderate: string; high: string; unknown: string };
    availability: { sufficient: string; partial: string; unavailable: string };
  };
  codeQuality: {
    title: string;
    structure: string;
    tooling: string;
    maintainability: string;
    languageSummary: string;
    mainLanguage: string;
    totalBytes: string;
    topLanguages: string;
    value: string;
    noObservations: string;
    limitations: string;
    unavailable: string;
    reason: string;
    languageUnavailable: string;
    bytes: string;
    unknown: string;
    statuses: {
      present: string;
      missing: string;
      partial: string;
      unavailable: string;
      informational: string;
      notApplicable: string;
    };
  };
  trends: {
    title: string;
    previousScore: string;
    latestScore: string;
    absoluteChange: string;
    percentChange: string;
    explanation: string;
    dataSufficiency: string;
    minimumRequired: string;
    factorTrends: string;
    noFactors: string;
    insufficient: string;
    risksTitle: string;
    codeQualityTitle: string;
    chartEmpty: string;
    modelMismatch: string;
    unavailable: string;
    notAvailable: string;
    notComputed: string;
    sufficient: string;
    insufficientShort: string;
    records: string;
    directions: {
      improving: string;
      declining: string;
      stable: string;
      insufficientData: string;
      unknown: string;
    };
  };
  states: {
    initial: string;
    loading: string;
    error: {
      invalidRepo: string;
      rateLimit: string;
      network: string;
      timeout: string;
      server: string;
      invalidResponse: string;
      unknown: string;
    };
    empty: string;
    retry: string;
  };
  charts: {
    factorComparison: string;
    overallScore: string;
    coverageConfidence: string;
    scoreHistory: string;
    historyEmpty: string;
    unavailable: string;
    factorScoreAria: string;
    factorUnavailableAria: string;
    overallScoreAria: string;
    gaugeInsufficient: string;
    gaugeLowCoverage: string;
    coverageLabel: string;
    confidenceLabel: string;
    coverageText: string;
    confidenceText: string;
    coverageConfidenceAria: string;
  };
  comparison: {
    title: string;
    subtitle: string;
    placeholder: string;
    add: string;
    remove: string;
    submit: string;
    loading: string;
    validationError: string;
    countError: string;
    partial: string;
    allFailed: string;
    ranking: string;
    noRanking: string;
    incompatibility: string;
    warnings: string;
    repository: string;
    score: string;
    label: string;
    coverage: string;
    confidence: string;
    model: string;
    rank: string;
    factors: string;
    failed: string;
    insufficient: string;
    unavailableFactor: string;
    empty: string;
    errors: {
      count: string;
      emptyField: string;
      invalidRepository: string;
      duplicate: string;
    };
  };
  history: {
    title: string;
    subtitle: string;
    placeholder: string;
    load: string;
    loading: string;
    empty: string;
    invalid: string;
    error: string;
    current: string;
    previous: string;
    noPrevious: string;
    change: string;
    records: string;
    model: string;
    modelMismatch: string;
    capturedAt: string;
    chartTitle: string;
    insufficient: string;
    total: string;
    noNumeric: string;
  };
  dependency: {
    title: string;
    subtitle: string;
    placeholder: string;
    load: string;
    loading: string;
    invalid: string;
    error: string;
    repository: string;
    generatedAt: string;
    inventoryStatus: { present: string; missing: string; unavailable: string };
    inventoryNote: { present: string; missing: string; unavailable: string };
    treeTruncated: string;
    treeTruncatedReason: string;
    truncationReasons: { github: string; entryLimit: string; none: string };
    yes: string;
    no: string;
    lowerBound: string;
    lowerBoundNote: string;
    manifestCount: string;
    packageRootCount: string;
    ecosystems: string;
    noEcosystems: string;
    summary: string;
    summaryLabels: {
      parsed: string;
      partial: string;
      unsupported: string;
      unavailable: string;
      tooLarge: string;
      invalid: string;
      notAnalyzed: string;
      observedDeclarations: string;
    };
    manifests: string;
    noManifests: string;
    manifestDetails: string;
    path: string;
    packageRoot: string;
    repositoryRoot: string;
    ecosystem: string;
    format: string;
    blobSha: string;
    sizeBytes: string;
    status: string;
    reason: string;
    declarations: string;
    diagnostics: string;
    noDeclarations: string;
    noDiagnostics: string;
    name: string;
    group: string;
    constraint: string;
    noConstraint: string;
    notAvailable: string;
    groups: { runtime: string; development: string; peer: string; optional: string; indirect: string };
    statuses: {
      parsed: string;
      partial: string;
      unsupported: string;
      unavailable: string;
      tooLarge: string;
      invalid: string;
      notAnalyzed: string;
    };
    warnings: string;
    noWarnings: string;
    limitations: string;
  };
  footer: {
    disclaimer: string;
  };
  meta: {
    documentTitle: string;
    buildStatus: string;
  };
}

export const faTranslations: Translations = {
  app: {
    title: "RepoPulse",
    subtitle: "پلتفرم هوشمند تحلیل مخازن گیت‌هاب",
    version: "نسخه",
  },
  header: {
    apiStatus: {
      connected: "متصل",
      disconnected: "قطع شده",
      checking: "بررسی...",
    },
    language: "زبان",
    theme: "پوسته",
    languageNames: { fa: "فارسی", en: "English" },
    themeOptions: { dark: "حالت تاریک", light: "حالت روشن" },
  },
  search: {
    placeholder: "مخزن را وارد کنید (مثال: owner/repository)",
    button: "تحلیل",
    loading: "در حال تحلیل...",
    validationError: "فرمت نامعتبر. از owner/repository یا URL گیت‌هاب استفاده کنید.",
    urlPlaceholder: "https://github.com/owner/repository",
  },
  score: {
    overall: "امتیاز کلی",
    label: "برچسب",
    coverage: "پوشش",
    confidence: "اطمینان",
    analyzedAt: "زمان تحلیل",
    repository: "مخزن",
    language: "زبان اصلی",
    description: "توضیحات",
    insufficientEvidence: "داده کافی برای امتیازدهی وجود ندارد",
    insufficientCoverage: "پوشش پایین — امتیاز قابل اعتماد نیست",
    noData: "داده‌ای موجود نیست",
    labels: {
      excellent: "عالی",
      good: "خوب",
      fair: "متوسط",
      needsImprovement: "نیاز به بهبود",
      atRisk: "در معرض خطر",
      insufficient: "شواهد ناکافی",
    },
  },
  factors: {
    title: "عوامل امتیازدهی",
    developmentActivity: "فعالیت توسعه",
    maintenance: "نگهداری",
    documentation: "مستندات",
    testingAndCi: "تست و CI",
    developerCommunity: "جامعه توسعه‌دهندگان",
    weight: "وزن",
    available: "در دسترس",
    unavailable: "نامشخص",
    confidence: "اطمینان",
    explanation: "توضیح",
    evidence: "شواهد",
    strengths: "نقاط قوت",
    weaknesses: "نقاط ضعف",
    noStrengths: "هیچ نکته قوتی مشاهده نشد",
    noWeaknesses: "هیچ نکته ضعفی مشاهده نشد",
    score: "امتیاز",
    na: "—",
  },
  recommendations: {
    title: "پیشنهادها",
    priority: {
      critical: " بحرانی",
      high: " بالا",
      medium: " متوسط",
      low: " پایین",
      informational: " اطلاعی",
    },
    category: "دسته",
    reason: "دلیل",
    evidence: "مستندات",
    evidenceIds: "شناسه شواهد",
    severity: { info: "اطلاعی", low: "کم", medium: "متوسط", high: "زیاد" },
    noRecommendations: "هیچ پیشنهادی وجود ندارد",
  },
  limitations: {
    title: "محدودیت‌ها",
    disclaimer: "امتیازات سلامت مخزن، شاخص‌های مبتنی بر شواهد هستند، نه قضاوت قطعی درباره کیفیت کد، امنیت، یا اجرای موفق تست‌ها.",
  },
  risks: {
    title: "مخاطرات مخزن",
    category: "دسته",
    dataAvailability: "دسترسی به داده",
    rationale: "استدلال",
    evidence: "شواهد",
    confidence: "اطمینان",
    noRisks: "مخاطره‌ای شناسایی نشد",
    unavailable: "ارزیابی مخاطره در تاریخچه ذخیره‌شده موجود نیست",
    reason: "رکوردهای تاریخی فعلی مشاهدات مخاطره را ذخیره نمی‌کنند",
    inferred: "استنباطی",
    levels: { low: "پایین", moderate: "متوسط", high: "بالا", unknown: "نامشخص" },
    availability: { sufficient: "کافی", partial: "جزئی", unavailable: "نامشخص" },
  },
  codeQuality: {
    title: "کیفیت کد",
    structure: "ساختار",
    tooling: "ابزارها",
    maintainability: "نگهداری‌پذیری",
    languageSummary: "خلاصه زبان‌ها",
    mainLanguage: "زبان اصلی",
    totalBytes: "حجم کل",
    topLanguages: "برترین زبان‌ها",
    value: "مقدار",
    noObservations: "مشاهداتی در این دسته ثبت نشده است",
    limitations: "محدودیت‌ها",
    unavailable: "مشاهدات کیفیت کد در تاریخچه ذخیره‌شده موجود نیست",
    reason: "رکوردهای تاریخی فعلی مشاهدات کیفیت کد را ذخیره نمی‌کنند",
    languageUnavailable: "خلاصه زبان در دسترس نیست",
    bytes: "بایت",
    unknown: "نامشخص",
    statuses: {
      present: "موجود",
      missing: "مفقود",
      partial: "جزئی",
      unavailable: "نامشخص",
      informational: "اطلاعی",
      notApplicable: "اعمال نشدنی",
    },
  },
  trends: {
    title: "روندهای تاریخی",
    previousScore: "امتیاز قبلی",
    latestScore: "امتیاز فعلی",
    absoluteChange: "تغییر مطلق",
    percentChange: "تغییر درصدی",
    explanation: "توضیح",
    dataSufficiency: "کفایت داده",
    minimumRequired: "حداقل مورد نیاز",
    factorTrends: "روند عوامل",
    noFactors: "عوامل روند موجود نیست",
    insufficient: "شواهد ناکافی برای محاسبه روند",
    risksTitle: "روند مخاطرات",
    codeQualityTitle: "روند کیفیت کد",
    chartEmpty: "داده کافی برای نمودار وجود ندارد",
    modelMismatch: "نسخه‌های مدل امتیازدهی متفاوت؛ مقایسه معتبر نیست",
    unavailable: "داده روند در دسترس نیست",
    notAvailable: "نامشخص",
    notComputed: "محاسبه نشده",
    sufficient: "کافی",
    insufficientShort: "ناکافی",
    records: "رکورد",
    directions: {
      improving: "بهبودی",
      declining: "کاهش",
      stable: "ثابت",
      insufficientData: "شواهد ناکافی",
      unknown: "نامشخص",
    },
  },
  states: {
    initial: "برای شروع، یک مخزن گیت‌هاب را جستجو کنید",
    loading: "در حال دریافت و امتیازدهی...",
    error: {
      invalidRepo: "مخزن یافت نشد یا فرمت نامعتبر است",
      rateLimit: "محدودیت نرخ گیت‌هاب رسیده است. بعداً تلاش کنید.",
      network: "خطای شبکه — سرور در دسترس نیست",
      timeout: "زمان درخواست به پایان رسید — دوباره تلاش کنید",
      server: "خطای سرور — بعداً تلاش کنید",
      invalidResponse: "پاسخ نامعتبر از سرور دریافت شد",
      unknown: "خطای ناشناخته رخ داد",
    },
    empty: "داده‌ای برای نمایش وجود ندارد",
    retry: "تلاش مجدد",
  },
  charts: {
    factorComparison: "مقایسه عوامل",
    overallScore: "امتیاز کلی",
    coverageConfidence: "پوشش و اطمینان",
    scoreHistory: "نمودار تاریخچه امتیاز",
    historyEmpty: "هیچ امتیاز عددی برای ترسیم وجود ندارد",
    unavailable: "نامشخص",
    factorScoreAria: "{label}: {score} / 100",
    factorUnavailableAria: "{label}: {value}",
    overallScoreAria: "امتیاز کلی: {score}/100",
    gaugeInsufficient: "شواهد ناکافی",
    gaugeLowCoverage: "پوشش پایین",
    coverageLabel: "پوشش",
    confidenceLabel: "اطمینان",
    coverageText: "پوشش: {value}%",
    confidenceText: "اطمینان: {value}%",
    coverageConfidenceAria: "پوشش {coverage}%، اطمینان {confidence}%",
  },
  comparison: {
    title: "مقایسه مخازن",
    subtitle: "۲ تا ۵ مخزن را با مدل امتیازدهی یکسان مقایسه کنید",
    placeholder: "owner/repository یا URL گیت‌هاب",
    add: "افزودن مخزن",
    remove: "حذف",
    submit: "مقایسه",
    loading: "در حال تحلیل و مقایسه...",
    validationError: "ورودی‌ها را بررسی کنید",
    countError: "بین ۲ تا ۵ مخزن وارد کنید",
    partial: "برخی مخازن تحلیل نشدند؛ نتایج موفق نمایش داده شده‌اند",
    allFailed: "هیچ مخزنی تحلیل نشد",
    ranking: "رتبه‌بندی",
    noRanking: "رتبه‌بندی در دسترس نیست (امتیازها قابل مقایسه نیستند)",
    incompatibility: "نسخه مدل امتیازدهی متفاوت است؛ امتیازها مستقیماً قابل مقایسه نیستند",
    warnings: "هشدارها",
    repository: "مخزن",
    score: "امتیاز",
    label: "برچسب",
    coverage: "پوشش",
    confidence: "اطمینان",
    model: "مدل",
    rank: "رتبه",
    factors: "عوامل",
    failed: "ناموفق",
    insufficient: "شواهد ناکافی",
    unavailableFactor: "نامشخص",
    empty: "برای مقایسه، حداقل دو مخزن وارد کنید",
    errors: {
      count: "بین {min} تا {max} مخزن وارد کنید",
      emptyField: "در هر فیلد یک مخزن وارد کنید",
      invalidRepository: "مخزن نامعتبر است. از owner/repository یا URL گیت‌هاب استفاده کنید",
      duplicate: "مخزن تکراری: {repository}.",
    },
  },
  history: {
    title: "تاریخچه امتیاز",
    subtitle: "روند امتیازهای ذخیره‌شده هر مخزن",
    placeholder: "owner/repository",
    load: "بارگذاری تاریخچه",
    loading: "در حال بارگذاری تاریخچه...",
    empty: "هیچ رکورد تاریخی برای این مخزن ذخیره نشده است",
    invalid: "شناسه مخزن نامعتبر است",
    error: "بارگذاری تاریخچه ناموفق بود",
    current: "امتیاز فعلی",
    previous: "امتیاز قبلی",
    noPrevious: "رکورد قبلی وجود ندارد",
    change: "تغییر",
    records: "رکوردها",
    model: "نسخه مدل",
    modelMismatch: "رکوردها چند نسخه مدل امتیازدهی دارند؛ امتیازها مستقیماً قابل مقایسه نیستند",
    capturedAt: "زمان ثبت",
    chartTitle: "نمودار روند امتیاز",
    insufficient: "شواهد ناکافی",
    total: "کل",
    noNumeric: "امتیاز عددی برای نمایش وجود ندارد",
  },
  dependency: {
    title: "هوشمندی وابستگی‌ها",
    subtitle: "شواهد اعلانی و کرانمند از مانیفست‌ها — نه نسخه‌های نصب‌شده یا امتیاز مخاطره وابستگی",
    placeholder: "owner/repository یا URL گیت‌هاب",
    load: "بررسی وابستگی‌ها",
    loading: "در حال بررسی مانیفست‌های وابستگی...",
    invalid: "شناسه مخزن نامعتبر است",
    error: "بارگذاری هوشمندی وابستگی‌ها ناموفق بود",
    repository: "مخزن",
    generatedAt: "زمان تولید",
    inventoryStatus: { present: "موجود", missing: "شناسایی نشد", unavailable: "نامشخص" },
    inventoryNote: {
      present: "دست‌کم یک مانیفست پشتیبانی‌شده در درخت گردآوری‌شده مخزن شناسایی شد.",
      missing: "هیچ مانیفست پشتیبانی‌شده‌ای در درخت در دسترس شناسایی نشد. این وضعیت ثابت نمی‌کند که مخزن وابستگی ندارد.",
      unavailable: "شواهد موجودی مانیفست در دسترس نیست؛ شمارش‌های عددی به‌جای صفر به‌صورت نامشخص نمایش داده می‌شوند.",
    },
    treeTruncated: "درخت مخزن بریده شد",
    treeTruncatedReason: "دلیل برش",
    truncationReasons: {
      github: "پاسخ درخت گیت‌هاب",
      entryLimit: "محدودیت ورودی‌های گردآوری",
      none: "هیچ",
    },
    yes: "بله",
    no: "خیر",
    lowerBound: "کران پایین",
    lowerBoundNote: "شمارش‌های مشاهده‌شده کران پایین هستند؛ ممکن است شواهد بیشتری وجود داشته باشد.",
    manifestCount: "مانیفست‌های کشف‌شده",
    packageRootCount: "ریشه‌های بسته",
    ecosystems: "اکوسیستم‌ها (ریشه‌های بسته)",
    noEcosystems: "هیچ اکوسیستمی شناسایی نشد",
    summary: "خلاصه تحلیل مانیفست‌ها",
    summaryLabels: {
      parsed: "مانیفست‌های تجزیه‌شده",
      partial: "مانیفست‌های جزئی",
      unsupported: "مانیفست‌های پشتیبانی‌نشده",
      unavailable: "مانیفست‌های نامشخص",
      tooLarge: "مانیفست‌های بزرگ‌تر از حد مجاز",
      invalid: "مانیفست‌های نامعتبر",
      notAnalyzed: "مانیفست‌های تحلیل‌نشده",
      observedDeclarations: "اعلان‌های مشاهده‌شده",
    },
    manifests: "مانیفست‌های شناسایی‌شده",
    noManifests: "هیچ مانیفست شناسایی‌شده‌ای برای نمایش وجود ندارد",
    manifestDetails: "جزئیات مانیفست",
    path: "مسیر",
    packageRoot: "ریشه بسته",
    repositoryRoot: "ریشه مخزن",
    ecosystem: "اکوسیستم",
    format: "قالب",
    blobSha: "شناسه SHA بلاب",
    sizeBytes: "حجم (بایت)",
    status: "وضعیت",
    reason: "دلیل",
    declarations: "اعلان‌های وابستگی",
    diagnostics: "تشخیص‌ها",
    noDeclarations: "هیچ اعلانی برای این مانیفست ثبت نشده است",
    noDiagnostics: "هیچ تشخیصی ثبت نشده است",
    name: "نام",
    group: "گروه",
    constraint: "قید اعلام‌شده",
    noConstraint: "بدون قید",
    notAvailable: "نامشخص",
    groups: {
      runtime: "اجرا",
      development: "توسعه",
      peer: "همتا",
      optional: "اختیاری",
      indirect: "غیرمستقیم",
    },
    statuses: {
      parsed: "تجزیه‌شده",
      partial: "جزئی",
      unsupported: "پشتیبانی‌نشده",
      unavailable: "نامشخص",
      tooLarge: "بزرگ‌تر از حد مجاز",
      invalid: "نامعتبر",
      notAnalyzed: "تحلیل‌نشده",
    },
    warnings: "هشدارها",
    noWarnings: "هیچ هشداری وجود ندارد",
    limitations: "محدودیت‌ها",
  },
  footer: {
    disclaimer: "RepoPulse — امتیازدهی مبتنی بر شواهد، نه قضاوت قطعی",
  },
  meta: {
    documentTitle: "RepoPulse — داشبورد هوشمند مخازن",
    buildStatus: "RepoPulse v{version} · فاز {phase} — دریافت داده، امتیازدهی قطعی سلامت و داشبورد تعاملی از طریق API، CLI و وب در دسترس است.",
  },
};

export const enTranslations: Translations = {
  app: {
    title: "RepoPulse",
    subtitle: "GitHub Repository Intelligence Platform",
    version: "Version",
  },
  header: {
    apiStatus: { connected: "Connected", disconnected: "Disconnected", checking: "Checking..." },
    language: "Language",
    theme: "Theme",
    languageNames: { fa: "فارسی", en: "English" },
    themeOptions: { dark: "Dark Mode", light: "Light Mode" },
  },
  search: {
    placeholder: "Enter repository (e.g., owner/repository)",
    button: "Analyze",
    loading: "Analyzing...",
    validationError: "Invalid format. Use owner/repository or GitHub URL.",
    urlPlaceholder: "https://github.com/owner/repository",
  },
  score: {
    overall: "Overall Score",
    label: "Label",
    coverage: "Coverage",
    confidence: "Confidence",
    analyzedAt: "Analyzed At",
    repository: "Repository",
    language: "Main Language",
    description: "Description",
    insufficientEvidence: "Insufficient evidence for a reliable score",
    insufficientCoverage: "Low coverage — score is not reliable",
    noData: "No data available",
    labels: {
      excellent: "Excellent",
      good: "Good",
      fair: "Fair",
      needsImprovement: "Needs Improvement",
      atRisk: "At Risk",
      insufficient: "Insufficient",
    },
  },
  factors: {
    title: "Score Factors",
    developmentActivity: "Development Activity",
    maintenance: "Maintenance",
    documentation: "Documentation",
    testingAndCi: "Testing & CI",
    developerCommunity: "Developer Community",
    weight: "Weight",
    available: "Available",
    unavailable: "Unavailable",
    confidence: "Confidence",
    explanation: "Explanation",
    evidence: "Evidence",
    strengths: "Strengths",
    weaknesses: "Weaknesses",
    noStrengths: "No strengths observed",
    noWeaknesses: "No weaknesses observed",
    score: "Score",
    na: "—",
  },
  recommendations: {
    title: "Recommendations",
    priority: { critical: "Critical", high: "High", medium: "Medium", low: "Low", informational: "Informational" },
    category: "Category",
    reason: "Reason",
    evidence: "Evidence",
    evidenceIds: "Evidence IDs",
    severity: { info: "Info", low: "Low", medium: "Medium", high: "High" },
    noRecommendations: "No recommendations",
  },
  limitations: {
    title: "Limitations",
    disclaimer: "Repository health scores are evidence-based indicators, not a definitive judgment of source-code quality, security, or successful test execution.",
  },
  risks: {
    title: "Repository Risks",
    category: "Category",
    dataAvailability: "Data Availability",
    rationale: "Rationale",
    evidence: "Evidence",
    confidence: "Confidence",
    noRisks: "No risks identified",
    unavailable: "Risk assessment is not available from stored history",
    reason: "Current history records do not store risk observations",
    inferred: "Inferred",
    levels: { low: "Low", moderate: "Moderate", high: "High", unknown: "Unknown" },
    availability: { sufficient: "Sufficient", partial: "Partial", unavailable: "Unavailable" },
  },
  codeQuality: {
    title: "Code Quality",
    structure: "Structure",
    tooling: "Tooling",
    maintainability: "Maintainability",
    languageSummary: "Language Summary",
    mainLanguage: "Main Language",
    totalBytes: "Total Bytes",
    topLanguages: "Top Languages",
    value: "Value",
    noObservations: "No observations in this category",
    limitations: "Limitations",
    unavailable: "Code quality observations are not available from stored history",
    reason: "Current history records do not store code quality observations",
    languageUnavailable: "Language summary unavailable",
    bytes: "bytes",
    unknown: "Unknown",
    statuses: {
      present: "Present",
      missing: "Missing",
      partial: "Partial",
      unavailable: "Unavailable",
      informational: "Informational",
      notApplicable: "Not Applicable",
    },
  },
  trends: {
    title: "Historical Trends",
    previousScore: "Previous Score",
    latestScore: "Latest Score",
    absoluteChange: "Absolute Change",
    percentChange: "Percent Change",
    explanation: "Explanation",
    dataSufficiency: "Data Sufficiency",
    minimumRequired: "Minimum Required",
    factorTrends: "Factor Trends",
    noFactors: "No factor trends available",
    insufficient: "Insufficient evidence for trend calculation",
    risksTitle: "Risk Trends",
    codeQualityTitle: "Code Quality Trends",
    chartEmpty: "Insufficient data for chart",
    modelMismatch: "Scoring model versions differ; comparison is not reliable",
    unavailable: "Trend data unavailable",
    notAvailable: "N/A",
    notComputed: "Not computed",
    sufficient: "Sufficient",
    insufficientShort: "Insufficient",
    records: "records",
    directions: {
      improving: "Improving",
      declining: "Declining",
      stable: "Stable",
      insufficientData: "Insufficient Data",
      unknown: "Unknown",
    },
  },
  states: {
    initial: "Search a GitHub repository to begin",
    loading: "Fetching and scoring...",
    error: {
      invalidRepo: "Repository not found or invalid format",
      rateLimit: "GitHub rate limit reached. Try again later.",
      network: "Network error — server unreachable",
      timeout: "Request timed out — try again",
      server: "Server error — try again later",
      invalidResponse: "The server returned an invalid response",
      unknown: "An unknown error occurred",
    },
    empty: "No data to display",
    retry: "Retry",
  },
  charts: {
    factorComparison: "Factor Comparison",
    overallScore: "Overall Score",
    coverageConfidence: "Coverage & Confidence",
    scoreHistory: "Score history chart",
    historyEmpty: "No numeric score available to plot",
    unavailable: "N/A",
    factorScoreAria: "{label}: {score} / 100",
    factorUnavailableAria: "{label}: {value}",
    overallScoreAria: "Overall score: {score}/100",
    gaugeInsufficient: "Insufficient Evidence",
    gaugeLowCoverage: "Low Coverage",
    coverageLabel: "Coverage",
    confidenceLabel: "Confidence",
    coverageText: "Coverage: {value}%",
    confidenceText: "Confidence: {value}%",
    coverageConfidenceAria: "Coverage {coverage}%, Confidence {confidence}%",
  },
  comparison: {
    title: "Repository Comparison",
    subtitle: "Compare 2–5 repositories using the same scoring model",
    placeholder: "owner/repository or GitHub URL",
    add: "Add repository",
    remove: "Remove",
    submit: "Compare",
    loading: "Analyzing and comparing...",
    validationError: "Check the entered values",
    countError: "Enter between 2 and 5 repositories",
    partial: "Some repositories could not be analyzed; successful results are shown",
    allFailed: "No repositories could be analyzed",
    ranking: "Ranking",
    noRanking: "Ranking is unavailable (scores are not comparable)",
    incompatibility: "Scores use different model versions and are not directly comparable",
    warnings: "Warnings",
    repository: "Repository",
    score: "Score",
    label: "Label",
    coverage: "Coverage",
    confidence: "Confidence",
    model: "Model",
    rank: "Rank",
    factors: "Factors",
    failed: "Failed",
    insufficient: "Insufficient evidence",
    unavailableFactor: "N/A",
    empty: "Enter at least two repositories to compare",
    errors: {
      count: "Provide between {min} and {max} repositories.",
      emptyField: "Enter a repository in every field.",
      invalidRepository: "Invalid repository. Use owner/repository or a GitHub URL.",
      duplicate: "Duplicate repository: {repository}.",
    },
  },
  history: {
    title: "Score History",
    subtitle: "Trend of stored scores for a repository",
    placeholder: "owner/repository",
    load: "Load history",
    loading: "Loading history...",
    empty: "No history records are stored for this repository",
    invalid: "Invalid repository identifier",
    error: "History could not be loaded",
    current: "Current score",
    previous: "Previous score",
    noPrevious: "No previous record",
    change: "Change",
    records: "Records",
    model: "Model version",
    modelMismatch: "Records span multiple scoring model versions; scores are not directly comparable",
    capturedAt: "Captured at",
    chartTitle: "Score trend chart",
    insufficient: "Insufficient evidence",
    total: "Total",
    noNumeric: "No numeric score available",
  },
  dependency: {
    title: "Dependency Intelligence",
    subtitle: "Bounded declarative manifest evidence — not installed versions or dependency risk scores",
    placeholder: "owner/repository or GitHub URL",
    load: "Inspect dependencies",
    loading: "Inspecting dependency manifests...",
    invalid: "Invalid repository identifier",
    error: "Dependency Intelligence could not be loaded",
    repository: "Repository",
    generatedAt: "Generated at",
    inventoryStatus: { present: "Present", missing: "Not detected", unavailable: "Unavailable" },
    inventoryNote: {
      present: "At least one supported manifest was detected in the collected repository tree.",
      missing: "No supported manifest was detected in the available repository tree. This does not establish that the repository has no dependencies.",
      unavailable: "Manifest inventory evidence is unavailable; numeric counts are shown as N/A instead of zero.",
    },
    treeTruncated: "Repository tree truncated",
    treeTruncatedReason: "Truncation reason",
    truncationReasons: {
      github: "GitHub tree response",
      entryLimit: "Collection entry limit",
      none: "None",
    },
    yes: "Yes",
    no: "No",
    lowerBound: "Lower bound",
    lowerBoundNote: "Observed counts are a lower bound; additional evidence may exist.",
    manifestCount: "Manifests discovered",
    packageRootCount: "Package roots",
    ecosystems: "Ecosystems (package roots)",
    noEcosystems: "No ecosystems detected",
    summary: "Manifest analysis summary",
    summaryLabels: {
      parsed: "Parsed manifests",
      partial: "Partial manifests",
      unsupported: "Unsupported manifests",
      unavailable: "Unavailable manifests",
      tooLarge: "Too-large manifests",
      invalid: "Invalid manifests",
      notAnalyzed: "Not-analyzed manifests",
      observedDeclarations: "Observed declarations",
    },
    manifests: "Detected manifests",
    noManifests: "No detected manifests to display",
    manifestDetails: "Manifest details",
    path: "Path",
    packageRoot: "Package root",
    repositoryRoot: "Repository root",
    ecosystem: "Ecosystem",
    format: "Format",
    blobSha: "Blob SHA",
    sizeBytes: "Size (bytes)",
    status: "Status",
    reason: "Reason",
    declarations: "Dependency declarations",
    diagnostics: "Diagnostics",
    noDeclarations: "No declarations recorded for this manifest",
    noDiagnostics: "No diagnostics recorded",
    name: "Name",
    group: "Group",
    constraint: "Declared constraint",
    noConstraint: "No constraint",
    notAvailable: "N/A",
    groups: {
      runtime: "Runtime",
      development: "Development",
      peer: "Peer",
      optional: "Optional",
      indirect: "Indirect",
    },
    statuses: {
      parsed: "Parsed",
      partial: "Partial",
      unsupported: "Unsupported",
      unavailable: "Unavailable",
      tooLarge: "Too large",
      invalid: "Invalid",
      notAnalyzed: "Not analyzed",
    },
    warnings: "Warnings",
    noWarnings: "No warnings",
    limitations: "Limitations",
  },
  footer: {
    disclaimer: "RepoPulse — evidence-based scoring, not a definitive judgment",
  },
  meta: {
    documentTitle: "RepoPulse — Repository Intelligence Dashboard",
    buildStatus: "RepoPulse v{version} · Phase {phase} — ingestion, deterministic health scoring, and the interactive dashboard are available via API, CLI, and web.",
  },
};

export function getTranslations(locale: "fa" | "en" = "fa"): Translations {
  return locale === "fa" ? faTranslations : enTranslations;
}

/** Replace simple `{placeholder}` tokens in a translation template. */
export function formatTranslation(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}

/** Translate a server-provided score label; unknown labels stay readable. */
export function formatScoreLabel(
  label: string | null,
  t: Translations,
): string {
  if (label === null) return "—";
  switch (label) {
    case "excellent":
      return t.score.labels.excellent;
    case "good":
      return t.score.labels.good;
    case "fair":
      return t.score.labels.fair;
    case "needs-improvement":
      return t.score.labels.needsImprovement;
    case "at-risk":
      return t.score.labels.atRisk;
    case "insufficient":
      return t.score.labels.insufficient;
    default:
      return label.replace(/-/g, " ");
  }
}
