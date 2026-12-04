# Changelog — v2.20.0

A wide release. The settings pages are now one place, and several company rules are new.

**BB-131 (Configurations redo):**
- **Sidebar:** Settings is now only **Profile** and **Configurations**.
- **Configurations:** a GitHub-style left menu holds every setting, including Leave settings, Clock-out forms, Notifications, History, Subscription and Delete company.
- **New badges:** recent settings carry a **New** badge.
- **Subscription:** plan changes are now **requests** to the BizBuddy team, with no card payment in the app.
- **Delete company:** it **sends a request** and no longer deletes.

**Other tickets:**
- **BB-158:** a **Signature** question for forms.
- **BB-159:** a **Patients** view in the Roster.
- **BB-160:** a **leave notice rule**.
- **BB-161:** an **OT approval mode**, post or pre. In pre-approval, OT is requested during today's shift.
- **BB-162:** a **Driver/Aide punch types** switch.
- **BB-163:** GPS **every minute**, with Routes gaps explained and a **Mileage report**.
- **BB-121:** the cutoff Calendar work ships too. It's still **preview-only in production**, because it shares files with BB-161.
- **BB-164:** a **Sandata EVV questionnaire** download in System Admin.
- **BB-166:** a public **Biometric Data Policy** page.

**Server releases needed.** Their version numbers are set at the server push.
- **BB-158** (no schema change). The signature S3 bucket is already set up.
- **BB-159** (no schema change).
- **BB-160** + `scripts/add-leave-notice-rule-bb160.sql`.
- **BB-161 (reworked 2026-12-04)** + `scripts/add-ot-pre-approval-bb161.sql`.
- **BB-162**. Its SQL was already run.
- **BB-163**, including part 2 (`GET /api/reports/mileage`).
- **BB-164**: `GET /api/system-admin/evv-workbook`.
- **BB-121**: the server's `/api/timelogs` shift needs `timeZone`/`crossesMidnight` for the Calendar's shift-zone display. That's preview-only, so it doesn't block this release.
- BB-131 and BB-166 are client-only.

Run the BB-160 and BB-161 SQL scripts, then `npx prisma generate`, before deploying the server. Until each server part is deployed, its new setting can't save or its new list stays hidden. The rest of the app works as before.

**Mobile:** separate updates. They cover BB-158, BB-160 and BB-161 (hand-over items 6b and 6c), BB-162 and BB-163.

**BB-166 needs legal review before it's relied on.** The page goes live with this deploy, so set the "Last updated" date to the publish date (`components/Home/BiometricPolicy.jsx`).

---

## BB-131 — Configurations redo (GitHub-style settings), Subscription and Delete company

**Status:** Confirmed complete by Carlo on 2026-12-04. Client-only.

**Why:** settings were spread across 8 sidebar items with mixed styles. Carlo also wants to move away from in-app card payments and real deletes.

### Server contract used
- No new endpoints.
- Configurations uses the existing `GET/PATCH /api/company-settings`, `/api/account/profile` and `/api/company/me`.
- Subscription uses `GET /api/subscription-plans` and `GET /api/account/profile`.
- Plan-change and deletion requests go through the website's `POST /api/public/contact` (BB-145). If that fails, a pre-filled email to info@bizsolutions.us is offered.

### Changes
- **Sidebar:**
  - The Settings group is only Profile and Configurations.
  - The subscription dot moved to Configurations.
  - Free plans can still open Configurations. Paid-only sections show a "See plans" panel.
- **`lib/settingsCatalog.js`** (new):
  - The groups and sections, with plan, role, DayCare and B. Buddy rules and search keywords.
  - Old `?tab=` names mapped to sections.
  - **New** badges, which show for 45 days and are marked seen per user.
- **Routes:**
  - `configurations/layout.jsx` is the shell.
  - `configurations/[section]` holds the sections. `configurations/clock-out-forms` (and `[id]`) moved there.
  - `configurations?tab=…` redirects to the matching section.
  - The old pages redirect with their query kept (`lib/settingsRedirect.js`): leave-settings, settings-history, subscription, deletion, clock-out-forms, `/company/notifications`.
- **`SettingsShell.jsx`, `SettingsSectionPage.jsx`, `settingsUi.jsx`** (new): the left menu with search, a picker on mobile, the plan lock, New dots, and section headers.
- **Embedded pages:** Leave settings, Notifications (moved to `Settings/NotificationSettings.jsx`), Clock-out forms, History, Subscription and Delete company now open inside the shell.
- **Cards:**
  - Flat, with no coloured stripes.
  - The Driver/Aide switch moved to **Features**, and "Trial Features" is now "Features".
  - Links in the Setup guide, docs and system-agent texts are updated.
- **Subscription** (`CompanySubscription.jsx`, `Pricing.jsx`, new `PlanRequest.jsx`, `lib/contactRequest.js`):
  - One "Current plan" box: plan, users, price, start date, "Renews or ends" with days left (amber at 30 days or fewer, red once expired), and the company with a copyable ID.
  - **Change plan** opens flat plan columns with a user-range stepper. **Request …** then sends "Plan change request: <company> → <plan> (<range> users)", with the current and requested plan and an optional note.
  - The current plan doesn't change until the team confirms.
  - Removed: the Benefits card (its claims weren't backed by anything), the scroll-to-top button and the animations. Non-owners see a plain "Only the company owner…" line.
- **Delete company** (`Company&AccsDeletion.jsx`):
  - A Danger zone box with **Request deletion** under the text.
  - The dialog has a Reply-to email, a reason, and a "delete my company" confirmation. It sends "Company deletion request: <company>".
  - The `DELETE /api/account/delete` call was **removed** from the client.

### Not changed
- The inside of each settings card keeps its existing layout.
- `UpgradeSubscription/Payment.jsx` (Stripe) is no longer used but is still on disk.
- The sign-up payment page still uses Stripe.

### To test
- **Sidebar:** shows Profile and Configurations only.
- **Configurations sections:** open each one, try search, and try the mobile picker.
- **Old links:** `/company/leave-settings`, `/company/subscription?…`, `?tab=overtime` and `/company/notifications` redirect.
- **Free plan:** sees the lock panel on paid sections but can reach Subscription and Delete company.
- **Plan change request:** reaches the contact inbox with the right subject.
- **Deletion request:** reaches the inbox, and nothing is deleted.

---

## BB-158 — Signature question in forms

**Status:** Confirmed working by Carlo on 2026-12-04. **Needs server BB-158.**

**Why:** patient billing (BB-154) needs a patient's or representative's signature on the visit questionnaire.

### Changes
- **`lib/taskReportFormsApi.js`:**
  - New `signature` question type.
  - The value is the signer type, name, relationship and image (or the stored `signatureId`).
  - Checks: name, relationship, "Please sign in the box" and 200 KB.
- **`TaskReportForms/SignatureField.jsx`** (new):
  - A Patient | Representative toggle, the printed name and the relationship.
  - A canvas pad, with no library, that saves a PNG only.
  - Stored signatures load through 5-minute links, refreshed when they expire.
- **Wired into:** the form builder, the answer dialog, the clock-out form dialog (with the patient from `/me/open`), and the Employee Report details.

### To test
- **Add a Signature question:** answer it at clock-out and after.
- **Stored signatures:** they display in Employee Report, and the link refreshes after 5 minutes.

---

## BB-159 — Patient roster

**Status:** Confirmed working by Carlo on 2026-12-04. **Needs server BB-159** (`GET /api/usershifts/patient-roster` and `/export`).

### Changes
- **`Schedules.jsx`:**
  - The Roster card has an **Employees | Patients** switch, shown only while patient billing is on.
  - The range, weeks, density and department are shared, so switching keeps your place.
- **`SchedulesPatientRosterView.jsx`** (new):
  - A band per patient, slot rows, and the people per day.
  - Leave colours: approved is red, pending is yellow.
  - Bold red **Needs cover**, a Scheduled row per patient, Day totals, and unscheduled patients folded into one line.
  - **Export**, which sends the searched patients only.

### To test
- **The switch:** it appears only with billing on.
- **Leave:** an approved leave shows red.
- **Needs cover:** an empty slot shows it.
- **Export:** works with and without a search.

---

## BB-160 — Leave notice rule

**Status:** Confirmed working by Carlo on 2026-12-04. **Needs server BB-160** + `scripts/add-leave-notice-rule-bb160.sql`.

### Changes
- **Configurations → Leave settings:** a **Leave notice** card (on/off, then days or weeks, 1–365, default 14), saved with the page's Save.
- **Leave form (`LeaveLogs.jsx`):**
  - The earliest From date is today in the company zone plus the notice days, with a hint, and it's checked before sending.
  - `LEAVE_NOTICE_REQUIRED` moves the dates to `earliestDate` and keeps the form.

### To test
- **Earliest date:** with 14 days on, it's today + 14.
- **Server check:** a too-early date is refused by the server, with the message shown.

---

## BB-161 — OT approval mode (post or pre-approval)

**Status:** First built and confirmed on 2026-12-04, then **reworked the same day** to the server's "request during today's shift". **The rework is untested.** **Needs server BB-161 (reworked)** + `scripts/add-ot-pre-approval-bb161.sql`.

**Why:** some companies (Little Sprouts Learning Nest first) want OT approved before it's worked.

### Server contract used
- `otPreApprovalEnabled` in `GET/PATCH /api/company-settings`. `otPreApprovalLeadDays` is ignored and never sent.
- **Employee:**
  - `GET /api/overtime/requests/my` returns `rule { enabled, mode, today }`.
  - `POST /api/overtime/requests { hours, reason, approverId }` is always for today.
  - `PUT /api/overtime/requests/:id/cancel` works while the request is pending.
- **Approvers:** `GET /api/overtime/requests`, `PUT …/approve { note?, hours? }` and `PUT …/reject { note? }`.
- **Cutoff:** `GET /api/cutoff-periods/:id/approvals` returns `otPreApproval` and `otRequests`. Handles `OT_REQUEST_PENDING` and `data.otRequestPending`.
- **Errors handled:** `OT_REQUEST_NEEDS_PUNCH`, `OT_REQUEST_TODAY_ONLY`, `APPROVER_REQUIRED`, `OT_REQUEST_EXISTS`, `OT_REQUEST_LOCKED`, `OT_REQUEST_CLOSED`, `OT_PREAPPROVAL_OFF`, `OT_PREAPPROVAL_REQUIRED`.

### Changes
- **Configurations → Overtime:** an **OT approval** choice of two cards: "After the punch (post-approval)", the default, or "Before working it (pre-approval)".
- **Punch page:** an "Overtime today" card, shown in pre-approval mode only:
  - It shows today's request and its status, with Cancel while pending.
  - **Request OT** is enabled once the employee has punched in today. The dialog takes hours (0.25–16, quarter hours), a reason and a required approver.
- **Overtime page:** a "My OT requests" list.
- **Punch Logs:** in pre-approval mode the after-the-punch "Request OT approval" buttons are hidden, with a hint to use the Punch page.
- **Overtime Requests (approvers):** an **OT requests** section with a pending badge and Pending / Approved / All filters. Approve can lower the hours, and Reject takes a note. It refreshes every minute.
- **Cutoff review (List, and Calendar preview):**
  - Each punch row shows "OT approved 2h", or "OT request pending 2h" with Approve and Reject, or "No OT request · paid up to the schedule".
  - A note reads "Pre-approval: paid up to the schedule + approved OT."
- **Notifications:** the new `OVERTIME_REQUEST_SENT` (employee) and `OVERTIME_REQUEST_CANCELLED` (approver) appear in the bell and open the right list.
- **New files:**
  - `lib/otRequestsApi.js`;
  - `components/common/OtStatusTag.jsx`;
  - `components/common/OtDecisionDialog.jsx`;
  - `EmployeePanel/TimeKeeping/OtAheadRequests.jsx`;
  - `Punchlogs&Overtimes&Leaves/OtAheadRequestsAdmin.jsx`.

### Not changed
- Post-approval mode (the default) works exactly as before.
- The Calendar previews don't apply the pre-approval cap.

### To test
- **Switch modes:** in Configurations, save.
- **Request OT:** before clocking in it's disabled. After clocking in, request 2h; the approver gets the bell notification and the employee gets "OT request sent".
- **Approve:** from Overtime Requests or the cutoff page.
- **Cancel:** a pending request; the approver is told.
- **Post-approval:** the card disappears and the old Punch Logs buttons are back.

---

## BB-162 — Driver/Aide punch types switch

**Status:** Confirmed complete by Carlo on 2026-12-04. **Needs server BB-162.** Its SQL was already run.

### Changes
- **The switch:** a **Driver/Aide punch types** switch in Configurations → Features, admin only, with a confirmation.
- **When it's off:** these are hidden and every new punch is Regular:
  - the clock-in AM/PM choice;
  - the Request a punch type picker, which had leaked to every non-B&C company;
  - the Edit Punch Type options;
  - backtrack import;
  - the import template hint;
  - the Employees "Driver Schedule" switch.

### Not changed
Old Driver/Aide punches keep their type, filters, columns, badges, cutoff segments and payroll.

### To test
- **PadPro (on):** the same as today.
- **Other companies (off):** no Driver/Aide choices anywhere.

---

## BB-163 — GPS every minute, Routes gaps, Mileage report

**Status:** Confirmed complete by Carlo on 2026-12-04. **Needs server BB-163**, including part 2 (`GET /api/reports/mileage`).

### Changes
- **GPS interval:** the breadcrumb interval picker is removed. Tracking is every minute for every company.
- **Routes cards (Employee Map):**
  - The name and time span, and "X% recorded · N min no updates".
  - Gaps of 10 minutes or more are listed with their cause; shorter ones fold into "+N short gaps".
  - "Stayed in one place" stops are listed separately.
- **Map:** gap legs are dashed in the route colour. A stop's leg stays solid.
- **Mileage report:** a button in the Employee Map header opens a dialog with an orange Download Excel button. The defaults are the last 7 days, up to 31, by department and employee (`MileageReportExport.jsx`).

### To test
- **Routes:** a day with a gap shows it on the card and dashed on the map.
- **Mileage report:** the Excel downloads.

---

## BB-121 — Cutoff Calendar work (preview-only in production)

**Status:** Built 2026-11-27, untested. It ships because it shares `cutoffReviewShared.jsx` and `CutoffReviewCalendar.jsx` with BB-161.

### Changes
- **Calendar review page:**
  - The redesign: employees list, summary, "Approve N clean days · M need a look", in-page List | Calendar, Inline | Side panel, and the day panel.
  - The new `CutoffSwitcher.jsx` and `CutoffSyncButton.jsx`.
  - Face photos.
- **Calendar cutoff list:**
  - The `DepartmentPicker.jsx` dropdown when there are more than 4 departments.
  - A search that also matches a date inside a period.
  - Reopen for admins.
- **`lib/cutoffCalendarPreview.js`:** the Calendar pages stay **view-only in production** (`CALENDAR_PREVIEW_ONLY` when `NODE_ENV === "production"`). The List pages are what companies use.

### To test
- **List pages:** cutoff list and review work as before.
- **Calendar view in production:** it opens as a preview with actions disabled, and "Open List view" works.

---

## BB-164 — Sandata EVV questionnaire download (System Admin)

**Status:** Built 2026-12-04, untested. **Needs the server's BB-164 endpoint** `GET /api/system-admin/evv-workbook`. The EVV integration itself is on hold until the prospect's answers and the state spec arrive.

### Changes
- **`components/system-admin/bbuddy/AccountsTab.jsx`:** the single "Onboarding workbook" button is now a **Workbooks** menu:
  - **Onboarding workbook**, the same download as before;
  - **Sandata EVV questionnaire**, which downloads `BizBuddy_Sandata_EVV_Questionnaire_<date>.xlsx`.

### To test
- System Admin → Companies → Workbooks: both downloads work.

---

## BB-166 — Biometric Data Policy page

**Status:** Built 2026-12-04 from Carlo's revised text, untested. Client-only. **Legal review is advised before it's relied on.**

### Changes
- **`/biometric-policy`** (new, `components/Home/BiometricPolicy.jsx`), in the Privacy Policy's layout. It covers:
  - the CCPA, BIPA and similar laws;
  - that BizBuddy creates or uses no biometric identifiers, and that phone unlock happens on the phone;
  - punch photos (deleted within 90 days);
  - form signatures, which are images only;
  - the organization's responsibilities: **the organization using BizBuddy collects the information, and BizBuddy acts as its service provider**;
  - sharing, security, future changes and contact.
- **Wording rules:** the page never says "patients", and it names no vendors, storage or internal rules.
- **Links:** "Biometric Data Policy" is added to the footer and the sitemap. The Privacy Policy gains one line: "We don't create or use biometric identifiers. Our Biometric Data Policy has the details."

### To test
- **Page:** it opens from the footer, and the "On this page" list jumps to each section.

---

## Open items
- **BB-166:**
  - Set "Last updated" to the publish date, and get the legal review.
  - Separately: CCPA service-provider wording in contracts, and the HIPAA/BAA question for signatures.
- **BB-161:** the rework is untested, and the Calendar previews ignore the pre-approval cap.
- **BB-131:**
  - Delete `UpgradeSubscription/Payment.jsx` once Carlo OKs it.
  - Server: `DELETE /api/account/delete` and the upgrade and payment-intent endpoints are still live and should be restricted.
  - Quick Guide and Documentation texts may still use the old tab names.
- **BB-121:** the Calendar stays a preview until the server's `/approvals` contract and the shift `timeZone`/`crossesMidnight` exist.
- **BB-163:** the Routes card start time is the first GPS point, not the clock-in. That needs the server's `tracks[].clockInAt`/`clockOutAt`.
- **BB-164:** the EVV integration is on hold. See the web gaps listed in its plan review.
- **BB-165:** named for this push, but no web changes are in this repo.
