// components/Dashboard/DashboardContent/CompanyPanel/Settings/Company&AccsDeletion.jsx
"use client";
// BB-131: Configurations → Delete company (Danger zone), GitHub-style.
// The page no longer deletes anything. "Request deletion" sends a message to the BizBuddy team
// through the same endpoint as the website's Contact us form (POST /api/public/contact), with the
// company, its ID and who asked; the team confirms with the owner by email before deleting.
// The old DELETE /api/account/delete call was removed from the client (Carlo, 2026-12-04).
// If the message can't be sent, the dialog offers a pre-filled email instead.

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Mail } from "lucide-react";
import { toast, Toaster } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CONTACT_EMAIL, mailtoHref, sendContactRequest } from "@/lib/contactRequest";

const API = process.env.NEXT_PUBLIC_API_URL; // profile only; the request goes through lib/contactRequest
const CONFIRM_TEXT = "delete my company";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const requestText = ({ company, requester, email, reason }) => [
  "Sent from Configurations → Delete company.",
  "",
  `Company: ${company?.name || "—"}`,
  `Company ID: ${company?.id || "—"}`,
  `Requested by: ${requester || "—"} <${email}>`,
  `Sent: ${new Date().toISOString()}`,
  "",
  "Reason:",
  reason?.trim() || "(none given)",
  "",
  "Please confirm with the company owner before deleting anything.",
].join("\n");

export default function CompanyAndAccsDeletion({ embedded = false } = {}) {
  const { token } = useAuthStore();
  const [me, setMe] = useState(null); // { company, name, email }
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);
  const startedAt = useRef(Date.now()); // the contact endpoint's "too fast" check

  useEffect(() => {
    if (!token) return;
    fetch(`${API}/api/account/profile`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((j) => {
        const d = j?.data || {};
        const name = [d.profile?.firstName, d.profile?.lastName].filter(Boolean).join(" ");
        setMe({ company: d.company || null, name, email: d.user?.email || "" });
      })
      .catch(() => setMe({ company: null, name: "", email: "" }));
  }, [token]);

  const openDialog = () => {
    setEmail(me?.email || "");
    setReason("");
    setConfirm("");
    setFailed(false);
    setOpen(true);
  };

  const emailOk = EMAIL_RE.test(email.trim());
  const ready = emailOk && confirm.trim().toLowerCase() === CONFIRM_TEXT && !sending;
  const subject = `Company deletion request: ${me?.company?.name || "my company"}`;
  const message = requestText({ company: me?.company, requester: me?.name, email: email.trim(), reason });
  const mailto = mailtoHref(subject, message);

  const send = async () => {
    if (!ready) return;
    setSending(true);
    setFailed(false);
    try {
      await sendContactRequest({
        name: me?.name, email: email.trim(), company: me?.company?.name, subject, body: message, startedAt: startedAt.current,
      });
      setSent(true);
      setOpen(false);
      toast.success("Deletion request sent");
    } catch {
      setFailed(true);
    }
    setSending(false);
  };

  return (
    <div className={embedded ? "space-y-6" : "p-4 sm:p-6 max-w-5xl mx-auto space-y-6"}>
      <Toaster position="top-center" />
      {!embedded && <h2 className="text-2xl font-semibold">Delete company</h2>}

      <section className="rounded-md border border-red-300 dark:border-red-900 divide-y divide-red-200 dark:divide-red-900/60">
        <div className="space-y-3 px-4 py-4">
          <div>
            <p className="font-semibold">Delete this company</p>
            <p className="text-sm text-muted-foreground mt-0.5">
              Removes {me?.company?.name ? <strong className="text-foreground">{me.company.name}</strong> : "the company"} and
              everything in it: employee accounts, punches, schedules, leave, payroll records, settings and the subscription.
              It can&apos;t be undone. Send a request and our team will confirm with you by email before anything is deleted.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={openDialog}
            disabled={sent}
            className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            {sent ? "Request sent" : "Request deletion"}
          </Button>
        </div>
        {sent && (
          <div className="flex items-start gap-2 px-4 py-3 text-sm">
            <CheckCircle2 className="h-4 w-4 mt-0.5 text-green-600 shrink-0" />
            <span>
              Your request is with the BizBuddy team. We&apos;ll reply to <strong>{email.trim()}</strong> to confirm before
              deleting anything. Nothing has changed yet: the company keeps working until then.
            </span>
          </div>
        )}
      </section>

      <Dialog open={open} onOpenChange={(o) => { if (!sending) setOpen(o); }}>
        <DialogContent className="w-[92vw] sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600" /> Request company deletion
            </DialogTitle>
            <DialogDescription>
              This sends a request to the BizBuddy team. Nothing is deleted now; we&apos;ll confirm with you by email first.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-md border px-3 py-2 text-sm">
              <span className="text-muted-foreground">Company:</span> <strong>{me?.company?.name || "—"}</strong>
              {me?.company?.id && <span className="block text-xs text-muted-foreground font-mono mt-0.5">{me.company.id}</span>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="del-email" className="text-xs">Reply to</Label>
              <Input id="del-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com"
                className={email && !emailOk ? "border-destructive" : ""} />
              {email && !emailOk && <p className="text-xs text-destructive">Enter a valid email address.</p>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="del-reason" className="text-xs">Reason (optional)</Label>
              <Textarea id="del-reason" rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)}
                placeholder="Tell us why, or anything we should know first." />
            </div>
            <div className="space-y-1">
              <Label htmlFor="del-confirm" className="text-xs">
                Type <strong>{CONFIRM_TEXT}</strong> to confirm
              </Label>
              <Input id="del-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={CONFIRM_TEXT} autoComplete="off" />
            </div>
            {failed && (
              <div className="rounded-md border border-red-200 dark:border-red-900 px-3 py-2 text-sm space-y-1">
                <p className="text-destructive">We couldn&apos;t send the request right now.</p>
                <a href={mailto} className="inline-flex items-center gap-1.5 font-medium text-orange-600 hover:underline">
                  <Mail className="h-4 w-4" /> Email it to {CONTACT_EMAIL} instead
                </a>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={sending}>Cancel</Button>
            <Button onClick={send} disabled={!ready} className="bg-red-600 hover:bg-red-700 text-white gap-1.5">
              {sending && <Loader2 className="h-4 w-4 animate-spin" />} Send request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
