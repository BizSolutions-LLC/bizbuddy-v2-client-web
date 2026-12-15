// lib/cutoffCalendarPreview.js
// BB-121: the Calendar cutoff pages are released (Carlo, 2026-12-15). Each company picks List or
// Calendar in Configurations → Cutoff Page; needs server v2.14.1.
// Emergency switch: set to true to force every company back to List.
export const CALENDAR_PREVIEW_ONLY = false;

export const PREVIEW_TIP = "Preview — use the List view to make changes";

/** Same page, List view, for this visit only (the List/Calendar switches honour ?view=list). */
export const listViewHref = () => {
  if (typeof window === "undefined") return "?view=list";
  const url = new URL(window.location.href);
  url.searchParams.set("view", "list");
  return `${url.pathname}${url.search}`;
};
