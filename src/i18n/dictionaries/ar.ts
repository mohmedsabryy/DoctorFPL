import type { Dictionary } from "./en";

/**
 * The Arabic dictionary.
 *
 * ⚠️ DRAFT — AWAITING REVIEW. Nothing here renders as the finished product:
 * `dir` is still "ltr" on both locales (see the locale layout), so `/ar` is not
 * presented as an Arabic experience until 10C-3, which happens only after a
 * line-by-line review. This file exists now because `Dictionary` is enforced by
 * the type — a missing key is a compile error — and that enforcement is worth
 * more than a temporarily weakened type.
 *
 * ── Register: Modern Standard Arabic, informal imperative ──────────────────
 *
 * The register Google, Facebook, Apple and Stripe use in Arabic: standard
 * vocabulary with a direct imperative — سجّل، احفظ، جرّب، اختر، ابدأ — and never
 * يرجى. Two things this is NOT:
 *
 *   - Not a dialect. No مش، إزاي، لسه، ده. The launch audience is Arabic-wide —
 *     the existing Facebook page reaches Gulf, Levant and Maghreb readers as well
 *     as Egyptian ones, and dialect reads as dialect to everyone outside it.
 *   - Not formal. يرجى التسجيل and يجب عليك are the machine-translated register:
 *     correct Arabic that makes a tool feel older than it is.
 *
 * ── Conventions ─────────────────────────────────────────────────────────────
 * - Brand and product names stay in Latin script: DoctorFPL, FPL, Fantasy
 *   Premier League, Google, Facebook, Telegram. Arabic running text uses
 *   فانتازي for the game itself.
 * - Placeholders are identical to the English — {provider}, {min}, {year} — and
 *   are MOVED to wherever Arabic word order wants them, never concatenated.
 *   "That {provider} account is already connected" becomes
 *   "حساب {provider} هذا متصل بالفعل" — the variable lands in the middle.
 * - Western digits throughout: FPL data is Western-numeral, and mixing numeral
 *   systems inside one table destroys column scanning.
 * - FPL terms follow the approved glossary, not a blanket rule. Translate where
 *   Arabic sports media uses an Arabic word (Gameweek -> الجولة, Captain -> الكابتن,
 *   Clean Sheet -> شباك نظيفة); keep the community transliteration where the term
 *   is an official game mechanic players say in English (Deadline -> الديدلاين,
 *   Wildcard -> الوايلد كارد, Free Hit -> الفري هيت); and leave the acronyms the
 *   community says as-is in Latin script (FDR, BPS, DEFCON). The full list lives
 *   in docs/03-i18n-strings.md.
 */
export const ar: Dictionary = {
  common: {
    siteName: "DoctorFPL",
    language: "اللغة",
    notRankedYet: "لم يُصنَّف بعد",
    close: "إغلاق",
    cancel: "إلغاء",
    updated: "آخر تحديث {time}",
    stale: "هذه آخر بيانات متاحة",
    unavailableHeading: "البيانات غير متاحة حاليًا",
    unavailableBody:
      "لم نتمكن من تحميل آخر نسخة محفوظة. جرّب مرة أخرى بعد بضع دقائق.",
    notAvailable: "–",
    all: "الكل",
  },
  nav: {
    signIn: "تسجيل الدخول",
    signUp: "إنشاء حساب",
    signOut: "تسجيل الخروج",
    signOutConfirmTitle: "تسجيل الخروج؟",
    menu: "القائمة",
    profile: "الملف الشخصي",
    accountMenu: "قائمة الحساب",
    fixtures: "جدول المباريات",
    players: "اللاعبون",
    fdr: "FDR",
    injuries: "الإصابات",
  },
  home: {
    tagline:
      "إحصائيات ومباريات فانتازي الدوري الإنجليزي الممتاز والانتقالات والتسريبات واختيارات الخبراء ومخطط الفريق — بالإنجليزية والعربية.",
    createAccount: "أنشئ حسابًا",
    signIn: "تسجيل الدخول",
  },
  fixtures: {
    title: "المباريات",
    gameweek: "الجولة {gw}",
    deadline: "الديدلاين: {time}",
    previousGameweek: "الجولة السابقة",
    nextGameweek: "الجولة التالية",
    tbc: "يُحدَّد لاحقًا",
    live: "مباشر",
    fullTime: "انتهت",
    versus: "ضد",
    eventName: "{home} ضد {away}",
    details: "تفاصيل المباراة",
    difficulty: "الصعوبة {level}",
    noFixturesHeading: "لا مباريات في هذه الجولة",
    noFixturesBody: "لا توجد مباريات مجدولة في هذه الجولة. اختر جولة أخرى.",
    panel: {
      unavailable: "البيانات المباشرة غير متاحة حاليًا. تُعرض آخر نتيجة معروفة.",
      empty: "لا توجد بيانات لاعبين لهذه المباراة بعد.",
      tabs: {
        defcon: "DEFCON",
        bonus: "نقاط البونص",
        saves: "تصديات الحراس",
        stats: "إحصائيات اللاعبين",
      },
      noEvents: "لا توجد أحداث بعد.",
      notStarted: "لم تبدأ هذه المباراة بعد.",
      kickoff: "انطلاق المباراة: {time}",
      sections: {
        goals: "الأهداف",
        assists: "صناعة الأهداف",
        yellowCards: "البطاقات الصفراء",
        redCards: "البطاقات الحمراء",
        bps: "BPS",
      },
      columns: {
        player: "اللاعب",
        minutes: "دقائق",
        points: "نقاط",
        bps: "BPS",
        defcon: "DEFCON",
        bonus: "بونص",
      },
    },
  },
  footer: {
    disclaimer:
      "موقع مشجعين مستقل، غير تابع للدوري الإنجليزي الممتاز أو Fantasy Premier League ولا معتمد منهما.",
    copyright: "© {year} DoctorFPL",
  },
  metadata: {
    title: "DoctorFPL",
    description:
      "مواعيد مباريات فانتازي الدوري الإنجليزي والإحصائيات والتسريبات واختيارات الخبراء ومخطط الفريق — بالعربية والإنجليزية.",
    titles: {
      signIn: "تسجيل الدخول — DoctorFPL",
      signUp: "إنشاء حسابك — DoctorFPL",
      forgotPassword: "إعادة تعيين كلمة المرور — DoctorFPL",
      resetPassword: "اختر كلمة مرور جديدة — DoctorFPL",
      profile: "الملف الشخصي — DoctorFPL",
      error: "حدث خطأ — DoctorFPL",
      fixtures: "مباريات الدوري الإنجليزي الممتاز — الجولة {gw} — DoctorFPL",
    },
    descriptions: {
      fixtures:
        "كل مباريات الجولة {gw} في الدوري الإنجليزي الممتاز مع مواعيد الانطلاق وتقييم الصعوبة.",
    },
  },
  auth: {
    signIn: {
      heading: "مرحبًا بعودتك",
      subtitle:
        "سجّل الدخول للوصول إلى تشكيلاتك المحفوظة وتصويتات الكابتن وتنبيهات تيليجرام.",
      email: "البريد الإلكتروني",
      emailPlaceholder: "you@example.com",
      password: "كلمة المرور",
      forgotPassword: "هل نسيت كلمة المرور؟",
      rememberMe: "أبقني مسجّلًا",
      submit: "تسجيل الدخول",
      noAccount: "جديد هنا؟",
      createAccount: "أنشئ حسابًا",
      invalidCredentials: "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    },
    signUp: {
      heading: "أنشئ حسابك",
      subtitle:
        "احفظ عددًا غير محدود من التشكيلات، وصوّت في تصويت الكابتن، واستقبل تنبيهات تيليجرام قبل الديدلاين. التصفّح متاح للجميع.",
      name: "الاسم",
      namePlaceholder: "اسمك",
      email: "البريد الإلكتروني",
      emailPlaceholder: "you@example.com",
      password: "كلمة المرور",
      submit: "إنشاء حساب",
      haveAccount: "لديك حساب بالفعل؟",
      signIn: "تسجيل الدخول",
      emailTaken: "هذا البريد مسجّل بالفعل. جرّب تسجيل الدخول بدلًا من ذلك.",
      passwordTooShort: "كلمة المرور لا تقل عن 8 أحرف.",
      emailInvalid: "هذا البريد الإلكتروني لا يبدو صحيحًا.",
      genericError: "لم نتمكن من إنشاء حسابك. جرّب مرة أخرى.",
      hintPassword: "{min} أحرف على الأقل.",
    },
    forgotPassword: {
      heading: "إعادة تعيين كلمة المرور",
      subtitle:
        "اكتب البريد الذي سجّلت به وسنرسل لك رابطًا لاختيار كلمة مرور جديدة.",
      email: "البريد الإلكتروني",
      emailPlaceholder: "you@example.com",
      submit: "أرسل رابط الاستعادة",
      remembered: "تذكّرتها؟",
      backToSignIn: "رجوع إلى تسجيل الدخول",
      sentHeading: "تحقّق من بريدك",
      sentBody:
        "إذا كان هناك حساب بهذا البريد، فرابط الاستعادة في طريقه إليك. يعمل الرابط مرة واحدة وينتهي بعد ساعة — تحقّق من مجلد الرسائل غير المرغوب فيها إذا لم يصل خلال دقائق.",
      rateLimited: "طلبات كثيرة. انتظر قليلًا وجرّب مرة أخرى.",
    },
    resetPassword: {
      heading: "اختر كلمة مرور جديدة",
      subtitle:
        "تعيين كلمة مرور جديدة يسجّل خروجك من كل الأجهزة الأخرى، فيفقد أي شخص كان يستخدم كلمة مرورك القديمة الوصول.",
      password: "كلمة المرور الجديدة",
      confirmPassword: "تأكيد كلمة المرور الجديدة",
      confirmPlaceholder: "أعد كتابة كلمة المرور الجديدة",
      submit: "تعيين كلمة المرور",
      doneBody: "تم تعيين كلمة المرور، وتم تسجيل خروجك من كل الأجهزة الأخرى.",
      doneAction: "سجّل الدخول بكلمة المرور الجديدة",
      invalidHeading: "هذا الرابط غير صالح",
      invalidBody:
        "تنتهي روابط الاستعادة بعد ساعة ويمكن استخدامها مرة واحدة فقط. اطلب رابطًا جديدًا وسيعمل.",
      requestNew: "اطلب رابط استعادة جديدًا",
      invalidToken: "رابط الاستعادة غير صالح أو انتهى. اطلب واحدًا جديدًا.",
      mismatch: "كلمتا المرور غير متطابقتين.",
      hintPassword: "{min} أحرف على الأقل.",
      backToSignIn: "رجوع إلى تسجيل الدخول",
    },
    social: {
      divider: "أو استخدم بريدك الإلكتروني",
      continueWith: "المتابعة باستخدام {provider}",
      reachError: "لم نتمكن من الوصول إلى {provider}. جرّب مرة أخرى.",
    },
    error: {
      accountNotLinkedHeading: "هذا البريد له حساب بالفعل",
      accountNotLinkedBody:
        "لديك حساب DoctorFPL بنفس البريد الإلكتروني، ونحن لا نربط الحسابات تلقائيًا — لأن ذلك يسمح لأي شخص يعرف بريدك بالاستيلاء على حسابك. سجّل الدخول بكلمة المرور بدلًا من ذلك، أو أنشئ حسابًا ببريد آخر.",
      accountNotLinkedSignedInBody:
        "لديك حساب DoctorFPL بنفس البريد الإلكتروني، ونحن لا نربط الحسابات تلقائيًا — لأن ذلك يسمح لأي شخص يعرف بريدك بالاستيلاء على حسابك. اربط هذا المزوّد من الملف الشخصي إذا أردت ربطهما.",
      stateMismatchHeading: "انتهت جلسة تسجيل الدخول",
      stateMismatchBody:
        "قد يحدث هذا إذا كانت صفحة تسجيل الدخول مفتوحة لمدة طويلة، أو إذا مُسحت ملفات تعريف الارتباط. ابدأ من جديد.",
      invalidStateHeading: "انتهت جلسة تسجيل الدخول",
      invalidStateBody: "ابدأ تسجيل الدخول من جديد.",
      accessDeniedHeading: "تم إلغاء تسجيل الدخول",
      accessDeniedBody:
        "لقد ألغيت تسجيل الدخول، أو لم يمنح المزوّد الوصول. لم يتغير شيء في حسابك.",
      emailNotFoundHeading: "لم تتم مشاركة بريد إلكتروني",
      emailNotFoundBody:
        "لم يرسل المزوّد بريدًا إلكترونيًا، ونحن نحتاجه لإنشاء حسابك. جرّب طريقة تسجيل دخول أخرى.",
      emailNotVerifiedHeading: "هذا البريد غير موثّق",
      emailNotVerifiedBody:
        "يقول المزوّد إن البريد الإلكتروني على ذلك الحساب غير موثّق. وثّقه من عند المزوّد، أو سجّل الدخول بطريقة أخرى.",
      invalidCodeHeading: "انتهى رابط تسجيل الدخول",
      invalidCodeBody: "الرابط مستخدم بالفعل أو قديم جدًا. ابدأ من جديد.",
      alreadyLinkedHeading: "هذا الحساب متصل بالفعل",
      alreadyLinkedBody:
        "حساب Google أو Facebook هذا متصل بحساب DoctorFPL آخر.",
      unableToLinkHeading: "لم نتمكن من ربط ذلك الحساب",
      unableToLinkBody:
        "حدث خطأ أثناء ربطه. جرّب مرة أخرى، أو سجّل الدخول بكلمة المرور.",
      fallbackHeading: "لم يكتمل تسجيل الدخول",
      fallbackBody:
        "حدث خطأ أثناء تسجيل الدخول ولم يتغير شيء في حسابك. جرّب مرة أخرى.",
      backToProfile: "رجوع إلى الملف الشخصي",
      backToSignIn: "رجوع إلى تسجيل الدخول",
      signUpWithDifferentEmail: "أنشئ حسابًا ببريد آخر",
      reference: "المرجع:",
    },
  },
  settings: {
    title: "الملف الشخصي",
    profile: {
      title: "الملف الشخصي",
      description: "كيف يظهر اسمك في DoctorFPL.",
      displayName: "الاسم المعروض",
      editDisplayName: "تعديل الاسم المعروض",
      save: "حفظ",
      cancel: "إلغاء",
      email: "البريد الإلكتروني",
      emailNote:
        "بريدك الإلكتروني هو عنوان تسجيل دخولك. تغييره يتطلب توثيق البريد، وهو غير متاح بعد.",
      nameUpdated: "تم تحديث الاسم المعروض.",
      nameRequired: "اكتب اسمًا.",
      nameTooLong: "اجعل الاسم أقل من {max} حرفًا.",
    },
    fplId: {
      title: "رقم مدير FPL",
      description:
        "يُستخدم لاستيراد تشكيلتك الحقيقية في مخطط الفريق. نتحقق من الرقم على موقع FPL قبل حفظه.",
      managerId: "رقم المدير",
      placeholder: "مثال: 1234567",
      howToFind: "كيف أجده؟",
      update: "تحديث رقم FPL",
      unlink: "إلغاء الربط",
      verify: "هذا أنا",
      notMe: "ليس حسابي",
      check: "تحقق واربط",
      cancel: "إلغاء",
      checking: "جارٍ التحقق من الرقم…",
      lookingUp: "جارٍ البحث عن حساب FPL هذا.",
      isThisYou: "هل هذا حساب FPL الخاص بك؟",
      checkedBody: "تحققنا من هذا الرقم عبر FPL API.",
      managerLabel: "المدير",
      teamLabel: "الفريق",
      countryLabel: "الدولة",
      unknownManager: "مدير غير معروف",
      unnamedTeam: "فريق بلا اسم",
      linkFailed: "لم نتمكن من ربط ذلك الحساب",
      linkedToast: "تم ربط رقم المدير.",
      removedToast: "تمت إزالة رقم المدير.",
      emptyError: "اكتب رقم المدير أولًا.",
      invalidFormat: "يجب أن يتكوّن رقم المدير من أرقام فقط.",
      invalidId: "اكتب رقم مدير صحيحًا (أرقام فقط).",
      notFound: "لا يوجد مدير FPL بهذا الرقم. راجع الرقم وحاول مرة أخرى.",
      unavailable: "موقع FPL لم يستجب. جرّب مرة أخرى بعد لحظة.",
      rateLimited: "محاولات كثيرة على التوالي. انتظر بضع دقائق وجرّب مرة أخرى.",
      noSession: "يجب أن تكون مسجّل الدخول.",
      rank: "الترتيب العام",
      points: "مجموع النقاط",
      helpTitle: "اعثر على رقم مدير FPL",
      helpIntro:
        "هو الرقم في رابط فريقك على الموقع الرسمي. يبقى كما هو كل موسم، لذا تحتاج إلى إيجاده مرة واحدة فقط.",
      helpStep1: "سجّل الدخول على fantasy.premierleague.com.",
      helpStep2: "افتح صفحة Points أو Pick Team.",
      helpStep3: "انظر إلى شريط العنوان. ينتهي بـ ‎/entry/NUMBER/event/…‎.",
      helpStep4: "هذا الرقم هو رقم المدير.",
      diagramComingSoon: "الرسم التوضيحي قريبًا",
      helpImageAlt: "صورة توضّح رقم مدير FPL في شريط عنوان الصفحة",
      unlinkConfirm: "إزالة رقم المدير؟",
      yesRemove: "نعم، أزله",
    },
    linkedAccounts: {
      title: "الحسابات المتصلة",
      description:
        "سجّل الدخول بأي حساب متصل. لا نربط أي تسجيل دخول جديد تلقائيًا، فربطه من هنا هو الطريقة الوحيدة.",
      connected: "متصل",
      notConnected: "غير متصل",
      connect: "ربط {provider}",
      connectError: "لم نتمكن من ربط ذلك الحساب. جرّب مرة أخرى.",
      alreadyLinked:
        "حساب {provider} هذا متصل بحساب DoctorFPL آخر. جرّب مرة أخرى واختر حساب {provider} الذي تريده.",
      cancelled: "لقد ألغيت الربط، فلم يتغير شيء.",
      failed: "لم نتمكن من ربط حساب {provider}. جرّب مرة أخرى.",
      dismiss: "إغلاق",
    },
  },
  errors: {
    heading: "حدث خطأ",
    body: "غالبًا ما تكون هذه مشكلة اتصال مؤقتة، ولم يتغير شيء في حسابك.",
    retry: "جرّب مرة أخرى",
    home: "الانتقال إلى الصفحة الرئيسية",
    notSignedIn: "يجب أن تكون مسجّل الدخول للقيام بذلك.",
  },
  a11y: {
    showPassword: "إظهار كلمة المرور",
    hidePassword: "إخفاء كلمة المرور",
  },
};
