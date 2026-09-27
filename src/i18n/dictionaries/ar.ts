import type { Dictionary } from "./en";

/**
 * The Arabic dictionary.
 *
 * Annotated with `Dictionary`, so the shape is enforced at compile time — a
 * missing key here fails the build rather than rendering an English string.
 *
 * ⚠️ EVERY STRING IN THIS FILE IS A DRAFT FOR THE USER'S REVIEW.
 * It is Modern Standard Arabic written by a non-native speaker of the register
 * this product needs. On a reference instrument, approximate Arabic costs more
 * trust than it saves time. The review is the gate that closes Session 10C, not
 * this draft.
 *
 * Conventions applied here:
 * - Brand and product names stay in Latin script: DoctorFPL, Fantasy Premier
 *   League. Arabic FPL communities use the transliteration "فانتازي" for the
 *   game itself, which is used in running text but not for the official name.
 * - No Arabic-Indic digits. FPL data is Western-numeral throughout, and mixing
 *   numeral systems inside one table destroys column scanning.
 */
export const ar: Dictionary = {
  common: {
    siteName: "DoctorFPL",
    language: "اللغة",
    switchLanguage: "English",
    signingIn: "جارٍ تسجيل الدخول",
  },
  nav: {
    signIn: "تسجيل الدخول",
    signUp: "إنشاء حساب",
    signOut: "تسجيل الخروج",
    settings: "الإعدادات",
  },
  footer: {
    disclaimer:
      "موقع غير رسمي من إعداد المشجعين، وغير تابع للدوري الإنجليزي الممتاز أو لـ Fantasy Premier League ولا معتمد منهما.",
    copyright: "© {year} DoctorFPL",
  },
  metadata: {
    title: "DoctorFPL",
    description:
      "مواعيد مباريات فانتازي الدوري الإنجليزي والإحصائيات والتسريبات واختيارات الخبراء ومخطط الفريق — بالعربية والإنجليزية.",
  },
};
