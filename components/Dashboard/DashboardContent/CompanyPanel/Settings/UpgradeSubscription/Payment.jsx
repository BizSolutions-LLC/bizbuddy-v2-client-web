// components/Dashboard/DashboardContent/CompanyPanel/Settings/UpgradeSubscription/Payment.jsx
"use client";
// BB-131: the payment step of Configurations → Subscription, restyled flat.
// Paid plan: POST /api/payments/create-upgrade-payment-intent → Stripe confirmCardPayment →
//            PUT /api/subscriptions/upgrade. Free ($0) plan: PUT /api/subscriptions/upgrade only.
// The plan switch (PUT) happens here once; the parent only reloads the plan afterwards.
// Before BB-131 the parent sent the PUT again, so a $0 switch was sent twice.

import { useState } from "react";
import { loadStripe } from "@stripe/stripe-js";
import { Elements, CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { CheckCircle2, Loader2, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";
import useAuthStore from "@/store/useAuthStore";

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
const API = process.env.NEXT_PUBLIC_API_URL;

// Stripe draws the card field in its own frame, so these are plain values Stripe needs (not CSS classes)
const CARD_STYLE = {
  style: {
    base: { fontSize: "15px", color: "#111827", "::placeholder": { color: "#9ca3af" } },
    invalid: { color: "#dc2626", iconColor: "#dc2626" },
  },
};

const money = (n) => `$${Number(n || 0).toFixed(2)}`;

function PaymentForm({ plan, onPaymentSuccess, onCancel }) {
  const stripe = useStripe();
  const elements = useElements();
  const { token } = useAuthStore();
  const [error, setError] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [done, setDone] = useState(false);
  const isFree = Number(plan.price) <= 0;

  const switchPlan = async () => {
    const res = await fetch(`${API}/api/subscriptions/upgrade`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ planId: plan.id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || data.message || "Couldn't switch the plan.");
  };

  const finish = () => {
    setDone(true);
    setTimeout(() => onPaymentSuccess(), 1200);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setProcessing(true);
    setError(null);
    try {
      if (isFree) {
        await switchPlan();
        finish();
        return;
      }
      if (!stripe || !elements) { setProcessing(false); return; }
      const res = await fetch(`${API}/api/payments/create-upgrade-payment-intent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planId: plan.id, amount: plan.price }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || data.message || "Couldn't start the payment.");
      const result = await stripe.confirmCardPayment(data.data.clientSecret, {
        payment_method: { card: elements.getElement(CardElement) },
      });
      if (result.error) throw new Error(result.error.message);
      if (result.paymentIntent?.status !== "succeeded") throw new Error("The payment didn't go through.");
      await switchPlan();
      finish();
    } catch (err) {
      setError(err.message || "Something went wrong.");
      setProcessing(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-md border p-6 text-center space-y-2">
        <CheckCircle2 className="h-8 w-8 mx-auto text-green-600" />
        <p className="font-semibold">You&apos;re on {plan.name} now</p>
        <p className="text-sm text-muted-foreground">Updating your plan details…</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="rounded-md border divide-y text-sm">
        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="text-muted-foreground">Plan</span>
          <span className="font-medium">{plan.name}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="text-muted-foreground">Users</span>
          <span className="font-medium">{plan.rangeOfUsers}</span>
        </div>
        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="text-muted-foreground">Price</span>
          <span className="font-medium">{isFree ? "Free" : `${money(plan.price)} / month`}</span>
        </div>
      </div>

      {!isFree && (
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Card</label>
          <div className="rounded-md border bg-white px-3 py-3 focus-within:ring-2 focus-within:ring-ring">
            <CardElement options={CARD_STYLE} />
          </div>
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <LockKeyhole className="h-3 w-3" /> Card details go straight to our payment processor; BizBuddy doesn&apos;t store them.
          </p>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={processing}>Back to plans</Button>
        <Button type="submit" disabled={processing || (!isFree && !stripe)} className="bg-orange-500 hover:bg-orange-600 text-white gap-1.5">
          {processing && <Loader2 className="h-4 w-4 animate-spin" />}
          {processing ? "Processing…" : isFree ? `Switch to ${plan.name}` : `Pay ${money(plan.price)} and switch`}
        </Button>
      </div>
    </form>
  );
}

export default function UpgradePayment({ plan, onPaymentSuccess, onCancel }) {
  return (
    <div className="max-w-lg space-y-3">
      <h4 className="text-base font-semibold">Confirm the switch to {plan.name || "this plan"}</h4>
      <Elements stripe={stripePromise}>
        <PaymentForm plan={plan} onPaymentSuccess={onPaymentSuccess} onCancel={onCancel} />
      </Elements>
    </div>
  );
}
