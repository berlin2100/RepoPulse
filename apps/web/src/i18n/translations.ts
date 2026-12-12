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
    noRecommendations: string;
  };
  limitations: {
    title: string;
    disclaimer: string;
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
  };
  charts: {
    factorComparison: string;
    overallScore: string;
    coverageConfidence: string;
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
  footer: {
    disclaimer: string;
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
    noRecommendations: "هیچ پیشنهادی وجود ندارد",
  },
  limitations: {
    title: "محدودیت‌ها",
    disclaimer: "امتیازات سلامت مخزن، شاخص‌های مبتنی بر شواهد هستند، نه قضاوت قطعی درباره کیفیت کد، امنیت، یا اجرای موفق تست‌ها.",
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
  },
  charts: {
    factorComparison: "مقایسه عوامل",
    overallScore: "امتیاز کلی",
    coverageConfidence: "پوشش و اطمینان",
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
  footer: {
    disclaimer: "RepoPulse — امتیازدهی مبتنی بر شواهد، نه قضاوت قطعی",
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
    noRecommendations: "No recommendations",
  },
  limitations: {
    title: "Limitations",
    disclaimer: "Repository health scores are evidence-based indicators, not a definitive judgment of source-code quality, security, or successful test execution.",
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
  },
  charts: {
    factorComparison: "Factor Comparison",
    overallScore: "Overall Score",
    coverageConfidence: "Coverage & Confidence",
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
  footer: {
    disclaimer: "RepoPulse — evidence-based scoring, not a definitive judgment",
  },
};

export function getTranslations(locale: "fa" | "en" = "fa"): Translations {
  return locale === "fa" ? faTranslations : enTranslations;
}
