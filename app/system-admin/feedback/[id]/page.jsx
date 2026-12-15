// app/system-admin/feedback/[id]/page.jsx
//
// BB-112: one feedback report, complete. The team email's "Open in System Admin"
// button links here, so keep this path.
// GET   /api/system-admin/feedback/:id          → everything about the report
// PATCH /api/system-admin/feedback/:id {status} → open | in_progress | resolved
// The description is shown as plain text (line breaks kept), never as HTML.
// Role, department and account status are the sender's CURRENT values, labelled "now".

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Toaster, toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { systemAdminFetch } from "@/lib/systemAdminFetch";
import { useSystemAdminSection, formatDateTime } from "@/components/system-admin/shared";
import {
  STATUS_OPTIONS,
  FeedbackStatusBadge,
  CategoryText,
  humanize,
} from "@/components/system-admin/feedback/format";

// The device clock is only worth flagging past 2 minutes (network time is a few seconds)
const CLOCK_OFF_LIMIT_S = 120;

export default function FeedbackDetailPage() {
  const { id } = useParams();
  const section = useSystemAdminSection(`/api/system-admin/feedback/${id}`);
  const [saved, setSaved] = useState(null); // the detail the PATCH returned, until the next load
  const [saving, setSaving] = useState(false);
  const f = saved?.id === id ? saved : section.data;

  const changeStatus = async (status) => {
    if (!f || status === f.status || saving) return;
    setSaving(true);
    try {
      const json = await systemAdminFetch(`/api/system-admin/feedback/${id}`, { method: "PATCH", body: { status } });
      setSaved(json.data);
      toast.success(json.message || "Status changed.");
    } catch (err) {
      toast.error(err.message || "Couldn't change the status.");
    } finally {
      setSaving(false);
    }
  };

  const reload = () => { setSaved(null); section.reload(); };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-8 space-y-6">
      <Toaster position="top-right" richColors />

      <Link href="/system-admin/feedback" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="w-4 h-4" /> All feedback
      </Link>

      {section.error && !f ? (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3">
              <p className="text-sm text-red-700">{section.error}</p>
              <Button size="sm" variant="outline" onClick={reload}>
                <RefreshCw /> Retry
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : !f ? (
        <div className="space-y-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <>
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="font-medium text-foreground tabular-nums">#{f.logNumber}</span>
                <span>·</span>
                <CategoryText category={f.category} label={f.categoryLabel} />
                <FeedbackStatusBadge status={f.status} label={f.statusLabel} />
              </p>
              <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100 break-words">{f.title || "(no title)"}</h1>
            </div>
            <div className="flex items-center gap-2">
              <Select value={f.status} onValueChange={changeStatus} disabled={saving}>
                <SelectTrigger className="w-40" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {saving && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
              <Button variant="outline" size="sm" onClick={reload} disabled={section.loading}>
                <RefreshCw className={section.loading ? "animate-spin" : ""} /> Refresh
              </Button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {/* Left: what was reported */}
            <div className="space-y-6 min-w-0">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Description</CardTitle></CardHeader>
                <CardContent>
                  {/* Plain text: React escapes it, pre-wrap keeps the sender's line breaks */}
                  <p className="text-sm whitespace-pre-wrap break-words">{f.description || "—"}</p>
                </CardContent>
              </Card>

              <ScreenshotCard shot={f.screenshot} onReload={reload} />

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Page</CardTitle></CardHeader>
                <CardContent className="text-sm space-y-1">
                  {f.page?.url ? (
                    <a href={f.page.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-orange-700 hover:underline dark:text-orange-400">
                      {f.page.path || f.page.url} <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  ) : (
                    <p className="break-all">{f.page?.path || "—"}</p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Device</CardTitle></CardHeader>
                <CardContent>
                  <Fields>
                    <Field label="Browser">{f.device?.browser}</Field>
                    <Field label="OS">{f.device?.os}</Field>
                    <Field label="Device">{f.device?.device}</Field>
                    <Field label="Screen">{f.device?.screenResolution}</Field>
                  </Fields>
                  {f.device?.userAgent && <p className="mt-3 font-mono text-[11px] text-muted-foreground break-all">{f.device.userAgent}</p>}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Request</CardTitle></CardHeader>
                <CardContent>
                  {!f.request?.matched ? (
                    <p className="text-sm text-muted-foreground">Not in the request log: it&apos;s older than the log keeps.</p>
                  ) : (
                    <>
                      <Fields>
                        <Field label="At">{formatDateTime(f.request.at)}</Field>
                        <Field label="Response">{f.request.statusCode}</Field>
                        <Field label="IP address"><span className="font-mono text-xs">{f.request.ipAddress || "—"}</span></Field>
                        <Field label="Via B. Buddy">{f.request.viaBBuddy ? "Yes" : "No"}</Field>
                      </Fields>
                      {f.request.ambiguous && (
                        <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
                          This person sent two reports within 2 minutes, so the IP address and staff member may belong to the other one.
                        </p>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Right: who, when, where it went */}
            <div className="space-y-6 min-w-0">
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Company</CardTitle></CardHeader>
                <CardContent className="text-sm space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {f.company?.name || "—"}
                    {f.company && f.company.isActive === false && <Badge variant="outline" className="text-[10px]">RETIRED</Badge>}
                  </p>
                  {f.company?.timeZone && <p className="text-xs text-muted-foreground">{f.company.timeZone}</p>}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Sent by</CardTitle></CardHeader>
                <CardContent className="text-sm space-y-3">
                  {f.submitter?.accountRemoved ? (
                    <p className="text-muted-foreground">Account removed</p>
                  ) : (
                    <>
                      <div>
                        <p className="flex flex-wrap items-center gap-2 font-medium">
                          {f.submitter?.name || "—"}
                          {f.submitter?.isBBuddy && <Badge variant="outline" className="text-[10px]">B. BUDDY</Badge>}
                        </p>
                        {f.submitter?.email && <p className="text-xs text-muted-foreground break-all">{f.submitter.email}</p>}
                      </div>
                      <Fields>
                        <Field label="Role (now)">{humanize(f.submitter?.role)}</Field>
                        <Field label="Department (now)">{f.submitter?.department?.name}</Field>
                        <Field label="Account (now)">{humanize(f.submitter?.accountStatus)}</Field>
                      </Fields>
                      {f.submitter?.isBBuddy && (
                        <div className="border-t border-border pt-3">
                          <p className="text-xs text-muted-foreground">Support staff member (from the request log)</p>
                          <p>
                            {f.submitter.supportAgent
                              ? `${f.submitter.supportAgent.name || "Unknown name"}${f.submitter.supportAgent.code ? ` · ${f.submitter.supportAgent.code}` : ""}`
                              : <span className="text-muted-foreground">Unknown: the request log no longer has this request</span>}
                          </p>
                        </div>
                      )}
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Times</CardTitle></CardHeader>
                <CardContent className="text-sm space-y-3">
                  <div>
                    <p className="text-xs text-muted-foreground">Received (server clock)</p>
                    <p>{f.times?.receivedAtCompany || formatDateTime(f.times?.receivedAt)}</p>
                    {f.times?.receivedAtTeam && f.times.receivedAtTeam !== f.times.receivedAtCompany && (
                      <p className="text-xs text-muted-foreground">{f.times.receivedAtTeam}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Sender&apos;s device clock</p>
                    <p>{f.times?.submittedAtBrowser ? formatDateTime(f.times.submittedAtBrowser) : "—"} <span className="text-xs text-muted-foreground">(your time zone)</span></p>
                    <ClockOff seconds={f.times?.browserClockOffBySeconds} />
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Last status change</p>
                    <p>{formatDateTime(f.times?.lastChangedAt)}</p>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-base">Notifications</CardTitle></CardHeader>
                <CardContent className="text-sm space-y-2">
                  {(f.notifications?.emails || []).length === 0 ? (
                    <p className="text-muted-foreground">No team email was logged for this report.</p>
                  ) : (
                    f.notifications.emails.map((e) => (
                      <div key={e.id || e.sentAt} className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-all">{e.to || "—"}</p>
                          <p className="text-xs text-muted-foreground">{formatDateTime(e.sentAt)}</p>
                        </div>
                        <span className={`text-xs font-medium ${e.status === "failed" ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>
                          {e.status === "failed" ? "Failed" : humanize(e.status)}
                        </span>
                      </div>
                    ))
                  )}
                  <p className="text-xs text-muted-foreground border-t border-border pt-2">
                    Webhook: {f.notifications?.webhookConfigured ? "set up" : "not set up"}
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// BB-112: the screenshot (system admins only). The signed url works for 5 minutes and is never
// cached here: after it expires, Reload fetches the detail again for a fresh one.
const SOURCE_LABEL = { capture: "Captured from the page", upload: "Uploaded", paste: "Pasted" };

function ScreenshotCard({ shot, onReload }) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    setExpired(false);
    if (!shot?.urlExpiresAt) return;
    const left = new Date(shot.urlExpiresAt).getTime() - Date.now();
    if (left <= 0) { setExpired(true); return; }
    const t = setTimeout(() => setExpired(true), left);
    return () => clearTimeout(t);
  }, [shot?.url, shot?.urlExpiresAt]);

  const meta = shot?.attached
    ? [
        shot.source && (SOURCE_LABEL[shot.source] || shot.source),
        shot.width && shot.height && `${shot.width}×${shot.height}`,
        shot.bytes && `${Math.max(1, Math.round(shot.bytes / 1024))} KB`,
        shot.capturedAt && `taken ${formatDateTime(shot.capturedAt)}`,
      ].filter(Boolean).join(" · ")
    : "";

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Screenshot</CardTitle></CardHeader>
      <CardContent className="text-sm space-y-2">
        {!shot?.attached ? (
          <p className="text-muted-foreground">No screenshot</p>
        ) : shot.status === "expired" ? (
          <p className="text-muted-foreground">Deleted after 90 days</p>
        ) : shot.status !== "available" || !shot.url ? (
          <p className="text-muted-foreground">Can&apos;t be shown right now</p>
        ) : expired ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-muted-foreground">The image link has expired (links last 5 minutes).</p>
            <Button size="sm" variant="outline" onClick={onReload}><RefreshCw /> Reload</Button>
          </div>
        ) : (
          <a href={shot.url} target="_blank" rel="noopener noreferrer" title="Open full size in a new tab" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={shot.url}
              alt="Screenshot sent with this report"
              referrerPolicy="no-referrer"
              className="max-h-[28rem] w-auto max-w-full rounded-md border border-border"
            />
          </a>
        )}
        {shot?.attached && (
          <p className="text-xs text-muted-foreground">
            {meta}{meta && shot.deletesAt ? " · " : ""}{shot.deletesAt && `Kept until ${formatDateTime(shot.deletesAt)}`}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function Fields({ children }) {
  return <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">{children}</dl>;
}

function Field({ label, children }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="break-words">{children ?? "—"}</dd>
    </>
  );
}

// Positive = the server received it later than the device says it was sent → device clock behind
function ClockOff({ seconds }) {
  if (seconds == null || Math.abs(seconds) <= CLOCK_OFF_LIMIT_S) return null;
  const min = Math.round(Math.abs(seconds) / 60);
  return (
    <p className="text-xs text-amber-700 dark:text-amber-400">
      Device clock off by {min} min ({seconds > 0 ? "behind" : "ahead"})
    </p>
  );
}
