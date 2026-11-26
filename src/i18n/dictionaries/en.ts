/**
 * The English dictionary — the source of truth for the shape.
 *
 * `Dictionary` is derived from this object and the Arabic dictionary is
 * annotated with it, so a missing or misspelled key in Arabic is a COMPILE
 * error rather than a string that silently renders in the wrong language.
 *
 * Uses standard Fantasy Premier League community terminology (Gameweek, Deadline,
 * FDR, BPS, DEFCON, Clean sheets, Differentials, Nailed, In Form, Own %) with
 * clear, friendly product microcopy.
 */

export const en = {
  common: {
    siteName: "DoctorFPL",
    language: "Language",
    notRankedYet: "Unranked yet",
    close: "Close",
    cancel: "Cancel",
    /** `{time}` is a preformatted absolute time — never a relative string. */
    updated: "Updated {time}",
    stale: "Showing latest saved data",
    unavailableHeading: "Data is temporarily unavailable",
    unavailableBody:
      "We couldn't fetch the latest FPL update right now. Try again in a couple of minutes.",
    notAvailable: "–",
    all: "All",
  },
  nav: {
    signIn: "Sign in",
    signUp: "Join free",
    signOut: "Sign out",
    signOutConfirmTitle: "Sign out of DoctorFPL?",
    menu: "Menu",
    profile: "Manager Profile",
    accountMenu: "Account menu",
    fixtures: "Fixtures",
    players: "Players",
    fdr: "FDR",
    injuries: "Injuries",
  },
  /** The broadcast home hub. */
  home: {
    badge: "FANTASY PREMIER LEAGUE HUB",
    heroTitle: "Win Your Mini-League Every Gameweek",
    tagline:
      "Track live matchday bonus points, scout in-form differentials, plan transfers around fixture swings, and lock in your captain — in English and Arabic.",
    createAccount: "Create free account",
    signIn: "Sign in",
    profileAction: "Manager Profile",
    countdownBadge: "NEXT DEADLINE · GW {gw}",
    countdownClosed: "Gameweek {gw} Live",
    days: "Days",
    hours: "Hours",
    minutes: "Mins",
    seconds: "Secs",
    lockTimeLabel: "Squads lock at {time}",
    matchdayTitle: "Gameweek {gw} Fixtures",
    viewAllFixtures: "Full 38-GW Schedule",
    scoutingSectionBadge: "LIVE SCOUTING RADAR",
    scoutingSectionTitle: "Who's Firing Ahead of the Deadline",
    hotFormTitle: "In-Form Stars",
    hotFormSubtitle: "Hottest points momentum over recent games",
    differentialsTitle: "Differential Gems",
    differentialsSubtitle: "Under 5% owned with green fixtures ahead",
    priceMoversTitle: "Value & Points Leaders",
    priceMoversSubtitle: "Top price risers and overall points leaders",
    pointsShort: "{pts} pts",
    formShort: "Form {form}",
    ownedShort: "{owned}% owned",
    roadmapSectionBadge: "BUILT FOR FPL MANAGERS",
    roadmapSectionTitle: "Your Matchday & Transfer Toolkit",
    fdrPreviewTitle: "Fixture Difficulty Matrix",
    fdrPreviewBody:
      "Spot green fixture swings across the next 5, 8, or 10 gameweeks for every club.",
    injuriesPreviewTitle: "Injury & Price Tracker",
    injuriesPreviewBody:
      "Live availability flags, return odds, and press conference news in one place.",
    fixturesCardTitle: "Matchday Live & Bonus Center",
    fixturesCardBody:
      "Follow live scores, provisional bonus points, BPS, DEFCON, and full match stats across all 38 gameweeks.",
    fixturesAction: "Open Match Center",
    playersCardTitle: "Player Scout & Stats",
    playersCardBody:
      "Compare players by price, form, xGI, ownership, nailedness, and upcoming FDR runs.",
    playersAction: "Scout Players",
    comingSoonBadge: "Coming Soon",
    plannerPreviewTitle: "Interactive Team Planner",
    plannerPreviewBody:
      "Draft your future Gameweek lineups, chips, and transfers without limits.",
    expertsPreviewTitle: "Captaincy & Expert Consensus",
    expertsPreviewBody:
      "See who top FPL managers and the community are backing for the armband.",
    pitch: {
      adBannerBrand: "Doctor FPL",
      gwPointsLabel: "GW Points",
      pointsUnit: "{pts} pts",
      pointsUnitSingle: "{pts} pt",
      viewPoints: "Points",
      viewFixtures: "FDR",
      benchLabel: "Substitutes",
      benchGk: "GKP",
      benchSub: "{order}. Sub",
      benchSlotOrdered: "{order}. {pos}",
      posGkp: "GKP",
      posDef: "DEF",
      posMid: "MID",
      posFwd: "FWD",
      captainShort: "C",
      viceShort: "V",
      captainAria: "Captain (2x points)",
      viceAria: "Vice-captain",
      injuredAria: "Injured — 0 minutes",
      injuredTag: "OUT",
      autoSubAlert: "Starter injured · Auto-subbing...",
      autoSubDone: "Auto-subbed: +{gain} pts from bench",
      interactiveHint: "Tap any player to sub or set (C) / (V)",
      selectedPrompt: "{name} selected",
      makeCaptain: "Captain (C)",
      makeViceCaptain: "Vice (V)",
      swapHint: "Tap a highlighted player to swap",
      cancelSelect: "Cancel",
      replayDemo: "Replay scenarios",
      newsTag1: "TEAM NEWS",
      newsPill1: "Team News",
      newsBody1:
        "{out} ({team}) is ruled out before the deadline; {in} steps into the starting XI.",
      newsTag2: "CAPTAINCY",
      newsPill2: "Captaincy",
      newsBody2:
        "{player} ({team}) leads captaincy projections on {form} form against {opp}.",
      newsTag3: "DIFFERENTIALS",
      newsPill3: "Differentials",
      newsBody3:
        "{player} ({team}) holds {own}% ownership on {form} form ahead of a favorable run.",
      ruleGkOnly: "FPL rule: Goalkeepers can only swap with goalkeepers.",
      ruleMinDef: "FPL rule: At least 3 defenders are required.",
      ruleMaxDef: "FPL rule: Maximum 5 defenders allowed.",
      ruleMinMid: "FPL rule: At least 2 midfielders are required.",
      ruleMaxMid: "FPL rule: Maximum 5 midfielders allowed.",
      ruleMinFwd: "FPL rule: At least 1 forward is required.",
      ruleMaxFwd: "FPL rule: Maximum 3 forwards allowed.",
    },
  },
  /** The fixtures page (Phase 2, F1). */
  fixtures: {
    title: "Match Center",
    heroSubtitle:
      "Live scores, provisional bonus points (BPS), defensive contributions (DEFCON), and matchday stats.",
    gameweek: "Gameweek {gw}",
    gameweekOption: "GW {gw}",
    selectGameweek: "Jump to gameweek",
    deadline: "Deadline: {time}",
    previousGameweek: "Prev GW",
    nextGameweek: "Next GW",
    summaryTotal: "{count} Fixtures",
    summaryFinished: "{count} FT",
    summaryLive: "{count} Live",
    summaryUpcoming: "{count} Upcoming",
    fdrLabel: "FDR {level}",
    tbc: "TBC",
    live: "LIVE",
    fullTime: "FT",
    versus: "vs",
    /** Structured-data event name — `{home}` and `{away}` are team names. */
    eventName: "{home} vs {away}",
    details: "Match stats",
    /** Screen-reader label on an FDR chip; the chip prints the level itself. */
    difficulty: "Fixture difficulty {level}",
    noFixturesHeading: "No fixtures this gameweek",
    noFixturesBody:
      "There are no Premier League matches scheduled for this gameweek yet. Pick another gameweek above.",
    panel: {
      unavailable:
        "Live stats are temporarily unavailable. Showing the latest saved score.",
      empty: "No player stats recorded for this match yet.",
      bonusPodium: "Bonus Points (3 / 2 / 1)",
      bonusPts: "+{pts} Bonus",
      /** The facet tabs beside Match details. */
      tabs: {
        defcon: "DEFCON",
        bonus: "Bonus & BPS",
        saves: "GK Saves",
        stats: "All Players",
      },
      /** Match-details tab when no section has a row (pre-kickoff). */
      noEvents: "No goals, assists, or cards yet.",
      /** Unplayed fixture: the panel says so and shows the kickoff. */
      notStarted: "Kick-off hasn't started yet.",
      kickoff: "Kick-off: {time}",
      /** Sections of the Match details tab. */
      sections: {
        goals: "Goals",
        assists: "Assists",
        yellowCards: "Yellow Cards",
        redCards: "Red Cards",
        bps: "Top BPS",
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
    title: "Player Scout",
    subtitle:
      "Compare FPL prices, form, xG/xA, ownership, and upcoming fixture difficulty.",
    row: {
      open: "Open {name} dossier",
    },
    resultCount: "Showing {count} players",
    search: {
      label: "Search players",
      placeholder: "Search by player or club...",
      clear: "Clear search",
      results: "Matches for “{query}”: {count}",
      noResultsHeading: "No players matched",
      noResultsBody:
        "No player or club matches “{query}”. Try another name or clear your search.",
    },
    presets: {
      label: "Quick views",
      all: "All Players",
      topScorers: "Top Points",
      bestFixtures: "Best Fixtures",
      differentials: "Differentials",
      injured: "Flagged",
      bestFixturesHint: "Sorted by easiest average FDR over the next 3 fixtures.",
      differentialsHint:
        "Under 5% owned, nailed starters in form with green upcoming fixtures.",
      differentialsCriteria:
        "Ownership under 5%, nailed starter (70%+ mins), form 4.5+, next-3 FDR average 3.0 or better, and at least one fixture at FDR 2 or easier.",
      differentialsEmptyHeading: "No qualifying differentials right now",
      differentialsEmptyBody:
        "No sub-5% nailed player currently meets all form and fixture checks. Try Best Fixtures or view all players.",
    },
    sort: {
      label: "Sort by",
      sheetTitle: "Sort players",
      direction: "Sort direction",
      highToLow: "High to low",
      lowToHigh: "Low to high",
      aToZ: "A to Z",
      zToA: "Z to A",
    },
    columns: {
      player: "Player",
      team: "Club",
      position: "Pos",
      price: "Price",
      points: "Pts",
      form: "Form",
      ownership: "Own %",
      fixtures: "Next 3",
    },
    badges: {
      nailed: "Nailed",
      hotForm: "In Form",
      differential: "Differential",
      nailedAria: "Nailed: played at least 70% of club minutes.",
      hotFormAria: "In Form: current FPL form of 7.0 or higher.",
      differentialAria:
        "Differential: under 5% owned, fit, nailed, and in good form.",
      availability: {
        injured: "Injured",
        suspended: "Suspended",
        unavailable: "Unavailable",
        doubtful: "Doubt",
      },
      more: "+{count}",
    },
    priceChange: {
      rose: "Price rose {amount}",
      fell: "Price fell {amount}",
      unchanged: "No price change this GW",
    },
    formSpark: {
      label: "Last 5 gameweeks",
      aria: "Last 5 gameweek returns: {points}",
      unavailable: "Form trend unavailable",
    },
    fixtures: {
      homeShort: "H",
      awayShort: "A",
      homeBadge: "H",
      awayBadge: "A",
      difficulty: "FDR {level}",
      empty: "No upcoming fixtures",
    },
    priceFormat: "£{value}m",
    empty: {
      heading: "No players match these filters",
      body: "Try widening your position or club filter, or reset back to all players.",
      action: "Reset to all players",
    },
    dialog: {
      tabs: {
        overview: "Overview",
        expected: "Underlying Stats",
        fixtures: "Fixtures",
        history: "GW History",
      },
      overview: {
        news: "FPL Injury / Team News",
        stats: {
          points: "Total Points",
          form: "Form",
          ownership: "Selected By",
          minutes: "Minutes",
          pointsPerGame: "Pts / Game",
          goals: "Goals",
          assists: "Assists",
          bonus: "Bonus Pts",
          bps: "Total BPS",
          cleanSheets: "Clean Sheets",
          yellowCards: "Yellow Cards",
          redCards: "Red Cards",
          saves: "Saves",
        },
      },
      expected: {
        title: "Expected Attacking & Threat Numbers",
        seasonTotals: "Cumulative season underlying totals from FPL.",
        stats: {
          xg: "Expected Goals (xG)",
          xa: "Expected Assists (xA)",
          xgi: "Expected Goal Involvements (xGI)",
          ict: "ICT Index",
        },
        info: {
          xg: "Expected Goals (xG) measures shot quality — a 0.30 xG chance is scored roughly 30% of the time.",
          xa: "Expected Assists (xA) measures the quality of key passes created before a teammate's shot.",
          xgi: "Expected Goal Involvements (xGI) combines xG + xA to show total attacking involvement.",
          ict: "ICT Index combines Influence, Creativity, and Threat into FPL's overall impact score.",
        },
        infoLabel: "Explain {stat}",
      },
      fixtures: {
        title: "Next 5 Premier League Fixtures",
        gameweek: "GW {gw}",
        empty: "No upcoming fixtures scheduled.",
      },
      history: {
        title: "Gameweek-by-Gameweek Log",
        empty: "Gameweek breakdown will appear after the next summary sync.",
        minutes: "{value}' played",
        points: "{value} pts",
        short: {
          goals: "G",
          assists: "A",
          bonus: "Bonus",
          bps: "BPS",
          xg: "xG",
          xa: "xA",
        },
      },
    },
    pagination: {
      label: "Pages",
      previous: "Previous",
      next: "Next",
      page: "Page {page} of {pages}",
      range: "Showing {from}–{to} of {total}",
    },
    filters: {
      positionLabel: "Position",
      allPositions: "All Positions",
      gkp: "GKP",
      def: "DEF",
      mid: "MID",
      fwd: "FWD",
      teamLabel: "Club",
      allTeams: "All 20 Clubs",
      clearAll: "Reset",
    },
    view: {
      label: "Layout",
      cards: "Kit Cards",
      table: "Stats Table",
    },
    kpi: {
      matching: "Matching Players",
      topPoints: "Highest Score",
      hotCount: "In Form (7.0+)",
      differentialsCount: "Differential Picks",
    },
    card: {
      nextFixtures: "Next 3",
      viewDossier: "View stats",
    },
  },
  footer: {
    tagline:
      "Built for competitive Fantasy Premier League managers — live matchday BPS, fixture difficulty swings, and smart scouting tools in English and Arabic.",
    exploreHeading: "Scout & Matchday",
    accountHeading: "Manager Account",
    homeLink: "Home Hub",
    fdrSoon: "FDR Matrix (Soon)",
    disclaimer:
      "Independent FPL companion site, not affiliated with or endorsed by the Premier League or Fantasy Premier League.",
    copyright: "© {year} DoctorFPL",
  },
  metadata: {
    title: "DoctorFPL — Fantasy Premier League Hub",
    description:
      "FPL live match stats, BPS, player scouting, fixture difficulty, and tactical tools — in English and Arabic.",
    titles: {
      signIn: "Sign in — DoctorFPL",
      signUp: "Join DoctorFPL — Free FPL Hub",
      forgotPassword: "Reset password — DoctorFPL",
      resetPassword: "Set a new password — DoctorFPL",
      profile: "Manager Profile — DoctorFPL",
      error: "Sign-in issue — DoctorFPL",
      fixtures: "Premier League Fixtures · GW {gw} — DoctorFPL",
      players: "FPL Player Scout & Stats — DoctorFPL",
    },
    descriptions: {
      fixtures:
        "All Premier League Gameweek {gw} fixtures with local kickoff times, live scores, BPS, and bonus points.",
      players:
        "Compare FPL player prices, points, form, ownership, xGI, and upcoming fixture difficulty ratings.",
    },
  },

  /** The sign-in, sign-up and recovery forms. */
  auth: {
    signIn: {
      heading: "Sign in to DoctorFPL",
      subtitle: "Welcome back. Enter your details to continue.",
      email: "Email",
      emailPlaceholder: "manager@example.com",
      password: "Password",
      forgotPassword: "Forgot password?",
      rememberMe: "Keep me signed in",
      submit: "Sign in",
      noAccount: "Don't have an account?",
      createAccount: "Sign up",
      /** Deliberately identical for a wrong password and an unknown address. */
      invalidCredentials: "Email or password didn't match.",
      rateLimited: "Too many sign-in attempts. Wait a moment and try again.",
    },
    signUp: {
      heading: "Create your account",
      subtitle: "Join free and link your official FPL team.",
      name: "Full name",
      namePlaceholder: "Enter your name",
      email: "Email",
      emailPlaceholder: "manager@example.com",
      password: "Password",
      submit: "Create account",
      haveAccount: "Already have an account?",
      signIn: "Sign in",
      emailTaken: "That email already has an account. Sign in instead.",
      passwordTooShort: "Password needs at least 8 characters.",
      emailInvalid: "Enter a valid email address.",
      genericError: "Couldn't create account right now. Try again.",
      rateLimited: "Too many sign-up attempts. Wait a moment and try again.",
      /** `{min}` is a count, so the number can move within the sentence. */
      hintPassword: "Min {min} chars",
    },
    forgotPassword: {
      heading: "Reset password",
      subtitle: "Enter your email for a one-time reset link.",
      email: "Email",
      emailPlaceholder: "manager@example.com",
      submit: "Send reset link",
      remembered: "Remembered it?",
      backToSignIn: "Back to sign in",
      sentHeading: "Check your inbox",
      sentBody:
        "If an account matches that email, your 1-hour reset link is on the way. Check Spam if needed.",
      rateLimited: "Too many requests. Wait a minute and try again.",
      genericError: "Couldn't send the reset link right now. Please try again.",
    },
    resetPassword: {
      heading: "Set new password",
      subtitle: "Saving signs out all other active devices.",
      password: "New password",
      confirmPassword: "Confirm password",
      confirmPlaceholder: "Repeat new password",
      submit: "Save password",
      doneBody: "Password updated. Other devices have been signed out.",
      doneAction: "Continue to sign in",
      invalidHeading: "Link expired or invalid",
      invalidBody:
        "Reset links work once for 60 minutes. Request a fresh one to continue.",
      requestNew: "Request new link",
      invalidToken: "That link is invalid or expired. Request a new one.",
      rateLimited: "Too many attempts. Wait a minute and try again.",
      mismatch: "Passwords don't match.",
      /** `{min}` is a count, so the number can move within the sentence. */
      hintPassword: "Min {min} chars",
      backToSignIn: "Back to sign in",
    },
    /** The Google and Facebook buttons, shared by /signin and /signup. */
    social: {
      divider: "or",
      continueWith: "Continue with {provider}",
      reachError: "Couldn't reach {provider}. Try again.",
    },
    /** Minimal tactical stage copy on the split-screen AuthArena. */
    arena: {
      exploreHub: "Explore Hub",
      seasonTag: "FREE DOCTOR FPL ACCOUNT",
      badge: "DOCTOR FPL PASS",
      title: "Every Unfair FPL Edge in One Account",
      tabSignIn: "Sign in",
      tabSignUp: "Create account",
      pill1: "Live Bonus",
      pill2: "Differentials",
      pill3: "FDR Matrix",
      previewRankLabel: "OVERALL RANK",
      previewRankDelta: "Green Arrow",
      previewGwPts: "GW Pts",
      previewTotalPts: "Total",
      previewScoutBadge: "RADAR",
      previewScoutMeta: "Form 8.2",
      securityBadge: "ACCOUNT SECURITY",
      securityTitle: "Protected Manager Access",
      secPill1: "60-min one-time link",
      secPill2: "Session protection",
      securityPoint1: "One-time encrypted recovery links.",
      securityPoint2: "Password changes revoke older sessions.",
      securityPoint3: "Strict protection on social account linking.",
      feature1Title: "Link FPL ID",
      feature1Body: "Sync your official team and rank.",
      feature2Title: "Captaincy Poll",
      feature2Body: "Back your GW captain pick.",
      feature3Title: "Deadline Alerts",
      feature3Body: "Stay ahead of team news.",
      perk1: "Unlimited Plans",
      perk2: "Deadline Leaks",
      perk3: "Expert Lineups",
    },
    /** One entry per code better-auth can send us, plus our own fallback. */
    error: {
      accountNotLinkedHeading: "This email already has an account",
      accountNotLinkedBody:
        "You already registered with this email address, and we don't auto-merge social logins for security reasons. Sign in with your password first, then link your social account from your Manager Profile.",
      accountNotLinkedSignedInBody:
        "Another DoctorFPL account uses this email address. For security, connect this provider directly from your Manager Profile.",
      stateMismatchHeading: "Your sign-in session timed out",
      stateMismatchBody:
        "This usually happens if the login tab stayed open too long or cookies were cleared. Head back and try again.",
      invalidStateHeading: "Your sign-in session timed out",
      invalidStateBody: "Please start the sign-in again.",
      accessDeniedHeading: "Sign-in was cancelled",
      accessDeniedBody:
        "You cancelled the login prompt, or permission wasn't granted. Nothing on your account changed.",
      emailNotFoundHeading: "No email received from provider",
      emailNotFoundBody:
        "The login provider didn't share an email address with us. Please try another sign-in option.",
      emailNotVerifiedHeading: "Email not verified yet",
      emailNotVerifiedBody:
        "Your email on that provider isn't verified yet. Verify it there first, or sign in with another method.",
      invalidCodeHeading: "That sign-in link expired",
      invalidCodeBody: "The link was already used or expired. Start a fresh sign-in.",
      alreadyLinkedHeading: "Already linked to another account",
      alreadyLinkedBody:
        "That Google or Facebook account is already connected to a different DoctorFPL profile.",
      unableToLinkHeading: "Couldn't link that account",
      unableToLinkBody:
        "Something interrupted the connection. Give it another try or sign in using your email.",
      fallbackHeading: "Sign-in didn't finish",
      fallbackBody:
        "Something unexpected interrupted sign-in. Nothing changed on your account — please try again.",
      backToProfile: "Back to Manager Profile",
      backToSignIn: "Back to sign in",
      signUpWithDifferentEmail: "Use a different email",
      /** The raw code is shown as plain text, never as markup. */
      reference: "Error code:",
    },
  },

  /** Everything behind a session. */
  settings: {
    title: "Manager Profile",
    pageSubtitle:
      "Your official FPL passport, season performance, and account settings.",
    heroBadge: "MANAGER CLUBHOUSE",
    heroSubtitle:
      "Link your official Fantasy Premier League team, customize your manager name, and manage login methods.",
    quickFixtures: "Match Center",
    quickPlayers: "Player Scout",
    clubs: {
      ARS: "Arsenal",
      AVL: "Aston Villa",
      BOU: "Bournemouth",
      BRE: "Brentford",
      BHA: "Brighton",
      CHE: "Chelsea",
      COV: "Coventry City",
      CRY: "Crystal Palace",
      EVE: "Everton",
      FUL: "Fulham",
      HUL: "Hull City",
      IPS: "Ipswich Town",
      LEE: "Leeds United",
      LIV: "Liverpool",
      MCI: "Man City",
      MUN: "Man Utd",
      NEW: "Newcastle",
      NFO: "Nott'm Forest",
      TOT: "Spurs",
      SUN: "Sunderland",
    },
    profile: {
      title: "Account Details",
      description: "How other managers see your name on DoctorFPL.",
      displayName: "Name",
      editDisplayName: "Edit",
      save: "Save",
      cancel: "Cancel",
      email: "Email",
      emailNote:
        "Used for signing in and password recovery. Email changes aren't enabled yet.",
      nameUpdated: "Display name saved.",
      nameRequired: "Please enter a name first.",
      /** `{max}` is a limit, so the number can move within the sentence. */
      nameTooLong: "Keep your name under {max} characters.",
    },
    fplId: {
      title: "Official FPL Team ID",
      description:
        "Link your numeric FPL ID once to show your live overall rank, points, and team name across DoctorFPL.",
      stepBadge: "OFFICIAL FPL TEAM",
      managerId: "FPL Team ID",
      inputLabel: "FPL Team ID or Official Link",
      placeholder: "Paste link or enter ID (e.g. 1234567)",
      howToFind: "Where do I find my ID?",
      extractedHint: "Detected Team ID: #{id}",
      myTeamUrlError:
        "The Pick Team (/my-team) link doesn't contain your ID. Open the Points tab on FPL and copy that link instead.",
      update: "Change Team ID",
      unlink: "Unlink team",
      verify: "Yes, link my team",
      notMe: "Not my team",
      check: "Find & link team",
      cancel: "Cancel",
      checking: "Looking up your FPL team…",
      lookingUp: "Fetching your official team card from Fantasy Premier League.",
      isThisYou: "Confirm your FPL team",
      checkedBody: "We found this team on Fantasy Premier League:",
      managerLabel: "Manager",
      teamLabel: "Team name",
      countryLabel: "Country",
      favouriteClub: "Favourite club",
      favouriteClubPrefix: "Favourite club:",
      unknownManager: "FPL Manager",
      unnamedTeam: "Unnamed FPL Team",
      linkFailed: "Couldn't verify that FPL ID",
      linkedToast: "Your FPL team is now linked!",
      removedToast: "FPL team unlinked.",
      refresh: "Refresh stats",
      refreshedToast: "Team stats updated from FPL.",
      emptyError: "Enter your numeric FPL ID or paste your team link first.",
      invalidFormat: "Enter numbers only or paste a valid official FPL link.",
      invalidId: "Please enter a valid numeric FPL Team ID.",
      notFound: "We couldn't find any FPL team with that ID. Double-check the number and try again.",
      unavailable: "The official FPL servers aren't responding right now. Try again in a moment.",
      rateLimited: "Too many lookups in a row. Wait a couple of minutes and try again.",
      /** Distinct from errors.notSignedIn — different wording, same situation. */
      noSession: "Please sign in first.",
      rank: "Overall Rank",
      points: "Total Points",
      squadValue: "Squad Value",
      valueFormat: "£{value}m",
      bankSublabel: "In bank: £{value}m",
      transfersSublabel: "{count} transfers",
      helpTitle: "How to find your FPL Team ID",
      helpIntro:
        "Your ID is the number in your team URL on the official FPL website or app — it never changes during the season.",
      helpStep1: "Log in at fantasy.premierleague.com.",
      helpStep2: "Tap on the Points or Pick Team tab.",
      helpStep3: "Check your browser URL — it looks like /entry/NUMBER/event/…",
      helpStep4: "Copy that NUMBER — that's your FPL Team ID.",
      urlDiagramCaption: "Your Team ID is this number inside the Points URL",
      pasteTip:
        "You can paste the full link as-is without cropping the number.",
      diagramComingSoon: "Visual guide coming soon",
      helpImageAlt: "Guide showing where the FPL Team ID sits in the official URL",
      unlinkConfirm: "Unlink this FPL team from your profile?",
      yesRemove: "Yes, unlink",
      linkedBadge: "Official FPL Team",
      idLabel: "ID #{id}",
      eventPoints: "GW {gw} Points",
      eventPointsFallback: "GW Points",
      eventRank: "GW Rank",
      eventRankSublabel: "GW rank #{rank}",
      unlinkedTitle: "Link your FPL team",
      unlinkedBody:
        "Paste your team link from the official FPL site or enter your ID.",
      editHeading: "Change FPL Team",
      editBody:
        "Paste a new FPL link or enter the ID to replace your current team.",
      currentTeamLabel: "Current team",
      newInputLabel: "New FPL Team ID or Official Link",
      sameIdError: "This Team ID is already linked to your profile.",
      backToEdit: "Edit ID",
      quickGuideTitle: "Need help finding your FPL ID?",
      quickGuideBody:
        "Open fantasy.premierleague.com → Points, and copy the number right after /entry/ in the URL.",
      statsUnavailable:
        "Your ID is saved! Live rank and points will appear as soon as FPL responds.",
      topPercentBadge: "Top {percent}%",
      rankUpSublabel: "Up {delta} vs last GW",
      rankDownSublabel: "Down {delta} vs last GW",
      rankSameSublabel: "Unchanged vs last GW",
      chipsHeading: "Chips",
      chipAvailable: "Available",
      chipPlayedBadge: "Played",
      chipUsedGw: "GW\u00A0{gw}",
      rankDeltaCompact: "{delta}",
      chipPlayedSummary: "Played in GW\u00A0{gw} · {points}\u00A0pts",
      chipUsedSimple: "Played in GW\u00A0{gw}",
      viewChipInChart: "View in chart",
      chips: {
        wildcard: {
          name: "Wildcard",
          short: "WC",
          hint: "Unlimited free transfers for one gameweek.",
        },
        freehit: {
          name: "Free Hit",
          short: "FH",
          hint: "Temporary squad for a single gameweek.",
        },
        bboost: {
          name: "Bench Boost",
          short: "BB",
          hint: "Counts points from all 4 bench players.",
        },
        tripleCaptain: {
          name: "Triple Captain",
          short: "TC",
          hint: "Captain scores 3x points instead of 2x.",
        },
      },
    },
    journey: {
      title: "Gameweek History",
      subtitle:
        "Hover or tap any gameweek to inspect your score against the global average and rank movement.",
      tabPoints: "Points",
      tabRank: "Rank",
      axisWord: "GW",
      gwBadge: "Gameweek\u00A0{gw}",
      gwShort: "GW{gw}",
      yourPoints: "{pts}\u00A0pts",
      globalAvg: "Avg\u00A0{avg}",
      aboveAvg: "+{diff} vs avg",
      belowAvg: "{diff} vs avg",
      onAvg: "Equal to avg",
      rankAfterGw: "Overall #{rank}",
      benchMetric: "Bench: {pts}\u00A0pts",
      transfersMetric: "Transfers: {count}",
      hitMetric: "(-{cost} hit)",
      inspectGwAria: "Inspect Gameweek {gw}: {pts} points",
      bestGwLabel: "Best GW",
      bestGwValue: "GW\u00A0{gw} · {pts}\u00A0pts",
      peakRankLabel: "Best Rank",
      peakRankValue: "#{rank} (GW\u00A0{gw})",
      netVsAvgLabel: "Vs Average",
      netVsAvgPos: "+{diff}\u00A0pts",
      netVsAvgNeg: "{diff}\u00A0pts",
      legendAbove: "Above GW average",
      legendBelow: "Below GW average",
      legendChip: "Chip played",
      careerTitle: "Past Seasons",
      careerCountBadge: "{count}",
      careerShow: "Show all",
      careerHide: "Hide",
      bestFinishBadge: "Best Past Season",
      bestFinishSummary: "{season} Season · #{rank} ({points}\u00A0pts)",
      topPercentChip: "Top {percent}%",
      seasonPoints: "{points}\u00A0pts",
      emptyHistory:
        "Gameweek-by-gameweek charts will appear right after your first completed gameweek.",
      previewBadge: "UNLOCKS WITH YOUR FPL ID",
      previewTitle: "Interactive Season Analytics & Trophy History",
      previewBody:
        "Link your FPL ID above to explore your gameweek-by-gameweek points vs the global average, rank climb curve, chip tracker, and all-time best finishes.",
      previewPillar1: "GW Points vs Global Avg",
      previewPillar2: "Interactive Rank Curve",
      previewPillar3: "Chips & Career Finishes",
    },
    shareCard: {
      trigger: "Share card",
      modalTitle: "Share your FPL Season Card",
      modalBody:
        "Ready to share on WhatsApp, X, or Instagram Stories in high resolution.",
      generating: "Generating your season card…",
      previewAlt: "DoctorFPL season card preview for {team}",
      seasonTag: "2026/27 Season",
      bestGwBannerLabel: "Best Gameweek This Season",
      footerTagline: "Fantasy Premier League Companion",
      shareNative: "Share",
      downloadPng: "Download PNG",
      copyImage: "Copy image",
      copiedToast: "Card copied to clipboard!",
      downloadedToast: "Card saved as PNG.",
      shareError: "Couldn't generate the card right now. Try again.",
    },
    notifications: {
      title: "Notifications & Telegram",
      telegramLabel: "Telegram Bot",
      telegramUnlinkedSub: "Instant deadline reminders & pre-deadline leaks",
      telegramConnectedBadge: "Connected",
      telegramPausedBadge: "Paused",
      telegramConnectedNoUsername: "Connected to your Telegram chat",
      connectAction: "Connect Telegram",
      testAction: "Test",
      pauseAction: "Pause",
      resumeAction: "Resume",
      unlinkAction: "Unlink",
      connectModalTitle: "Connect DoctorFPL on Telegram",
      connectModalBody:
        "Tap the button below to open @{bot} in Telegram, then press Start to link your account automatically.",
      openTelegramButton: "Open @{bot} in Telegram",
      manualCommandHint: "Or send this command directly to @{bot}:",
      copyCommand: "Copy",
      copiedCommand: "Copied",
      waitingForStart: "Waiting for you to press Start in Telegram…",
      connectedTitle: "Telegram Connected",
      connectedSuccess: "Telegram connected! Alerts are now active.",
      botUnavailable:
        "Telegram bot isn't available right now. Please try again in a moment.",
      unlinkModalTitle: "Unlink Telegram?",
      unlinkModalBody:
        "You will stop receiving deadline reminders and breaking leaks on Telegram until you reconnect.",
      confirmUnlink: "Unlink Telegram",
      unlinkedToast: "Telegram unlinked.",
      pausedToast: "Telegram notifications paused.",
      resumedToast: "Telegram notifications resumed.",
      testSentToast: "Test alert sent to your Telegram!",
      testFailedError:
        "Couldn't deliver the test message. Make sure you haven't blocked the bot.",
      prefsLabel: "Alert Preferences",
      prefsSummary: "Deadline: {tiers} · {count} alert types",
      prefsNoneSummary: "{count} alert types enabled",
      noAlertsSummary: "All alerts muted",
      customizeAction: "Customize",
      customizeModalTitle: "Customize Notifications",
      customizeModalBody:
        "Choose when to be reminded before the FPL deadline and which updates matter to you.",
      deadlineSectionTitle: "Deadline Reminders",
      tiers: {
        T24H: "24h before",
        T6H: "6h before",
        T2H: "2h before",
        T1H: "1h before",
        T30M: "30m before",
        T10M: "10m before",
      },
      tiersShort: {
        T24H: "24h",
        T6H: "6h",
        T2H: "2h",
        T1H: "1h",
        T30M: "30m",
        T10M: "10m",
      },
      topicsSectionTitle: "Instant Content Alerts",
      topicLeak: "Breaking team news & lineup leaks",
      topicExpert: "Elite FPL experts' gameweek lineups",
      topicCaptaincy: "Captaincy poll opening",
      topicPressConf: "Manager press conference roundups",
      topicArticle: "New tactical articles & guides",
      languageSectionTitle: "Notification Language",
      langAr: "العربية",
      langEn: "English",
      savePrefs: "Save preferences",
      prefsSavedToast: "Notification preferences saved.",
      rateLimited: "Too many requests. Wait a moment and try again.",
      botWelcome:
        "Welcome {name}! Your DoctorFPL account is now linked.\nYou'll receive FPL deadline reminders and breaking updates based on your preferences.\nSend /stop anytime to pause alerts.",
      botPaused:
        "DoctorFPL alerts are paused. Send /start anytime to resume them.",
      botResumed: "DoctorFPL alerts are active on your account.",
      botTestAlert:
        "Test alert from DoctorFPL — your Telegram is connected and ready for deadline reminders & breaking team news!",
    },
    linkedAccounts: {
      title: "Connected Accounts",
      description:
        "Connect Google or Facebook for one-click sign-in. We never link social accounts automatically without your approval.",
      connected: "Connected",
      notConnected: "Not linked",
      primaryLogin: "Primary login",
      connect: "Link {provider}",
      connectedTitle: "{provider} Connected",
      connectedBody:
        "Your {provider} account is now linked to DoctorFPL for one-click sign-in.",
      failedTitle: "Couldn't Link {provider}",
      unlinkAction: "Unlink",
      unlinkTitle: "Unlink {provider}?",
      unlinkBody:
        "You'll still be able to sign in using your other active login method.",
      confirmUnlink: "Unlink {provider}",
      unlinkedToast: "{provider} account unlinked.",
      cannotUnlinkLast:
        "You can't unlink your only sign-in method. Set a password first, then unlink.",
      connectError: "Couldn't connect that account right now. Please try again.",
      alreadyLinked: "That {provider} account is already linked to another DoctorFPL profile. Try again using a different {provider} account.",
      emailMismatch:
        "That {provider} account uses a different email address from your DoctorFPL profile.",
      sessionExpired:
        "The sign-in window expired before finishing. Please try linking {provider} again.",
      cancelled: "Connection cancelled — nothing changed.",
      failed: "Couldn't link your {provider} account. Check your {provider} app settings or try again.",
      dismiss: "Dismiss",
    },
    security: {
      title: "Password & Security",
      description:
        "Need to update your password? We'll email you a secure reset link and sign out other devices once saved.",
      resetAction: "Change password",
      sessionLabel: "Active session",
      passwordLabel: "Password",
      passwordActive: "Active on your account",
      passwordNotSet: "Not set — using connected account",
      changeAction: "Change password",
      setAction: "Set password",
      changeModalTitle: "Change password",
      changeModalBody: "Enter your current password and choose a new one.",
      setModalTitle: "Set account password",
      setModalBody:
        "Add a password so you can also sign in directly with your email.",
      currentPassword: "Current password",
      currentPasswordPlaceholder: "Enter current password",
      newPassword: "New password",
      newPasswordPlaceholder: "At least {min} characters",
      confirmPassword: "Confirm new password",
      confirmPasswordPlaceholder: "Re-enter new password",
      mismatch: "Passwords do not match.",
      tooShort: "Use at least {min} characters.",
      sameAsCurrentError: "Choose a password different from your current one.",
      wrongCurrentPassword: "Your current password wasn't right.",
      updateError: "Couldn't update your password right now. Try again.",
      revokeOthersOption: "Sign out of other devices",
      savePassword: "Save password",
      passwordSavedToast: "Password updated.",
      passwordSetToast: "Password added to your account.",
      forgotInlinePrompt: "Forgot your current password?",
      forgotInlineAction: "Email me a reset link",
      resetEmailSent:
        "Reset link sent to {email}. Check your inbox to pick a new password.",
      rateLimited: "Too many attempts. Wait a minute and try again.",
      devicesLabel: "Signed-in devices",
      thisDeviceOnly: "This device only",
      otherDevicesCount: "{count} other active session(s)",
      revokeOthersAction: "Sign out others",
      revokeModalTitle: "Sign out of other devices?",
      revokeModalBodyPassword:
        "Enter your current password to sign out {count} other active session(s). This device will stay signed in.",
      revokeModalBodySocial:
        "This will sign out {count} other active session(s). Your current device will stay signed in.",
      revokeConfirmAction: "Sign out other devices",
      revokedOthersToast: "Signed out of all other devices.",
      deleteTrigger: "Delete account",
      deleteTitle: "Delete your DoctorFPL account?",
      deleteBody:
        "This permanently removes your DoctorFPL profile, linked Team ID, and saved drafts.",
      deleteFplSafeNote:
        "Your official team on fantasy.premierleague.com is never affected.",
      deletePasswordLabel: "Confirm with your password",
      deleteConfirmWordLabel: "Type DELETE to confirm",
      deleteConfirmWordPlaceholder: "DELETE",
      deleteConfirmAction: "Delete account permanently",
      deleteWrongConfirm: "Please type DELETE to confirm.",
      deleteAdminBlocked: "Admin accounts cannot be deleted from this screen.",
      accountDeletedToast: "Your account has been deleted.",
    },
  },

  errors: {
    /** The boundary shown when a page render fails. */
    heading: "Something went wrong",
    body:
      "Looks like a temporary hiccup. Your account and saved data are safe.",
    retry: "Try again",
    home: "Back to Home",
    notSignedIn: "Sign in to continue.",
  },

  /** Accessibility labels that are never visible but are read aloud. */
  a11y: {
    showPassword: "Show password",
    hidePassword: "Hide password",
  },
  feedback: {
    successTitle: "Done",
    errorTitle: "Action Couldn't Complete",
    gotIt: "Got it",
    dismiss: "Close",
  },
};

export type Dictionary = typeof en;

/**
 * Replace `{name}` placeholders.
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
 */
export function dictionaryKeys(dictionary: object, prefix = ""): string[] {
  return Object.entries(dictionary).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "object" && value !== null
      ? dictionaryKeys(value, path)
      : [path];
  });
}
