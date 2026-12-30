"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bot,
  CalendarClock,
  Clapperboard,
  ExternalLink,
  FilePlus2,
  LayoutDashboard,
  Link2,
  Megaphone,
  Menu,
  Mic,
  Newspaper,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import {
  DoctorFplLogoMark,
  DoctorFplWordmark,
} from "@/components/brand-icons";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { localePath } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { cn } from "@/lib/utils";

/**
 * Classic Right-Side Arabic Admin Dashboard Shell (`Sidebar + Workspace`).
 * - Desktop (`lg+`): Persistent Royal Navy right sidebar listing all platform
 *   sections clearly so co-admins navigate effortlessly.
 * - Mobile (`< lg`): Compact top bar with a clean slide-open navigation modal.
 */
export function AdminTopBar({
  actor,
  children,
}: {
  actor: {
    name: string;
    role: "ADMIN" | "EDITOR";
  };
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const dict = getDictionary("ar");
  const copy = dict.admin;

  const postsHref = localePath("ar", "/admin");
  const newPostHref = localePath("ar", "/admin/posts/new");
  const pressHref = localePath("ar", "/admin/press-conferences");
  const lineupsHref = localePath("ar", "/admin/lineups");
  const exclusiveHref = localePath("ar", "/admin/exclusive-teams");
  const askMonitorHref = localePath("ar", "/admin/ask");
  const plannerIntelHref = localePath("ar", "/admin/planner-intel");
  const homepageHref = localePath("ar", "/admin/homepage");
  const socialHref = localePath("ar", "/admin/social");
  const shareCardsHref = localePath("ar", "/admin/share-cards");
  const thumbnailsHref = localePath("ar", "/admin/thumbnails");
  const staffHref = localePath("ar", "/admin/staff");
  const liveSiteHref = localePath("ar", "/news");

  const isPostsActive =
    pathname === postsHref ||
    (pathname.startsWith(`${postsHref}/posts/`) && pathname !== newPostHref);
  const isNewPostActive = pathname === newPostHref;
  const isPressActive =
    pathname === pressHref || pathname.startsWith(`${pressHref}/`);
  const isLineupsActive =
    pathname === lineupsHref || pathname.startsWith(`${lineupsHref}/`);
  const isExclusiveActive =
    pathname === exclusiveHref || pathname.startsWith(`${exclusiveHref}/`);
  const isAskMonitorActive =
    pathname === askMonitorHref || pathname.startsWith(`${askMonitorHref}/`);
  const isPlannerIntelActive =
    pathname === plannerIntelHref || pathname.startsWith(`${plannerIntelHref}/`);
  const isHomepageActive =
    pathname === homepageHref || pathname.startsWith(`${homepageHref}/`);
  const isSocialActive = pathname === socialHref;
  const isShareCardsActive =
    pathname === shareCardsHref || pathname.startsWith(`${shareCardsHref}/`);
  const isThumbnailsActive =
    pathname === thumbnailsHref || pathname.startsWith(`${thumbnailsHref}/`);
  const isStaffActive = pathname === staffHref;
  const isAdminRole = actor.role === "ADMIN";
  const actorRoleLabel = isAdminRole ? copy.roleAdmin : copy.roleEditor;

  const upcomingSections = [
    { label: copy.navExpertsSoon, icon: Trophy },
  ];

  const renderSidebarBody = (onNavigate?: () => void) => {
    const isMobileModal = Boolean(onNavigate);
    return (
      <div className="flex h-full flex-col justify-between p-4 text-white">
        <div className="space-y-6">
          {/* Brand Header (pe-10 on mobile so Dialog close X sits cleanly in its own corner) */}
          <div
            className={cn(
              "flex items-center justify-between gap-2 border-b border-white/10 pb-4",
              isMobileModal && "pe-10"
            )}
          >
            <Link
              href={postsHref}
              onClick={onNavigate}
              className="inline-flex items-center gap-2.5 text-white focus-visible:outline-none"
            >
              <DoctorFplLogoMark tone="light" className="size-8 shrink-0" />
              <DoctorFplWordmark tone="light" size="sm" />
            </Link>
            {!isMobileModal ? (
              <span className="rounded-full border border-pitch/35 bg-pitch/15 px-2 py-0.5 text-micro font-extrabold text-pitch">
                {copy.brandBadge}
              </span>
            ) : null}
          </div>

          {/* Primary CTA: Write New Post */}
          <Link
            href={newPostHref}
            onClick={onNavigate}
            className={cn(
              "flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-extrabold transition-all",
              isNewPostActive
                ? "bg-pitch text-navy-deep shadow-sm"
                : "bg-pitch text-navy-deep hover:bg-pitch-hover active:scale-98"
            )}
          >
            <FilePlus2 aria-hidden="true" className="size-4.5" />
            <span>{copy.navNewPost}</span>
          </Link>

          {/* Content Sections */}
          <div className="space-y-1.5">
            <p className="px-2.5 text-micro font-extrabold text-white/50">
              {copy.sidebarSectionsLabel}
            </p>

            <Link
              href={postsHref}
              onClick={onNavigate}
              aria-current={isPostsActive ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                isPostsActive
                  ? "bg-white/14 text-pitch"
                  : "text-white/80 hover:bg-white/8 hover:text-white"
              )}
            >
              <Newspaper aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.navPosts}</span>
            </Link>

            <Link
              href={pressHref}
              onClick={onNavigate}
              aria-current={isPressActive ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                isPressActive
                  ? "bg-white/14 text-pitch"
                  : "text-white/80 hover:bg-white/8 hover:text-white"
              )}
            >
              <Mic aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.navPressSoon}</span>
            </Link>

            <Link
              href={lineupsHref}
              onClick={onNavigate}
              aria-current={isLineupsActive ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                isLineupsActive
                  ? "bg-white/14 text-pitch"
                  : "text-white/80 hover:bg-white/8 hover:text-white"
              )}
            >
              <Users aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.navLineupsSoon}</span>
            </Link>

            <Link
              href={plannerIntelHref}
              onClick={onNavigate}
              aria-current={isPlannerIntelActive ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                isPlannerIntelActive
                  ? "bg-white/14 text-pitch"
                  : "text-white/80 hover:bg-white/8 hover:text-white"
              )}
            >
              <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.navPlannerIntel}</span>
            </Link>

            <Link
              href={thumbnailsHref}
              onClick={onNavigate}
              aria-current={isThumbnailsActive ? "page" : undefined}
              className={cn(
                "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                isThumbnailsActive
                  ? "bg-white/14 text-pitch"
                  : "text-white/80 hover:bg-white/8 hover:text-white"
              )}
            >
              <Clapperboard aria-hidden="true" className="size-4 shrink-0" />
              <span>{copy.navThumbnails}</span>
            </Link>

            {isAdminRole ? (
              <Link
                href={exclusiveHref}
                onClick={onNavigate}
                aria-current={isExclusiveActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                  isExclusiveActive
                    ? "bg-white/14 text-pitch"
                    : "text-white/80 hover:bg-white/8 hover:text-white"
                )}
              >
                <Sparkles aria-hidden="true" className="size-4 shrink-0" />
                <span>{copy.navExclusiveTeams}</span>
              </Link>
            ) : null}

            {isAdminRole ? (
              <Link
                href={askMonitorHref}
                onClick={onNavigate}
                aria-current={isAskMonitorActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                  isAskMonitorActive
                    ? "bg-white/14 text-pitch"
                    : "text-white/80 hover:bg-white/8 hover:text-white"
                )}
              >
                <Bot aria-hidden="true" className="size-4 shrink-0" />
                <span>{copy.navAskMonitor}</span>
              </Link>
            ) : null}

            {upcomingSections.map((sec) => {
              const Icon = sec.icon;
              return (
                <div
                  key={sec.label}
                  className="flex h-10 items-center justify-between gap-2 rounded-xl px-3 text-sm font-semibold text-white/40"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    <span>{sec.label}</span>
                  </span>
                  <span className="rounded-md bg-white/8 px-1.5 py-0.5 text-micro font-bold text-white/55">
                    {copy.navSoonBadge}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Management Section */}
          {isAdminRole ? (
            <div className="space-y-1.5 border-t border-white/10 pt-4">
              <p className="px-2.5 text-micro font-extrabold text-white/50">
                {copy.sidebarSettingsLabel}
              </p>
              <Link
                href={homepageHref}
                onClick={onNavigate}
                aria-current={isHomepageActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                  isHomepageActive
                    ? "bg-white/14 text-pitch"
                    : "text-white/80 hover:bg-white/8 hover:text-white"
                )}
              >
                <LayoutDashboard aria-hidden="true" className="size-4 shrink-0" />
                <span>{copy.navHomepage}</span>
              </Link>
              <Link
                href={socialHref}
                onClick={onNavigate}
                aria-current={isSocialActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                  isSocialActive
                    ? "bg-white/14 text-pitch"
                    : "text-white/80 hover:bg-white/8 hover:text-white"
                )}
              >
                <Megaphone aria-hidden="true" className="size-4 shrink-0" />
                <span>{copy.navSocial}</span>
              </Link>
              <Link
                href={shareCardsHref}
                onClick={onNavigate}
                aria-current={isShareCardsActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                  isShareCardsActive
                    ? "bg-white/14 text-pitch"
                    : "text-white/80 hover:bg-white/8 hover:text-white"
                )}
              >
                <Link2 aria-hidden="true" className="size-4 shrink-0" />
                <span>{copy.navShareCards}</span>
              </Link>
              <Link
                href={staffHref}
                onClick={onNavigate}
                aria-current={isStaffActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-xl px-3 text-sm font-bold transition-colors",
                  isStaffActive
                    ? "bg-white/14 text-pitch"
                    : "text-white/80 hover:bg-white/8 hover:text-white"
                )}
              >
                <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                <span>{copy.navStaff}</span>
              </Link>
            </div>
          ) : null}
        </div>

        {/* Bottom Staff Card + Live Site Link */}
        <div className="space-y-2.5 border-t border-white/10 pt-4">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white/6 px-3 py-2">
            <span className="truncate text-xs font-bold text-white">
              {actor.name}
            </span>
            <span className="shrink-0 rounded-md bg-pitch/15 px-2 py-0.5 text-micro font-extrabold text-pitch">
              {actorRoleLabel}
            </span>
          </div>

          <Link
            href={liveSiteHref}
            onClick={onNavigate}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/6 text-xs font-extrabold text-white transition-colors hover:bg-white/12"
          >
            <span>{copy.viewLiveSite}</span>
            <ExternalLink aria-hidden="true" className="size-3.5 text-pitch" />
          </Link>
        </div>
      </div>
    );
  };

  return (
    <div dir="rtl" className="flex min-h-dvh flex-col bg-canvas lg:flex-row">
      {/* Desktop Right-Side Sidebar (`lg+`) */}
      <aside className="hidden w-[var(--admin-sidebar-w)] shrink-0 border-e border-white/10 bg-navy-deep lg:sticky lg:top-0 lg:block lg:h-dvh">
        {renderSidebarBody()}
      </aside>

      {/* Mobile Header Bar (`< lg`) */}
      <header className="bg-site-header sticky top-0 z-40 flex h-[var(--header-mobile-height)] items-center justify-between px-4 text-white lg:hidden">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label={copy.menuToggleAria}
            onClick={() => setMobileOpen(true)}
            className="inline-flex size-9 cursor-pointer items-center justify-center rounded-xl bg-white/10 text-white"
          >
            <Menu aria-hidden="true" className="size-5" />
          </button>
          <Link href={postsHref} className="inline-flex items-center gap-2">
            <DoctorFplLogoMark tone="light" className="size-7 shrink-0" />
            <span className="text-sm font-extrabold text-white">
              {copy.brandBadge}
            </span>
          </Link>
        </div>

        <Link
          href={newPostHref}
          className="inline-flex h-8.5 items-center gap-1.5 rounded-xl bg-pitch px-3 text-xs font-extrabold text-navy-deep"
        >
          <FilePlus2 aria-hidden="true" className="size-3.5" />
          <span>{copy.navNewPost}</span>
        </Link>
      </header>

      {/* Mobile Sidebar Dialog */}
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent
          dir="rtl"
          className="grid-cols-1 overflow-x-hidden border-white/10 bg-navy-deep p-0 text-white sm:max-w-xs"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{copy.brandBadge}</DialogTitle>
          </DialogHeader>
          {renderSidebarBody(() => setMobileOpen(false))}
        </DialogContent>
      </Dialog>

      {/* Main Studio Content Area */}
      <main className="min-w-0 flex-1 py-6 md:py-8">{children}</main>
    </div>
  );
}
