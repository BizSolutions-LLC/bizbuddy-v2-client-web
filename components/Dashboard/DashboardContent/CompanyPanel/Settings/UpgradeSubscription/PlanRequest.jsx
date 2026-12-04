// components/Dashboard/DashboardContent/CompanyPanel/Settings/UpgradeSubscription/PlanRequest.jsx
"use client";
// BB-131: plan changes are requested, not paid by card here (Carlo, 2026-12-04: moving away from
// in-app card payments). Sends the request to the BizBuddy team through the Contact us endpoint
// (lib/contactRequest) with a clear subject; if that fails, a pre-filled email is offered.
// The team changes the plan and handles billing with the company directly.

import { useRef, useState } from "react";
import { ArrowRight, Loader2, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CONTACT_EMAIL, mailtoHref, sendContactRequest } from "@/lib/contactRequest";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const price = (n) => {
  const v = Number(n || 0);
  return v === 0 ? "Free" : `$${Number.isInteger(v) ? v : v.toFixed(2)} / month`;
};
const planLine = (p) => (p ? `${p.name} · ${p.rangeOfUsers} users · ${price(p.price)}` : "No active plan");

export default function PlanRequest({ plan, currentPlan, company, requester, onSent, onCancel }) {
  const [email, setEmail] = useState(requester?.email || "");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const startedAt = useRef(Date.now());

  const emailOk = EMAIL_RE.test(email.trim());
  const subject = `Plan change request: ${company?.name || "my company"} → ${plan.name} (${plan.rangeOfUsers} users)`;
  const body = [
    "Sent from Configurations → Subscription.",
    "",
    `Company: ${company?.name || "—"}`,
    `Company ID: ${company?.id || "—"}`,
    `Requested by: ${requester?.name || "—"} <${email.trim()}>`,
    "",
    `Current plan: ${planLine(currentPlan)}`,
    `Requested plan: ${planLine(plan)}`,
    `Requested plan ID: ${plan.id}`,
    "",
    "Note:",
    note.trim() || "(none)",
  ].join("\n");

  const send = async () => {
    if (!emailOk || sending) return;
    setSending(true);
    setFailed(false);
    try {
      await sendContactRequest({
        name: requester?.name, email: email.trim(), company: company?.name, subject, body, startedAt: startedAt.current,
      });
      toast.success("Plan change requested");
      onSent({ plan, email: email.trim() });
    } catch {
      setFailed(true);
    }
    setSending(false);
  };

  return (
    <div className="max-w-lg space-y-4">
      <div className="rounded-md border divide-y text-sm">
        <div className="px-4 py-2.5 flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">{planLine(currentPlan)}</span>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">{planLine(plan)}</span>
        </div>
        <p className="px-4 py-2.5 text-muted-foreground">
          Our team will confirm the change and the billing with you by email. Your current plan stays as it is until then.
        </p>
      </div>

      <div className="space-y-1">
        <Label htmlFor="plan-email" className="text-xs">Reply to</Label>
        <Input id="plan-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com"
          className={email && !emailOk ? "border-destructive" : ""} />
        {email && !emailOk && <p className="text-xs text-destructive">Enter a valid email address.</p>}
      </div>
      <div className="space-y-1">
        <Label htmlFor="plan-note" className="text-xs">Note (optional)</Label>
        <Textarea id="plan-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. when you'd like it to start, or questions about billing" />
      </div>

      {failed && (
        <div className="rounded-md border border-red-200 dark:border-red-900 px-3 py-2 text-sm space-y-1">
          <p className="text-destructive">We couldn&apos;t send the request right now.</p>
          <a href={mailtoHref(subject, body)} className="inline-flex items-center gap-1.5 font-medium text-orange-600 hover:underline">
            <Mail className="h-4 w-4" /> Email it to {CONTACT_EMAIL} instead
          </a>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={sending}>Back to plans</Button>
        <Button type="button" onClick={send} disabled={!emailOk || sending} className="bg-orange-500 hover:bg-orange-600 text-white gap-1.5">
          {sending && <Loader2 className="h-4 w-4 animate-spin" />} Send request
        </Button>
      </div>
    </div>
  );
}
