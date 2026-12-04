// components/Dashboard/DashboardContent/CompanyPanel/Punchlogs&Overtimes&Leaves/MileageReportExport.jsx
// BB-163 part 2: miles driven per employee per day, from the GPS route points, in one Excel file.
// The server builds it: GET /api/reports/mileage?from&to (max 31 days) &departmentId &employeeIds=a,b
// Admins: whole company; supervisors: their department + direct reports (server-side). Employees: 403.
// Opens on Employee Map with the page's department and employee; dates default to the last 7 days.
// GPS points are kept 90 days, so older days come back as "No GPS data" in the file.
"use client";

import { useEffect, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadServerReport } from "@/lib/reportDownload";

const ALL = "all";
const MAX_DAYS = 31;
const DEFAULT_DAYS = 7;
const dayDiff = (a, b) => (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000;
const shiftDay = (ymd, days) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
// Today in the company zone (YYYY-MM-DD); the browser's zone until the page knows the company's
const todayIn = (tz) => {
  try {
    return new Date().toLocaleDateString("en-CA", tz ? { timeZone: tz } : undefined);
  } catch {
    return new Date().toLocaleDateString("en-CA");
  }
};

export default function MileageReportExport({
  open, onOpenChange, API, token, tz, departments = [], roster = [], departmentId: pageDept, userId: pageUser,
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [departmentId, setDepartmentId] = useState(ALL);
  const [userId, setUserId] = useState(ALL);
  const [busy, setBusy] = useState(false);

  // Every time it opens: last 7 days, and the page's department / employee
  useEffect(() => {
    if (!open) return;
    const today = todayIn(tz);
    setTo(today);
    setFrom(shiftDay(today, -(DEFAULT_DAYS - 1)));
    setDepartmentId(pageDept || ALL);
    setUserId(pageUser && roster.some((e) => e.id === pageUser) ? pageUser : ALL);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const rangeError = !from || !to ? "Pick both dates."
    : from > to ? "From must be on or before To."
    : dayDiff(from, to) > MAX_DAYS - 1 ? `At most ${MAX_DAYS} days.`
    : null;

  const download = async () => {
    if (rangeError || busy) return;
    const params = new URLSearchParams({ from, to });
    if (departmentId !== ALL) params.set("departmentId", departmentId);
    if (userId !== ALL) params.set("employeeIds", userId);
    setBusy(true);
    try {
      const name = await downloadServerReport({
        apiUrl: API,
        token,
        path: `/api/reports/mileage?${params}`,
        fallbackFilename: `BizBuddy_Mileage_${from}_to_${to}.xlsx`,
      });
      toast.success(`Downloaded ${name}`);
      onOpenChange(false);
    } catch (e) {
      toast.error(e.message || "Couldn't build the mileage report");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <DialogContent className="w-[92vw] sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-green-700" /> Mileage report
          </DialogTitle>
          <DialogDescription>
            Miles per employee per day in one Excel file: a Summary sheet and a Daily sheet. The miles match the
            Routes map for each day.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="mr-from" className="text-xs">From</Label>
              <Input id="mr-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mr-to" className="text-xs">To</Label>
              <Input id="mr-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>
          {rangeError && <p className="text-xs text-destructive -mt-2">{rangeError}</p>}

          <div className="space-y-1">
            <Label className="text-xs">Department</Label>
            <Select value={departmentId} onValueChange={setDepartmentId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All departments</SelectItem>
                {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Employee</Label>
            <Select value={userId} onValueChange={setUserId}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All employees</SelectItem>
                {roster.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Based on GPS points (kept 90 days), so older days show as &ldquo;No GPS data&rdquo;. Up to {MAX_DAYS} days
            at a time. Times in the file are in the company time zone.
          </p>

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
