"use client";
// components/Dashboard/DashboardContent/CompanyPanel/Settings/TaskReportFormAssignments.jsx
//
// BB-129 phase 2: which custom form a punch gets. Most specific wins:
// shift → patient (BB-155, while patient billing is on) → employee → department → everyone. No match → no questionnaire.
// One form per target (assigning again replaces it). Archived forms are skipped, but their
// assignments are kept for when the form is restored. The server owns all of this.
// BB-155: several targets per assignment (all or nothing), conflict flags (warn, never block), scopes from the server.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Pencil, Loader2, Search, RefreshCw, Check, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import useAuthStore from "@/store/useAuthStore";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  listAssignments, putAssignment, deleteAssignment, listForms, loadAssignmentTargets,
  ASSIGNMENT_SCOPES, scopeLabel, scopeRank, scopeOrderText,
} from "@/lib/taskReportFormsApi";

const ASSIGN_ERROR_HINT = {
  FORM_ARCHIVED: "Restore the form first, then assign it.",
  TARGET_NOT_FOUND: "One of the picks no longer exists. Nothing was saved.",
  PATIENT_INACTIVE: "An inactive patient was picked. Nothing was saved.",
  PATIENT_BILLING_OFF: "Patient billing is off. Turn it on in Configurations → Trial Features.",
};

export function targetText(a) {
  if (a.scope === "all") return "Everyone";
  return a.target?.name || "Unknown";
}

// BB-155: amber "Conflict" badge — another assignment gives a different form to the same punches.
// Warns only; the messages say which form is used where.
export function ConflictBadge({ conflicts }) {
  if (!conflicts?.length) return null;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 cursor-help dark:border-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-3 w-3" /> Conflict{conflicts.length > 1 ? ` ×${conflicts.length}` : ""}
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-sm">
          <ul className="space-y-1.5 text-xs">
            {conflicts.map((c, i) => (
              <li key={c.withAssignmentId || i}>
                {c.message}
                {c.upcomingShifts ? <span className="opacity-70"> ({c.upcomingShifts} upcoming shift{c.upcomingShifts === 1 ? "" : "s"})</span> : null}
              </li>
            ))}
          </ul>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// Small label used in the editor's "Assigned to" list and the table.
export function AssignmentTarget({ a }) {
  return (
    <div className={`min-w-0 ${a.inactive ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="outline" className="font-normal">{scopeLabel(a.scope)}</Badge>
        <span className={`text-sm ${a.target?.missing ? "line-through text-muted-foreground" : "font-medium"}`}>{targetText(a)}</span>
        {!a.inactive && <ConflictBadge conflicts={a.conflicts} />}
      </div>
      {a.target?.missing && (
        <p className="text-xs text-destructive mt-0.5">No longer exists. Remove this assignment.</p>
      )}
      {/* BB-155: patient assignments are kept while billing is off, and skipped until it's back on */}
      {a.inactive && <p className="text-xs text-muted-foreground mt-0.5">Patient billing is off, so this is skipped.</p>}
    </div>
  );
}

// ── Tab content on the Clock-out Forms page ──────────────────────────────────
export default function TaskReportFormAssignments() {
  const { token } = useAuthStore();
  const API = process.env.NEXT_PUBLIC_API_URL;

  const [rows, setRows] = useState(null);
  const [scopes, setScopes] = useState([]);         // BB-155: tabs to show, from the server
  const [forms, setForms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [dialog, setDialog] = useState(null);       // null | { scope?, targetId?, formId? }
  const [removeTarget, setRemoveTarget] = useState(null);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [a, f] = await Promise.all([listAssignments(API, token), listForms(API, token, "active")]);
      setRows(a.data);
      setScopes(a.scopes || []);
      setForms(f.data);
    } catch (e) { setError(e.message); }
    setLoading(false);
  }, [API, token]);

  useEffect(() => { if (token) load(); }, [token, load]);

  const sorted = useMemo(
    () => [...(rows || [])].sort((a, b) => scopeRank(a.scope) - scopeRank(b.scope) || targetText(a).localeCompare(targetText(b))),
    [rows]
  );

  const onRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await deleteAssignment(API, token, removeTarget.id);
      toast.success("Assignment removed");
      setRemoveTarget(null);
      await load();
    } catch (e) { toast.error(e.message); }
    setRemoving(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <p className="text-sm text-muted-foreground max-w-2xl">
          Which questionnaire a punch gets. The most specific match wins:
          <span className="text-foreground"> {scopeOrderText(scopes)}</span>.
          No match means no questionnaire. Archived forms are skipped until restored.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={loading ? "animate-spin" : ""} /> Refresh
          </Button>
          <Button size="sm" className="bg-orange-500 hover:bg-orange-600 text-white" onClick={() => setDialog({})} disabled={!forms.length && !loading}>
            <Plus /> Assign form
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {rows === null && loading ? (
            <div className="p-6 space-y-2"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>
          ) : error ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-destructive">{error}</p>
              <Button variant="outline" size="sm" onClick={load}>Try again</Button>
            </div>
          ) : !sorted.length ? (
            <div className="py-12 text-center space-y-1">
              <p className="font-medium">No assignments yet.</p>
              <p className="text-sm text-muted-foreground">
                {forms.length ? "Until a form is assigned, nobody gets a questionnaire." : "Create a form first, then assign it here."}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Applies to</TableHead>
                  <TableHead>Form</TableHead>
                  <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sorted.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell><AssignmentTarget a={a} /></TableCell>
                    <TableCell>
                      <p className="text-sm">{a.form?.name || "—"}</p>
                      {a.formArchived && <p className="text-xs text-muted-foreground">Archived, skipped until restored</p>}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-0.5">
                        {!a.target?.missing && (
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Change form"
                            onClick={() => setDialog({ scope: a.scope, targetId: a.target?.id || null, formId: a.form?.id })}>
                            <Pencil />
                          </Button>
                        )}
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive" aria-label="Remove assignment"
                          onClick={() => setRemoveTarget(a)}>
                          <Trash2 />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <AssignFormDialog
        open={Boolean(dialog)}
        onOpenChange={(o) => { if (!o) setDialog(null); }}
        initial={dialog || {}}
        forms={forms}
        scopes={scopes}
        assignments={rows || []}
        onAssigned={() => { setDialog(null); load(); }}
      />

      <RemoveAssignmentDialog target={removeTarget} busy={removing} onCancel={() => setRemoveTarget(null)} onConfirm={onRemove} />
    </div>
  );
}

export function RemoveAssignmentDialog({ target, busy, onCancel, onConfirm }) {
  return (
    <AlertDialog open={Boolean(target)} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this assignment?</AlertDialogTitle>
          <AlertDialogDescription>
            {target && <>{scopeLabel(target.scope)} “{targetText(target)}” will no longer get {target.form?.name ? `“${target.form.name}”` : "this form"}. </>}
            The next matching rule applies instead. Questionnaires already started keep their form.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={(e) => { e.preventDefault(); onConfirm(); }} disabled={busy}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />} Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}


// ── Assign / replace dialog ──────────────────────────────────────────────────
// forms: active forms to choose from. fixedForm: { id, name } when opened from a form's editor.
// assignments: current rows (to say which form a target has now). initial: { scope, targetId, formId }.
// scopes: tabs from GET /assignments (BB-155: "patient" only while patient billing is on).
// BB-155: several targets at once (all or nothing), then a result screen with the summary + conflicts until Done.
export function AssignFormDialog({ open, onOpenChange, initial = {}, forms = [], fixedForm = null, assignments = [], scopes = [], onAssigned }) {
  const { token } = useAuthStore();
  const API = process.env.NEXT_PUBLIC_API_URL;

  const [scope, setScope] = useState("shift");
  const [picked, setPicked] = useState(() => new Set()); // target ids
  const [formId, setFormId] = useState("");
  const [targets, setTargets] = useState(null);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null); // { summary, conflicts[] } after saving

  // Tabs: the server's scopes; without them (older server), everything but Patient
  const tabs = useMemo(() => {
    const allowed = scopes?.length ? scopes : ASSIGNMENT_SCOPES.map((s) => s.id).filter((id) => id !== "patient");
    return ASSIGNMENT_SCOPES.filter((s) => allowed.includes(s.id));
  }, [scopes]);

  useEffect(() => {
    if (!open) return;
    const firstScope = initial.scope && tabs.some((t) => t.id === initial.scope) ? initial.scope : tabs[0]?.id || "shift";
    setScope(firstScope);
    setPicked(new Set(initial.targetId ? [initial.targetId] : []));
    setFormId(fixedForm?.id || initial.formId || "");
    setSearch(""); setError(null); setResult(null);
    // Reload each time it opens: shifts and patients change on other pages
    setTargets(null);
    loadAssignmentTargets(API, token).then(setTargets).catch(() => setTargets({ department: [], employee: [], shift: [], patient: [] }));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const options = scope === "all" ? [] : (targets?.[scope] || []);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.sub || ""}`.toLowerCase().includes(q)) : options;
  }, [options, search]);

  const chosenForm = fixedForm || forms.find((f) => f.id === formId);
  const hasOf = (id) => assignments.find((a) => a.scope === scope && (scope === "all" || a.target?.id === id));
  const pickedIds = [...picked];
  // Everyone: one rule. Others: the picks, minus those that already have this exact form
  const existingAll = scope === "all" ? hasOf(null) : null;
  const changing = scope === "all"
    ? !(existingAll && existingAll.form?.id === chosenForm?.id)
    : pickedIds.some((id) => hasOf(id)?.form?.id !== chosenForm?.id);
  const replacing = scope === "all"
    ? (existingAll && existingAll.form?.id !== chosenForm?.id ? [existingAll] : [])
    : pickedIds.map(hasOf).filter((a) => a && a.form?.id !== chosenForm?.id);
  const ready = Boolean(chosenForm) && (scope === "all" || pickedIds.length > 0) && changing;

  const toggle = (id) => {
    setError(null);
    setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };
  const allShownPicked = shown.length > 0 && shown.every((o) => picked.has(o.value));
  const toggleAllShown = () => {
    setPicked((s) => {
      const n = new Set(s);
      if (allShownPicked) shown.forEach((o) => n.delete(o.value));
      else shown.slice(0, 200).forEach((o) => n.add(o.value));
      return n;
    });
  };

  const submit = async () => {
    setSaving(true); setError(null);
    try {
      const label = scopeLabel(scope).toLowerCase();
      if (scope === "all") {
        const row = await putAssignment(API, token, { scope, formId: chosenForm.id });
        setResult({
          summary: `Assigned “${chosenForm.name}” to everyone${replacing.length ? ` · replaced “${replacing[0].form?.name}”` : ""}.`,
          conflicts: row?.conflicts || [],
        });
      } else {
        const data = await putAssignment(API, token, { scope, targetIds: pickedIds, formId: chosenForm.id });
        const n = data?.assignments?.length ?? pickedIds.length;
        const replaced = (data?.replaced || []).map((r) => `replaced “${r.previousForm?.name}” on ${r.target?.name}`);
        setResult({
          summary: [`Assigned “${chosenForm.name}” to ${n} ${label}${n === 1 ? "" : "s"}`, ...replaced].join(" · ") + ".",
          conflicts: (data?.assignments || []).flatMap((a) => a.conflicts || []),
        });
      }
      toast.success("Saved");
    } catch (e) {
      setError([e.message, ASSIGN_ERROR_HINT[e.code]].filter(Boolean).join(" "));
    }
    setSaving(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (saving) return; if (!o && result) onAssigned?.(); else onOpenChange(o); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{result ? "Saved" : fixedForm ? `Assign “${fixedForm.name}”` : "Assign a form"}</DialogTitle>
          {!result && (
            <DialogDescription>
              Pick who gets the questionnaire after clocking out. You can pick several. A target has one form; assigning again replaces it.
            </DialogDescription>
          )}
        </DialogHeader>

        {result ? (
          <div className="space-y-3">
            <p className="text-sm">{result.summary}</p>
            {result.conflicts.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4" /> {result.conflicts.length} conflict{result.conflicts.length === 1 ? "" : "s"}
                </p>
                <ul className="space-y-1.5 text-xs text-muted-foreground border-l-2 border-amber-300 dark:border-amber-800 pl-3 max-h-56 overflow-y-auto">
                  {result.conflicts.map((c, i) => (
                    <li key={c.withAssignmentId ? `${c.withAssignmentId}-${i}` : i}>
                      {c.message}
                      {c.upcomingShifts ? <span> ({c.upcomingShifts} upcoming shift{c.upcomingShifts === 1 ? "" : "s"})</span> : null}
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">Conflicts only warn. Change or remove an assignment if that's not what you want.</p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No conflicts.</p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Applies to</Label>
              <div className={`grid grid-cols-2 gap-2 ${tabs.length >= 5 ? "sm:grid-cols-5" : "sm:grid-cols-4"}`} role="radiogroup">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={scope === t.id}
                    onClick={() => { setScope(t.id); setPicked(new Set()); setSearch(""); setError(null); }}
                    className={`px-3 py-2 rounded-md border text-sm text-left transition-colors ${
                      scope === t.id ? "border-orange-500 font-medium" : "border-input text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{ASSIGNMENT_SCOPES.find((t) => t.id === scope)?.hint}</p>
            </div>

            {scope !== "all" && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs">{scopeLabel(scope)}s</Label>
                  <span className="text-xs text-muted-foreground">{picked.size} selected</span>
                </div>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Search ${scopeLabel(scope).toLowerCase()}s`} className="pl-8 h-9" />
                </div>
                <div className="border rounded-md max-h-56 overflow-y-auto" role="listbox" aria-multiselectable="true">
                  {!targets ? (
                    <div className="p-2 space-y-1.5"><Skeleton className="h-7 w-full" /><Skeleton className="h-7 w-full" /></div>
                  ) : shown.length === 0 ? (
                    <p className="text-sm text-muted-foreground p-3">{options.length ? "No matches." : `No ${scopeLabel(scope).toLowerCase()}s found.`}</p>
                  ) : (
                    <>
                      <button type="button" onClick={toggleAllShown}
                        className="w-full text-left px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted/50 border-b flex items-center gap-2">
                        <span className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${allShownPicked ? "bg-orange-500 border-orange-500" : "border-input"}`}>
                          {allShownPicked && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                        </span>
                        {allShownPicked ? "Clear the ones shown" : `Select all shown (${Math.min(shown.length, 200)})`}
                      </button>
                      {shown.map((o) => {
                        const on = picked.has(o.value);
                        const has = hasOf(o.value);
                        return (
                          <button
                            key={o.value}
                            type="button"
                            role="option"
                            aria-selected={on}
                            onClick={() => toggle(o.value)}
                            className={`w-full text-left px-3 py-1.5 text-sm flex items-center gap-2 ${on ? "bg-accent" : "hover:bg-muted/50"}`}
                          >
                            <span className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${on ? "bg-orange-500 border-orange-500" : "border-input"}`}>
                              {on && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block truncate">{o.label}</span>
                              {(o.sub || has) && (
                                <span className="block text-xs text-muted-foreground truncate">
                                  {[o.sub, has ? `Has “${has.form?.name}”` : null].filter(Boolean).join(" · ")}
                                </span>
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </>
                  )}
                </div>
                {picked.size > 200 && <p className="text-xs text-destructive">At most 200 at a time.</p>}
              </div>
            )}

            {!fixedForm && (
              <div className="space-y-1.5">
                <Label className="text-xs">Form</Label>
                <Select value={formId} onValueChange={(v) => { setFormId(v); setError(null); }}>
                  <SelectTrigger><SelectValue placeholder="Choose a form" /></SelectTrigger>
                  <SelectContent>
                    {forms.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                {!forms.length && <p className="text-xs text-muted-foreground">No active forms. Create one first.</p>}
              </div>
            )}

            {chosenForm && (scope === "all" || picked.size > 0) && (
              <p className="text-xs text-muted-foreground">
                {!changing
                  ? <>{scope === "all" ? "Everyone already gets" : "All of these already get"} “{chosenForm.name}”.</>
                  : replacing.length
                    ? <>This replaces the form on {replacing.length === 1 ? `“${targetText(replacing[0])}” (“${replacing[0].form?.name}”)` : `${replacing.length} of them`}. Questionnaires already started keep their form.</>
                    : null}
              </p>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button className="bg-orange-500 hover:bg-orange-600 text-white" onClick={() => onAssigned?.()}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
              <Button className="bg-orange-500 hover:bg-orange-600 text-white" onClick={submit} disabled={!ready || saving || picked.size > 200}>
                {saving && <Loader2 className="animate-spin" />}
                {scope === "all" ? (replacing.length ? "Replace" : "Assign") : `Assign${picked.size > 1 ? ` to ${picked.size}` : ""}`}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
