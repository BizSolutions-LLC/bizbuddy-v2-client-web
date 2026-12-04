// components/Dashboard/DashboardContent/CompanyPanel/Settings/CompanySubscription.jsx
"use client";
// BB-131: Configurations → Subscription, redone GitHub "Billing and plans" style.
//   Current plan: one bordered box (plan, users, price, started, renews / ends with days left,
//   company name and ID). "Change plan" opens the plan list (Pricing.jsx) inline, then a
//   request to the BizBuddy team (PlanRequest.jsx, via the Contact us endpoint). No card payment
//   in the app any more (Carlo, 2026-12-04); the team changes the plan and handles billing.
// Data: GET /api/account/profile (company, subscription; only the company owner manages it),
//       GET /api/subscription-plans (grouped by plan name, sizes sorted by user range).
// Removed in BB-131: the "Subscription Benefits" card (its claims weren't backed by anything),
// the floating scroll-to-top button and the animations.

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, RefreshCw } from "lucide-react";
import { toast, Toaster } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import UpgradePricing from "./UpgradeSubscription/Pricing";
import PlanRequest from "./UpgradeSubscription/PlanRequest";

const API = process.env.NEXT_PUBLIC_API_URL;
const DAY = 86400000;
const EXPIRING_DAYS = 30; // same rule as the sidebar's subscription dot

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
const money = (n) => {
  const v = Number(n || 0);
  return v === 0 ? "Free" : `$${Number.isInteger(v) ? v : v.toFixed(2)} / month`;
};

function groupPlans(raw) {
  const grouped = {};
  (raw || []).forEach((p) => {
    if (!grouped[p.name]) grouped[p.name] = { ...p, options: [] };
    grouped[p.name].options.push({
      id: p.id, price: p.price, rangeOfUsers: p.rangeOfUsers, description: p.description, features: p.features,
    });
  });
  const low = (r) => Number(String(r || "").split("-")[0]) || 0;
  Object.values(grouped).forEach((g) => g.options.sort((a, b) => low(a.rangeOfUsers) - low(b.rangeOfUsers)));
  return Object.values(grouped);
}

function Row({ label, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-4 px-4 py-2.5 text-sm">
      <span className="sm:w-36 shrink-0 text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export default function CompanySubscription({ embedded = false } = {}) {
  const { token } = useAuthStore();
  const [company, setCompany] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null); // owner-only or load failure
  const [plans, setPlans] = useState([]);
  const [step, setStep] = useState("summary"); // "summary" | "plans" | "pay"
  const [selectedPlan, setSelectedPlan] = useState(null);
  const [requester, setRequester] = useState(null); // { name, email } for the request
  const [requested, setRequested] = useState(null); // { plan, email } once a request is sent
  const [copied, setCopied] = useState(false);
  const changeRef = useRef(null);

  const loadProfile = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API}/api/account/profile`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      const d = data?.data;
      if (!res.ok || !d) { setNotice({ tone: "error", text: data?.message || "Couldn't load your plan." }); return; }
      if (d.company?.userId !== d.user?.id) {
        setNotice({ tone: "info", text: "Only the company owner can manage the subscription. Ask them to change the plan." });
        return;
      }
      setNotice(null);
      setCompany(d.company);
      setSubscription(d.subscription || null);
      setRequester({
        name: [d.profile?.firstName, d.profile?.lastName].filter(Boolean).join(" "),
        email: d.user?.email || "",
      });
    } catch {
      setNotice({ tone: "error", text: "Couldn't load your plan. Check your connection and try again." });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  useEffect(() => {
    fetch(`${API}/api/subscription-plans`, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (ok && Array.isArray(j.data)) setPlans(groupPlans(j.data));
        else toast.error(j.message || "Couldn't load the plans.");
      })
      .catch(() => toast.error("Couldn't load the plans."));
  }, []);

  // Bring the plan list / payment step into view when it opens
  useEffect(() => {
    if (step !== "summary") setTimeout(() => changeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }, [step]);

  const onRequested = (r) => {
    setRequested(r);
    setStep("summary");
    setSelectedPlan(null);
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(company?.id || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { toast.error("Couldn't copy"); }
  };

  const wrap = embedded ? "space-y-6" : "p-4 sm:p-6 max-w-5xl mx-auto space-y-6";

  if (loading) {
    return (
      <div className={wrap}>
        {!embedded && <h2 className="text-2xl font-semibold">Subscription</h2>}
        <div className="rounded-md border p-4 space-y-3">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-4 w-56" />
        </div>
      </div>
    );
  }

  if (notice) {
    return (
      <div className={wrap}>
        <Toaster position="top-center" />
        {!embedded && <h2 className="text-2xl font-semibold">Subscription</h2>}
        <div className={cn("rounded-md border px-4 py-3 text-sm flex items-center justify-between gap-3",
          notice.tone === "error" && "border-red-200 dark:border-red-900")}>
          <span className={notice.tone === "error" ? "text-destructive" : "text-muted-foreground"}>{notice.text}</span>
          {notice.tone === "error" && (
            <Button variant="outline" size="sm" onClick={() => { setLoading(true); loadProfile(); }}>
              <RefreshCw className="h-4 w-4 mr-1.5" /> Try again
            </Button>
          )}
        </div>
      </div>
    );
  }

  const plan = subscription?.plan;
  const endMs = subscription?.endDate ? Date.parse(subscription.endDate) : null;
  const daysLeft = endMs ? Math.ceil((endMs - Date.now()) / DAY) : null;
  const expired = daysLeft != null && daysLeft < 0;
  const expiring = daysLeft != null && daysLeft >= 0 && daysLeft <= EXPIRING_DAYS;

  return (
    <div className={wrap}>
      <Toaster position="top-center" />
      {!embedded && <h2 className="text-2xl font-semibold">Subscription</h2>}

      {/* Current plan */}
      <section className="rounded-md border">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 border-b bg-muted/30">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Current plan</p>
            {plan ? (
              <p className="text-lg font-semibold">
                {plan.name} <span className="font-normal text-muted-foreground">· {plan.rangeOfUsers} users</span>
              </p>
            ) : (
              <p className="text-lg font-semibold">No active plan</p>
            )}
          </div>
          {step === "summary" && (
            <Button onClick={() => setStep("plans")} className="bg-orange-500 hover:bg-orange-600 text-white">
              {plan ? "Change plan" : "Choose a plan"}
            </Button>
          )}
        </div>
        <div className="divide-y">
          {plan && <Row label="Price">{money(plan.price)}</Row>}
          {plan?.description && <Row label="Includes"><span className="text-muted-foreground">{plan.description}</span></Row>}
          {subscription?.startDate && <Row label="Started">{fmtDate(subscription.startDate)}</Row>}
          {subscription?.endDate && (
            <Row label={expired ? "Ended" : "Renews or ends"}>
              {fmtDate(subscription.endDate)}
              {daysLeft != null && (
                <span className={cn("ml-2",
                  expired ? "text-destructive font-medium" : expiring ? "text-amber-700 dark:text-amber-400 font-medium" : "text-muted-foreground")}>
                  · {expired ? "expired" : daysLeft === 0 ? "today" : daysLeft === 1 ? "1 day left" : `${daysLeft} days left`}
                </span>
              )}
            </Row>
          )}
          <Row label="Company">
            <span className="font-medium">{company?.name || "—"}</span>
            {company?.id && (
              <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground">
                ID <code className="font-mono">{company.id}</code>
                <button type="button" onClick={copyId} className="rounded p-0.5 hover:text-foreground" aria-label="Copy company ID">
                  {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </span>
            )}
          </Row>
        </div>
      </section>

      {requested && (
        <p className="rounded-md border px-4 py-3 text-sm">
          <strong>Plan change requested:</strong> {requested.plan.name}, {requested.plan.rangeOfUsers} users. We&apos;ll reply
          to <strong>{requested.email}</strong> to confirm. Your current plan stays as it is until then.
        </p>
      )}

      {/* Change plan */}
      {step !== "summary" && (
        <section ref={changeRef} className="space-y-4 scroll-mt-4">
          <div className="flex items-end justify-between gap-3 border-b pb-2">
            <div>
              <h3 className="text-base font-semibold">{step === "pay" ? "Request the change" : "Choose a plan"}</h3>
              <p className="text-sm text-muted-foreground">
                {step === "pay"
                  ? "We'll send this to the BizBuddy team. Nothing changes until they confirm with you."
                  : "Prices are per month. Pick the user range that fits your team."}
              </p>
            </div>
            {step === "plans" && (
              <Button variant="ghost" size="sm" onClick={() => setStep("summary")}>Cancel</Button>
            )}
          </div>
          {step === "plans" ? (
            <UpgradePricing
              currentPlan={plan}
              plans={plans}
              onPlanSelect={(p) => { setSelectedPlan(p); setStep("pay"); }}
            />
          ) : selectedPlan && (
            <PlanRequest
              plan={selectedPlan}
              currentPlan={plan}
              company={company}
              requester={requester}
              onSent={onRequested}
              onCancel={() => { setSelectedPlan(null); setStep("plans"); }}
            />
          )}
        </section>
      )}
    </div>
  );
}
