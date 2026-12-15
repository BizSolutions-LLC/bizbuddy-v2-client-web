"use client";

// Add / Edit employee. The common fields first; the rest under "More details".
// onSave(form) returns { field: message } to mark fields, or nothing.
// Mount it with a key per employee: the form starts from `employee` (null = add).

import { useState } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  EMPLOYMENT_STATUS, EMPLOYMENT_TYPE, EXEMPT_STATUS, isActive, nameOf, NONE, norm, ROLE_LABELS, toForm, val, WORK_LOCATION,
} from "./employeesShared";

const optionsOf = (map) => Object.entries(map);

function Field({ label, required, error, hint, wide, children }) {
  return (
    <div className={cn("space-y-1.5", wide && "sm:col-span-2")}>
      <label className="block space-y-1.5 text-sm font-medium">
        <span>{label}{required && <span className="text-orange-600"> *</span>}</span>
        {children}
      </label>
      {error ? <p className="text-xs text-destructive" role="alert">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function EmployeeFormDialog({ employee, employees, departments, showDriver, openMore = false, saving, onSave, onClose }) {
  const isNew = !employee;
  const [form, setForm] = useState(() => toForm(employee));
  const [errors, setErrors] = useState({});
  const [more, setMore] = useState(openMore);
  const [showPassword, setShowPassword] = useState(false);
  const before = toForm(employee);
  const hasDetail = Boolean(employee?.employmentDetail);

  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));
  };

  // Same people as before: active supervisors and admins, plus the current one if no longer active
  const leads = employees.filter((e) => e.id !== employee?.id && isActive(e) && e.role !== "employee");
  const currentLead = form.supervisorId !== NONE && !leads.some((e) => e.id === form.supervisorId)
    ? employees.find((e) => e.id === form.supervisorId) || employee?.employmentDetail?.supervisor
    : null;

  const check = () => {
    const out = {};
    const others = employees.filter((e) => e.id !== employee?.id);
    const email = val(form.email);
    if (!val(form.firstName)) out.firstName = "Enter a first name";
    if (!val(form.lastName)) out.lastName = "Enter a last name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || "")) out.email = "Enter a valid email";
    else if (others.some((e) => norm(e.email) === norm(email))) out.email = "Another employee already uses this email";
    if (isNew && !val(form.password)) out.password = "Enter a password";
    const no = val(form.employeeId);
    if (no && others.some((e) => e.employeeId === no)) out.employeeId = "Another employee already uses this ID";
    return out;
  };

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const found = check();
    setErrors(found);
    if (Object.keys(found).length) return;
    const refused = await onSave(form);
    if (refused) setErrors(refused);
  };

  const text = (key, label, props = {}) => {
    const { required, wide, hint, ...input } = props;
    return (
      <Field label={label} required={required} wide={wide} hint={hint} error={errors[key]}>
        <Input value={form[key]} onChange={(e) => set(key, e.target.value)} aria-invalid={Boolean(errors[key])} className={cn("font-normal", errors[key] && "border-destructive")} {...input} />
      </Field>
    );
  };
  const select = (key, label, options, props = {}) => (
    <Field label={label} hint={props.hint} wide={props.wide}>
      <Select value={form[key]} onValueChange={(v) => set(key, v)} disabled={props.disabled}>
        <SelectTrigger className="font-normal" aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
  // The server can't clear these once set, so "Not set" is only offered while it's still empty
  const detailSelect = (key, label, map) => select(key, label, [...(before[key] === NONE ? [[NONE, "Not set"]] : []), ...optionsOf(map)]);

  const roles = ["employee", "supervisor", "admin", ...(before.role === "superadmin" ? ["superadmin"] : [])];

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col gap-0 p-0">
        <DialogHeader className="border-b p-5 pr-12">
          <DialogTitle>{isNew ? "Add employee" : `Edit ${nameOf(employee)}`}</DialogTitle>
          <DialogDescription>
            Fields with * are required.{isNew && " They'll get a welcome email with their sign-in details."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {text("firstName", "First name", { required: true })}
              {text("lastName", "Last name", { required: true, placeholder: "e.g. de la Cruz" })}
              {text("email", "Email", { required: true, type: "email", wide: true })}
              <Field label={isNew ? "Password" : "New password"} required={isNew} error={errors.password} hint={isNew ? null : "Leave blank to keep the current one."} wide>
                <div className="relative">
                  <Input
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => set("password", e.target.value)}
                    aria-invalid={Boolean(errors.password)}
                    className={cn("pr-10 font-normal", errors.password && "border-destructive")}
                  />
                  <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex items-center pr-3 text-muted-foreground hover:text-foreground">
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </Field>
              {text("employeeId", "Employee ID", { placeholder: "e.g. EMP-0141" })}
              {text("jobTitle", "Job title", { placeholder: "e.g. Assistant Teacher" })}
              {select("role", "Role", roles.map((r) => [r, ROLE_LABELS[r]]))}
              {select("departmentId", "Department", [[NONE, "No department"], ...departments.map((d) => [d.id, d.name])])}
              {!isNew && select("status", "Account status", [["active", "Active · can sign in"], ["inactive", "Inactive · can't sign in"]])}
              {text("hireDate", "Hire date", { type: "date" })}
            </div>

            <div className="border-t pt-4">
              <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)} className="flex items-center gap-1 rounded text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {more ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                More details
                <span className="font-normal text-muted-foreground">· phone{!isNew && ", address, supervisor"}, employment</span>
              </button>
              {more && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {text("phone", "Phone", { type: "tel" })}
                  {text("timeZone", "Time zone", { placeholder: "e.g. America/Los_Angeles" })}
                  {detailSelect("employmentStatus", "Employment status", EMPLOYMENT_STATUS)}
                  {detailSelect("employmentType", "Employment type", EMPLOYMENT_TYPE)}
                  {detailSelect("exemptStatus", "Exempt status", EXEMPT_STATUS)}
                  {detailSelect("workLocation", "Work location", WORK_LOCATION)}
                  {text("probationEndDate", "Probation end date", { type: "date" })}
                  {!isNew && select(
                    "supervisorId",
                    "Direct supervisor",
                    [
                      [NONE, "No direct supervisor"],
                      ...(currentLead ? [[form.supervisorId, `${nameOf(currentLead)} (former supervisor)`]] : []),
                      ...leads.map((e) => [e.id, nameOf(e)]),
                    ],
                    { disabled: !hasDetail, hint: hasDetail ? null : "Fill in an employment detail and save first, then reopen to assign a supervisor." }
                  )}
                  {!isNew && (
                    <>
                      {text("addressLine", "Address", { wide: true })}
                      {text("city", "City")}
                      {text("state", "State")}
                      {text("postalCode", "Postal code")}
                    </>
                  )}
                  {!isNew && showDriver && (
                    <div className="flex items-center justify-between gap-4 rounded-md border p-3 sm:col-span-2">
                      <div>
                        <p className="text-sm font-medium">Driver schedule</p>
                        <p className="text-xs text-muted-foreground">Follows a driver shift. The punch type is set automatically at shift boundaries.</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={form.isDriver}
                        aria-label="Driver schedule"
                        onClick={() => set("isDriver", !form.isDriver)}
                        className={cn("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring", form.isDriver ? "bg-orange-500" : "bg-muted-foreground/30")}
                      >
                        <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", form.isDriver ? "translate-x-6" : "translate-x-1")} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 border-t p-4 sm:gap-0">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" className="bg-orange-500 text-white hover:bg-orange-600" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {saving ? "Saving…" : isNew ? "Add employee" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
