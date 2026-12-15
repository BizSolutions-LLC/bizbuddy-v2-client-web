# Changelog — v2.21.0

A wide release: leave and cutoff review follow the server's new rules, and two pages are largely new.

- **BB-112:** Send Feedback reports can now be read in **System Admin → Feedback**, with optional screenshots.
- **BB-121:** cutoff review follow-ups on the List page (Reset OT, best-match shift, quicker refresh). The Calendar stays **local development only**.
- **BB-162 (follow-up):** Driver/Aide wording is hidden when the company's switch is off.
- **BB-168:** leave covers only the **unworked part of a shift**.
- **BB-169:** **Holidays** and **Holiday Leave** in Configurations.
- **BB-170:** fixed-hours employees: **absent days come off** the fixed hours.
- **BB-172:** **Employees** page redo. Delete is now **Deactivate**.
- **BB-173:** **edit the Patient Roster** by drag and drop.

**Needs server v2.14.0** (PR #148, merged 2026-12-15), deployed first. Its changelog lists the SQL scripts as already run.

**New dependency:** `@dnd-kit/core` (BB-173). Run `npm install` after pulling.

**Mobile:** BB-168 has its own mobile hand-off on the server. Nothing else here needs a mobile change.

**Testing:** nothing in this release was built, linted or run by Claude. Each ticket's status says what Carlo has confirmed.

---

## BB-112 — Feedback in System Admin

**Status:** Built 2026-12-14. Not confirmed as tested.

**Why:** reports sent from Send Feedback were saved, but nobody could see them.

### Server contract used
- `GET /api/system-admin/feedback`, `GET` / `PATCH /api/system-admin/feedback/:id`.
- `GET` / `PUT /api/system-admin/feedback/recipients`.
- `POST /api/feedback` with an optional screenshot.

### Changes
- **System Admin → More → Feedback** (new): report list and a detail page with status, screenshot and the page details.
- **"Email new reports to"** card on the list: who gets the team email (up to 20).
- **Send Feedback panel** (`FeedbackWidget.jsx`): attach a screenshot of the page, upload or paste one. A small reminder bubble shows at most once a day and can be dismissed.
- **Report a problem** on cutoff review rows: opens the panel pre-filled. It attaches a screenshot that the person sees and can remove.

### To test
- Send a report with and without a screenshot, then open it in System Admin and change its status.
- Change the recipients and check who gets the email.

---

## BB-121 — Cutoff review follow-ups

**Status:** Built 2026-12-11 to 2026-12-15. Not confirmed as tested.

### Changes
- **Calendar is never available in production.** Production builds always use List, and Configurations shows Calendar as "Coming soon".
- **Reset OT** on open OT rows.
- **Best match:** on days with several shifts, the shift the server suggests is tagged.
- **Edit** shows errors inside the dialog and a preview of the hours it will pay.
- **Auto clock-out** never reads as "left early".
- **Sync button** shows "Syncing 1/3", and its step circles no longer get squashed by long names.
- **Leave Requests** now loads every leave, not only the newest 50. This also fixes the "Open leave request" link.
- **Grace settings** help text: 0 means off.
- **Calendar (development only):** one-row header, one-click day panel, per-row saving.

### To test
- List review: Reset OT, Edit with a missing reason, and a day with several shifts.
- Leave Requests in a company with more than 50 leaves.
- In production: Calendar can't be picked, and a company that had it saved gets List.

---

## BB-162 (follow-up) — Driver/Aide hidden when switched off

**Status:** Built 2026-12-15. Not confirmed as tested. Client-only.

- Both Punch Logs pages hide the "Driver/Aide: 1.25 AM + …" note when the switch is off.
- The Punch Type filter lists Driver/Aide types only when an old Driver/Aide punch is in the loaded list.
- Old punches keep their badges and hours.

---

## BB-168 — Leave covers the unworked part of a shift

**Status:** Built 2026-12-15. The client part isn't confirmed as tested.

**Why:** an employee who worked part of the day was charged leave for the whole shift.

### Server contract used
- `GET /api/leaves/affected-schedules`: `days`, `totalHours`, `refusedDays`, `excludedShiftIds`.
- Submit errors `LEAVE_DAY_WORKED`, `LEAVE_DAY_CLOCKED_IN`, `LEAVE_NO_HOURS`. Cutoff approve error `SHIFT_ON_LEAVE`.

### Changes
- **Leave form:** shows what the leave covers per day and the total against the balance. Submit is blocked on days that can't be requested, with the reason.
- **Pending requests:** "What this leave covers" on both leave pages.
- **Shortened days:** "Shortened from Xh" on both day lists.
- **Cutoff review:** part-of-day leave shows on the leave and punch rows. Shifts fully on leave are greyed out in the shift picker, and the hour previews count only the worked part.

### To test
- Request leave on a day already partly worked, on a day fully worked, and while clocked in.
- Approve a punch on a shift that is partly on leave.

---

## BB-169 — Holidays and Holiday Leave

**Status:** Built 2026-12-15. Not confirmed as tested.

### Server contract used
- `/api/holidays`: list, create, edit, delete, compute and apply.

### Changes
- **Configurations → Leave → Holidays** (new): company holidays, and Holiday Leave for the people picked, with a preview before applying. Supervisors can view only.
- **Cutoff review:** Holiday Leave has its own row.
- **Payroll → Employee Sheet:** an **HL** column, included in Total Punch Hours.
- **Overview:** the absence hints now say only Holiday Leave excuses an absence. Other holidays are normal days.
- The setup guide's Holidays step opens the new page.

### Not changed
- **Gross pay doesn't include HL yet.** See Open items.

### To test
- Add a holiday, pick people, preview, apply, then check cutoff review and the Employee Sheet.

---

## BB-170 — Fixed-hours employees: absences deducted

**Status:** Built 2026-12-15. Not confirmed as tested.

### Changes
- **Cutoff review:** a summary for fixed-hours employees shows the fixed hours, the absent days and the result.
- **Use calculated hours** goes back to the server's figure after a manual edit.
- Absent days are marked.

**Live effect (server):** open cutoffs of fixed-hours employees recalculate the next time the cutoff page is opened.

### To test
- An employee with an absent day: check the deduction, edit the hours, then use the calculated hours again.

---

## BB-172 — Employees page redo

**Status:** Built 2026-12-15. Not confirmed as tested. Client-only.

**Why:** the page was hard to search, and Delete promised that time logs were kept when the server deletes them too.

### Server contract used
- The existing `GET` / `POST` / `PUT /api/employee` and bulk import. The page no longer calls `DELETE`.

### Changes
- **Deactivate / Reactivate** replaces Delete. It signs the person out and stops them using BizBuddy. Nothing is deleted.
- **Cards that filter:** All, Active, Inactive, Supervisors & admins, Needs setup.
- **Finding people:** search with highlights, role and department filters, A–Z row, sorting.
- **Details drawer** with profile completeness and what's missing.
- **One form for Add and Edit**, with errors next to each field. Phone can now be edited.
- **Supervisors** see the page as view only. Nobody can edit or deactivate their own account here.
- **Fixed:** department, job title and hire date can be cleared, and hire dates no longer show a day early in US time zones.
- `Employees.jsx` is split into `employees/`. The in-app guide is updated.

### Not changed
- CSV import, the Excel and PDF exports, and applying department schedules.
- The separate Employee Account Deletion page.

### To test
- Deactivate someone, try signing in as them, then reactivate them.
- Edit: clear the department, job title and hire date, save, and reopen.
- Add an employee to a department that has schedules.
- The page as a supervisor, in dark mode and on a phone.

---

## BB-173 — Edit the Patient Roster

**Status:** Built 2026-12-15. Not confirmed as tested.

### Server contract used
- `GET /api/usershifts/patient-roster` (`lockedDates`, `editable`, `lockedReason`), `…/available` and the save-changes endpoint.

### Changes
- **Edit roster** (Schedules → Roster → Patients): drag an employee onto a cell, drag a name to move it, or click to add. × removes.
- Nothing saves until **Save changes**, and it saves all or nothing. Refused changes are marked with the reason.
- Past days, punched shifts and people on leave are locked.
- **Expand** opens the roster over the whole window, and **Fit** fits the days to the width.

### Not changed
- The Employees view of the roster stays view only.

### To test
- Add, move and remove people, discard, and save.
- A save with one refused change.
- Leaving the page or changing week with unsaved changes.

---

## Cleanup

- Removed six finished server requests: BB-098, BB-108, BB-124, BB-128 routes pins, BB-145 and payslip remark.
- Removed two unused files: `DeleteEmployeeModal.jsx` and `Overview/Commons.jsx`.
- Updated code comments that pointed to removed documents.

## Open items

- **BB-169:**
  - Decide whether Holiday Leave is paid in gross pay. Today it's only in the hours.
  - Someone with Holiday Leave but no punch or leave in the cutoff gets no card in cutoff review.
- **BB-172 (server):**
  - Deleting a user also deletes their time logs.
  - Clearing an Employee ID is refused when anyone else in the company has none.
- **BB-173 (server):** a time row with nobody left disappears after saving. The page warns first.
- **BB-121 (server):** `/approvals` doesn't send the employee ID, so the Calendar search can't match it (`docs/server-request-BB-121-employee-id.md`, not in git).
- Carried over from v2.20.0: the BB-166 legal review and "Last updated" date, the BB-131 server endpoints to restrict, and BB-164 on hold.
