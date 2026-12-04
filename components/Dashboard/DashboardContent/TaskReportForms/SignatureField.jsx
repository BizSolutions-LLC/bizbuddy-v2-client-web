"use client";
// components/Dashboard/DashboardContent/TaskReportForms/SignatureField.jsx
//
// BB-158: "Signature (patient or representative)" question. Who is signing, printed name,
// relationship (representatives only) and a signature pad. The pad draws on a fixed 600×200
// canvas (the size the server expects) scaled to the box, and saves a PNG data URL.
// Value shape: see lib/taskReportFormsApi.js (signature answers).
//
// Stored signatures are shown from the response's 5-minute private link (`signatureUrl`); when it
// has expired, onSignatureExpired asks the parent for a fresh one (once). Links are never stored.

import { useEffect, useRef, useState } from "react";
import { Eraser, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SIGNER_TYPES, signedByLine } from "@/lib/taskReportFormsApi";

const PAD_W = 600;
const PAD_H = 200;
const INK = "#111827"; // canvas ink (runtime drawing value): dark on the white pad, exported as-is

const EMPTY = { signerType: "patient", name: "", relationship: "", image: null, signatureId: null, signedAt: null };

export default function SignatureField({
  q, value, onChange, disabled = false, invalid = false, patient = null, signatureUrl = null, timeZone, onSignatureExpired,
}) {
  const v = value && typeof value === "object" ? value : EMPTY;
  const stored = Boolean(v.signatureId) && !v.image;
  const [redo, setRedo] = useState(false); // "Sign again" over a stored signature
  const set = (patch) => onChange({ ...EMPTY, ...v, ...patch });

  // Suggest the shift's patient as the printed name (the signer confirms or types their own)
  // Re-runs when the value becomes empty, since a parent that resets its answers on open runs after this.
  const isEmpty = !value;
  useEffect(() => {
    if (disabled || !isEmpty || !patient?.label) return;
    onChange({ ...EMPTY, name: patient.label });
  }, [patient?.label, isEmpty]); // eslint-disable-line react-hooks/exhaustive-deps

  const showPad = !disabled && (!stored || redo);
  const idBase = `sig-${q.id}`;

  return (
    <div className="space-y-3 max-w-xl">
      {/* Locked or already stored: the saved image + "Signed by …" */}
      {stored && !redo && (
        <StoredSignature v={v} url={signatureUrl} timeZone={timeZone} onExpired={onSignatureExpired} />
      )}
      {stored && !redo && !disabled && (
        <Button type="button" variant="outline" size="sm" onClick={() => setRedo(true)}>
          <PenLine /> Sign again
        </Button>
      )}

      {showPad && (
        <>
          {/* Who is signing */}
          <div className="flex gap-2" role="group" aria-label="Who is signing">
            {SIGNER_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => set({ signerType: t.id })}
                aria-pressed={v.signerType === t.id}
                className={`px-4 py-1.5 rounded-md border text-sm transition-colors ${
                  v.signerType === t.id
                    ? "border-orange-500 text-foreground font-medium"
                    : "border-input text-muted-foreground hover:text-foreground"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`${idBase}-name`} className="text-xs">Printed name</Label>
              <Input
                id={`${idBase}-name`}
                value={v.name || ""}
                onChange={(e) => set({ name: e.target.value })}
                maxLength={120}
                placeholder="Full name of the signer"
                className={invalid && !String(v.name || "").trim() ? "border-destructive" : ""}
              />
            </div>
            {v.signerType === "representative" && (
              <div className="space-y-1">
                <Label htmlFor={`${idBase}-rel`} className="text-xs">Relationship to the patient</Label>
                <Input
                  id={`${idBase}-rel`}
                  value={v.relationship || ""}
                  onChange={(e) => set({ relationship: e.target.value })}
                  maxLength={60}
                  placeholder="e.g. Daughter, Guardian"
                  className={invalid && !String(v.relationship || "").trim() ? "border-destructive" : ""}
                />
              </div>
            )}
          </div>

          <SignaturePad
            invalid={invalid && !v.image}
            hasInk={Boolean(v.image)}
            onDrawn={(image) => set({ image, clientSignedAt: new Date().toISOString() })}
            onClear={() => set({ image: null, clientSignedAt: null })}
          />
          {stored && redo && (
            <button
              type="button"
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
              onClick={() => { set({ image: null, clientSignedAt: null }); setRedo(false); }}
            >
              Keep the saved signature
            </button>
          )}
        </>
      )}

      {/* Disabled while sending: keep the new drawing on screen */}
      {disabled && v.image && (
        // eslint-disable-next-line @next/next/no-img-element -- local data URL of the drawing
        <img src={v.image} alt="Signature being saved" className="h-24 w-auto max-w-full rounded-md border bg-white object-contain" />
      )}
      {/* Read-only with nothing signed */}
      {disabled && !stored && !v.image && (
        <p className="text-sm text-muted-foreground italic">Not signed</p>
      )}
    </div>
  );
}

// The pad. Pointer events cover mouse, touch and pen; touch-action: none stops the page scrolling.
function SignaturePad({ invalid, hasInk, onDrawn, onClear }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const inked = useRef(false);

  // Clear the canvas when the answer's drawing is cleared from outside (e.g. reload)
  useEffect(() => {
    if (hasInk) return;
    const c = canvasRef.current;
    c?.getContext("2d")?.clearRect(0, 0, PAD_W, PAD_H);
    inked.current = false;
  }, [hasInk]);

  const point = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * PAD_W, y: ((e.clientY - r.top) / r.height) * PAD_H };
  };
  const ctx = () => {
    const c = canvasRef.current.getContext("2d");
    c.strokeStyle = INK;
    c.fillStyle = INK;
    c.lineWidth = 2.5;
    c.lineCap = "round";
    c.lineJoin = "round";
    return c;
  };

  const down = (e) => {
    e.preventDefault();
    canvasRef.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    const p = point(e);
    last.current = p;
    const c = ctx();
    c.beginPath();
    c.arc(p.x, p.y, 1.2, 0, Math.PI * 2); // a tap leaves a dot
    c.fill();
    inked.current = true;
  };
  const move = (e) => {
    if (!drawing.current) return;
    e.preventDefault();
    const p = point(e);
    const c = ctx();
    c.beginPath();
    c.moveTo(last.current.x, last.current.y);
    c.lineTo(p.x, p.y);
    c.stroke();
    last.current = p;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    if (inked.current) onDrawn(canvasRef.current.toDataURL("image/png"));
  };

  return (
    <div className="space-y-1.5">
      <div className={`relative rounded-md border bg-white ${invalid ? "border-destructive" : "border-input"}`}>
        <canvas
          ref={canvasRef}
          width={PAD_W}
          height={PAD_H}
          className="block w-full aspect-[3/1] touch-none cursor-crosshair rounded-md"
          aria-label="Signature pad: sign with your finger, pen or mouse"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          onPointerCancel={up}
        />
        {/* signing line */}
        <div className="pointer-events-none absolute inset-x-6 bottom-[22%] border-b border-neutral-300" />
        {!hasInk && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-neutral-400">
            Sign here
          </p>
        )}
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">Sign with a finger, pen or mouse.</p>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onClear} disabled={!hasInk}>
          <Eraser /> Clear
        </Button>
      </div>
    </div>
  );
}

// Stored image from the private link + "Signed by …". The link lasts 5 minutes: on a load error,
// ask the parent once for a fresh link.
export function StoredSignature({ v, url, timeZone, onExpired }) {
  const asked = useRef(false);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  return (
    <div className="space-y-1">
      {url && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived private S3 link, never optimised or cached
        <img
          src={url}
          alt={`Signature of ${v.name || "the signer"}`}
          referrerPolicy="no-referrer"
          className="h-24 w-auto max-w-full rounded-md border bg-white object-contain"
          onError={() => {
            if (!asked.current && onExpired) { asked.current = true; onExpired(); }
            else setBroken(true);
          }}
        />
      ) : (
        <p className="text-xs text-muted-foreground italic">
          {broken ? "The signature image couldn't be loaded. Close and reopen to try again." : "Signature saved."}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{signedByLine(v, timeZone)}</p>
    </div>
  );
}
