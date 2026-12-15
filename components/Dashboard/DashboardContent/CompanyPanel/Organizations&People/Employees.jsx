"use client";

// Company Employees. Rebuilt 2026-12-15 (BB-172). The parts are in ./employees:
//   EmployeesList (cards, search, filters, table) · EmployeeDrawer · EmployeeFormDialog (add / edit)
//   DeactivateEmployeeDialog · EmployeeImportDialogs · ScheduleInheritDialog · employeesShared
// There is no Delete here: deleting an employee also deletes their time logs on the server, so the
// page sets the account to Inactive instead (Carlo, 2026-12-15).
// Supervisors can open the page but only admins can change anything (the server refuses the rest).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FileText, Info, Loader2, UploadCloud, UserPlus } from "lucide-react";
import Papa from "papaparse";
import { toast, Toaster } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import IconBtn from "@/components/common/IconBtn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getSystemAgentErrorMessage } from "@/lib/systemAgent";
import DeactivateEmployeeDialog from "./employees/DeactivateEmployeeDialog";
import EmployeeDrawer from "./employees/EmployeeDrawer";
import EmployeeFormDialog from "./employees/EmployeeFormDialog";
import EmployeeImportDialogs from "./employees/EmployeeImportDialogs";
import EmployeesList from "./employees/EmployeesList";
import ScheduleInheritDialog from "./employees/ScheduleInheritDialog";
import { isActive, nameOf, NONE, toCreatePayload, toRow, toUpdatePayload, val } from "./employees/employeesShared";

// BB-108 follow-up: a row whose first cell starts with "#" is a guide row and is never imported
const isGuideRow = (row) => String(row.firstName || "").trim().startsWith("#");

const DAYCARE_COMPANY_IDS = (process.env.NEXT_PUBLIC_DAYCARE_COMPANY_IDS || "")
  .split(",").map((id) => id.trim()).filter(Boolean);

const NO_SCHEDULES = { open: false, employeeId: null, employeeName: "", departmentName: "", schedules: [], selectedIds: [], applying: false };

// Which field a refused save is about, so the message shows next to it
const fieldErrorOf = (message) =>
  /employee id/i.test(message) ? { employeeId: message } : /email/i.test(message) ? { email: message } : null;

export default function CompanyEmployees() {
  const { token } = useAuthStore();
  const API = process.env.NEXT_PUBLIC_API_URL;
  const [company, setCompany] = useState(null);
  const [me, setMe] = useState(null);
  // BB-162: the "Driver schedule" switch only matters while Driver/Aide punch types are on
  const [driverAideOn, setDriverAideOn] = useState(false);
  const showDriver = Boolean(company?.id) && DAYCARE_COMPANY_IDS.includes(company.id) && driverAideOn;
  const canManage = ["admin", "superadmin"].includes(me?.role);

  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(null); // "xlsx" | "pdf"

  const fileRef = useRef(null);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState({ total: 0, success: 0, failed: [], processed: 0 });
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showInfoDialog, setShowInfoDialog] = useState(false);

  const [viewId, setViewId] = useState(null);
  const [form, setForm] = useState(null); // { employee: null = add, openMore }
  const [saving, setSaving] = useState(false);
  const [statusChange, setStatusChange] = useState(null); // { employee, resolve? } — resolve: asked by the edit form
  const [statusBusy, setStatusBusy] = useState(false);
  const [scheduleInheritModal, setScheduleInheritModal] = useState(NO_SCHEDULES);

  const rows = useMemo(() => employees.map(toRow), [employees]);
  const viewed = viewId ? rows.find((r) => r.id === viewId) || null : null;

  const fetchEmployees = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const r = await fetch(`${API}/api/employee`, { headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json();
      if (r.ok && j?.data) setEmployees(j.data);
      else {
        setLoadError("Couldn't load the employees.");
        toast.error(j.message || j.error || "Failed to fetch employees.");
      }
    } catch {
      setLoadError("Couldn't load the employees.");
      toast.error("Failed to fetch employees.");
    }
    setLoading(false);
  }, [API, token]);

  const fetchDepartments = async () => {
    try {
      const r = await fetch(`${API}/api/departments`, { headers: { Authorization: `Bearer ${token}` } });
      const j = await r.json();
      if (r.ok && j?.data) setDepartments(j.data);
      else toast.error("Failed to fetch departments.");
    } catch {
      toast.error("Failed to fetch departments.");
    }
  };

  useEffect(() => {
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    fetchEmployees();
    fetchDepartments();
    fetch(`${API}/api/account/profile`, { headers })
      .then((r) => r.json())
      .then((j) => setMe(j.data?.user || null))
      .catch(() => {});
    fetch(`${API}/api/company/me`, { headers })
      .then((r) => r.json())
      .then((j) => setCompany(j.data || null))
      .catch(() => {});
    fetch(`${API}/api/company-settings`, { headers })
      .then((r) => r.json())
      .then((j) => setDriverAideOn(j.data?.driverAideEnabled === true)) // BB-162
      .catch(() => {});
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshData = async () => {
    setRefreshing(true);
    await Promise.all([fetchEmployees(), fetchDepartments()]);
    setRefreshing(false);
  };

  const fetchApplicableSchedules = async (departmentId) => {
    try {
      const r = await fetch(`${API}/api/shiftschedules`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const j = await r.json();
      if (!r.ok) return [];
      const now = new Date();
      return (j.data || []).filter((s) => {
        const isActive = s.isActive && (!s.endDate || new Date(s.endDate) >= now);
        const appliesToEmployee =
          s.assignmentType === "all" ||
          (s.assignmentType === "department" && s.targetId === departmentId);
        return isActive && appliesToEmployee;
      });
    } catch {
      return [];
    }
  };

  const openScheduleInheritModal = async (employeeId, employeeName, departmentId) => {
    const schedules = await fetchApplicableSchedules(departmentId);
    if (schedules.length === 0) {
      fetchEmployees();
      return;
    }
    const dept = departments.find((d) => d.id === departmentId);
    setScheduleInheritModal({
      open: true,
      employeeId,
      employeeName,
      departmentName: dept?.name || "this department",
      schedules,
      selectedIds: schedules.map((s) => s.id),
      applying: false,
    });
  };

  const handleApplySchedules = async () => {
    setScheduleInheritModal((m) => ({ ...m, applying: true }));
    const { employeeId, selectedIds } = scheduleInheritModal;
    let applied = 0;
    for (const scheduleId of selectedIds) {
      try {
        const r = await fetch(`${API}/api/shiftschedules/${scheduleId}/apply-to-employee`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ employeeId }),
        });
        if (r.ok) applied++;
      } catch {}
    }
    toast.success(`${applied} schedule(s) applied successfully`);
    setScheduleInheritModal(NO_SCHEDULES);
    fetchEmployees();
  };

  // ── Add / edit ─────────────────────────────────────────────────────────────
  const send = async (path, method, payload) => {
    const r = await fetch(`${API}/api/employee${path}`, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, data: j.data, message: getSystemAgentErrorMessage(j) || j.error || j.message };
  };

  // After a save: offer the new department's schedules, else just reload
  const afterSave = async (id, name, departmentId) => {
    if (id && departmentId) await openScheduleInheritModal(id, name, departmentId);
    else fetchEmployees();
  };

  const createEmployee = async (draft) => {
    setSaving(true);
    try {
      const res = await send("", "POST", toCreatePayload(draft));
      if (!res.ok) {
        const message = res.message || "Failed to add the employee.";
        toast.error(message);
        return fieldErrorOf(message);
      }
      const name = `${val(draft.firstName)} ${val(draft.lastName)}`;
      toast.success(`Added ${name}`);
      setForm(null);
      await afterSave(res.data?.id, name, draft.departmentId === NONE ? null : draft.departmentId);
    } catch {
      toast.error("Failed to add the employee.");
    } finally {
      setSaving(false);
    }
    return null;
  };

  const updateEmployee = async (draft) => {
    const original = form.employee;
    const payload = toUpdatePayload(draft, original, { hasDetail: Boolean(original.employmentDetail) });
    if (Object.keys(payload).length === 0) { setForm(null); return null; }

    // BB-111: Inactive means the account can't be used, so confirm before saving it
    if (payload.status === "inactive") {
      const confirmed = await new Promise((resolve) => setStatusChange({ employee: original, resolve }));
      if (!confirmed) return null;
    }

    setSaving(true);
    try {
      const res = await send(`/${original.id}`, "PUT", payload);
      if (!res.ok) {
        // The server compares an empty ID with everyone else's empty ID and calls it taken
        const message = payload.employeeId === null && /employee id/i.test(res.message || "")
          ? "The Employee ID can't be cleared yet. Enter another one, or put the old one back."
          : res.message || "Failed to update the employee.";
        toast.error(message);
        return fieldErrorOf(message);
      }
      const name = `${val(draft.firstName)} ${val(draft.lastName)}`;
      toast.success(`Saved ${name}`);
      setForm(null);
      await afterSave(original.id, name, payload.departmentId);
    } catch {
      toast.error("Failed to update the employee.");
    } finally {
      setSaving(false);
    }
    return null;
  };

  const openForm = (employee, { openMore = false } = {}) => {
    setViewId(null);
    setForm({ employee, openMore });
  };

  // ── Deactivate / reactivate ────────────────────────────────────────────────
  const closeStatusChange = (confirmed) => {
    statusChange?.resolve?.(confirmed);
    setStatusChange(null);
  };
  const confirmStatusChange = async () => {
    if (statusChange.resolve) { closeStatusChange(true); return; } // the edit form saves it
    const { employee } = statusChange;
    const deactivate = isActive(employee);
    setStatusBusy(true);
    try {
      const res = await send(`/${employee.id}`, "PUT", { status: deactivate ? "inactive" : "active" });
      if (res.ok) {
        toast.success(`${deactivate ? "Deactivated" : "Reactivated"} ${nameOf(employee)}`);
        setStatusChange(null);
        fetchEmployees();
      } else toast.error(res.message || "Failed to update the account.");
    } catch {
      toast.error("Failed to update the account.");
    }
    setStatusBusy(false);
  };

  // ── Export: BB-119, the server builds the report (whole company, or a supervisor's team) ──
  const exportEmployees = async (format) => {
    if (employees.length === 0) {
      toast.error("No data to export");
      return;
    }
    setExporting(format);
    try {
      const { downloadServerReport } = await import("@/lib/reportDownload");
      const filename = await downloadServerReport({
        apiUrl: API,
        token,
        path: `/api/reports/employees?format=${format}`,
        fallbackFilename: `BizBuddy_Employees.${format}`,
      });
      toast.success(filename);
    } catch (error) {
      toast.error(`Export failed: ${error.message}`);
    } finally {
      setExporting(null);
    }
  };

  // Import functions — uses POST /api/employee/bulk (max 100 per request)
  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same file can be chosen again after fixing it
    if (!file) return;

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        // Keep each row's line in the file (header = line 1, same as the server's imports)
        const kept = results.data.map((row, i) => ({ row, line: i + 2 })).filter(({ row }) => !isGuideRow(row));
        const rows = kept.map((k) => k.row);

        if (rows.length === 0) {
          toast.error("CSV file has no employees.");
          return;
        }

        if (rows.length > 100) {
          toast.error("Maximum 100 employees per import. Please split your CSV into batches of 100.");
          return;
        }

        const requiredFields = ["firstName", "lastName", "email", "password"];
        const headers = Object.keys(rows[0] || {});
        const missingFields = requiredFields.filter((f) => !headers.includes(f));
        if (missingFields.length > 0) {
          toast.error(`CSV is missing required columns: ${missingFields.join(", ")}`);
          return;
        }

        setImporting(true);
        setImportReport({ total: rows.length, success: 0, failed: [], processed: 0 });
        setShowImportDialog(true);

        const employees = rows.map((row) => ({
          firstName: val(row.firstName),
          lastName: val(row.lastName),
          email: val(row.email),
          password: val(row.password),
          role: row.role || "employee",
          departmentId: val(row.departmentId),
          employeeId: val(row.employeeId),
          hireDate: val(row.hireDate),
          jobTitle: val(row.jobTitle),
          employmentStatus: val(row.employmentStatus),
          exemptStatus: val(row.exemptStatus),
          employmentType: val(row.employmentType),
          workLocation: val(row.workLocation),
          probationEndDate: val(row.probationEndDate),
          timeZone: val(row.timeZone),
        }));

        try {
          const r = await fetch(`${API}/api/employee/bulk`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ employees }),
          });

          const j = await r.json();

          const created = j.created || [];
          const failed  = (j.failed  || []).map((f) => ({
            row: kept[f.index]?.line ?? f.index + 2,
            reason: f.reason || "Unknown error",
          }));

          setImportReport({
            total: rows.length,
            success: created.length,
            failed,
            processed: rows.length,
          });
        } catch (err) {
          setImportReport({
            total: rows.length,
            success: 0,
            failed: [{ row: "–", reason: err.message || "Network error" }],
            processed: rows.length,
          });
        }

        setImporting(false);
        fetchEmployees();
      },
    });
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-6">
      <Toaster position="top-center" />

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Employees</h1>
          <p className="text-muted-foreground">Everyone in {company?.name || me?.company?.name || "your company"}: their role, department and account status.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <IconBtn icon={Info} tooltip="CSV import guide" aria-label="CSV import guide" onClick={() => setShowInfoDialog(true)} />
              <Button variant="outline" className="gap-1.5" onClick={() => fileRef.current?.click()} disabled={importing}>
                <UploadCloud className="h-4 w-4" /> Import CSV
              </Button>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="gap-1.5" disabled={Boolean(exporting)} title="Every employee you can see. Filters don't apply.">
                {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {exporting ? "Exporting…" : "Export"}
                <ChevronDown className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => exportEmployees("xlsx")}><FileSpreadsheet className="mr-2 h-4 w-4" /> Excel, all fields</DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportEmployees("pdf")}><FileText className="mr-2 h-4 w-4" /> PDF</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canManage && (
            <Button className="gap-1.5 bg-orange-500 text-white hover:bg-orange-600" onClick={() => openForm(null)}>
              <UserPlus className="h-4 w-4" /> Add employee
            </Button>
          )}
        </div>
      </header>

      <EmployeesList
        rows={rows}
        departments={departments}
        loading={loading}
        error={loadError}
        refreshing={refreshing}
        onRefresh={refreshData}
        canManage={canManage}
        selfId={me?.id}
        onView={(r) => setViewId(r.id)}
        onEdit={openForm}
        onToggleActive={(r) => setStatusChange({ employee: r })}
      />

      <EmployeeDrawer
        row={viewed}
        canManage={canManage}
        isSelf={Boolean(viewed) && viewed.id === me?.id}
        onClose={() => setViewId(null)}
        onEdit={openForm}
        onToggleActive={(r) => { setViewId(null); setStatusChange({ employee: r }); }}
      />

      {form && (
        <EmployeeFormDialog
          key={form.employee?.id || "new"}
          employee={form.employee}
          employees={employees}
          departments={departments}
          showDriver={showDriver}
          openMore={form.openMore}
          saving={saving}
          onSave={form.employee ? updateEmployee : createEmployee}
          onClose={() => setForm(null)}
        />
      )}

      {statusChange && (
        <DeactivateEmployeeDialog
          open
          name={nameOf(statusChange.employee)}
          reactivate={!isActive(statusChange.employee)}
          withChanges={Boolean(statusChange.resolve)}
          busy={statusBusy}
          onConfirm={confirmStatusChange}
          onClose={() => closeStatusChange(false)}
        />
      )}

      <EmployeeImportDialogs
        showImportDialog={showImportDialog}
        setShowImportDialog={setShowImportDialog}
        importing={importing}
        importReport={importReport}
        showInfoDialog={showInfoDialog}
        setShowInfoDialog={setShowInfoDialog}
      />
      <input type="file" ref={fileRef} accept=".csv" onChange={onFile} className="hidden" />

      <ScheduleInheritDialog modal={scheduleInheritModal} setModal={setScheduleInheritModal} onApply={handleApplySchedules} onSkip={fetchEmployees} />
    </div>
  );
}
