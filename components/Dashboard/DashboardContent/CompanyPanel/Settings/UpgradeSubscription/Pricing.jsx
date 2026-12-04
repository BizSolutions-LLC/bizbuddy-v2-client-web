// components/Dashboard/DashboardContent/CompanyPanel/Settings/UpgradeSubscription/Pricing.jsx
"use client";
// BB-131: plan picker inside Configurations → Subscription, GitHub "Billing and plans" style:
// flat columns, one per plan, a user-range stepper when a plan has several sizes, the features
// it includes, and "Current" on the plan you're on. Data: GET /api/subscription-plans (grouped
// by name in CompanySubscription). onPlanSelect gets the chosen size with the plan's name;
// the change is then requested from the BizBuddy team (PlanRequest.jsx), not paid here.

import { useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const FEATURE_LABELS = {
  timekeeping: "Timekeeping",
  leaves: "Leaves",
  payroll: "Payroll",
  "timekeeping-punch-offline": "Offline punches",
  "timekeeping-punch-location": "Punch location",
};

// Features come as an object or a JSON string; never mutate the caller's plans
const parseFeatures = (f) => {
  if (f && typeof f === "object") return f;
  if (typeof f === "string") {
    try { return JSON.parse(f) || {}; } catch { return {}; }
  }
  return {};
};

const money = (n) => {
  const v = Number(n || 0);
  return v === 0 ? "Free" : `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
};

export default function UpgradePricing({ currentPlan, plans, onPlanSelect }) {
  // Normalise: every plan has options[] (one per user range)
  const list = useMemo(() => (plans || []).filter(Boolean).map((p) => {
    const options = (Array.isArray(p.options) && p.options.length ? p.options : [p])
      .map((o) => ({ ...o, features: parseFeatures(o.features ?? p.features) }));
    return { name: p.name, description: p.description, options };
  }), [plans]);

  // Each plan opens on the user range you're on (same plan) or its smallest one
  const [picked, setPicked] = useState(() => {
    const init = {};
    list.forEach((p) => {
      const i = currentPlan ? p.options.findIndex((o) => p.name === currentPlan.name && o.rangeOfUsers === currentPlan.rangeOfUsers) : -1;
      init[p.name] = i >= 0 ? i : 0;
    });
    return init;
  });

  const isCurrent = (planName, o) =>
    Boolean(currentPlan) && currentPlan.name === planName && currentPlan.rangeOfUsers === o.rangeOfUsers && Number(currentPlan.price) === Number(o.price);

  if (!list.length) return <p className="text-sm text-muted-foreground">No plans are available right now.</p>;

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {list.map((p) => {
        const idx = Math.min(picked[p.name] || 0, p.options.length - 1);
        const o = p.options[idx];
        const current = isCurrent(p.name, o);
        const onThisPlan = currentPlan?.name === p.name;
        const step = (d) => setPicked((s) => ({ ...s, [p.name]: Math.max(0, Math.min(p.options.length - 1, idx + d)) }));
        return (
          <div key={p.name} className={cn("rounded-md border flex flex-col", onThisPlan && "border-orange-400 dark:border-orange-700")}>
            <div className="p-4 space-y-3 border-b">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-base font-semibold">{p.name}</h4>
                {onThisPlan && (
                  <span className="rounded-full border border-orange-300 px-2 py-px text-[11px] font-medium text-orange-700 dark:border-orange-800 dark:text-orange-300">
                    Your plan
                  </span>
                )}
              </div>
              <p className="flex items-baseline gap-1">
                <span className="text-2xl font-semibold">{money(o.price)}</span>
                {Number(o.price) > 0 && <span className="text-sm text-muted-foreground">/ month</span>}
              </p>
              {p.options.length > 1 ? (
                <div className="flex items-center justify-between rounded-md border px-1 py-0.5">
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => step(-1)} disabled={idx === 0} aria-label="Fewer users">
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="text-sm">{o.rangeOfUsers} users</span>
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => step(1)} disabled={idx === p.options.length - 1} aria-label="More users">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{o.rangeOfUsers} users</p>
              )}
              {(o.description || p.description) && <p className="text-sm text-muted-foreground">{o.description || p.description}</p>}
            </div>

            <ul className="p-4 space-y-1.5 text-sm flex-1">
              {Object.entries(FEATURE_LABELS).map(([key, label]) => {
                const on = Boolean(o.features?.[key]);
                return (
                  <li key={key} className={cn("flex items-center gap-2", !on && "text-muted-foreground")}>
                    {on ? <Check className="h-4 w-4 text-green-600 dark:text-green-400" /> : <Minus className="h-4 w-4" />}
                    {label}
                  </li>
                );
              })}
            </ul>

            <div className="p-4 pt-0">
              <Button
                type="button"
                className={cn("w-full", !current && "bg-orange-500 hover:bg-orange-600 text-white")}
                variant={current ? "outline" : "default"}
                disabled={current}
                onClick={() => onPlanSelect({ ...o, name: p.name })}
              >
                {current ? "Current plan" : onThisPlan ? "Request this user range" : `Request ${p.name}`}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
