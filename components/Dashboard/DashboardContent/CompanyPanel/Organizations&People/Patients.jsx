// components/Dashboard/DashboardContent/CompanyPanel/Organizations&People/Patients.jsx
// BB-154 (patient billing, slice 1): the company's patients — a number + a short name, used on shift templates.
// Only while Configurations → Trial Features → Patient billing is on (else the server answers PATIENT_BILLING_OFF).
// Admins add / edit / set inactive / delete; supervisors view only. Patient records are health information:
// initials or a short name only, never full names or medical details.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Stethoscope, Plus, Search, Pencil, Trash2, Loader2, RefreshCw } from "lucide-react";
import { toast, Toaster } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import useAccountRole from "@/lib/hooks/useAccountRole";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  fetchPatientBillingEnabled, listPatients, getPatient, createPatient, updatePatient, deletePatient,
  patientErrorText, patientName, PATIENT_NUMBER_RE, PATIENT_LABEL_MAX,
} from "@/lib/patientsApi";

const API = process.env.NEXT_PUBLIC_API_URL;

/** Shift time "HH:mm" or a 1970 ISO holding the wall time in UTC → "8:00 AM" */
const fmtShiftTime = (t) => {
  if (!t) return "";
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  let h, min;
  if (m && !String(t).includes("T")) { h = Number(m[1]); min = Number(m[2]); }
  else { const d = new Date(t); if (Number.isNaN(d.getTime())) return ""; h = d.getUTCHours(); min = d.getUTCMinutes(); }
  return `${((h + 11) % 12) + 1}:${String(min).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

const StatusBadge = ({ status }) => (
  <Badge variant="outline" className={status === "active"
    ? "border-green-200 text-green-700 dark:border-green-900 dark:text-green-400"
    : "text-muted-foreground"}>
    {status === "active" ? "Active" : "Inactive"}
  </Badge>
);

export default function Patients() {
  const { token } = useAuthStore();
  const { isAdmin, loading: roleLoading } = useAccountRole();

  const [enabled, setEnabled] = useState(null); // null = checking
  const [status, setStatus] = useState("active");
  const [q, setQ] = useState("");
  const [qApplied, setQApplied] = useState("");
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);

  const [form, setForm] = useState(null);         // { id?, patientNumber, label, status }
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const [toDelete, setToDelete] = useState(null);  // patient
  const [deleting, setDeleting] = useState(false);
  const [inUse, setInUse] = useState(false);       // delete answered PATIENT_IN_USE

  const [detail, setDetail] = useState(null);      // { patient, loading, data, error }

  // Setting on? (the page is hidden in the sidebar when off; this covers an old link)
  useEffect(() => {
    if (!token) return;
    fetchPatientBillingEnabled(API, token).then(setEnabled).catch(() => setEnabled(false));
  }, [token]);

  // Search: apply 300 ms after typing stops
  useEffect(() => {
    const t = setTimeout(() => setQApplied(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    if (!token || !enabled) return;
    setLoading(true);
    try {
      setRows(await listPatients(API, token, { status, q: qApplied }));
    } catch (e) {
      if (e.code === "PATIENT_BILLING_OFF") setEnabled(false);
      else toast.error(patientErrorText(e));
    } finally {
      setLoading(false);
    }
  }, [token, enabled, status, qApplied]);

  useEffect(() => { load(); }, [load]);

  // ── Add / edit ──
  const openAdd = () => { setFormError(""); setForm({ patientNumber: "", label: "", status: "active" }); };
  const openEdit = (p) => { setFormError(""); setForm({ id: p.id, patientNumber: p.patientNumber, label: p.label, status: p.status }); };
  const numberOk = PATIENT_NUMBER_RE.test((form?.patientNumber || "").trim());
  const labelOk = (form?.label || "").trim().length >= 1 && (form?.label || "").trim().length <= PATIENT_LABEL_MAX;

  const saveForm = async () => {
    if (!form || !numberOk || !labelOk || saving) return;
    setSaving(true); setFormError("");
    const body = { patientNumber: form.patientNumber.trim(), label: form.label.trim() };
    try {
      if (form.id) await updatePatient(API, token, form.id, { ...body, status: form.status });
      else await createPatient(API, token, body);
      toast.success(form.id ? "Patient saved" : "Patient added");
      setForm(null);
      load();
    } catch (e) {
      setFormError(patientErrorText(e));
    } finally {
      setSaving(false);
    }
  };

  // ── Active / inactive ──
  const setPatientStatus = async (p, next) => {
    try {
      await updatePatient(API, token, p.id, { status: next });
      toast.success(next === "active" ? "Patient set active" : "Patient set inactive");
      load();
      return true;
    } catch (e) {
      toast.error(patientErrorText(e));
      return false;
    }
  };

  // ── Delete (in-app confirm; in use → offer Set inactive) ──
  const confirmDelete = async () => {
    if (!toDelete || deleting) return;
    setDeleting(true);
    try {
      await deletePatient(API, token, toDelete.id);
      toast.success("Patient deleted");
      setToDelete(null);
      load();
    } catch (e) {
      if (e.code === "PATIENT_IN_USE") setInUse(true);
      else toast.error(patientErrorText(e));
    } finally {
      setDeleting(false);
    }
  };

  // ── Details: shift templates billed to the patient ──
  const openDetail = async (p) => {
    setDetail({ patient: p, loading: true, data: null, error: null });
    try {
      const data = await getPatient(API, token, p.id);
      setDetail({ patient: p, loading: false, data, error: null });
    } catch (e) {
      setDetail({ patient: p, loading: false, data: null, error: patientErrorText(e) });
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  if (enabled === null || roleLoading) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const header = (
    <div className="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 className="text-lg sm:text-2xl font-bold tracking-tight flex items-center gap-2">
          <Stethoscope className="h-6 w-6 text-orange-500" /> Patients
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Patients that shift templates bill to. Use a patient number and initials or a short name only.
          {!isAdmin && " View only."}
        </p>
      </div>
      {enabled && (
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : ""} /> Refresh
          </Button>
          {isAdmin && (
            <Button onClick={openAdd} className="bg-orange-500 hover:bg-orange-600 text-white gap-1.5">
              <Plus className="w-4 h-4" /> Add patient
            </Button>
          )}
        </div>
      )}
    </div>
  );

  if (!enabled) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
        {header}
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <p className="font-semibold">Patient billing is off</p>
            <p className="text-sm text-muted-foreground">
              {isAdmin
                ? <>Turn it on in <Link href="/dashboard/company/configurations?tab=trial-features" className="text-orange-600 hover:underline">Configurations → Trial Features</Link>.</>
                : "Ask an admin to turn it on in Configurations → Trial Features."}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <Toaster position="top-center" />
      {header}

      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <div className="space-y-1.5 flex-1 min-w-[14rem]">
              <Label htmlFor="pt-search" className="block text-xs font-medium text-muted-foreground">Search</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input id="pt-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Patient number or name" className="pl-8" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="block text-xs font-medium text-muted-foreground">Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                  <SelectItem value="all">All</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {rows === null ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-10">
              {qApplied ? "No patient matches." : status === "inactive" ? "No inactive patients." : "No patients yet."}
              {isAdmin && !qApplied && status !== "inactive" && " Add one to use it on shift templates."}
            </p>
          ) : (
            <div className="border rounded-md overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Patient #</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead className="text-right">Shifts</TableHead>
                    <TableHead>Status</TableHead>
                    {isAdmin && <TableHead className="text-right">Actions</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((p) => (
                    <TableRow key={p.id} className="cursor-pointer" onClick={() => openDetail(p)}>
                      <TableCell className="font-semibold tabular-nums">{p.patientNumber}</TableCell>
                      <TableCell>{p.label}</TableCell>
                      <TableCell className="text-right tabular-nums">{p.shiftCount ?? 0}</TableCell>
                      <TableCell><StatusBadge status={p.status} /></TableCell>
                      {isAdmin && (
                        <TableCell className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="sm" onClick={() => openEdit(p)} aria-label={`Edit ${patientName(p)}`}><Pencil className="w-4 h-4" /></Button>
                          <Button variant="ghost" size="sm" onClick={() => setPatientStatus(p, p.status === "active" ? "inactive" : "active")}>
                            {p.status === "active" ? "Set inactive" : "Set active"}
                          </Button>
                          <Button variant="ghost" size="sm" className="text-red-600 hover:text-red-700" onClick={() => { setInUse(false); setToDelete(p); }} aria-label={`Delete ${patientName(p)}`}>
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Add / edit ── */}
      <Dialog open={!!form} onOpenChange={(o) => { if (!o && !saving) setForm(null); }}>
        <DialogContent className="w-[92vw] sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit patient" : "Add patient"}</DialogTitle>
            <DialogDescription>Shift templates bill their hours to this patient.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="pt-number">Patient number</Label>
                <Input id="pt-number" value={form.patientNumber} maxLength={30}
                  onChange={(e) => setForm((f) => ({ ...f, patientNumber: e.target.value }))} placeholder="e.g. 1234" />
                {form.patientNumber && !numberOk && (
                  <p className="text-xs text-destructive">1–30 letters, numbers, - or _ only.</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pt-label">Name</Label>
                <Input id="pt-label" value={form.label} maxLength={PATIENT_LABEL_MAX}
                  onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} placeholder="e.g. Carlo C." />
                <p className="text-xs text-muted-foreground">
                  Use initials or a short name (e.g. Carlo C.). Don&apos;t enter full names or medical details.
                </p>
              </div>
              {form.id && (
                <div className="space-y-1.5">
                  <Label>Status</Label>
                  <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive: keeps its history, can&apos;t be picked for a shift</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              {formError && <p className="text-sm text-destructive">{formError}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" onClick={() => setForm(null)} disabled={saving}>Cancel</Button>
                <Button onClick={saveForm} disabled={saving || !numberOk || !labelOk} className="bg-orange-500 hover:bg-orange-600 text-white gap-2">
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {form.id ? "Save" : "Add patient"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Delete ── */}
      <Dialog open={!!toDelete} onOpenChange={(o) => { if (!o && !deleting) setToDelete(null); }}>
        <DialogContent className="w-[92vw] sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Trash2 className="w-4 h-4 text-red-600" /> Delete this patient?</DialogTitle>
            <DialogDescription>{toDelete && patientName(toDelete)}</DialogDescription>
          </DialogHeader>
          {inUse ? (
            <>
              <p className="text-sm text-neutral-600 dark:text-neutral-300">
                Shift templates still bill to this patient, so it can&apos;t be deleted. Set it inactive instead: it keeps
                its history and can&apos;t be picked for new shifts.
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" onClick={() => setToDelete(null)}>Cancel</Button>
                <Button className="bg-orange-500 hover:bg-orange-600 text-white"
                  onClick={async () => { if (await setPatientStatus(toDelete, "inactive")) setToDelete(null); }}>
                  Set inactive
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-neutral-600 dark:text-neutral-300">The patient is removed. This can&apos;t be undone.</p>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" onClick={() => setToDelete(null)} disabled={deleting}>Cancel</Button>
                <Button className="bg-red-600 hover:bg-red-700 text-white gap-2" onClick={confirmDelete} disabled={deleting}>
                  {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Delete patient
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Details: shift templates billed to the patient ── */}
      <Dialog open={!!detail} onOpenChange={(o) => { if (!o) setDetail(null); }}>
        <DialogContent className="w-[92vw] sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>{detail && patientName(detail.patient)}</DialogTitle>
            <DialogDescription>Shift templates that bill to this patient.</DialogDescription>
          </DialogHeader>
          {detail?.loading ? (
            <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
          ) : detail?.error ? (
            <p className="text-sm text-destructive">{detail.error}</p>
          ) : (detail?.data?.shifts || []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No shift templates use this patient yet.</p>
          ) : (
            <ul className="divide-y border rounded-md">
              {detail.data.shifts.map((sh) => (
                <li key={sh.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="font-medium truncate">{sh.shiftName || "Shift"}</span>
                  <span className="text-muted-foreground whitespace-nowrap">
                    {fmtShiftTime(sh.startTime)}{sh.endTime ? ` – ${fmtShiftTime(sh.endTime)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
