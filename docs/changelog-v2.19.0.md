# Changelog — v2.19.0

BB-154 (patient billing, trial): when **Configurations → Trial Features → Patient billing** is on, the company gets:
- **Patients** under Organizations & People;
- a **Patient** on each shift template;
- **Excel — Patient Hours (billing)** in Employees Punch Logs → Generate Report.

When it's off, all of it is hidden and nothing is deleted.

BB-155 (Assign a form):
- a **Patient** tab while billing is on;
- **several targets in one save** (all or nothing);
- a result screen with the summary and conflicts until **Done**;
- amber **Conflict** badges where two assignments give different forms to the same punches.

**Needs the server's BB-154 + BB-155 release** and `scripts/add-patient-billing-bb154.sql` (then `npx prisma generate`). Its number is set at the server push. Before it's deployed, the Patient billing switch can't save, so nothing new shows. Assign a form works as before.

**Not in this release:** the BB-121 Calendar cutoff pages (still in testing, uncommitted).

---

## BB-154 — Patient billing (setting, Patients page, patient on shifts, Patient Hours report)

**Status:** Built 2026-12-01. Carlo checked the first results locally. Not fully tested.

**Why:** some companies bill their clients by the hours worked for each patient. Several shift templates (e.g. 8–10, 10–12, 4–6) can bill to the same patient.

### Server contract used
- `GET/PATCH /api/company-settings` → `patientBillingEnabled` (admins; logged in Settings History).
- `GET /api/patients?status&q`, `GET /api/patients/:id` (with `shifts[]`), `POST`, `PATCH`, `DELETE` (admin):
  - admins and supervisors can read;
  - errors: `PATIENT_BILLING_OFF`, `INVALID_PATIENT`, `PATIENT_NUMBER_TAKEN`, `PATIENT_NOT_FOUND`, `PATIENT_INACTIVE`, `PATIENT_IN_USE`.
- `POST /api/shifts/create`, `PUT /api/shifts/:id` accept `patientId` (an id, `null` to clear, or left out to keep it). `GET /api/shifts` returns `patient`.
- `GET /api/reports/patient-hours?from&to[&patientId|unassigned][&departmentId][&employeeIds]` returns an `.xlsx` with Summary, By patient and Punches sheets. At most 62 days.

### Changes
- **`lib/patientsApi.js`** (new): patient calls, error messages, the setting check, and the `PATIENT_BILLING_SETTING_EVENT` that updates the sidebar.
- **Configurations → Trial Features** (`CompanyConfigurations.jsx`):
  - **Patient billing (trial)** card: admin-only switch with the "Save changes?" confirm. It saves on its own and isn't part of the general save;
  - a privacy note (initials or a short name only);
  - an in-app guide entry.
- **Sidebar** (`sidebar.jsx`): **Organizations & People → Patients**, only while billing is on (`requires: "patientBilling"`). Open on the Free plan (Carlo). Supervisors see it.
- **Patients page** (`Organizations&People/Patients.jsx`, `app/dashboard/company/(Organizations&People)/patients/page.jsx`):
  - search and a status filter (Active / Inactive / All);
  - table: Patient # · Name · Shifts · Status · Actions;
  - **Add / Edit:** number (1–30 letters, numbers, `-`, `_`) and name, with the help text "Use initials or a short name (e.g. Carlo C.). Don't enter full names or medical details.";
  - Set active / Set inactive;
  - **Delete** with an in-app confirm; `PATIENT_IN_USE` offers **Set inactive** instead;
  - clicking a row lists the shift templates billed to the patient;
  - supervisors: view only;
  - shows "Patient billing is off" when the setting is off.
- **Shift Templates** (`Shifts.jsx`), only while billing is on:
  - a **Patient (optional)** field on create and edit (active patients);
  - a **Patient** column ("1234 – Carlo C.");
  - an inactive patient already on a template stays listed and is kept when saving unchanged. `patientId` is only sent when it changed.
- **Patient Hours report** (`EmployeesPunchLogs.jsx`, Generate Report):
  - **Excel — Patient Hours (billing)**, only while billing is on;
  - a Patient filter (All / Unassigned / each patient);
  - a 62-day check, and the page's department and employee filters;
  - a cutoff is sent as its dates.

### Not changed
- The Payroll Grid and the other reports. Existing shift templates keep working without a patient.

### Styling note
- `Shifts.jsx` already had ~104 inline `style={{…}}` blocks with hardcoded colours. The new parts use Tailwind; the rest is left as is (cleanup not in scope).

### To test
1. Turn Patient billing on: **Patients** appears in the sidebar without a reload. Turn it off: it disappears, and nothing is deleted.
2. Add, edit, set inactive and delete patients. A duplicate number shows "already used". Deleting a patient in use offers Set inactive.
3. As a supervisor: Patients is view only.
4. Shift template: pick a patient and save; the Patient column shows it. Clear it. An inactive patient stays on its template.
5. Generate Report → Patient Hours: Summary / By patient (worked days highlighted, every active patient listed) / Punches. Try one patient and Unassigned. Over 62 days is blocked.

---

## BB-155 — Assign a form: Patient, several targets, conflict flags

**Status:** Built 2026-12-01, untested.

**Why:** assign a questionnaire per patient, assign one form to many shifts or people at once, and see when two assignments fight over the same punches.

### Server contract used
- `GET /api/task-report-forms/assignments` → `scopes` (the tabs; `patient` only while billing is on), plus each assignment's `conflicts[]` and `inactive`.
- `PUT /api/task-report-forms/assignments { scope, formId, targetIds[] }` (1–200, all or nothing) returns `{ assignments, created, replaced, conflicts }`. The single `{ targetId }` call still works.
- Which form a punch gets: shift → patient → employee → department → everyone.
- Errors: `INVALID_ASSIGNMENT`, `TARGET_NOT_FOUND`, `PATIENT_BILLING_OFF`, `PATIENT_INACTIVE`, `FORM_NOT_FOUND`, `FORM_ARCHIVED`.

### Changes
- **`lib/taskReportFormsApi.js`:**
  - `patient` scope;
  - `putAssignment({ targetIds })`;
  - `scopeOrderText(scopes)` for the rule line;
  - the pickers add active patients, and shifts show "time · patient #".
- **`TaskReportFormAssignments.jsx`:**
  - tabs from the server's `scopes`;
  - the target list is a **checklist** with search, "Select all shown" (up to 200), an "N selected" count and "Has …" hints;
  - one save, then a **Saved** screen (summary with replaced forms, and the conflicts) until **Done**;
  - `ConflictBadge` (amber, with the messages and upcoming shifts in a tooltip);
  - patient rows greyed with "Patient billing is off" while billing is off.
- **`TaskReportFormEditor.jsx`:** a form's "Assigned to" list shows the same conflict badges and inactive state, the rule line follows the server, and the dialog gets the server's tabs.

### Not changed
- Nothing in the web shows "assigned via", so `assignedVia: "patient"` needs no change here.

### To test
1. Billing on: the Patient tab shows, and patients list as "1234 – Carlo C.". Look-alike shifts show their patient number.
2. Tick several shifts and assign: one save, then the Saved screen with the summary. A bad pick saves nothing.
3. A shift and its patient with different forms: a Conflict badge appears, and its message says which form is used.
4. Billing off: patient rows grey out and the tab disappears.

---

## Open items
- **Server:** deploy BB-154 + BB-155 and run `add-patient-billing-bb154.sql`, then fill in the server version here.
- **Next BB-154 slices (server first):** punch → patient frozen at clock-out, and the patient number on questionnaires.
- **`Shifts.jsx` styling cleanup** (inline hex styles): not in scope.
- **BB-121 Calendar cutoff pages:** uncommitted, in testing.
