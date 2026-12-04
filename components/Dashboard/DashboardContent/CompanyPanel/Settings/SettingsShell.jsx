"use client";
// components/Dashboard/DashboardContent/CompanyPanel/Settings/SettingsShell.jsx
//
// BB-131: Configurations as one settings area, GitHub-style: a left menu grouped by topic
// (Time & pay, Leave, Features, Account, Danger zone) and one page per section at
// /dashboard/company/configurations/<section>. On small screens the menu is a picker.
// The menu reads lib/settingsCatalog.js: plan lock (Free: only Clock-out forms, Subscription
// and Delete company), features that must be on, DayCare-only and admin-only sections,
// a "Find a setting" search, and an orange dot on sections with new settings not opened yet.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Lock, Search, Settings, X } from "lucide-react";
import useAuthStore from "@/store/useAuthStore";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  GROUPS, SECTIONS, SETTINGS_BASE, matchesSection, markSeen, readSeen, sectionById, sectionHasUnseen, sectionHref,
} from "@/lib/settingsCatalog";

const API = process.env.NEXT_PUBLIC_API_URL;
const PAID_PLANS = new Set(["basic", "pro"]);

export default function SettingsShell({ children }) {
  const { token, user } = useAuthStore();
  const plan = useAuthStore((s) => s.plan); // set by the sidebar once the subscription loads
  const pathname = usePathname();
  const router = useRouter();

  const [ctx, setCtx] = useState({ loaded: false, role: null, isSystemAgent: false, taskReport: false, isDayCare: false });
  const [query, setQuery] = useState("");
  const userKey = user?.id || user?.userId || user?.sub || "me";
  const [seen, setSeen] = useState({});

  // Who is looking and what the company has turned on (decides which sections show)
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const h = { headers: { Authorization: `Bearer ${token}` } };
    Promise.all([
      fetch(`${API}/api/account/profile`, h).then((r) => r.json()).catch(() => ({})),
      fetch(`${API}/api/company-settings`, h).then((r) => r.json()).catch(() => ({})),
      fetch(`${API}/api/company/me`, h).then((r) => r.json()).catch(() => ({})),
    ]).then(([profile, settings, company]) => {
      if (cancelled) return;
      const daycareIds = (process.env.NEXT_PUBLIC_DAYCARE_COMPANY_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
      setCtx({
        loaded: true,
        role: String(profile?.data?.user?.role || "").toLowerCase(),
        isSystemAgent: Boolean(profile?.data?.user?.isSystemAgent),
        taskReport: Boolean(settings?.data?.taskReportEnabled),
        isDayCare: Boolean(company?.data?.id && daycareIds.includes(company.data.id)),
      });
    });
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => { setSeen(readSeen(userKey)); }, [userKey]);

  const activeId = useMemo(() => {
    const rest = pathname?.startsWith(SETTINGS_BASE) ? pathname.slice(SETTINGS_BASE.length).split("/")[1] : null;
    return rest || null;
  }, [pathname]);

  // Opening a section clears its "new" dot
  useEffect(() => {
    if (activeId && sectionById(activeId)) setSeen(markSeen(userKey, activeId));
  }, [activeId, userKey]);

  const isAdmin = ["admin", "superadmin"].includes(ctx.role || "");
  const planKnown = Boolean(plan);
  const isLocked = (s) => planKnown && !PAID_PLANS.has(String(plan).toLowerCase()) && !s.free;

  // Sections this user and company get (while loading, show the usual ones so the menu doesn't jump)
  const visible = useMemo(() => SECTIONS.filter((s) => {
    if (s.daycareOnly && !ctx.isDayCare) return false;
    if (s.requires === "taskReport" && ctx.loaded && !ctx.taskReport) return false;
    if (s.adminOnly && ctx.loaded && !isAdmin) return false;
    if (s.hideForSystemAgent && ctx.isSystemAgent) return false;
    return true;
  }), [ctx, isAdmin]);

  const shown = useMemo(() => visible.filter((s) => matchesSection(s, query)), [visible, query]);
  const active = sectionById(activeId);
  const activeLocked = active && isLocked(active);

  const go = (id) => router.push(sectionHref(id));

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      {/* Page title */}
      <div className="flex items-center gap-3 pb-4 mb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div className="w-9 h-9 rounded-full bg-orange-100 dark:bg-orange-950/40 flex items-center justify-center shrink-0">
          <Settings className="w-5 h-5 text-orange-600" />
        </div>
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight leading-tight">Configurations</h1>
          <p className="text-sm text-muted-foreground">Every company setting in one place.</p>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Small screens: a picker instead of the menu */}
        <div className="lg:hidden">
          <Select value={active ? activeId : undefined} onValueChange={go}>
            <SelectTrigger><SelectValue placeholder="Choose a section" /></SelectTrigger>
            <SelectContent>
              {GROUPS.map((g) => {
                const items = visible.filter((s) => s.group === g.id);
                if (!items.length) return null;
                return (
                  <SelectGroup key={g.id}>
                    <SelectLabel>{g.label}</SelectLabel>
                    {items.map((s) => (
                      <SelectItem key={s.id} value={s.id} disabled={isLocked(s)}>
                        {s.label}{isLocked(s) ? " (Basic plan)" : ""}{sectionHasUnseen(s.id, seen) ? " · New" : ""}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        {/* Left menu */}
        <nav className="hidden lg:block w-60 shrink-0" aria-label="Settings sections">
          <div className="sticky top-4 space-y-4">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a setting"
                className="h-8 pl-8 pr-7 text-sm"
                aria-label="Find a setting"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {shown.length === 0 && <p className="px-2 text-xs text-muted-foreground">No setting matches &ldquo;{query}&rdquo;.</p>}

            {GROUPS.map((g) => {
              const items = shown.filter((s) => s.group === g.id);
              if (!items.length) return null;
              return (
                <div key={g.id}>
                  <p className={cn("px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide",
                    g.id === "danger" ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                    {g.label}
                  </p>
                  <ul className="space-y-0.5">
                    {items.map((s) => {
                      const on = s.id === activeId;
                      const locked = isLocked(s);
                      const dot = sectionHasUnseen(s.id, seen);
                      return (
                        <li key={s.id}>
                          <Link
                            href={locked ? "#" : sectionHref(s.id)}
                            prefetch={false}
                            aria-current={on ? "page" : undefined}
                            aria-disabled={locked || undefined}
                            onClick={(e) => { if (locked) e.preventDefault(); }}
                            className={cn(
                              "relative flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
                              on
                                ? "bg-muted font-semibold text-foreground before:absolute before:left-[-6px] before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-orange-500"
                                : "text-neutral-600 dark:text-neutral-300 hover:bg-muted/60 hover:text-foreground",
                              locked && "cursor-not-allowed opacity-60 hover:bg-transparent",
                              g.id === "danger" && !on && "text-red-600 dark:text-red-400"
                            )}
                          >
                            <span className="truncate">{s.label}</span>
                            <span className="ml-auto flex items-center gap-1.5">
                              {dot && !locked && <span className="h-2 w-2 rounded-full bg-orange-500" title="New settings" />}
                              {locked && <Lock className="h-3 w-3" aria-label="Needs the Basic plan" />}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </nav>

        {/* Section page */}
        <main className="flex-1 min-w-0">
          {activeLocked ? (
            <div className="rounded-md border p-6 space-y-2">
              <h2 className="text-lg font-semibold flex items-center gap-2"><Lock className="h-4 w-4" /> {active.label}</h2>
              <p className="text-sm text-muted-foreground">This section is part of the Basic plan and up.</p>
              <Button asChild size="sm" className="bg-orange-500 hover:bg-orange-600 text-white">
                <Link href={sectionHref("subscription")}>See plans</Link>
              </Button>
            </div>
          ) : children}
        </main>
      </div>
    </div>
  );
}
