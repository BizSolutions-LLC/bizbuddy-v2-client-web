# Changelog — v2.21.2

**BB-174:** Generate Report on the company Punch Logs page now has a **Columns** picker for Excel — Detail and PDF. It chooses which columns the Punches table includes, and the choice is remembered in the browser per company and format.

**Needs the server BB-174 release, deployed first** (server version to confirm). Until then, opening the Columns section shows a load error and the report still builds with every column, as it does today.

No schema, SQL or mobile change.

---

## BB-174 — Punch Logs report: choose the columns

**Status:** built 2026-12-18. Not run or tested yet.

**Why:** admins want to leave out Punches-table columns they don't use. The server also now decides when D/A and Punch type columns apply (Part 1, server only).

### Server contract used
- `GET /api/reports/punch-logs/columns?format=xlsx|pdf&scope=team` returns `{ columns: [{ key, label, group, groupLabel, locked, default, auto? }] }`, in file order. It already leaves out the D/A columns when Driver/Aide is off, and the per-row OT columns when overtime is counted per cutoff.
- `GET /api/reports/punch-logs?…&columns=a,b,c` is sent for `xlsx` and `pdf` only. An unknown key returns 400 `{ message }`.

### Changes
- **`EmployeesPunchLogs.jsx`, `GenerateReportModal`:**
  - A new collapsible "Columns · X of Y" section, shown only for Excel — Detail and PDF.
  - The list loads when the dialog opens or the type switches between the two.
  - Checkboxes are grouped by `groupLabel`, in the order the server sends them. Locked columns are ticked and disabled.
  - Punch type carries the hint "Shown when the report has Training or Driver/Aide punches".
  - It has Select all and Reset to default buttons.
  - If the list fails to load, the section shows the server's message and the report builds with every column.
- **Remembered choice:** localStorage `bb.punchLogReport.columns.<companyId>.<format>` holds the unticked keys, so columns added later start ticked. Keys the server no longer lists are dropped on load.
- **`handleGenerateReport`:** sends `columns=` only when some columns are unticked (Excel Detail and PDF only). It is never sent for Payroll Grid or Patient Hours. Server errors show in the existing error toast.

### Not changed
- Summary, By employee and the cutoff tables. The picker changes only the Punches sheet or section.
- Column order: always the standard order. There is no reordering (decision).
- The Punch Type filter on the page stays as it is, so Training can still be filtered (Carlo's decision; the server note suggested hiding it when Driver/Aide is off).
- The employee Punch Logs page (`scope=mine`): no picker.

### To test
1. Excel — Detail and PDF show the Columns section. Payroll Grid and Patient Hours don't.
2. Untick a few columns and generate. The Punches sheet or section leaves them out, and Summary and By employee are unchanged.
3. Close and reopen the dialog. The choice is kept for that format and company, and Reset to default ticks everything.
4. With everything ticked, the request has no `columns` parameter (DevTools → Network).
5. With Driver/Aide off, no D/A columns are listed.

## Open items

- Server version for BB-174 still to confirm and add above.
- The open items in `docs/changelog-v2.21.1.md` still apply.
