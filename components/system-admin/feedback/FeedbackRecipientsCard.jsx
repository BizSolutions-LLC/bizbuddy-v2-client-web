// components/system-admin/feedback/FeedbackRecipientsCard.jsx
//
// BB-112: "Email new reports to" on the Feedback page — who gets the team email for each new report.
// GET /api/system-admin/feedback/recipients → { emails: [{ email, addedBy, addedAt }], usingDefault, warning }
// PUT /api/system-admin/feedback/recipients { emails: [...] } replaces the whole list ([] clears it).
// Every system admin can save. Errors (400 INVALID_EMAILS / TOO_MANY_EMAILS) show under the field.

"use client";

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { systemAdminFetch } from "@/lib/systemAdminFetch";
import { useSystemAdminSection, formatDateTime } from "@/components/system-admin/shared";

const PATH = "/api/system-admin/feedback/recipients";
const MAX_EMAILS = 20;

const norm = (s) => String(s || "").trim().toLowerCase();
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

export default function FeedbackRecipientsCard() {
  const section = useSystemAdminSection(PATH);
  const [saved, setSaved] = useState(null);  // the last data from GET or PUT
  const [chips, setChips] = useState([]);    // the field's addresses
  const [draft, setDraft] = useState("");    // text not yet turned into a chip
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Fill the field from the server (on load and after Refresh)
  useEffect(() => {
    if (!section.data) return;
    setSaved(section.data);
    setChips((section.data.emails || []).map((e) => e.email));
    setDraft("");
    setError("");
  }, [section.data]);

  const data = saved || section.data;
  const savedEmails = (data?.emails || []).map((e) => e.email);
  const pending = draft.split(/[\s,;]+/).map(norm).filter(Boolean);
  const next = [...new Set([...chips, ...pending])];
  const dirty = !sameList(next, savedEmails);
  const addedByOf = (email) => (data?.emails || []).find((e) => e.email === email);

  // Typed text becomes chips on Enter, comma, space, semicolon or leaving the field
  const commitDraft = () => {
    if (!pending.length) { setDraft(""); return; }
    setChips((c) => [...new Set([...c, ...pending])]);
    setDraft("");
    setError("");
  };

  const onKeyDown = (e) => {
    if (["Enter", ",", ";", " "].includes(e.key)) {
      e.preventDefault();
      commitDraft();
    } else if (e.key === "Backspace" && !draft && chips.length) {
      setChips((c) => c.slice(0, -1));
    }
  };

  const save = async () => {
    if (next.length > MAX_EMAILS) { setError(`At most ${MAX_EMAILS} emails.`); return; }
    setSaving(true);
    setError("");
    try {
      const json = await systemAdminFetch(PATH, { method: "PUT", body: { emails: next } });
      toast.success(json.message || "Saved.");
      setSaved(json.data);
      setChips((json.data?.emails || []).map((e) => e.email));
      setDraft("");
    } catch (err) {
      setError(err.message || "Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardContent className="pt-6 space-y-2">
        <label htmlFor="fb-recipients" className="text-sm font-medium">Email new reports to</label>
        {section.error && !data ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 p-3">
            <p className="text-sm text-red-700">{section.error}</p>
            <Button size="sm" variant="outline" onClick={() => section.reload()}>Retry</Button>
          </div>
        ) : !data ? (
          <Skeleton className="h-10 w-full" />
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <div
                className="flex min-h-10 flex-1 flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1.5 focus-within:ring-1 focus-within:ring-ring"
                onClick={() => document.getElementById("fb-recipients")?.focus()}
              >
                {chips.map((email) => {
                  const who = addedByOf(email);
                  return (
                    <span
                      key={email}
                      title={who?.addedBy ? `Added by ${who.addedBy}${who.addedAt ? ` · ${formatDateTime(who.addedAt)}` : ""}` : who ? undefined : "Not saved yet"}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${who ? "border-border bg-muted" : "border-dashed border-border"}`}
                    >
                      {email}
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setChips((c) => c.filter((x) => x !== email)); setError(""); }}
                        className="rounded text-muted-foreground hover:text-foreground"
                        aria-label={`Remove ${email}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
                <input
                  id="fb-recipients"
                  type="email"
                  value={draft}
                  onChange={(e) => { setDraft(e.target.value); setError(""); }}
                  onKeyDown={onKeyDown}
                  onBlur={commitDraft}
                  onPaste={(e) => {
                    // A pasted list ("a@x.com, b@y.com") becomes chips at once
                    const text = e.clipboardData.getData("text");
                    if (/[\s,;]/.test(text.trim())) {
                      e.preventDefault();
                      const add = text.split(/[\s,;]+/).map(norm).filter(Boolean);
                      setChips((c) => [...new Set([...c, ...add])]);
                      setError("");
                    }
                  }}
                  placeholder={chips.length ? "" : "jane@example.com, support@example.com"}
                  className="min-w-[12rem] flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                />
              </div>
              <Button onClick={save} disabled={saving || !dirty} className="shrink-0">
                {saving && <Loader2 className="animate-spin" />} Save
              </Button>
            </div>
            {error ? (
              <p className="text-xs text-red-600">{error}</p>
            ) : data.warning && !next.length ? (
              <p className="text-xs text-red-600 dark:text-red-400">Nobody receives the feedback email.</p>
            ) : data.usingDefault && !next.length ? (
              <p className="text-xs text-muted-foreground">Nobody added yet: going to the server&apos;s default address.</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                One email per address for each new report. Up to {MAX_EMAILS}.{dirty ? " Not saved yet." : ""}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
