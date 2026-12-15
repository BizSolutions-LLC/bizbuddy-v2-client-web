// app/system-admin/feedback/page.jsx
//
// BB-112: Feedback — every in-app "Send Feedback" report, newest first.
// GET /api/system-admin/feedback (filters, summary by status / category, paged items).
// Dates are Los Angeles days on the received (server) time. Opening a row goes to
// /system-admin/feedback/:id — the team email links to that same path, keep it.

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Image as ImageIcon, RefreshCw } from "lucide-react";
import { Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSystemAdminSection, useCompanyOptions, formatDateTime, formatNumber } from "@/components/system-admin/shared";
import {
  CATEGORY_OPTIONS,
  STATUS_OPTIONS,
  FeedbackStatusBadge,
  CategoryText,
  humanize,
} from "@/components/system-admin/feedback/format";
import FeedbackRecipientsCard from "@/components/system-admin/feedback/FeedbackRecipientsCard";

const PAGE_SIZE = 50;
const ANY = "any";

const defaultFilters = () => ({ from: "", to: "", companyId: "", category: "", status: "", q: "" });

// Only the filters that are set — the server treats every one as optional
const toQuery = (f) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ""));

export default function FeedbackPage() {
  const router = useRouter();
  const companies = useCompanyOptions();
  const [form, setForm] = useState(defaultFilters);
  const [applied, setApplied] = useState(defaultFilters);
  const [formError, setFormError] = useState("");
  const [page, setPage] = useState(1);

  const section = useSystemAdminSection("/api/system-admin/feedback", { ...toQuery(applied), page, pageSize: PAGE_SIZE });
  const data = section.data;
  const items = data?.items || [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / (data?.pageSize || PAGE_SIZE)));
  const byStatus = data?.summary?.byStatus;
  const byCategory = data?.summary?.byCategory;

  const setField = (key, value) => { setForm((f) => ({ ...f, [key]: value })); setFormError(""); };

  const apply = (next = form) => {
    if (next.from && next.to && next.from > next.to) { setFormError("The start date is after the end date."); return; }
    setFormError("");
    setPage(1);
    setApplied({ ...next, q: next.q.trim() });
  };

  const reset = () => {
    const d = defaultFilters();
    setForm(d);
    apply(d);
  };

  // Clicking a status count filters by it (click again to clear)
  const filterStatus = (status) => {
    const next = { ...form, status: form.status === status ? "" : status };
    setForm(next);
    apply(next);
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-8 space-y-6">
      <Toaster position="top-right" richColors />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-neutral-900 mb-1">Feedback</h1>
          <p className="text-sm text-neutral-600">
            Reports sent from the in-app Send Feedback panel. The addresses below get an email for each new one.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => section.reload()} disabled={section.loading}>
          <RefreshCw className={section.loading ? "animate-spin" : ""} /> Refresh
        </Button>
      </div>

      {/* Who gets the team email for each new report */}
      <FeedbackRecipientsCard />

      {/* Filters */}
      <Card>
        <CardContent className="pt-6">
          <form
            onSubmit={(e) => { e.preventDefault(); apply(); }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="fb-from">Received from (LA)</Label>
              <Input id="fb-from" type="date" value={form.from} max={form.to || undefined} onChange={(e) => setField("from", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fb-to">To (LA)</Label>
              <Input id="fb-to" type="date" value={form.to} min={form.from || undefined} onChange={(e) => setField("to", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Company</Label>
              <Select value={form.companyId || ANY} onValueChange={(v) => setField("companyId", v === ANY ? "" : v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>All companies</SelectItem>
                  {companies.map((c) => (
                    <SelectItem key={c.companyId} value={c.companyId}>{c.companyName || c.companyId}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select value={form.category || ANY} onValueChange={(v) => setField("category", v === ANY ? "" : v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>All categories</SelectItem>
                  {CATEGORY_OPTIONS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}{byCategory ? ` (${formatNumber(byCategory[c.value] ?? 0)})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={form.status || ANY} onValueChange={(v) => setField("status", v === ANY ? "" : v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY}>All statuses</SelectItem>
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="fb-q">Search title, description or page</Label>
              <Input id="fb-q" value={form.q} onChange={(e) => setField("q", e.target.value)} placeholder="Clock-out, /dashboard/company/cutoff, #123…" />
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
              {formError && <p className="text-sm text-red-600">{formError}</p>}
              <div className="ml-auto flex gap-2">
                <Button type="button" variant="outline" onClick={reset}>Reset</Button>
                <Button type="submit">Apply</Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Status counts (for the current filters); click one to filter by it */}
      <Card>
        <CardContent className="pt-6 grid grid-cols-3 gap-4">
          {STATUS_OPTIONS.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => filterStatus(s.value)}
              className={`text-left rounded-md -m-2 p-2 hover:bg-muted ${applied.status === s.value ? "bg-muted" : ""}`}
            >
              <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
              <p className={`text-2xl font-semibold ${s.value === "open" && byStatus?.open > 0 ? "text-orange-600" : ""}`}>
                {section.loading && !byStatus ? "…" : formatNumber(byStatus?.[s.value] ?? 0)}
              </p>
            </button>
          ))}
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">
            Reports
            {data && <span className="ml-2 text-sm font-normal text-muted-foreground">{formatNumber(total)}</span>}
          </CardTitle>
          {section.loading && <RefreshCw className="w-4 h-4 animate-spin text-muted-foreground" />}
        </CardHeader>
        <CardContent>
          {section.error ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3">
              <p className="text-sm text-red-700">{section.error}</p>
              <Button size="sm" variant="outline" onClick={() => section.reload()}>
                <RefreshCw /> Retry
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Received</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Sent by</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.length === 0 && !section.loading ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-muted-foreground py-10">
                        No feedback matches these filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    items.map((r) => (
                      <TableRow
                        key={r.id}
                        onClick={() => router.push(`/system-admin/feedback/${r.id}`)}
                        className="cursor-pointer align-top"
                      >
                        <TableCell className="text-sm font-medium tabular-nums whitespace-nowrap">#{r.logNumber}</TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDateTime(r.receivedAt)}</TableCell>
                        <TableCell className="text-sm whitespace-nowrap"><CategoryText category={r.category} label={r.categoryLabel} /></TableCell>
                        <TableCell className="text-sm max-w-[24rem]">
                          <p className="flex items-center gap-1.5 font-medium">
                            <span className="truncate" title={r.title || ""}>{r.title || "—"}</span>
                            {r.hasScreenshot && (
                              <ImageIcon className="w-3.5 h-3.5 shrink-0 text-muted-foreground" aria-label="Has a screenshot" title="Has a screenshot" />
                            )}
                          </p>
                          {r.descriptionPreview && (
                            <p className="text-xs text-muted-foreground truncate" title={r.descriptionPreview}>{r.descriptionPreview}</p>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{r.company?.name || "—"}</TableCell>
                        <TableCell className="text-sm">
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            {r.submitter?.accountRemoved ? <span className="text-muted-foreground">Account removed</span> : (r.submitter?.name || r.submitter?.email || "—")}
                            {r.submitter?.isBBuddy && <Badge variant="outline" className="text-[10px]">B. BUDDY</Badge>}
                          </span>
                          {r.submitter?.role && !r.submitter?.accountRemoved && (
                            <p className="text-xs text-muted-foreground">{humanize(r.submitter.role)}</p>
                          )}
                        </TableCell>
                        <TableCell><FeedbackStatusBadge status={r.status} label={r.statusLabel} /></TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}

          <div className="flex items-center justify-between pt-4">
            <span className="text-xs text-muted-foreground">Page {page} of {pages}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1 || section.loading} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft /> Prev
              </Button>
              <Button variant="outline" size="sm" disabled={page >= pages || section.loading} onClick={() => setPage((p) => p + 1)}>
                Next <ChevronRight />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
