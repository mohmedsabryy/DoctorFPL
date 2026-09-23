# DoctorFPL — Data Model (Session 2A)

| Field | Value |
|---|---|
| **Document** | `docs/02a-data-model.md` |
| **Version** | 1.2 — photo storage reverted (images load from FPL CDN) |
| **Status** | Awaiting re-approval |
| **Session** | Session 2A — Data Model |
| **Depends on** | `docs/01-prd.md` v1.2 (approved) |
| **Deliverables** | Prisma schema · data-flow diagram · ad-slot placement maps |

> The Prisma schema below is the design artifact for review. During **Session 3 (Scaffold)** it is materialised as the real `prisma/schema.prisma` in the project.

---

## 1. Modeling decisions

| Decision | Choice | Why |
|---|---|---|
| Bilingual content | **Twin columns** (`titleEn`/`titleAr`, `bodyEn`/`bodyAr`, …) + a derived completeness flag | Only two locales ever; no joins; type-safe; powers the "AR missing" badge |
| Arabic names | Columns on `Player` / `Team` / `Position` (`webNameAr`, `nameAr`, …) | Folding the mapping into the entity is simpler than a separate mapping table |
| FPL mirror | Normalised core tables **+** `RawFplSnapshot` (JSONB) | Fast filtered queries, with a raw last-known-good payload for fallback |
| Player extra stats | Key columns + `raw Json?` | Avoids 60 near-static columns while keeping the payload |
| Table/column naming | `@@map` to `snake_case` tables; camelCase fields | Postgres-idiomatic table names, zero mapping typos |
| Saved squads | `SavedSquad.userId` required; squad stored as `Json` | Anonymous users persist in `localStorage` (no DB row); unlimited server rows for logged-in users |
| IDs | FPL ids used directly for reference data; `cuid()` for app-created rows | Reference tables stay idempotent on re-sync |
| Media storage | **Vercel Blob** behind a thin storage interface + a `Media` table (bilingual alt text) | Integrated with Vercel; swappable to Cloudflare R2 later |
| Saved-squad analytics | `Json` squad **+** denormalised `playerIds Int[]` (GIN index) | Keeps v1 simple while allowing "how many saved squads own Salah" queries |
| Match rows | `PlayerGameweekStat` keyed on `(playerId, fixtureId)` | Double gameweeks store one row per match; per-GW totals are summed |

---

## 2. Data flow

```mermaid
flowchart LR
    subgraph External
        FPLAPI["FPL API (unofficial)"]
        TG["Telegram Bot API"]
    end

    subgraph Vercel["Next.js 15 on Vercel"]
        APP["App Router (SSR / ISR)"]
        SYNC["Scheduled sync jobs"]
        LIVE["Live poller (match days)"]
        NOTIF["Notification worker"]
    end

    subgraph Data["Data layer"]
        PG[("PostgreSQL (Neon)")]
        REDIS[("Redis (Upstash)")]
    end

    BROWSER["Browser"]

    FPLAPI -->|"server-side only, batched"| SYNC
    FPLAPI -->|"30-60s poll"| LIVE
    SYNC --> PG
    SYNC --> REDIS
    LIVE --> REDIS
    LIVE --> PG
    BROWSER -->|"request"| APP
    APP -->|"read-through cache"| REDIS
    APP -->|"fallback / mirror"| PG
    APP -->|"enqueue"| REDIS
    NOTIF -->|"dequeue"| REDIS
    NOTIF --> TG
    TG -->|"webhook (link / commands)"| APP
```

**Read paths**

1. **Static/reference** (players, teams, fixtures, articles): `APP → Postgres` via SSR/ISR (revalidate on a schedule).
2. **Live** (matchday points/BPS/DEFCON): `APP → Redis` (30–60s TTL). On miss, `→ Postgres`; if the API is down, serve the last mirrored good data with a "last updated" timestamp.
3. **Fallback**: every sync writes a `RawFplSnapshot`; the app can serve the last good payload if both Redis and the fresh Postgres write fail.

**Write paths**

1. **Sync jobs** (Vercel Cron) → FPL API → upsert into Postgres + warm Redis.
2. **Live poller** (match days only) → `event/{gw}/live` → Redis + periodic Postgres snapshot.
3. **Notifications** → app enqueues to Redis → notification worker dequeues → Telegram.

---

## 3. Entity inventory

- **Auth/users**: `User`, `Account`, `Session`, `VerificationToken`, `UserPreferences`, `TelegramLink`
- **FPL mirror**: `Team`, `Position`, `Player`, `Gameweek`, `Fixture`, `PlayerGameweekStat`, `RawFplSnapshot`
- **Content**: `Article`, `Category`, `Tag`, `ArticleTag`, `Leak`, `LeakPlayer`, `PressConference`, `PredictedLineup`, `PredictedLineupPlayer`, `TeamOfTheWeek`, `TeamOfTheWeekPlayer`
- **Transfers**: `TopTransfer`, `PopularTransfer`
- **Experts**: `Expert`, `ExpertEntry`, `ExpertEntryPlayer`, `ExpertTransfer`, `ExpertFollow`, `Influencer`, `InfluencerEntry`, `InfluencerEntryPlayer`
- **Captaincy**: `CaptaincyCandidate`, `CaptaincyVote`
- **Planner**: `SavedSquad`, `PlayerXpts`
- **Media**: `Media`
- **System**: `SiteSetting`, `FeatureFlag`, `NotificationLog`, `SyncRun`

---

## 4. Prisma schema

```prisma
// DoctorFPL — prisma/schema.prisma (design artifact for Session 2A)
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ---------------------------------------------------------------- enums

enum Role {
  USER
  EDITOR
  ADMIN
}

enum Locale {
  EN
  AR
}

enum ContentStatus {
  DRAFT
  SCHEDULED
  PUBLISHED
  ARCHIVED
}

enum LeakCredibility {
  CONFIRMED
  STRONG
  RUMOUR
  SPECULATION
}

enum TransferDirection {
  IN
  OUT
}

enum Chip {
  WC
  FH
  BB
  TC
}

enum ExpertTier {
  LEGEND
  PRO
  RISING
}

enum ExpertStatus {
  ACTIVE
  INACTIVE
}

enum InfluencerStatus {
  ACTIVE
  INACTIVE
}

enum DeadlineTier {
  T24H
  T6H
  T2H
  T1H
  T30M
  T10M
}

enum NotifyType {
  ARTICLE
  EXPERT_FORMATION
  LEAK
  PRESS_CONFERENCE
  CAPTAINCY_OPEN
  DEADLINE_REMINDER
}

enum NotifyStatus {
  QUEUED
  SENT
  FAILED
}

enum SyncStatus {
  RUNNING
  SUCCESS
  FAILED
}

// ---------------------------------------------------------------- auth & users

model User {
  id            String    @id @default(cuid())
  name          String?
  email         String    @unique
  emailVerified DateTime?
  image         String?
  passwordHash  String?          // email + password (primary login)
  role          Role      @default(USER)
  locale        Locale    @default(EN)
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  accounts      Account[]
  sessions      Session[]
  preferences   UserPreferences?
  telegram      TelegramLink?
  votes         CaptaincyVote[]
  savedSquads   SavedSquad[]
  expertFollows ExpertFollow[]
  authoredArticles Article[]        @relation("ArticleAuthor")
  authoredLeaks    Leak[]           @relation("LeakAuthor")
  authoredEntries  ExpertEntry[]    @relation("EntryAuthor")
  notifications    NotificationLog[]
  media            Media[]           @relation("MediaUploader")

  @@map("users")
}

model Account {
  userId            String
  type              String
  provider          String
  providerAccountId String
  refresh_token     String? @db.Text
  access_token      String? @db.Text
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String? @db.Text
  session_state     String?

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@id([provider, providerAccountId])
  @@map("accounts")
}

model Session {
  sessionToken String   @id
  userId       String
  expires      DateTime

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("sessions")
}

model VerificationToken {
  identifier String
  token      String   @unique
  expires    DateTime

  @@id([identifier, token])
  @@map("verification_tokens")
}

model UserPreferences {
  id                   String  @id @default(cuid())
  userId               String  @unique
  locale               Locale  @default(EN)
  deadlineTiers        DeadlineTier[] @default([T24H, T2H, T10M])
  notifyArticle        Boolean @default(true)
  notifyExpert         Boolean @default(true)
  notifyLeak           Boolean @default(true)
  notifyPressConf      Boolean @default(true)
  notifyCaptaincy      Boolean @default(true)

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("user_preferences")
}

model TelegramLink {
  id       String   @id @default(cuid())
  userId   String   @unique
  chatId   BigInt   @unique
  username String?
  active   Boolean  @default(true)
  linkedAt DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@map("telegram_links")
}

// ---------------------------------------------------------------- FPL mirror

model Team {
  id                 Int     @id
  code               Int     @unique
  name               String
  nameAr             String?
  shortName          String
  shortNameAr        String?
  badgeUrl           String?
  strength           Int
  strengthAttackHome Int
  strengthAttackAway Int
  strengthDefHome    Int
  strengthDefAway    Int
  raw                Json?
  updatedAt          DateTime @updatedAt

  players          Player[]
  homeFixtures     Fixture[]          @relation("HomeTeam")
  awayFixtures     Fixture[]          @relation("AwayTeam")
  pressConferences PressConference[]
  predictedLineups PredictedLineup[]

  @@map("teams")
}

model Position {
  id        Int     @id
  name      String            // GK / DEF / MID / FWD
  nameAr    String
  shortName String
  players   Player[]

  @@map("positions")
}

model Player {
  id                 Int      @id
  code               Int      @unique
  firstName          String
  secondName         String
  webName            String
  webNameAr          String?
  fullNameAr         String?
  teamId             Int
  positionId         Int
  nowCost            Int                    // price in tenths (£0.1m)
  costChangeStart    Int      @default(0)
  costChangeEvent    Int      @default(0)
  status             String                 // a / d / i / s / u
  chanceOfPlaying    Int?
  news               String?
  newsAr             String?
  totalPoints        Int      @default(0)
  eventPoints        Int      @default(0)
  minutes            Int      @default(0)
  goalsScored        Int      @default(0)
  assists            Int      @default(0)
  cleanSheets        Int      @default(0)
  goalsConceded      Int      @default(0)
  bonus              Int      @default(0)
  bps                Int      @default(0)
  yellowCards        Int      @default(0)
  redCards           Int      @default(0)
  saves              Int      @default(0)
  form               Decimal? @db.Decimal(5, 2)
  pointsPerGame      Decimal? @db.Decimal(5, 2)
  selectedByPercent  Decimal? @db.Decimal(5, 2)
  ictIndex           Decimal? @db.Decimal(5, 2)
  expectedGoals      Decimal? @db.Decimal(6, 2)
  expectedAssists    Decimal? @db.Decimal(6, 2)
  expectedGoalInvolvements Decimal? @db.Decimal(6, 2)
  adminNoteEn        String? @db.Text
  adminNoteAr        String? @db.Text
  adminNoteUpdatedAt DateTime?
  raw                Json?
  updatedAt          DateTime @updatedAt

  team             Team              @relation(fields: [teamId], references: [id])
  position         Position          @relation(fields: [positionId], references: [id])
  gameweekStats    PlayerGameweekStat[]
  xpts             PlayerXpts[]
  leakLinks        LeakPlayer[]
  totwLinks        TeamOfTheWeekPlayer[]
  lineupLinks      PredictedLineupPlayer[]
  expertEntryLinks ExpertEntryPlayer[]
  influencerLinks  InfluencerEntryPlayer[]
  topTransfers     TopTransfer[]
  candidates       CaptaincyCandidate[]
  popularSell        PopularTransfer[] @relation("PopularSell")
  popularBuy         PopularTransfer[] @relation("PopularBuy")
  expertTransferSell ExpertTransfer[]  @relation("ExpertTransferSell")
  expertTransferBuy  ExpertTransfer[]  @relation("ExpertTransferBuy")

  @@index([teamId])
  @@index([positionId])
  @@index([nowCost])
  @@index([status])
  @@map("players")
}

model Gameweek {
  id             Int      @id
  name           String
  deadlineTime   DateTime
  finished       Boolean  @default(false)
  dataChecked    Boolean  @default(false)
  isCurrent      Boolean  @default(false)
  isNext         Boolean  @default(false)
  averageScore   Int?
  highestScore   Int?
  updatedAt      DateTime @updatedAt

  fixtures          Fixture[]
  stats             PlayerGameweekStat[]
  xpts              PlayerXpts[]
  pressConferences  PressConference[]
  predictedLineups  PredictedLineup[]
  totw              TeamOfTheWeek?
  topTransfers      TopTransfer[]
  popularTransfers  PopularTransfer[]
  expertEntries     ExpertEntry[]
  influencerEntries InfluencerEntry[]
  candidates        CaptaincyCandidate[]
  votes             CaptaincyVote[]

  @@map("gameweeks")
}

model Fixture {
  id             Int      @id
  gameweekId     Int?
  homeTeamId     Int
  awayTeamId     Int
  kickoffTime    DateTime?
  teamHDifficulty Int?
  teamADifficulty Int?
  homeScore      Int?
  awayScore      Int?
  finished       Boolean  @default(false)
  started        Boolean?
  stats          Json?
  updatedAt      DateTime @updatedAt

  gameweek      Gameweek?            @relation(fields: [gameweekId], references: [id])
  homeTeam      Team                 @relation("HomeTeam", fields: [homeTeamId], references: [id])
  awayTeam      Team                 @relation("AwayTeam", fields: [awayTeamId], references: [id])
  gameweekStats PlayerGameweekStat[]

  @@index([gameweekId])
  @@index([kickoffTime])
  @@map("fixtures")
}

model PlayerGameweekStat {
  id            String  @id @default(cuid())
  playerId      Int
  gameweekId    Int
  fixtureId     Int
  minutes       Int     @default(0)
  points        Int     @default(0)
  bps           Int     @default(0)
  bonus         Int     @default(0)
  goals         Int     @default(0)
  assists       Int     @default(0)
  cleanSheet    Boolean @default(false)
  goalsConceded Int     @default(0)
  defcon        Int?
  expectedGoals Decimal? @db.Decimal(6, 2)
  expectedAssists Decimal? @db.Decimal(6, 2)
  value         Int
  selected      Int?

  player   Player   @relation(fields: [playerId], references: [id], onDelete: Cascade)
  gameweek Gameweek @relation(fields: [gameweekId], references: [id])
  fixture  Fixture  @relation(fields: [fixtureId], references: [id])

  @@unique([playerId, fixtureId])          // per-fixture -> double gameweeks supported
  @@index([gameweekId])
  @@map("player_gameweek_stats")
}

model RawFplSnapshot {
  id        String   @id @default(cuid())
  endpoint  String                     // 'bootstrap-static' | 'fixtures' | 'event/5/live' | 'entry/123' ...
  payload   Json
  fetchedAt DateTime @default(now())

  @@index([endpoint, fetchedAt])
  @@map("raw_fpl_snapshots")
}

// ---------------------------------------------------------------- content

model Category {
  id       String @id @default(cuid())
  slug     String @unique
  nameEn   String
  nameAr   String?
  articles Article[]

  @@map("categories")
}

model Tag {
  id       String @id @default(cuid())
  slug     String @unique
  nameEn   String
  nameAr   String?
  articles ArticleTag[]

  @@map("tags")
}

model Article {
  id            String        @id @default(cuid())
  slug          String        @unique
  status        ContentStatus @default(DRAFT)
  categoryId    String?
  authorId      String?
  titleEn       String
  titleAr       String?
  excerptEn     String?
  excerptAr     String?
  bodyEn        String? @db.Text
  bodyAr        String? @db.Text
  coverImageUrl String?
  coverAltEn    String?
  coverAltAr    String?
  publishedAt   DateTime?
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt

  category Category?    @relation(fields: [categoryId], references: [id])
  author   User?        @relation("ArticleAuthor", fields: [authorId], references: [id])
  tags     ArticleTag[]

  @@index([status, publishedAt])
  @@map("articles")
}

model ArticleTag {
  articleId String
  tagId     String
  article   Article @relation(fields: [articleId], references: [id], onDelete: Cascade)
  tag       Tag     @relation(fields: [tagId], references: [id], onDelete: Cascade)

  @@id([articleId, tagId])
  @@map("article_tags")
}

model Leak {
  id               String          @id @default(cuid())
  status           ContentStatus   @default(DRAFT)
  authorId         String?
  headlineEn       String
  headlineAr       String?
  bodyEn           String? @db.Text
  bodyAr           String? @db.Text
  credibility      LeakCredibility @default(RUMOUR)
  confidence       Int?                          // 0-100
  expectedReturnGw Int?
  sourceNote       String?
  publishedAt      DateTime?
  createdAt        DateTime        @default(now())
  updatedAt        DateTime        @updatedAt

  author  User?        @relation("LeakAuthor", fields: [authorId], references: [id])
  players LeakPlayer[]

  @@index([status, publishedAt])
  @@map("leaks")
}

model LeakPlayer {
  leakId   String
  playerId Int
  leak     Leak   @relation(fields: [leakId], references: [id], onDelete: Cascade)
  player   Player @relation(fields: [playerId], references: [id], onDelete: Cascade)

  @@id([leakId, playerId])
  @@map("leak_players")
}

model PressConference {
  id            String        @id @default(cuid())
  gameweekId    Int
  teamId        Int
  status        ContentStatus @default(DRAFT)
  managerName   String?
  quotesEn      String? @db.Text
  quotesAr      String? @db.Text
  takeawaysEn   String? @db.Text
  takeawaysAr   String? @db.Text
  publishedAt   DateTime?
  updatedAt     DateTime      @updatedAt

  gameweek Gameweek @relation(fields: [gameweekId], references: [id])
  team     Team     @relation(fields: [teamId], references: [id])

  @@unique([teamId, gameweekId])
  @@map("press_conferences")
}

model PredictedLineup {
  id          String        @id @default(cuid())
  gameweekId  Int
  teamId      Int
  formation   String                     // e.g. "4-3-3"
  status      ContentStatus @default(DRAFT)
  confidence  Int?
  notesEn     String? @db.Text
  notesAr     String? @db.Text
  updatedAt   DateTime      @updatedAt

  gameweek Gameweek               @relation(fields: [gameweekId], references: [id])
  team     Team                   @relation(fields: [teamId], references: [id])
  players  PredictedLineupPlayer[]

  @@unique([teamId, gameweekId])
  @@map("predicted_lineups")
}

model PredictedLineupPlayer {
  id        String  @id @default(cuid())
  lineupId  String
  playerId  Int
  slot      Int                        // position slot on the pitch
  isStarting Boolean @default(true)
  x         Decimal? @db.Decimal(4, 3)  // optional pitch coords for rendering
  y         Decimal? @db.Decimal(4, 3)

  lineup PredictedLineup @relation(fields: [lineupId], references: [id], onDelete: Cascade)
  player Player          @relation(fields: [playerId], references: [id])

  @@unique([lineupId, playerId])
  @@map("predicted_lineup_players")
}

model TeamOfTheWeek {
  id           String   @id @default(cuid())
  gameweekId   Int      @unique
  formation    String
  rationaleEn  String? @db.Text
  rationaleAr  String? @db.Text
  publishedAt  DateTime?
  updatedAt    DateTime @updatedAt

  gameweek Gameweek               @relation(fields: [gameweekId], references: [id])
  players  TeamOfTheWeekPlayer[]

  @@map("teams_of_the_week")
}

model TeamOfTheWeekPlayer {
  id        String  @id @default(cuid())
  totwId    String
  playerId  Int
  slot      Int
  isCaptain Boolean @default(false)
  isVice    Boolean @default(false)

  totw   TeamOfTheWeek @relation(fields: [totwId], references: [id], onDelete: Cascade)
  player Player        @relation(fields: [playerId], references: [id])

  @@unique([totwId, playerId])
  @@map("team_of_the_week_players")
}

// ---------------------------------------------------------------- transfers

model TopTransfer {
  id         String            @id @default(cuid())
  gameweekId Int
  playerId   Int
  direction  TransferDirection
  count      Int
  rank       Int?

  gameweek Gameweek @relation(fields: [gameweekId], references: [id])
  player   Player   @relation(fields: [playerId], references: [id])

  @@unique([gameweekId, playerId, direction])
  @@index([gameweekId, rank])
  @@map("top_transfers")
}

model PopularTransfer {
  id           String   @id @default(cuid())
  gameweekId   Int
  sellPlayerId Int
  buyPlayerId  Int
  noteEn       String?
  noteAr       String?
  rank         Int?
  createdAt    DateTime @default(now())

  gameweek   Gameweek @relation(fields: [gameweekId], references: [id])
  sellPlayer Player   @relation("PopularSell", fields: [sellPlayerId], references: [id])
  buyPlayer  Player   @relation("PopularBuy", fields: [buyPlayerId], references: [id])

  @@index([gameweekId, rank])
  @@map("popular_transfers")
}

// ---------------------------------------------------------------- experts

model Expert {
  id            String       @id @default(cuid())
  slug          String       @unique
  name          String
  nameAr        String?
  photoUrl      String?
  bioEn         String? @db.Text
  bioAr         String? @db.Text
  twitterHandle String?                        // plain-text attribution, never embedded
  fplManagerId  Int          @unique
  tier          ExpertTier   @default(PRO)
  status        ExpertStatus @default(ACTIVE)
  createdAt     DateTime     @default(now())
  updatedAt     DateTime     @updatedAt

  entries ExpertEntry[]
  follows ExpertFollow[]

  @@map("experts")
}

model ExpertEntry {
  id            String        @id @default(cuid())
  expertId      String
  gameweekId    Int
  authorId      String?
  status        ContentStatus @default(DRAFT)
  slug          String?       @unique
  formation     String
  chip          Chip?                         // wildcard / free hit / bench boost / triple captain
  // FPL-provided (auto-populated, never entered manually)
  gwPoints      Int?
  captainPoints Int?
  liveRank      Int?
  overallRank   Int?
  lastGwRank    Int?
  rankChange    Int?
  bank          Int?
  teamValue     Int?
  clonedFromGw  Int?
  // content
  titleEn       String?
  titleAr       String?
  bodyEn        String? @db.Text
  bodyAr        String? @db.Text
  publishedAt   DateTime?
  createdAt     DateTime      @default(now())
  updatedAt     DateTime      @updatedAt

  expert    Expert               @relation(fields: [expertId], references: [id])
  gameweek  Gameweek             @relation(fields: [gameweekId], references: [id])
  author    User?                @relation("EntryAuthor", fields: [authorId], references: [id])
  players   ExpertEntryPlayer[]
  transfers ExpertTransfer[]

  @@unique([expertId, gameweekId])
  @@index([status, publishedAt])
  @@map("expert_entries")
}

model ExpertEntryPlayer {
  id         String  @id @default(cuid())
  entryId    String
  playerId   Int
  isStarting Boolean @default(true)
  benchOrder Int?
  isCaptain  Boolean @default(false)
  isVice     Boolean @default(false)
  slot       Int?
  points     Int?

  entry  ExpertEntry @relation(fields: [entryId], references: [id], onDelete: Cascade)
  player Player      @relation(fields: [playerId], references: [id])

  @@unique([entryId, playerId])
  @@map("expert_entry_players")
}

model ExpertTransfer {
  id           String  @id @default(cuid())
  entryId      String
  sellPlayerId Int
  buyPlayerId  Int
  noteEn       String?
  noteAr       String?

  entry      ExpertEntry @relation(fields: [entryId], references: [id], onDelete: Cascade)
  sellPlayer Player      @relation("ExpertTransferSell", fields: [sellPlayerId], references: [id])
  buyPlayer  Player      @relation("ExpertTransferBuy", fields: [buyPlayerId], references: [id])

  @@map("expert_transfers")
}

model ExpertFollow {
  userId    String
  expertId  String
  createdAt DateTime @default(now())

  user   User   @relation(fields: [userId], references: [id], onDelete: Cascade)
  expert Expert @relation(fields: [expertId], references: [id], onDelete: Cascade)

  @@id([userId, expertId])
  @@map("expert_follows")
}

model Influencer {
  id           String           @id @default(cuid())
  slug         String           @unique
  name         String
  nameAr       String?
  photoUrl     String?
  fplManagerId Int              @unique
  status       InfluencerStatus @default(ACTIVE)
  createdAt    DateTime         @default(now())

  entries InfluencerEntry[]

  @@map("influencers")
}

model InfluencerEntry {
  id          String   @id @default(cuid())
  influencerId String
  gameweekId  Int
  gwPoints    Int?
  overallRank Int?
  commentEn   String? @db.Text
  commentAr   String? @db.Text
  publishedAt DateTime?

  influencer Influencer              @relation(fields: [influencerId], references: [id])
  gameweek   Gameweek                @relation(fields: [gameweekId], references: [id])
  players    InfluencerEntryPlayer[]

  @@unique([influencerId, gameweekId])
  @@map("influencer_entries")
}

model InfluencerEntryPlayer {
  id         String  @id @default(cuid())
  entryId    String
  playerId   Int
  isStarting Boolean @default(true)
  benchOrder Int?
  isCaptain  Boolean @default(false)
  isVice     Boolean @default(false)
  slot       Int?
  points     Int?

  entry  InfluencerEntry @relation(fields: [entryId], references: [id], onDelete: Cascade)
  player Player          @relation(fields: [playerId], references: [id])

  @@unique([entryId, playerId])
  @@map("influencer_entry_players")
}

// ---------------------------------------------------------------- captaincy

model CaptaincyCandidate {
  id         String  @id @default(cuid())
  gameweekId Int
  playerId   Int
  noteEn     String?
  noteAr     String?
  featured   Boolean @default(false)
  rank       Int?
  isActive   Boolean @default(true)          // soft-hide instead of delete (protects votes)

  gameweek Gameweek        @relation(fields: [gameweekId], references: [id])
  player   Player          @relation(fields: [playerId], references: [id])
  votes    CaptaincyVote[]

  @@unique([gameweekId, playerId])
  @@map("captaincy_candidates")
}

model CaptaincyVote {
  id                  String   @id @default(cuid())
  userId              String
  gameweekId          Int
  candidateId         String
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt

  user      User                @relation(fields: [userId], references: [id], onDelete: Cascade)
  gameweek  Gameweek            @relation(fields: [gameweekId], references: [id])
  candidate CaptaincyCandidate @relation(fields: [candidateId], references: [id])

  @@unique([userId, gameweekId])          // one vote per user per GW
  @@index([gameweekId])
  @@map("captaincy_votes")
}

// ---------------------------------------------------------------- planner

model SavedSquad {
  id        String   @id @default(cuid())
  userId    String
  name      String
  formation String
  squad     Json                          // players, bench order, captain, vice, chip
  playerIds Int[]                         // denormalised for analytics (GIN-indexed)
  isActive  Boolean  @default(false)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
  @@index([playerIds], type: Gin)
  @@map("saved_squads")
}

model PlayerXpts {
  id           String   @id @default(cuid())
  playerId     Int
  gameweekId   Int
  xpts         Decimal  @db.Decimal(6, 2)
  formComp     Decimal? @db.Decimal(6, 3)
  minutesComp  Decimal? @db.Decimal(6, 3)
  fdrComp      Decimal? @db.Decimal(6, 3)
  xgXaComp     Decimal? @db.Decimal(6, 3)
  strengthComp Decimal? @db.Decimal(6, 3)
  computedAt   DateTime @default(now())

  player   Player   @relation(fields: [playerId], references: [id], onDelete: Cascade)
  gameweek Gameweek @relation(fields: [gameweekId], references: [id])

  @@unique([playerId, gameweekId])
  @@map("player_xpts")
}

// ---------------------------------------------------------------- media

model Media {
  id           String   @id @default(cuid())
  key          String   @unique               // storage key / blob pathname
  url          String
  mimeType     String
  sizeBytes    Int
  width        Int?
  height       Int?
  altEn        String?
  altAr        String?
  uploadedById String?
  createdAt    DateTime @default(now())

  uploadedBy User? @relation("MediaUploader", fields: [uploadedById], references: [id])

  @@index([createdAt])
  @@map("media")
}

// ---------------------------------------------------------------- system

/// One row per run of a scheduled sync job (FPL bootstrap, fixtures, live,
/// expert entries, influencer entries, xPts, notifications).
/// Session 5+ reads this for "last updated" timestamps and to surface silent
/// job failures. Deliberately the only table until real domain models land.
model SyncRun {
  id         String     @id @default(cuid())
  job        String
  status     SyncStatus @default(RUNNING)
  startedAt  DateTime   @default(now())
  finishedAt DateTime?
  error      String?
  createdAt  DateTime   @default(now())

  @@index([job, startedAt])
  @@map("sync_runs")
}

model SiteSetting {
  key       String   @id
  value     Json
  updatedAt DateTime @updatedAt

  @@map("site_settings")
}

model FeatureFlag {
  key         String   @id
  enabled     Boolean  @default(false)
  description String?
  updatedAt   DateTime @updatedAt

  @@map("feature_flags")
}

model NotificationLog {
  id        String     @id @default(cuid())
  userId    String
  type      NotifyType
  payload   Json?
  sentAt    DateTime?
  status    NotifyStatus
  error     String?

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, sentAt])
  @@map("notification_logs")
}
```

---

## 5. Indexes, constraints & integrity notes

- **One captaincy vote per user per GW** is enforced by `@@unique([userId, gameweekId])` — the DB, not app code, guarantees it.
- **One expert entry per expert per GW** (`@@unique([expertId, gameweekId])`); same for `InfluencerEntry`.
- **Unlimited saved squads** — no uniqueness on `SavedSquad`; only `@@index([userId])`, plus a GIN index on the denormalised `playerIds` for analytics.
- **Double gameweeks** — `PlayerGameweekStat` is unique on `(playerId, fixtureId)` and `fixtureId` is **required**. Both matches of a DGW are stored as separate rows, and per-GW totals are summed in queries. (`event/{gw}/live` exposes a per-fixture `explain[]`, and `element-summary` history is per-fixture, so a fixture id is always available.) `fixtureId` is deliberately non-nullable: Postgres treats `NULL`s as *distinct* in a unique index, so a nullable column would silently allow duplicates.
- **Candidate removal** — `CaptaincyCandidate.isActive` lets an admin hide a candidate rather than delete it, so votes are never lost. For the record: Prisma's default referential action for this **required** relation is `onDelete: Restrict`, so a hard delete would have been *blocked* (an error), not cascaded — but soft-hide is the intended UX and sidesteps the error entirely.
- **Captaincy close & finalization** — `isClosed` and `finalizedAt` are **derived, not stored**: the poll is closed once `now ≥ Gameweek.deadlineTime − 5 minutes`, and `finalizedAt` = `Gameweek.deadlineTime`. Results freeze at the deadline by construction, so no extra table is needed, and the per-GW archive (`/captaincy/gw-{n}`) is simply a historical view over existing rows.
- **Expert vs influencer identity** — `fplManagerId` keeps `@unique` in **both** tables. A unique index in Postgres is per-table, so there is no cross-table constraint: the same manager can hold an `Expert` row and an `Influencer` row at the same time. The constraint is what stops duplicate rows *within* a table (e.g. two "Ben Crellin" expert records from a repeated sync).
- **Idempotent FPL syncs** — reference tables use the FPL id as `@id`, so re-running a sync upserts rather than duplicates.
- **Fallback safety** — `RawFplSnapshot(endpoint, fetchedAt)` lets us reconstruct the last-known-good payload.
- **Bilingual completeness** — computed in a helper as `titleAr != null && bodyAr != null`, surfaced as the "AR missing" badge (no stored flag needed; can be added later if query-heavy).
- **Media** — uploads (article covers, expert photos, leak images, PNG exports) live in **Vercel Blob** behind a thin storage interface, with metadata rows in `Media` (bilingual alt text, dimensions, size). Swapping to Cloudflare R2 later means changing one adapter, not every call site.
- **Player images** — loaded **directly from the FPL CDN** using `Player.code`, through a single resolver module (`src/lib/player-image.ts`; spec in `docs/02c-player-card.md`). No mirroring, no sync job, no extra schema fields.
- **Cascade rules** — child content rows cascade on parent delete; reference rows (`Player`, `Team`) never cascade from content.
- **Sync runs** — `SyncRun` is the operational log for scheduled jobs, not domain data. It was created ahead of the rest of the schema (Session 4) so the database connection could be proven end-to-end, and it is deliberately carried into the full schema unchanged.

---

## 6. Ad-slot placement maps

Principles (from PRD §7): fixed reserved sizes (no CLS), lazy-load below the fold, never block above-the-fold content, no interstitials, brand-neutral containers.

### Desktop (≥ 1024px)

| Page | Slot 1 (below fold) | Slot 2 (in-content) | Slot 3 (sidebar) | Slot 4 (end) |
|---|---|---|---|---|
| Home | 970×250 leaderboard | — | 300×600 sticky | 970×90 |
| Article / Leak | 728×90 after intro | in-article fluid (reserved) | 300×600 sticky | 300×250 |
| Fixtures (live) | 728×90 under GW header | 728×90 mid-list | 300×600 sticky | — |
| Players list / FDR | 728×90 under title | — | 300×600 sticky | 728×90 |
| Player / Team detail | 728×90 under header | in-article fluid | 300×600 sticky | — |
| Expert entry | 728×90 under stats strip | 300×250 after pitch | 300×600 sticky | in-article fluid |
| Captaincy Hub | 728×90 under poll | — | 300×600 sticky | 300×250 |
| Planner | 728×90 below the tool | — | — | — |

### Mobile (< 768px)

| Page | Slot 1 (below fold) | Slot 2 (in-feed) | Slot 3 (end) | Anchor |
|---|---|---|---|---|
| Home | 320×100 | 300×250 between cards | 320×100 | 320×50 sticky |
| Article / Leak | 320×100 after intro | 300×250 mid-content | 300×250 | 320×50 sticky |
| Fixtures (live) | 320×100 under GW header | 300×250 mid-list | — | 320×50 sticky |
| Players list / FDR | 320×100 under title | 300×250 in-feed | 320×100 | 320×50 sticky |
| Player / Team detail | 320×100 under header | 300×250 | 300×250 | 320×50 sticky |
| Expert entry | 320×100 under stats strip | 300×250 after pitch | 300×250 | 320×50 sticky |
| Captaincy Hub | 320×100 under poll | — | 300×250 | 320×50 sticky |
| Planner | 300×250 below the tool | — | — | none (don't obstruct the tool) |

**Rules:** max one above-the-fold-adjacent slot; the mobile sticky anchor is dismissible; the Planner is deliberately ad-light to protect the long sessions that drive retention; all slots render as reserved boxes via `<AdSlot>` so layout never shifts.

---

## 7. For Session 2B (API contract)

- Route list and data shapes per page/feature.
- Caching strategy per route (ISR revalidate windows, Redis TTLs).
- Sync job schedule and the live-poller cadence.
- xPts computation pipeline and the optimal-squad selector.
- Auth flows (credentials + OAuth), Telegram linking handshake.

---

*End of Session 2A data model — v1.2, approved.*
