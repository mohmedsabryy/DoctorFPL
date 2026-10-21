/**
 * The English dictionary — the source of truth for the shape.
 *
 * `Dictionary` is derived from this object and the Arabic dictionary is
 * annotated with it, so a missing or misspelled key in Arabic is a COMPILE
 * error rather than a string that silently renders in the wrong language.
 * Values are plain `string` (not `as const`) so the Arabic file repeats the
 * shape, not the English words.
 *
 * ── Placeholders ────────────────────────────────────────────────────────────
 *
 * Anything that varies is a `{name}` placeholder, never string concatenation.
 * Arabic word order puts the variable in a different position — "That {provider}
 * account is already connected" becomes "حساب {provider} مرتبط بالفعل" — so a
 * concatenated sentence produces broken Arabic even when every word is right.
 * `format()` below does the substitution.
 *
 * ── Structure ───────────────────────────────────────────────────────────────
 *
 * Grouped by WHERE the string appears, not by what kind of string it is. A
 * translator (or a reviewer) reads one screen at a time, and error copy that
 * lives next to the form it belongs to gets reviewed in context.
 */

export const en = {
  common: {
    siteName: "DoctorFPL",
    language: "Language",
    notRankedYet: "Not ranked yet",
    close: "Close",
    cancel: "Cancel",
    /** `{time}` is a preformatted absolute time — never a relative string. */
    updated: "Updated {time}",
    stale: "Showing the last available data",
    unavailableHeading: "Data isn't available right now",
    unavailableBody:
      "We couldn't load the latest snapshot. Please try again in a few minutes.",
    notAvailable: "–",
    all: "All",
  },
  nav: {
    signIn: "Sign in",
    signUp: "Create account",
    signOut: "Sign out",
    signOutConfirmTitle: "Sign out?",
    menu: "Menu",
    profile: "Profile",
    accountMenu: "Account menu",
    fixtures: "Fixtures",
    players: "Players",
    fdr: "FDR",
    injuries: "Injuries",
  },
  /** The placeholder landing page. Phase 3 replaces it with the content home. */
  home: {
    tagline:
      "Premier League Fantasy statistics, fixtures, transfers, leaks, expert picks and a team planner — in English and Arabic.",
    createAccount: "Create an account",
    signIn: "Sign in",
  },
  /** The fixtures page (Phase 2, F1). */
  fixtures: {
    title: "Fixtures",
    gameweek: "Gameweek {gw}",
    deadline: "Deadline: {time}",
    previousGameweek: "Previous GW",
    nextGameweek: "Next GW",
    tbc: "TBC",
    live: "LIVE",
    fullTime: "FT",
    versus: "vs",
    /** Structured-data event name — `{home}` and `{away}` are team names. */
    eventName: "{home} vs {away}",
    details: "Match details",
    /** Screen-reader label on an FDR chip; the chip prints the level itself. */
    difficulty: "Difficulty {level}",
    noFixturesHeading: "No fixtures this gameweek",
    noFixturesBody:
      "There are no matches scheduled for this gameweek. Try another gameweek.",
    panel: {
      unavailable:
        "Live data is unavailable right now. Showing the last known score.",
      empty: "No player data for this match yet.",
      /** The facet tabs beside Match details. */
      tabs: {
        defcon: "DEFCON",
        bonus: "Bonus",
        saves: "GK saves",
        stats: "Player stats",
      },
      /** Match-details tab when no section has a row (pre-kickoff). */
      noEvents: "No events yet.",
      /** Unplayed fixture: the panel says so and shows the kickoff. */
      notStarted: "This match hasn't started yet.",
      kickoff: "Kick-off: {time}",
      /** Sections of the Match details tab. */
      sections: {
        goals: "Goals",
        assists: "Assists",
        yellowCards: "Yellow cards",
        redCards: "Red cards",
        bps: "BPS",
      },
      columns: {
        player: "Player",
        minutes: "Min",
        points: "Pts",
        bps: "BPS",
        defcon: "DEFCON",
        bonus: "Bonus",
      },
    },
  },
  /** The players ledger (Phase 2, Gate 2a). */
  players: {
    title: "Players",
    subtitle:
      "Prices, points, form, ownership and the next three fixtures.",
    resultCount: "{count} players",
    search: {
      label: "Search players",
      placeholder: "Search player or team",
      clear: "Clear search",
      results: "{count} results for “{query}”",
      noResultsHeading: "No players found",
      noResultsBody:
        "No players match “{query}”. Try a different spelling, or clear the search.",
    },
    presets: {
      label: "Player views",
      all: "All",
      topScorers: "Top Scorers",
      bestFixtures: "Best Fixtures",
      differentials: "Differentials",
      injured: "Injured",
      bestFixturesHint: "Easiest next three fixtures first.",
      differentialsHint:
        "Under 5% owned, nailed, in form, with a favourable next three.",
      differentialsCriteria:
        "Ownership under 5%, nailed, form 4.5 or higher, next-three FDR average 3.0 or lower, and at least one of those fixtures at FDR 2 or easier.",
      differentialsEmptyHeading: "No differentials right now",
      differentialsEmptyBody:
        "No low-owned, nailed, in-form player has a favourable next three. Try Best Fixtures or view all players.",
    },
    sort: {
      label: "Sort",
      sheetTitle: "Sort players",
      direction: "Direction",
      highToLow: "High to low",
      lowToHigh: "Low to high",
      aToZ: "A to Z",
      zToA: "Z to A",
    },
    columns: {
      player: "Player",
      team: "Team",
      position: "Pos",
      price: "Price",
      points: "Pts",
      form: "Form",
      ownership: "Own %",
      fixtures: "Next 3",
    },
    badges: {
      nailed: "Nailed",
      hotForm: "Hot form",
      differential: "Differential",
      nailedAria: "Nailed: played at least 70% of team minutes.",
      hotFormAria: "Hot form: form of 7.0 or higher.",
      differentialAria:
        "Differential: under 5% owned, available, nailed and in form.",
      availability: {
        injured: "Injured",
        suspended: "Suspended",
        unavailable: "Unavailable",
        doubtful: "Doubtful",
      },
      more: "+{count}",
    },
    priceChange: {
      rose: "Price rose {amount}",
      fell: "Price fell {amount}",
      unchanged: "No price change",
    },
    formSpark: {
      label: "Last 5 gameweeks",
      aria: "Last 5 gameweeks: {points}",
      unavailable: "Form trend unavailable",
    },
    fixtures: {
      homeShort: "H",
      awayShort: "A",
      difficulty: "Difficulty {level}",
      empty: "No fixtures scheduled",
    },
    priceFormat: "£{value}m",
    empty: {
      heading: "No players found",
      body: "Try a different search or view all players.",
      action: "View all players",
    },
    dialog: {
      tabs: {
        overview: "Overview",
        expected: "Expected",
        fixtures: "Fixtures",
        history: "History",
      },
      overview: {
        news: "News",
        stats: {
          points: "Points",
          form: "Form",
          ownership: "Owned",
          minutes: "Minutes",
          pointsPerGame: "PPG",
          goals: "Goals",
          assists: "Assists",
          bonus: "Bonus",
          bps: "BPS",
          cleanSheets: "Clean sheets",
          yellowCards: "Yellow cards",
          redCards: "Red cards",
          saves: "Saves",
        },
      },
      expected: {
        title: "Expected stats",
        seasonTotals: "Season totals from FPL.",
        stats: {
          xg: "Expected goals (xG)",
          xa: "Expected assists (xA)",
          xgi: "Expected goal involvements (xGI)",
          ict: "ICT index",
        },
        info: {
          xg: "Expected goals: the quality of the shots a player has taken. A 0.3 xG chance is worth a goal about 30% of the time.",
          xa: "Expected assists: the quality of the passes that led to a shot. It measures chance creation, not just actual assists.",
          xgi: "Expected goal involvements: xG + xA. The total quality of the chances a player scores or creates.",
          ict: "ICT index: FPL's combined Influence, Creativity and Threat score. A quick measure of all-round attacking involvement.",
        },
        infoLabel: "More about {stat}",
      },
      fixtures: {
        title: "Next 5 fixtures",
        gameweek: "GW {gw}",
        empty: "No upcoming fixtures.",
      },
      history: {
        title: "Gameweek history",
        empty: "No gameweek history is available yet.",
        minutes: "{value} min",
        points: "{value} pts",
        short: {
          goals: "G",
          assists: "A",
          bonus: "bonus",
          bps: "BPS",
          xg: "xG",
          xa: "xA",
        },
      },
    },
    pagination: {
      label: "Pagination",
      previous: "Previous",
      next: "Next",
      page: "{page} / {pages}",
      range: "Showing {from}–{to} of {total}",
    },
  },
  footer: {
    disclaimer:
      "Independent fan site, not affiliated with or endorsed by the Premier League or Fantasy Premier League.",
    copyright: "© {year} DoctorFPL",
  },
  metadata: {
    title: "DoctorFPL",
    description:
      "FPL fixtures, stats, leaks, expert picks and a full team planner — in English and Arabic.",
    titles: {
      signIn: "Sign in — DoctorFPL",
      signUp: "Create your account — DoctorFPL",
      forgotPassword: "Reset your password — DoctorFPL",
      resetPassword: "Choose a new password — DoctorFPL",
      profile: "Profile — DoctorFPL",
      error: "Something went wrong — DoctorFPL",
      fixtures: "Premier League fixtures — Gameweek {gw} — DoctorFPL",
      players: "FPL player stats — DoctorFPL",
    },
    descriptions: {
      fixtures:
        "All Gameweek {gw} fixtures with kickoff times and fixture difficulty ratings.",
      players:
        "Sortable FPL player stats: price, points, form, ownership and the next three fixtures.",
    },
  },

  /** The sign-in, sign-up and recovery forms. */
  auth: {
    signIn: {
      heading: "Welcome back",
      subtitle:
        "Sign in to reach your saved squads, captaincy votes and Telegram alerts.",
      email: "Email",
      emailPlaceholder: "you@example.com",
      password: "Password",
      forgotPassword: "Forgot password?",
      rememberMe: "Remember me",
      submit: "Sign in",
      noAccount: "New here?",
      createAccount: "Create an account",
      /** Deliberately identical for a wrong password and an unknown address. */
      invalidCredentials: "Invalid email or password.",
    },
    signUp: {
      heading: "Create your account",
      subtitle:
        "Save unlimited squads, vote in the captaincy poll and get Telegram alerts before the deadline. Browsing stays open to everyone.",
      name: "Name",
      namePlaceholder: "Your name",
      email: "Email",
      emailPlaceholder: "you@example.com",
      password: "Password",
      submit: "Create account",
      haveAccount: "Already have an account?",
      signIn: "Sign in",
      emailTaken: "That email is already registered. Try signing in instead.",
      passwordTooShort: "Password must be at least 8 characters.",
      emailInvalid: "That email address doesn't look right.",
      genericError: "We couldn't create your account. Please try again.",
      /** `{min}` is a count, so the number can move within the sentence. */
      hintPassword: "At least {min} characters.",
    },
    forgotPassword: {
      heading: "Reset your password",
      subtitle:
        "Enter the email you signed up with and we'll send you a link to choose a new password.",
      email: "Email",
      emailPlaceholder: "you@example.com",
      submit: "Send reset link",
      remembered: "Remembered it?",
      backToSignIn: "Back to sign in",
      sentHeading: "Check your email",
      sentBody:
        "If an account exists for that email, a reset link is on its way. The link works once and expires after one hour — check your spam folder if it doesn't arrive within a few minutes.",
      rateLimited: "Too many requests. Please wait a moment and try again.",
    },
    resetPassword: {
      heading: "Choose a new password",
      subtitle:
        "Setting a new password signs you out everywhere else, so anyone using your old password loses access.",
      password: "New password",
      confirmPassword: "Confirm new password",
      confirmPlaceholder: "Repeat your new password",
      submit: "Set new password",
      doneBody:
        "Your password is set and you've been signed out everywhere else.",
      doneAction: "Sign in with your new password",
      invalidHeading: "That link isn't valid",
      invalidBody:
        "Reset links expire after one hour and can only be used once. Request a fresh one and it will work.",
      requestNew: "Request a new reset link",
      invalidToken: "That reset link is invalid or has expired. Request a new one.",
      mismatch: "Those passwords don't match.",
      /** `{min}` is a count, so the number can move within the sentence. */
      hintPassword: "At least {min} characters.",
      backToSignIn: "Back to sign in",
    },
    /** The Google and Facebook buttons, shared by /signin and /signup. */
    social: {
      divider: "or use your email",
      continueWith: "Continue with {provider}",
      reachError: "We couldn't reach {provider}. Please try again.",
    },
    /** One entry per code better-auth can send us, plus our own fallback. */
    error: {
      accountNotLinkedHeading: "That email already has an account",
      accountNotLinkedBody:
        "You already have a DoctorFPL account with this email address, and we don't link accounts automatically — that would let someone take over an account just by knowing your email. Sign in with your password instead, or create an account with a different email.",
      accountNotLinkedSignedInBody:
        "You already have a DoctorFPL account with this email address, and we don't link accounts automatically — that would let someone take over an account just by knowing your email. Connect this provider from your profile instead if you want them linked.",
      stateMismatchHeading: "Your sign-in session expired",
      stateMismatchBody:
        "This can happen if the sign-in page was open for a long time, or if cookies were cleared. Please start again.",
      invalidStateHeading: "Your sign-in session expired",
      invalidStateBody: "Please start the sign-in again.",
      accessDeniedHeading: "Sign-in was cancelled",
      accessDeniedBody:
        "You cancelled the sign-in, or the provider didn't grant access. Nothing changed on your account.",
      emailNotFoundHeading: "No email address was shared",
      emailNotFoundBody:
        "The provider didn't give us an email address, and we need one to create your account. Try a different sign-in method.",
      emailNotVerifiedHeading: "That email isn't verified",
      emailNotVerifiedBody:
        "The provider says the email address on that account isn't verified. Verify it with the provider, or sign in another way.",
      invalidCodeHeading: "That sign-in link has expired",
      invalidCodeBody: "The link was already used or is too old. Please start again.",
      alreadyLinkedHeading: "That account is already connected",
      alreadyLinkedBody:
        "This Google or Facebook account is already connected to a different DoctorFPL account.",
      unableToLinkHeading: "We couldn't connect that account",
      unableToLinkBody:
        "Something went wrong while connecting it. Please try again, or sign in with your password.",
      fallbackHeading: "Sign-in didn't complete",
      fallbackBody:
        "Something went wrong during sign-in and nothing was changed on your account. Please try again.",
      backToProfile: "Back to profile",
      backToSignIn: "Back to sign in",
      signUpWithDifferentEmail: "Sign up with a different email",
      /** The raw code is shown as plain text, never as markup. */
      reference: "Reference:",
    },
  },

  /** Everything behind a session. */
  settings: {
    title: "Profile",
    profile: {
      title: "Profile",
      description: "How your name appears across DoctorFPL.",
      displayName: "Display name",
      editDisplayName: "Edit display name",
      save: "Save",
      cancel: "Cancel",
      email: "Email",
      emailNote:
        "Your email is your sign-in address. Changing it needs email verification, which isn't available yet.",
      nameUpdated: "Display name updated.",
      nameRequired: "Enter a display name.",
      /** `{max}` is a limit, so the number can move within the sentence. */
      nameTooLong: "Keep your name under {max} characters.",
    },
    fplId: {
      title: "FPL Manager ID",
      description:
        "Used to import your real squad into the Team Planner. We check the ID with the FPL site before saving it.",
      managerId: "Manager ID",
      placeholder: "e.g. 1234567",
      howToFind: "How do I find this?",
      update: "Update FPL ID",
      unlink: "Unlink",
      verify: "That's me",
      notMe: "Not my account",
      check: "Check and link",
      cancel: "Cancel",
      checking: "Checking that ID…",
      lookingUp: "Looking up that FPL account.",
      isThisYou: "Is this your FPL account?",
      checkedBody: "We checked this ID with the FPL API.",
      managerLabel: "Manager",
      teamLabel: "Team",
      countryLabel: "Country",
      unknownManager: "Unknown manager",
      unnamedTeam: "Unnamed team",
      linkFailed: "We couldn't link that account",
      linkedToast: "Manager ID linked.",
      removedToast: "Manager ID removed.",
      emptyError: "Enter a Manager ID first.",
      invalidFormat: "Manager ID must be numbers only.",
      invalidId: "Enter a valid Manager ID (numbers only).",
      notFound: "No FPL manager exists with that ID. Check the number and try again.",
      unavailable: "The FPL site didn't respond. Please try again in a moment.",
      rateLimited: "Too many checks in a row. Please wait a few minutes and try again.",
      /** Distinct from errors.notSignedIn — different wording, same situation. */
      noSession: "You need to be signed in.",
      rank: "Overall rank",
      points: "Total points",
      helpTitle: "Find your FPL Manager ID",
      helpIntro:
        "It is the number in your team's URL on the official site. It stays the same every season, so you only need to find it once.",
      helpStep1: "Sign in at fantasy.premierleague.com.",
      helpStep2: "Open the Points or Pick Team page.",
      helpStep3: "Look at the address bar. It ends with /entry/NUMBER/event/….",
      helpStep4: "That NUMBER is your Manager ID.",
      diagramComingSoon: "Diagram coming soon",
      helpImageAlt: "Screenshot showing the FPL Manager ID in the page address bar",
      unlinkConfirm: "Remove your Manager ID?",
      yesRemove: "Yes, remove",
    },
    linkedAccounts: {
      title: "Connected accounts",
      description:
        "Sign in with any connected account. We never link a new sign-in automatically, so connecting one here is the only way it happens.",
      connected: "Connected",
      notConnected: "Not connected",
      connect: "Connect {provider}",
      connectError: "We couldn't connect that account. Please try again.",
      alreadyLinked: "That {provider} account is already connected to a different DoctorFPL account. Try again and choose the {provider} account you want to use.",
      cancelled: "You cancelled the connection, so nothing changed.",
      failed: "We couldn't connect that {provider} account. Please try again.",
      dismiss: "Dismiss",
    },
  },

  errors: {
    /** The boundary shown when a page render fails. */
    heading: "Something went wrong",
    body:
      "This is usually a temporary connection problem, and nothing on your account has changed.",
    retry: "Try again",
    home: "Go to the home page",
    notSignedIn: "You need to be signed in to do that.",
  },

  /** Accessibility labels that are never visible but are read aloud. */
  a11y: {
    showPassword: "Show password",
    hidePassword: "Hide password",
  },
};

export type Dictionary = typeof en;

/**
 * Replace `{name}` placeholders.
 *
 * Deliberately not a template engine: only our own keys are ever passed, and the
 * value is inserted as a string with no HTML interpretation anywhere near it.
 */
export function format(
  template: string,
  values: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    key in values ? String(values[key]) : whole
  );
}

/**
 * Every leaf key, as a dotted path.
 *
 * The `Dictionary` annotation already makes a missing Arabic key a compile
 * error; this exists so the verification script can report WHICH key is missing
 * rather than printing a wall of type text.
 */
export function dictionaryKeys(dictionary: object, prefix = ""): string[] {
  return Object.entries(dictionary).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "object" && value !== null
      ? dictionaryKeys(value, path)
      : [path];
  });
}
