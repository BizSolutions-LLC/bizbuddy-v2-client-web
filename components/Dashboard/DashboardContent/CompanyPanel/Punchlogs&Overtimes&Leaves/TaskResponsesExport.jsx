// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/TaskResponsesExport.jsx
// BB-156: every clock-out questionnaire answer in one Excel file (like Google Forms' Responses tab).
// The server builds it: GET /api/task-report-forms/responses/export
//   ?from&to (company-zone punch dates, max 366 days) &formId &departmentId &userId &status=all|submitted|incomplete
// Admins: whole company; supervisors: their department + direct reports (server-side). Employees: 403.
// Opens with the Employee Report page's filters; the page filters departments by name and employees by free
// text, so those are mapped to ids here (department via /api/departments; employee only when the search
// matches exactly one person — otherwise everyone the user may see).
"use client";

import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadServerReport } from "@/lib/reportDownload";
import { listForms } from "@/lib/taskReportFormsApi";

const ALL = "all";
const MAX_DAYS = 366;
const dayDiff = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000;

export default function TaskResponsesExport({ open, onOpenChange, API, token, range, department, search, reports }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [formId, setFormId] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [forms, setForms] = useState(null);       // [{ id, name, status }]
  const [deptIds, setDeptIds] = useState(null);   // { [name]: id }
  const [busy, setBusy] = useState(false);

  // Start from the page's dates every time it opens
  useEffect(() => {
    if (!open) return;
    setFrom(range?.from || "");
    setTo(range?.to || "");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Questionnaires (active + archived: old answers count too) and department ids, once
  useEffect(() => {
    if (!open || !token) return;
    if (!forms) {
      listForms(API, token, "all")
        .then(({ data }) => setForms(data || []))
        .catch(() => setForms([]));
    }
    if (!deptIds && department && department !== ALL) {
      fetch(`${API}/api/departments`, { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const list = Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
          setDeptIds(Object.fromEntries(list.map((d) => [d.name, d.id])));
        })
        .catch(() => setDeptIds({}));
    }
  }, [open, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const departmentId = department && department !== ALL ? deptIds?.[department] || null : null;

  // Employee: only when the search box matches exactly one person in the list
  const person = useMemo(() => {
    const q = (search || "").trim().toLowerCase();
    if (!q) return null;
    const people = new Map();
    (reports || []).forEach((r) => {
      const e = r.employee;
      if (!e?.id) return;
      if (`${e.name || ""} ${e.employeeId || ""}`.toLowerCase().includes(q)) people.set(e.id, e);
    });
    return people.size === 1 ? [...people.values()][0] : { many: people.size };
  }, [search, reports]);
  const userId = person && !person.many ? person.id : null;

  const rangeError = !from || !to ? "Pick both dates."
    : from > to ? "From must be on or before To."
    : dayDiff(from, to) > MAX_DAYS - 1 ? `At most ${MAX_DAYS} days.`
    : null;

  const download = async () => {
    if (rangeError || busy) return;
    const params = new URLSearchParams({ from, to, status });
    if (formId !== ALL) params.set("formId", formId);
    if (departmentId) params.set("departmentId", departmentId);
    if (userId) params.set("userId", userId);
    setBusy(true);
    try {
      const name = await downloadServerReport({
        apiUrl: API,
        token,
        path: `/api/task-report-forms/responses/export?${params}`,
        fallbackFilename: `BizBuddy_Questionnaire_Responses_${from}_to_${to}.xlsx`,
      });
      toast.success(`Downloaded ${name}`);
      onOpenChange(false);
    } catch (e) {
      toast.error(e.message || "Couldn't build the spreadsheet");
    } finally {
      setBusy(false);
    }
  };

  const deptNote = !department || department === ALL ? "All departments"
    : departmentId ? department
    : deptIds ? `All departments (couldn't match "${department}")` : "…";
  const personNote = !search?.trim() ? "All employees"
    : userId ? `${person.name}${person.employeeId ? ` (${person.employeeId})` : ""}`
    : person?.many > 1 ? `All employees (the search matches ${person.many} people; it only filters the list)`
    : "All employees (the search matches no one in the list)";

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="w-[92vw] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-green-700" /> Download questionnaire responses
          </DialogTitle>
          <DialogDescription>
            Every clock-out questionnaire answer in one Excel file: a Summary sheet, then one sheet per questionnaire.
            It opens in Excel or Google Sheets.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="rx-from" className="text-xs">From</Label>
              <Input id="rx-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rx-to" className="text-xs">To</Label>
              <Input id="rx-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
          {rangeError && <p className="text-xs text-destructive -mt-2">{rangeError}</p>}

          <div className="space-y-1">
            <Label className="text-xs">Questionnaire</Label>
            <Select value={formId} onValueChange={setFormId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All questionnaires</SelectItem>
                {(forms || []).map((f) => (
                  <SelectItem key={f.id} value={f.id}>{f.name}{f.status === "archived" ? " (archived)" : ""}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Submitted and incomplete</SelectItem>
                <SelectItem value="submitted">Submitted only</SelectItem>
                <SelectItem value="incomplete">Incomplete only</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">Open drafts are never included.</p>
          </div>

          <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs rounded-md border p-2.5">
            <dt className="text-muted-foreground">Department</dt><dd>{deptNote}</dd>
            <dt className="text-muted-foreground">Employee</dt><dd>{personNote}</dd>
          </dl>
          <p className="text-[11px] text-muted-foreground -mt-2">From the page's filters. Times in the file are in the company time zone.</p>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
            <Button onClick={download} disabled={busy || Boolean(rangeError)} className="bg-orange-500 hover:bg-orange-600 text-white gap-2">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
              {busy ? "Building…" : "Download Excel"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
