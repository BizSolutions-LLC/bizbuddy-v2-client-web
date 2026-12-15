# Changelog — v2.21.1

**BB-121:** the **Calendar cutoff page is released**. Each company can now choose List or Calendar in Configurations → Cutoff Page.

**Needs server v2.14.1, deployed first.** Until then the server always answers "list" and refuses "calendar" (400 `CUTOFF_CALENDAR_NOT_AVAILABLE`).

No schema, SQL or mobile change.

---

## BB-121 — Calendar cutoff page released

**Status:** Calendar page tested by Carlo on the local build with B&C, BizSolutions LLC and PadPro data (2026-12-15). The release switch itself hasn't been run or tested yet.

**Why:** the Calendar was limited to local development. Its testing is complete (Carlo, 2026-12-15).

### Server contract used
- `GET /api/company-settings`: `cutoffPageView` is the company's own choice, `"list"` by default.
- `PATCH /api/company-settings { "cutoffPageView": "calendar" }` is saved and logged in Settings History.

### Changes
- **`lib/cutoffCalendarPreview.js`:** `CALENDAR_PREVIEW_ONLY` is now `false`. The Calendar pages follow the company setting in production, their action buttons work, and the preview banners are gone. Setting it to `true` and redeploying puts every company back on List.
- **`CompanyConfigurations.jsx`:** "Coming soon" and "(dev only)" are removed. The option and the Quick Guide have new descriptions.
- **`lib/hooks/useCutoffPageView.js`:** comments only.

### Not changed
- List stays the default, and the List pages are untouched.
- `?view=list` still opens the List for one browser tab.

### Rollout
- The choice applies to the whole company. Start with BizSolutions LLC, then PadPro and B&C.
- A company that already saved "calendar" switches as soon as both releases are live.
- To go back, pick List. Approvals stay as they are.

### To test (BizSolutions LLC, an open cutoff)
Actions change real payroll data. Reset anything approved only as a test.
1. Pick Calendar in Configurations and reload: it stays.
2. The cutoff list and review open as Calendar with no preview banner, and the buttons work.
3. Approve a day and compare its hours with the List (`?view=list`). They must match. Then Reset it.
4. A day over 8h: Approve OT, then Reset OT.
5. Edit needs a reason. A day with two shifts asks which shift.
6. A locked or processed cutoff is read only.
7. A supervisor sees only the people they're allowed to see.
8. Pick List again: the old pages return.

## Open items

- **Server, pay (to confirm):** on DayCare-type companies, approving several regular punches on the same shift as Scheduled looks like it pays the full shift for each punch. Found by reading the code, not reproduced. It should affect List and Calendar alike. Until it's settled, use Actual or Edit on those days.
- **OT pre-approval (BB-161):** the Calendar's hours shown before approval don't appear to apply the cap. The saved hours are the ones that count.
- The open items in `docs/changelog-v2.21.0.md` still apply.
