"use client";
// components/Dashboard/DashboardContent/CompanyPanel/Settings/Holidays.jsx
//
// BB-169: company holidays + Identified Holiday Leave (Configurations → Leave → Holidays).
// A holiday is a normal day unless it's marked Holiday Leave for some departments / employees.
// Then Compute previews each recipient's rostered hours (saves nothing) and Apply saves them.
// Admins edit; supervisors only view. Server: lib/holidaysApi.js.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast, Toaster } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import useAccountRole from "@/lib/hooks/useAccountRole";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import MultiSelect from "@/components/common/MultiSelect";
import HolidayLeavePreview from "./HolidayLeavePreview";
import {
  HOLIDAY_TYPES, HOLIDAY_NAME_MAX, HOLIDAY_DESC_MAX, holidayTypeLabel, appliesToText, fmtHolidayDate,
  listHolidays, createHoliday, updateHoliday, deleteHoliday,
} from "@/lib/holidaysApi";

const API = process.env.NEXT_PUBLIC_API_URL;

const fmtAppliedDay = (iso, tz) => {
  try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz || undefined }); }
  catch { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
};

// MultiSelect's "All" row picks every option (or clears them when all are picked)
const toggleIn = (prev, val, allIds) => {
  if (val === "all") return prev.length === allIds.length ? [] : [...allIds];
  return prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val];
};

function StatusCell({ h, tz }) {
  if (!h.isHolidayLeave) return <span className="text-neutral-400">—</span>;
  if (h.applied) {
    return (
      <span className="text-green-700 dark:text-green-400">
        Applied · {h.applied.recipients} {h.applied.recipients === 1 ? "person" : "people"} · {fmtAppliedDay(h.applied.at, tz)}
      </span>
    );
  }
  return <span className="font-semibold text-amber-700 dark:text-amber-400">Not applied</span>;
}

export default function Holidays() {
  const { token } = useAuthStore();
  const { isAdmin, loading: roleLoading } = useAccountRole();

  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tz, setTz] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [employees, setEmployees] = useState([]);

  const [editing, setEditing] = useState(null); // {} = new, holiday = edit
  const [deleting, setDeleting] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [previewFor, setPreviewFor] = useState(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const j = await listHolidays(token, year);
      setRows(Array.isArray(j?.data) ? j.data : []);
    } catch (e) {
      toast.error(e.message);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [token, year]);

  useEffect(() => { load(); }, [load]);

  // Company time zone (applied day) + pickers' lists (admins only: supervisors can't edit)
  useEffect(() => {
    if (!token) return;
    const h = { headers: { Authorization: `Bearer ${token}` } };
    fetch(`${API}/api/company-settings`, h).then((r) => r.json()).then((j) => setTz(j?.data?.timezone || null)).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token || !isAdmin) return;
    const h = { headers: { Authorization: `Bearer ${token}` } };
    fetch(`${API}/api/departments`, h).then((r) => r.json()).then((j) => setDepartments(Array.isArray(j?.data) ? j.data : [])).catch(() => {});
    fetch(`${API}/api/employee?all=1`, h).then((r) => r.json()).then((j) => setEmployees(Array.isArray(j?.data) ? j.data : [])).catch(() => {});
  }, [token, isAdmin]);

  // Replaces one row after a save / apply (keeps date order; drops it if it moved to another year)
  const putRow = useCallback((h) => {
    if (!h?.id) return;
    setRows((prev) => {
      const rest = prev.filter((x) => x.id !== h.id);
      if (!String(h.date || "").startsWith(String(year))) return rest;
      return [...rest, h].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    });
  }, [year]);

  const confirmDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      const j = await deleteHoliday(token, deleting.id);
      toast.success(j?.message || "Holiday deleted.");
      setRows((prev) => prev.filter((x) => x.id !== deleting.id));
      setDeleting(null);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const years = useMemo(() => {
    const set = new Set([thisYear - 1, thisYear, thisYear + 1, thisYear + 2, year]);
    return [...set].sort((a, b) => a - b);
  }, [thisYear, year]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        A holiday is a normal work day unless you mark it as <strong>Holiday Leave</strong> and pick who it's for. Each person then gets
        their own rostered hours that day, paid whether they work or not. Hours worked that day are paid on top, and only those count toward overtime.
      </p>

      {/* Toolbar: year + add */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setYear((y) => y - 1)} aria-label="Previous year">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger className="w-28 h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              {years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setYear((y) => y + 1)} aria-label="Next year">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        {isAdmin && (
          <Button className="gap-2 bg-orange-500 hover:bg-orange-600 text-white" onClick={() => setEditing({})}>
            <Plus className="h-4 w-4" /> Add holiday
          </Button>
        )}
      </div>

      {/* List */}
      <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs uppercase tracking-wide text-neutral-500">
              <th className="px-3 py-2 font-semibold">Date</th>
              <th className="px-3 py-2 font-semibold">Name</th>
              <th className="px-3 py-2 font-semibold">Type</th>
              <th className="px-3 py-2 font-semibold">Holiday Leave</th>
              <th className="px-3 py-2 font-semibold">Status</th>
              {isAdmin && <th className="px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {loading || roleLoading ? (
              [0, 1, 2].map((i) => (
                <tr key={i} className="border-b border-neutral-100 dark:border-neutral-900 last:border-0">
                  <td colSpan={6} className="px-3 py-3"><Skeleton className="h-5 w-full" /></td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-muted-foreground">
                  <CalendarDays className="h-5 w-5 mx-auto mb-2 text-neutral-400" />
                  No holidays in {year}.
                </td>
              </tr>
            ) : (
              rows.map((h) => (
                <tr key={h.id} className="border-b border-neutral-100 dark:border-neutral-900 last:border-0 align-top">
                  <td className="px-3 py-2.5 whitespace-nowrap font-semibold">{fmtHolidayDate(h.date, { weekday: true })}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold">{h.name}</div>
                    {h.description && <div className="text-xs text-muted-foreground line-clamp-2">{h.description}</div>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{holidayTypeLabel(h.type)}</td>
                  <td className="px-3 py-2.5">
                    {h.isHolidayLeave ? <span>On · {appliesToText(h.appliesTo)}</span> : <span className="text-neutral-400">Off</span>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap"><StatusCell h={h} tz={tz} /></td>
                  {isAdmin && (
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        {h.isHolidayLeave && (
                          <Button variant="outline" size="sm" className="h-8 gap-1.5" onClick={() => setPreviewFor(h)}>
                            <Sparkles className="h-3.5 w-3.5" /> Compute
                          </Button>
                        )}
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setEditing(h)} aria-label={`Edit ${h.name}`}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-red-600 hover:text-red-700" onClick={() => setDeleting(h)} aria-label={`Delete ${h.name}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!isAdmin && !roleLoading && (
        <p className="text-xs text-muted-foreground">Only admins can add holidays or apply Holiday Leave.</p>
      )}

      {editing && (
        <HolidayDialog
          token={token}
          holiday={editing.id ? editing : null}
          departments={departments}
          employees={employees}
          onClose={() => setEditing(null)}
          onSaved={(h, { compute }) => {
            putRow(h);
            setEditing(null);
            if (compute) setPreviewFor(h);
          }}
        />
      )}

      <Dialog open={!!deleting} onOpenChange={(open) => !open && !isDeleting && setDeleting(null)}>
        <DialogContent className="w-[90vw] sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-red-600" /> Delete this holiday?
            </DialogTitle>
            <DialogDescription>
              {deleting && <><strong>{deleting.name}</strong> · {fmtHolidayDate(deleting.date, { year: true })} is removed.</>}
            </DialogDescription>
          </DialogHeader>
          {deleting?.applied && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900 p-3">
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-amber-800 dark:text-amber-300">
                Its Holiday Leave for {deleting.applied.recipients} {deleting.applied.recipients === 1 ? "person" : "people"} is removed from reports.
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleting(null)} disabled={isDeleting}>Cancel</Button>
            <Button variant="destructive" className="gap-2" onClick={confirmDelete} disabled={isDeleting}>
              {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {previewFor && (
        <HolidayLeavePreview
          token={token}
          holiday={previewFor}
          onClose={() => setPreviewFor(null)}
          onApplied={(h) => putRow(h)}
        />
      )}

      <Toaster position="top-center" />
    </div>
  );
}

// ── Add / Edit dialog ────────────────────────────────────────────────────────
function HolidayDialog({ token, holiday, departments, employees, onClose, onSaved }) {
  const isEdit = !!holiday;
  const [name, setName] = useState(holiday?.name || "");
  const [date, setDate] = useState(holiday?.date ? String(holiday.date).slice(0, 10) : "");
  const [type, setType] = useState(holiday?.type || "regular");
  const [description, setDescription] = useState(holiday?.description || "");
  const [isHolidayLeave, setIsHolidayLeave] = useState(!!holiday?.isHolidayLeave);
  const [deptIds, setDeptIds] = useState(holiday?.appliesTo?.departments?.map((d) => d.id) || []);
  const [userIds, setUserIds] = useState(holiday?.appliesTo?.employees?.map((e) => e.id) || []);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const deptOptions = useMemo(() => {
    const opts = departments.map((d) => ({ value: d.id, label: d.name || "Department" }));
    // keep picks whose department isn't in the list (e.g. list not loaded yet)
    for (const d of holiday?.appliesTo?.departments || []) if (!opts.some((o) => o.value === d.id)) opts.push({ value: d.id, label: d.name });
    return opts;
  }, [departments, holiday]);

  const userOptions = useMemo(() => {
    const opts = employees
      .filter((e) => !e.status || e.status === "active" || userIds.includes(e.id)) // only active people get Holiday Leave
      .map((e) => {
        const n = `${e.profile?.firstName || ""} ${e.profile?.lastName || ""}`.trim();
        return { value: e.id, label: n || e.email?.split("@")[0] || e.id };
      });
    for (const e of holiday?.appliesTo?.employees || []) if (!opts.some((o) => o.value === e.id)) opts.push({ value: e.id, label: e.name });
    return opts;
  }, [employees, holiday, userIds]);

  const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  // Changing the date, the switch or the people clears an applied result (server)
  const clearsApplied = isEdit && !!holiday.applied && (
    date !== String(holiday.date).slice(0, 10) ||
    isHolidayLeave !== !!holiday.isHolidayLeave ||
    !sameSet(deptIds, holiday.appliesTo?.departments?.map((d) => d.id) || []) ||
    !sameSet(userIds, holiday.appliesTo?.employees?.map((e) => e.id) || [])
  );

  const submit = async () => {
    const errs = {};
    if (!name.trim()) errs.name = "Name is required.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errs.date = "Pick a date.";
    if (isHolidayLeave && !deptIds.length && !userIds.length) errs.appliesTo = "Pick at least one department or employee.";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    const body = {
      name: name.trim(),
      date,
      type,
      description: description.trim() || null,
      isHolidayLeave,
      appliesTo: isHolidayLeave ? { departmentIds: deptIds, userIds } : { departmentIds: [], userIds: [] },
    };

    setSaving(true);
    try {
      const j = isEdit ? await updateHoliday(token, holiday.id, body) : await createHoliday(token, body);
      const saved = j?.data;
      if (saved?.applyCleared) toast.warning("The Holiday Leave was cleared: compute and apply it again.");
      else toast.success(j?.message || (isEdit ? "Holiday updated." : "Holiday added."));
      // Holiday Leave on and nothing applied yet: go straight to the preview
      onSaved(saved, { compute: !!saved?.isHolidayLeave && !saved?.applied });
    } catch (e) {
      if (e.code === "HOLIDAY_DATE_TAKEN") setErrors({ date: e.message });
      else if (e.code === "HOLIDAY_LEAVE_NO_RECIPIENTS") setErrors({ appliesTo: e.message });
      else toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="w-[92vw] sm:max-w-[520px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit holiday" : "Add holiday"}</DialogTitle>
          <DialogDescription>Holiday type is a label only. It doesn't change pay.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="hol-name">Name <span className="text-orange-500">*</span></Label>
            <Input id="hol-name" value={name} maxLength={HOLIDAY_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="e.g. Christmas Day" disabled={saving} aria-invalid={!!errors.name} />
            {errors.name && <p className="text-xs text-red-600 dark:text-red-400">{errors.name}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="hol-date">Date <span className="text-orange-500">*</span></Label>
              <Input id="hol-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={saving} aria-invalid={!!errors.date} />
              {errors.date && <p className="text-xs text-red-600 dark:text-red-400">{errors.date}</p>}
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <Select value={type} onValueChange={setType} disabled={saving}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {HOLIDAY_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="hol-desc">Description</Label>
            <Textarea id="hol-desc" rows={2} value={description} maxLength={HOLIDAY_DESC_MAX} onChange={(e) => setDescription(e.target.value)} disabled={saving} />
            <p className="text-xs text-neutral-400 text-right">{description.length}/{HOLIDAY_DESC_MAX}</p>
          </div>

          {/* Holiday Leave switch */}
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-3 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Holiday Leave</p>
                <p className="text-xs text-muted-foreground">
                  Pays the people you pick their own rostered hours that day. Off: a normal work day.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isHolidayLeave}
                aria-label="Holiday Leave"
                onClick={() => !saving && setIsHolidayLeave((v) => !v)}
                disabled={saving}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:opacity-50 ${isHolidayLeave ? "bg-green-500" : "bg-neutral-300 dark:bg-neutral-700"}`}
              >
                <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${isHolidayLeave ? "translate-x-6" : "translate-x-1"}`} />
              </button>
            </div>

            {isHolidayLeave && (
              <div className="space-y-2">
                <Label>Applies to <span className="text-orange-500">*</span></Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <MultiSelect
                    options={deptOptions}
                    selected={deptIds}
                    onChange={(v) => setDeptIds((p) => toggleIn(p, v, deptOptions.map((o) => o.value)))}
                    allLabel="All departments"
                    width={0}
                    className="w-full"
                    searchable
                  />
                  <MultiSelect
                    options={userOptions}
                    selected={userIds}
                    onChange={(v) => setUserIds((p) => toggleIn(p, v, userOptions.map((o) => o.value)))}
                    allLabel="All employees"
                    width={0}
                    className="w-full"
                    searchable
                    sortable
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {appliesToText({ departments: deptIds, employees: userIds })}. People with no shift on the roster that day get nothing.
                </p>
                {errors.appliesTo && <p className="text-xs text-red-600 dark:text-red-400">{errors.appliesTo}</p>}
              </div>
            )}
          </div>

          {clearsApplied && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-900 p-3">
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-amber-800 dark:text-amber-300">
                This holiday's Holiday Leave was already applied. Changing the date or the people clears it until you apply again.
              </p>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button className="gap-2 bg-orange-500 hover:bg-orange-600 text-white" onClick={submit} disabled={saving}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {clearsApplied ? "Save and clear" : isEdit ? "Save" : "Add holiday"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
