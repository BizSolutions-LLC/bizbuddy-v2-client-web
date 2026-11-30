# Changelog — v2.18.4

BB-156 (questionnaire answers in one spreadsheet): the **Employee Report** page has a **Download responses (Excel)** button.
- **The file:** every clock-out questionnaire answer in one `.xlsx`, like the Responses tab in Google Forms: a Summary sheet, then one sheet per questionnaire. It opens in Excel or Google Sheets.
- **Filters:** a small dialog picks the dates, questionnaire and status, and uses the page's department and employee filters.
- **Layout:** the page's filter bar is tidied.

**Needs the server's BB-156 release** (`GET /api/task-report-forms/responses/export`). Its number is set at the server push. Before it's deployed, the download answers with an error toast.

**Not in this release:** the BB-121 Calendar cutoff pages (still in testing, uncommitted).

---

## BB-156 — Questionnaire responses to Excel

**Status:** Built 2026-11-30. Carlo checked the layout. The download itself is untested until the server release is running.

**Why:** admins wanted every questionnaire answer in one place to sort, sum and share, like Google Forms' Responses tab, instead of opening answers one by one.

### Server contract used
- `GET /api/task-report-forms/responses/export?from&to&formId&departmentId&userId&status` returns a `.xlsx` attachment. The file name comes from `Content-Disposition`.
  - `from` / `to`: punch dates (YYYY-MM-DD, company zone), at most 366 days.
  - `formId`: one questionnaire, or empty for all.
  - `status`: `all` (submitted + incomplete), `submitted` or `incomplete`. Open drafts are never included.
- **Access:** admins and superadmins get the whole company; supervisors get their department plus direct reports; employees get 403. Errors are `{ message, code }`, with `INVALID_QUERY` on a 400.

### Changes
- **`TaskResponsesExport.jsx`** (new), the "Download questionnaire responses" dialog:
  - From / To: the page's applied range, editable, with the 366-day check;
  - Questionnaire: All, or one from `listForms("all")`; archived ones are marked "(archived)";
  - Status: Submitted and incomplete / Submitted only / Incomplete only;
  - **Department:** the page filters by department name, so the name is matched to its id (`GET /api/departments`). If there's no match, it uses all departments and says so;
  - **Employee:** the page's search box is free text, so it becomes `userId` only when it matches exactly one person in the list. Otherwise it's everyone the user can see, and the dialog says so;
  - **Download Excel:** fetched as a blob (Bearer token) through `downloadServerReport`, with "Building…" while it runs. Errors show the server's message.
- **`EmployeeTaskReports.jsx`:**
  - **Download responses (Excel)** sits in the header next to Refresh. It's hidden when Type = Daily tasks;
  - filter bar: one **Date range** group (From – To, Apply), labels above every field, all on one row.

### Not changed
- The list, the details panel and the PDFs. The spreadsheet is built by the server.

### To test
1. Employee Report → **Download responses (Excel)**: the dialog shows the page's dates, department and employee.
2. Download with defaults: the `.xlsx` has a Summary sheet (totals, option counts and %, number averages) and one sheet per questionnaire, with one row per answered punch.
3. Pick one questionnaire or one status: the file only has those.
4. Type an employee's exact name or ID in the search, then download: only that person. A search that matches several people downloads everyone allowed.
5. As a supervisor: only your team is in the file.
6. Open the file in Google Sheets (File → Import): it opens as-is.

---

## Open items
- **Server:** deploy the BB-156 release, then fill in its version here.
- **Optional:** a server `q` (name or employee ID) parameter on the export would match the page's search box exactly. Today only a single-person match is sent.
- **BB-121 Calendar cutoff pages:** uncommitted, in testing; next release with the server BB-121 work.
