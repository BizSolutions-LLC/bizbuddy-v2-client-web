"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  MessageSquarePlus,
  X,
  Send,
  CheckCircle2,
  Loader2,
  Bug,
  Lightbulb,
  HelpCircle,
  MessageSquare,
  Camera,
  ImagePlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import useAuthStore from "@/store/useAuthStore";

// Other pages open the panel pre-filled with openFeedback({ category, title, description, attachScreenshot })
// (e.g. the cutoff page's "Report a problem" link). The page is still captured automatically.
// attachScreenshot: true captures the page as it is and shows it in the panel as a thumbnail with
// Remove — the sender sees it before sending, so it's never attached silently.
const OPEN_EVENT = "bizbuddy:open-feedback";
export function openFeedback(prefill = {}) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: prefill }));
}

// The "thought bubble" next to the Feedback tab: now and then, never nagging.
// At most once a day, after a minute on the page; hides by itself; closing it snoozes it a week.
const BUBBLE_LAST_KEY   = "bb-feedback-bubble-last";
const BUBBLE_SNOOZE_KEY = "bb-feedback-bubble-snooze";
const BUBBLE_DELAY_MS   = 60 * 1000;
const BUBBLE_SHOW_MS    = 9 * 1000;
const BUBBLE_EVERY_MS   = 24 * 60 * 60 * 1000;
const BUBBLE_SNOOZE_MS  = 7 * 24 * 60 * 60 * 1000;
const BUBBLE_LINES = [
  "Ran into an error? Tell us here.",
  "Something look off? Report it in a few seconds.",
  "Got an idea for BizBuddy? We'd love to hear it.",
];
const readTime = (key) => {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
};
const writeTime = (key) => {
  try { localStorage.setItem(key, String(Date.now())); } catch { /* storage blocked */ }
};

// BB-112 screenshot (opt-in, never attached silently). Scaled to ≤ 1600 px wide, JPEG.
// The server takes PNG/JPEG/WebP data URLs up to 3 MB decoded and cleans the image again.
const SHOT_MAX_WIDTH = 1600;
const SHOT_MAX_BYTES = 3 * 1024 * 1024;
const SHOT_TYPES = ["image/png", "image/jpeg", "image/webp"];

// Draw any image/canvas onto a ≤ 1600 px wide canvas and export JPEG (lower quality if still too big)
function toJpeg(source, width, height) {
  const scale = Math.min(1, SHOT_MAX_WIDTH / width);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(width * scale));
  c.height = Math.max(1, Math.round(height * scale));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff"; // JPEG has no transparency
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source, 0, 0, c.width, c.height);
  for (const q of [0.8, 0.65, 0.5]) {
    const dataUrl = c.toDataURL("image/jpeg", q);
    if ((dataUrl.length - dataUrl.indexOf(",") - 1) * 0.75 <= SHOT_MAX_BYTES) return { dataUrl, width: c.width, height: c.height };
  }
  throw new Error("The image is too large, even scaled down.");
}

// File / pasted image → JPEG data URL
function imageFileToJpeg(file) {
  return new Promise((resolve, reject) => {
    if (!SHOT_TYPES.includes(file.type)) { reject(new Error("Use a PNG, JPEG or WebP image.")); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try { resolve(toJpeg(img, img.naturalWidth, img.naturalHeight)); }
      catch (e) { reject(e); }
      finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That image couldn't be read.")); };
    img.src = url;
  });
}

const CATEGORIES = [
  { value: "bug",        label: "Bug Report", icon: Bug,           color: "text-red-500"    },
  { value: "suggestion", label: "Suggestion",  icon: Lightbulb,     color: "text-yellow-500" },
  { value: "question",   label: "Question",    icon: HelpCircle,    color: "text-blue-500"   },
  { value: "other",      label: "Other",       icon: MessageSquare, color: "text-gray-500"   },
];

export default function FeedbackWidget({ isSidebarOpen = false }) {
  const { user, token } = useAuthStore();
  const pathname = usePathname();
  const API = process.env.NEXT_PUBLIC_API_URL;

  const [open, setOpen]             = useState(false);
  const [submitting, setSubmitting]   = useState(false);
  const [submitted, setSubmitted]     = useState(false);
  const [logNumber, setLogNumber]     = useState(null);

  const [form, setForm] = useState({ category: "", title: "", description: "" });
  const [errors, setErrors] = useState({});
  const [bubble, setBubble] = useState(null); // the line shown in the thought bubble, or null
  // BB-112: optional screenshot { dataUrl, width, height, source, capturedAt }
  const [shot, setShot]           = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [shotError, setShotError] = useState("");
  const [shotNotSaved, setShotNotSaved] = useState(false); // report saved, screenshot wasn't
  const fileRef = useRef(null);

  const reset = () => {
    setForm({ category: "", title: "", description: "" });
    setErrors({});
    setSubmitted(false);
    setLogNumber(null);
    setShot(null);
    setShotError("");
    setShotNotSaved(false);
  };

  // Capture what's on screen now, without the feedback panel/tab/bubble (data-feedback-panel)
  const captureShot = async () => {
    setCapturing(true);
    setShotError("");
    try {
      const { default: html2canvas } = await import("html2canvas");
      await new Promise((r) => requestAnimationFrame(() => r()));
      const canvas = await html2canvas(document.body, {
        scale: 1,
        useCORS: true,
        x: window.scrollX,
        y: window.scrollY,
        width: window.innerWidth,
        height: window.innerHeight,
        ignoreElements: (el) => !!el.closest?.("[data-feedback-panel]"),
      });
      const out = toJpeg(canvas, canvas.width, canvas.height);
      setShot({ ...out, source: "capture", capturedAt: new Date().toISOString() });
    } catch (err) {
      setShotError(err?.message?.includes("too large") ? err.message : "Couldn't capture this page. You can upload or paste an image instead.");
    } finally {
      setCapturing(false);
    }
  };

  const attachImageFile = async (file, source) => {
    setShotError("");
    try {
      const out = await imageFileToJpeg(file);
      setShot({ ...out, source, capturedAt: new Date().toISOString() });
    } catch (err) {
      setShotError(err.message || "That image couldn't be used.");
    }
  };

  // Paste an image anywhere in the panel (text paste into the fields is left alone)
  const onPanelPaste = (e) => {
    const item = Array.from(e.clipboardData?.items || []).find((i) => i.kind === "file" && SHOT_TYPES.includes(i.type));
    if (!item) return;
    const file = item.getAsFile();
    if (!file) return;
    e.preventDefault();
    attachImageFile(file, "paste");
  };

  const handleOpen = () => {
    reset();
    setBubble(null);
    setOpen(true);
  };

  // Latest captureShot for the open-event listener below (registered once)
  const captureRef = useRef(null);
  captureRef.current = captureShot;

  // Opened from elsewhere, pre-filled (category must be one of CATEGORIES; lengths match the inputs)
  useEffect(() => {
    const onOpen = (e) => {
      const d = e.detail || {};
      setErrors({});
      setSubmitted(false);
      setLogNumber(null);
      setShot(null);
      setShotError("");
      setShotNotSaved(false);
      // Capture the page as the sender saw it (the panel itself is left out of the image)
      if (d.attachScreenshot) captureRef.current?.();
      setForm({
        category:    CATEGORIES.some((c) => c.value === d.category) ? d.category : "",
        title:       String(d.title || "").slice(0, 120),
        description: String(d.description || "").slice(0, 1000),
      });
      setBubble(null);
      setOpen(true);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  // Thought bubble: once a day at most, a minute after landing, unless snoozed
  useEffect(() => {
    const now = Date.now();
    if (now - readTime(BUBBLE_SNOOZE_KEY) < BUBBLE_SNOOZE_MS) return;
    if (now - readTime(BUBBLE_LAST_KEY) < BUBBLE_EVERY_MS) return;
    let hideTimer;
    const showTimer = setTimeout(() => {
      writeTime(BUBBLE_LAST_KEY);
      setBubble(BUBBLE_LINES[Math.floor(Math.random() * BUBBLE_LINES.length)]);
      hideTimer = setTimeout(() => setBubble(null), BUBBLE_SHOW_MS);
    }, BUBBLE_DELAY_MS);
    return () => { clearTimeout(showTimer); clearTimeout(hideTimer); };
  }, []);

  const snoozeBubble = () => {
    writeTime(BUBBLE_SNOOZE_KEY);
    setBubble(null);
  };

  const handleClose = () => {
    setOpen(false);
    setTimeout(reset, 300);
  };

  const validate = () => {
    const e = {};
    if (!form.category)           e.category    = "Please select a category";
    if (!form.title.trim())       e.title       = "Please add a brief title";
    if (!form.description.trim()) e.description = "Please describe the issue or suggestion";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async () => {
    if (!validate()) return;
    setSubmitting(true);
    try {
      const payload = {
        category:    form.category,
        title:       form.title.trim(),
        description: form.description.trim(),
        page:        pathname,
        submittedAt: new Date().toISOString(),
        // BB-112: no submittedBy — the server takes the sender from the signed-in account
        ...(shot && {
          screenshot:           shot.dataUrl,
          screenshotCapturedAt: shot.capturedAt,
          screenshotSource:     shot.source,
        }),
        userAgent:        typeof navigator !== "undefined" ? navigator.userAgent : "",
        screenResolution: typeof window !== "undefined"
          ? `${window.screen.width}x${window.screen.height}`
          : "",
      };

      const r = await fetch(`${API}/api/feedback`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        if (j.code === "FEEDBACK_SCREENSHOT_INVALID") {
          // Nothing was saved: the image is the problem
          setShotError(`${j.error || "The screenshot can't be used."} Remove or replace it, then send again.`);
          throw new Error("The screenshot couldn't be used, so nothing was sent.");
        }
        throw new Error(j.message || j.error || "Submission failed");
      }

      const j = await r.json();
      setLogNumber(j.data?.logNumber ?? null);
      // The report is saved either way; only the screenshot may be missing
      setShotNotSaved(!!j.data?.screenshot && j.data.screenshot.stored === false);
      setSubmitted(true);
    } catch (err) {
      setErrors({ submit: err.message || "Something went wrong. Please try again." });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div id="feedback-widget-root" data-feedback-panel>
      {/* ── Bottom-left tab ────────────────────────────────────────────── */}
      <div
        className={[
          "fixed bottom-24 sm:bottom-6 left-0 z-40 transition-all duration-300 ease-in-out",
          isSidebarOpen ? "md:left-80" : "",
        ].join(" ")}
      >
        <motion.button
          whileHover={{ x: 4 }}
          whileTap={{ scale: 0.96 }}
          onClick={handleOpen}
          className="flex items-center gap-1.5 sm:gap-2 bg-orange-500 hover:bg-orange-600
                     text-white pl-1.5 sm:pl-2 pr-2 sm:pr-3 py-2 sm:py-3 rounded-r-xl shadow-lg transition-colors duration-150"
          aria-label="Open feedback"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 sm:h-4 sm:w-4 rotate-90 mb-1" />
          <span
            className="text-[10px] sm:text-xs font-semibold tracking-widest uppercase"
            style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
          >
            Feedback
          </span>
        </motion.button>

        {/* Thought bubble: two small dots trailing from the tab, then the cloud */}
        <AnimatePresence>
          {bubble && !open && (
            <motion.div
              key="bubble"
              initial={{ opacity: 0, x: -6, scale: 0.95 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -6, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className="absolute left-full bottom-3 ml-1.5 flex items-end gap-1"
            >
              <span aria-hidden className="mb-0.5 h-1.5 w-1.5 shrink-0 rounded-full border border-border bg-background shadow-sm" />
              <span aria-hidden className="mb-2 h-2.5 w-2.5 shrink-0 rounded-full border border-border bg-background shadow-sm" />
              <div
                role="status"
                className="mb-3 flex w-max max-w-[15rem] items-start gap-2 rounded-2xl border border-border bg-background px-3 py-2 shadow-md"
              >
                <button
                  type="button"
                  onClick={handleOpen}
                  className="text-left text-xs leading-snug text-foreground hover:text-orange-600"
                >
                  {bubble}
                </button>
                <button
                  type="button"
                  onClick={snoozeBubble}
                  className="-mr-1 shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Hide for a week"
                  title="Hide for a week"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── Backdrop ───────────────────────────────────────────────────── */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/30 backdrop-blur-sm z-50"
            onClick={handleClose}
          />
        )}
      </AnimatePresence>

      {/* ── Panel ──────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="panel"
            initial={{ x: -420, opacity: 0 }}
            animate={{ x: 0,    opacity: 1 }}
            exit={{   x: -420, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            onPaste={onPanelPaste}
            className="fixed left-0 top-0 h-full w-[380px] max-w-[92vw] z-50
                       bg-white dark:bg-neutral-900
                       border-r border-neutral-200 dark:border-neutral-700
                       shadow-2xl flex flex-col"
          >
            {/* Header */}
            <div className="h-1 w-full bg-orange-500" />
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-orange-100 dark:bg-orange-900/30">
                  <MessageSquarePlus className="h-4 w-4 text-orange-500" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold">Send Feedback</h2>
                  <p className="text-xs text-muted-foreground">
                    Report a bug or share a suggestion
                  </p>
                </div>
              </div>
              <button
                onClick={handleClose}
                className="p-1.5 rounded-lg hover:bg-muted transition-colors"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5">
              {submitted ? (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center h-full gap-4 text-center py-16"
                >
                  <div className="p-4 rounded-full bg-green-100 dark:bg-green-900/30">
                    <CheckCircle2 className="h-8 w-8 text-green-500" />
                  </div>
                  <div>
                    <p className="font-semibold text-sm">Thanks for your feedback!</p>
                    {logNumber !== null ? (
                      <p className="text-xs text-muted-foreground mt-1">
                        Your feedback has been logged as{" "}
                        <span className="font-semibold text-foreground">#{logNumber}</span>.
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-1">
                        We&apos;ve received your report and will look into it.
                      </p>
                    )}
                    {shotNotSaved && (
                      <p className="text-xs text-amber-700 dark:text-amber-400 mt-2">
                        Feedback sent. The screenshot couldn&apos;t be saved.
                      </p>
                    )}
                  </div>
                  <Button variant="outline" size="sm" onClick={reset} className="mt-2">
                    Send another
                  </Button>
                </motion.div>
              ) : (
                <div className="space-y-5">

                  {/* Category */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Category <span className="text-orange-500">*</span>
                    </label>
                    <Select
                      value={form.category}
                      onValueChange={(v) => {
                        setForm((f) => ({ ...f, category: v }));
                        setErrors((e) => ({ ...e, category: undefined }));
                      }}
                    >
                      <SelectTrigger className={errors.category ? "border-red-400" : ""}>
                        <SelectValue placeholder="What kind of feedback?" />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORIES.map((c) => (
                          <SelectItem key={c.value} value={c.value}>
                            <div className="flex items-center gap-2">
                              <c.icon className={`h-3.5 w-3.5 ${c.color}`} />
                              {c.label}
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {errors.category && (
                      <p className="text-xs text-red-500">{errors.category}</p>
                    )}
                  </div>

                  {/* Title */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Title <span className="text-orange-500">*</span>
                    </label>
                    <Input
                      value={form.title}
                      onChange={(e) => {
                        setForm((f) => ({ ...f, title: e.target.value }));
                        setErrors((err) => ({ ...err, title: undefined }));
                      }}
                      placeholder={
                        form.category === "bug"        ? "e.g. Clock-out button not responding" :
                        form.category === "suggestion" ? "e.g. Add dark mode toggle to mobile"  :
                        "Brief summary…"
                      }
                      maxLength={120}
                      className={errors.title ? "border-red-400" : ""}
                    />
                    {errors.title && (
                      <p className="text-xs text-red-500">{errors.title}</p>
                    )}
                  </div>

                  {/* Description */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Description <span className="text-orange-500">*</span>
                    </label>
                    <Textarea
                      value={form.description}
                      onChange={(e) => {
                        setForm((f) => ({ ...f, description: e.target.value }));
                        setErrors((err) => ({ ...err, description: undefined }));
                      }}
                      placeholder={
                        form.category === "bug"
                          ? "Steps to reproduce, what happened, what you expected…"
                          : "Describe your feedback in detail…"
                      }
                      className={`min-h-[120px] resize-none ${errors.description ? "border-red-400" : ""}`}
                      maxLength={1000}
                    />
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>{errors.description && <span className="text-red-500">{errors.description}</span>}</span>
                      <span>{form.description.length}/1000</span>
                    </div>
                  </div>

                  {/* BB-112: optional screenshot — capture, upload or paste */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium">
                      Screenshot <span className="text-xs font-normal text-muted-foreground">(optional)</span>
                    </label>
                    {shot ? (
                      <div className="flex items-start gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={shot.dataUrl} alt="Screenshot to send" className="h-20 w-32 rounded-md border border-border object-cover object-top" />
                        <div className="space-y-1 text-xs text-muted-foreground">
                          <p>{shot.source === "capture" ? "This page" : shot.source === "paste" ? "Pasted image" : "Uploaded image"} · {shot.width}×{shot.height}</p>
                          <p>Sent with your report. Remove it if you&apos;d rather not.</p>
                          <button type="button" onClick={() => { setShot(null); setShotError(""); }} className="font-medium text-red-600 hover:underline">
                            Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={captureShot} disabled={capturing}>
                          {capturing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Camera className="h-3.5 w-3.5 mr-1.5" />}
                          Attach a screenshot of this page
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => fileRef.current?.click()} disabled={capturing}>
                          <ImagePlus className="h-3.5 w-3.5 mr-1.5" /> Upload
                        </Button>
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) attachImageFile(file, "upload"); }}
                        />
                      </div>
                    )}
                    {!shot && <p className="text-xs text-muted-foreground">You can also paste an image here.</p>}
                    {shotError && <p className="text-xs text-red-500">{shotError}</p>}
                    <p className="text-xs text-muted-foreground">
                      The screenshot may show names. Only BizBuddy support can see it.
                    </p>
                  </div>

                  {/* Auto-captured context */}
                  <div className="rounded-lg bg-muted/60 border border-border px-3 py-2 space-y-1">
                    <p className="text-xs font-medium text-muted-foreground">Auto-captured with your report</p>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span className="truncate">📄 {pathname}</span>
                      <span className="truncate">
                        👤 {[`${user?.profile?.firstName ?? ""} ${user?.profile?.lastName ?? ""}`.trim() || user?.email || user?.username, user?.role].filter(Boolean).join(" · ") || "Signed-in account"}
                      </span>
                    </div>
                  </div>

                  {/* Submit error */}
                  {errors.submit && (
                    <p className="text-xs text-red-500 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
                      {errors.submit}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            {!submitted && (
              <div className="px-5 py-4 border-t border-border flex gap-2">
                <Button variant="outline" className="flex-1" onClick={handleClose} disabled={submitting}>
                  Cancel
                </Button>
                <Button
                  className="flex-1 bg-orange-500 hover:bg-orange-600 text-white"
                  onClick={handleSubmit}
                  disabled={submitting}
                >
                  {submitting ? (
                    <><Loader2 className="h-4 w-4 animate-spin mr-2" />Sending…</>
                  ) : (
                    <><Send className="h-4 w-4 mr-2" />Send feedback</>
                  )}
                </Button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
