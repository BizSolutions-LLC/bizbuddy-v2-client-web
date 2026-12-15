// lib/settingsCatalog.js
//
// BB-131: one list of every company settings section (Configurations, GitHub-style left menu)
// and of the settings that are new. The menu, the section headers, the search and the
// "New" tags all read from here.
//
// Adding a section: add it to SECTIONS (and a case in SettingsSectionPage.jsx).
// Adding a new setting: add a line to NEW_SETTINGS with the day it shipped, then put
// <NewBadge id="…" /> next to its label. It shows "New" for NEW_FOR_DAYS days; the
// section's menu dot clears once the admin opens that section (remembered per browser user).

export const SETTINGS_BASE = "/dashboard/company/configurations";

export const GROUPS = [
  { id: "time-pay", label: "Time & pay" },
  { id: "leave", label: "Leave" },
  { id: "features", label: "Features" },
  { id: "account", label: "Account" },
  { id: "danger", label: "Danger zone" },
];

// free: open on the Free plan (the rest need Basic, like the old sidebar lock).
// requires: a company feature that must be on (taskReport = clock-out documentation).
// daycareOnly: DayCare companies only. adminOnly: admins and superadmins only.
// tab: the CompanyConfigurations tab this section shows (sections without it have their own page).
export const SECTIONS = [
  {
    id: "time", group: "time-pay", label: "Time & attendance", tab: "time-settings",
    description: "Company time zone, clock-in and clock-out rules, and auto clock-out.",
    keywords: ["timezone", "time zone", "grace", "clock in", "clock out", "auto clock-out", "snap", "early", "late"],
  },
  {
    id: "overtime", group: "time-pay", label: "Overtime", tab: "ot-config",
    description: "How overtime is measured, the cutoff period, and the OT pre-approval rule.",
    keywords: ["ot", "overtime", "threshold", "daily", "weekly", "cutoff", "pre-approval", "request ahead"],
  },
  {
    id: "breaks", group: "time-pay", label: "Breaks", tab: "break-policy",
    description: "Lunch and coffee breaks: automatic breaks and each department's paid or unpaid setting.",
    keywords: ["lunch", "coffee", "break", "auto lunch", "paid", "unpaid", "department"],
  },
  {
    id: "fixed-hours", group: "time-pay", label: "Fixed hours", tab: "fixed-hours",
    description: "Departments paid a fixed number of hours instead of punched time.",
    keywords: ["fixed", "salaried", "department hours"],
  },
  {
    id: "daycare", group: "time-pay", label: "DayCare", tab: "daycare", daycareOnly: true,
    description: "Settings used only by DayCare companies.",
    keywords: ["daycare", "driver", "aide"],
  },
  {
    id: "leave", group: "leave", label: "Leave",
    description: "Leave types, leave credits, approval routing, punch-vs-leave conflicts and the leave notice rule.",
    keywords: ["leave", "vacation", "sick", "credits", "balance", "approval", "conflict", "notice", "pto"],
  },
  {
    id: "holidays", group: "leave", label: "Holidays",
    description: "Company holidays, and Holiday Leave: paid rostered hours for the people you pick.",
    keywords: ["holiday", "holidays", "holiday leave", "hl", "christmas", "regular", "special", "double", "public holiday"],
  },
  {
    id: "features", group: "features", label: "Features", tab: "trial-features",
    description: "Optional features you can turn on: clock-out documentation, punch device proof, patient billing, Driver/Aide punch types, GPS routes and the cutoff page view.",
    keywords: ["trial", "clock-out documentation", "task report", "face capture", "device proof", "patient billing", "driver", "aide", "gps", "breadcrumbs", "routes", "cutoff page", "calendar"],
  },
  {
    id: "clock-out-forms", group: "features", label: "Clock-out forms", requires: "taskReport", free: true,
    description: "Questionnaires employees answer at clock-out, and who gets which form.",
    keywords: ["forms", "questionnaire", "questions", "signature", "assign"],
  },
  {
    id: "notifications", group: "account", label: "Notifications",
    description: "Missed clock-in and clock-out alerts and the daily report times.",
    keywords: ["email", "alerts", "missed", "report", "notify"],
  },
  {
    id: "history", group: "account", label: "History", adminOnly: true,
    description: "Every saved change to company settings: who made it, when, and the values before and after.",
    keywords: ["audit", "log", "changes", "who changed"],
  },
  {
    id: "subscription", group: "account", label: "Subscription", free: true,
    description: "Your plan, billing and renewal.",
    keywords: ["plan", "billing", "upgrade", "payment", "renew"],
  },
  {
    id: "deletion", group: "danger", label: "Delete company", free: true, hideForSystemAgent: true,
    description: "Ask the BizBuddy team to delete the company and all its data. We confirm with you by email first.",
    keywords: ["delete", "remove", "close account", "cancel"],
  },
];

// Old ?tab= values on /configurations (setup guide, saved links) → section id
export const TAB_TO_SECTION = {
  "time-settings": "time",
  "ot-config": "overtime",
  daycare: "daycare",
  "break-policy": "breaks",
  "fixed-hours": "fixed-hours",
  "trial-features": "features",
  "cutoff-page": "features",
};

export const sectionById = (id) => SECTIONS.find((s) => s.id === id) || null;
export const sectionByTab = (tab) => SECTIONS.find((s) => s.tab === tab) || null;
export const sectionHref = (id) => `${SETTINGS_BASE}/${id}`;

// ── New settings ─────────────────────────────────────────────────────────────
export const NEW_FOR_DAYS = 45;

export const NEW_SETTINGS = [
  { id: "holidays", section: "holidays", label: "Holidays and Holiday Leave", addedOn: "2026-12-15" },
  { id: "otPreApproval", section: "overtime", label: "OT approval: pre or post", addedOn: "2026-12-04" },
  { id: "leaveNotice", section: "leave", label: "Leave notice rule", addedOn: "2026-12-04" },
  { id: "driverAide", section: "features", label: "Driver/Aide punch types", addedOn: "2026-12-04" },
  { id: "patientBilling", section: "features", label: "Patient billing", addedOn: "2026-12-01" },
];

const dayMs = 86400000;
const ymdToMs = (ymd) => Date.parse(`${ymd}T00:00:00`);

export const isNewSetting = (item, now = Date.now()) =>
  Boolean(item) && now - ymdToMs(item.addedOn) < NEW_FOR_DAYS * dayMs;

export const newSettingById = (id) => NEW_SETTINGS.find((n) => n.id === id) || null;

export const newSettingsIn = (sectionId, now = Date.now()) =>
  NEW_SETTINGS.filter((n) => n.section === sectionId && isNewSetting(n, now));

// ── "Seen" per section (menu dot), kept in this browser per user ─────────────
const seenKey = (userKey) => `bb.settings.seen.${userKey || "me"}`;

export function readSeen(userKey) {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(seenKey(userKey)) || "{}") || {};
  } catch {
    return {};
  }
}

export function markSeen(userKey, sectionId) {
  if (typeof window === "undefined") return {};
  const seen = readSeen(userKey);
  seen[sectionId] = new Date().toISOString().slice(0, 10);
  try { window.localStorage.setItem(seenKey(userKey), JSON.stringify(seen)); } catch { /* storage full or blocked */ }
  return seen;
}

// A section shows the dot while it has a new setting added after the admin last opened it
export const sectionHasUnseen = (sectionId, seen, now = Date.now()) =>
  newSettingsIn(sectionId, now).some((n) => !seen?.[sectionId] || seen[sectionId] < n.addedOn);

// Search: label, description, keywords and new settings' names
export function matchesSection(section, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    section.label, section.description, ...(section.keywords || []),
    ...NEW_SETTINGS.filter((n) => n.section === section.id).map((n) => n.label),
  ].join(" ").toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}
