"use client";

// Company Employees: cards that filter, search, filters, A–Z, sorting and the table.
// Everything runs on the list already loaded (GET /api/employee returns the whole company).

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Car, ChevronLeft, ChevronRight, Eye, Pencil, RefreshCw, Search, UserCheck, UserX, X } from "lucide-react";
import ColumnSelector from "@/components/common/ColumnSelector";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  fmtDate, fmtStamp, highlight, isActive, isLead, letterOf, matchesWords, needsSetup, norm,
  ROLE_LABELS, ROLE_PILL, SORT_MENU, SORT_NAMES, sortRows, wordsOf,
} from "./employeesShared";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const PAGE_SIZES = [10, 25, 50, 100];
const NO_DEPARTMENT = "none";

const CARDS = [
  { id: "all", label: "All employees", test: () => true, color: "text-foreground" },
  { id: "active", label: "Active", hint: "can sign in", test: isActive, color: "text-green-700 dark:text-green-400" },
  { id: "inactive", label: "Inactive", hint: "can't sign in", test: (r) => !isActive(r), color: "text-muted-foreground" },
  { id: "leads", label: "Supervisors & admins", hint: "approve time", test: isLead, color: "text-indigo-700 dark:text-indigo-400" },
  { id: "setup", label: "Needs setup", hint: "missing ID, department or title", test: needsSetup, color: "text-amber-700 dark:text-amber-400" },
];

const empty = (text) => <span className="text-muted-foreground">{text}</span>;
const orNotSet = (v) => v || empty("Not set");

// Name is always shown; the rest can be turned on and off
const COLUMNS = [
  { value: "employeeId", label: "Employee ID", sort: "employeeId", render: (r) => orNotSet(r.employeeId) },
  { value: "role", label: "Role", sort: "role", render: (r) => <RolePill role={r.role} label={ROLE_LABELS[r.role]} /> },
  { value: "department", label: "Department", sort: "department", render: (r) => r.departmentName || empty("No department") },
  { value: "jobTitle", label: "Job title", sort: "title", render: (r) => orNotSet(r.title) },
  {
    value: "status", label: "Status", sort: "status",
    render: (r) => (
      <span className="inline-flex items-center gap-1.5">
        <span className={cn("h-2 w-2 rounded-full", isActive(r) ? "bg-green-600" : "bg-neutral-400")} />
        {isActive(r) ? "Active" : "Inactive"}
      </span>
    ),
  },
  { value: "hireDate", label: "Hire date", sort: "hire", render: (r) => orNotSet(fmtDate(r.hireDate)) },
  { value: "supervisor", label: "Supervisor", render: (r) => orNotSet(r.supervisorName) },
  { value: "employmentStatus", label: "Employment status", render: (r) => orNotSet(r.employmentStatusText) },
  { value: "employmentType", label: "Employment type", render: (r) => orNotSet(r.employmentTypeText) },
  { value: "exemptStatus", label: "Exempt status", render: (r) => orNotSet(r.exemptStatusText) },
  { value: "workLocation", label: "Work location", render: (r) => orNotSet(r.workLocationText) },
  { value: "probationEndDate", label: "Probation end date", render: (r) => orNotSet(r.probationText) },
  { value: "timeZone", label: "Time zone", render: (r) => orNotSet(r.timeZoneText) },
  { value: "id", label: "Internal ID", render: (r) => <span className="font-mono text-xs">{r.id}</span> },
  { value: "createdAt", label: "Created", render: (r) => fmtStamp(r.createdAt) },
  { value: "updatedAt", label: "Last updated", render: (r) => fmtStamp(r.updatedAt) },
];
const DEFAULT_COLUMNS = ["employeeId", "role", "department", "jobTitle", "status"];

export function RolePill({ role, label }) {
  return <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", ROLE_PILL[role] || ROLE_PILL.employee)}>{label || role}</span>;
}

export function EmployeeAvatar({ row, className }) {
  const last = row.last.replace(/^(de la|dela|de|del|van|von)\s+/i, "").trim();
  const initials = `${row.first.trim()[0] || ""}${last[0] || ""}`.toUpperCase() || (row.email || "?")[0].toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full text-xs font-semibold",
        ROLE_PILL[row.role] || ROLE_PILL.employee,
        className
      )}
    >
      {initials}
    </span>
  );
}

function SortHead({ label, sortKey, sort, onSort, title }) {
  const on = sort.key === sortKey;
  const Icon = !on ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead className="text-left" aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" title={title} onClick={() => onSort(sortKey)} className={cn("inline-flex items-center gap-1 rounded hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring", on && "text-foreground")}>
        {label}<Icon className={cn("h-3 w-3", on && "text-orange-600")} aria-hidden="true" />
      </button>
    </TableHead>
  );
}

export default function EmployeesList({
  rows, departments, loading, error, refreshing, onRefresh, canManage, selfId, onView, onEdit, onToggleActive,
}) {
  const [query, setQuery] = useState("");
  const [card, setCard] = useState("all");
  const [role, setRole] = useState("all");
  const [dept, setDept] = useState("all");
  const [letter, setLetter] = useState("");
  const [sort, setSort] = useState({ key: "first", dir: "asc" });
  const [visible, setVisible] = useState(DEFAULT_COLUMNS);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  const words = useMemo(() => wordsOf(query), [query]);
  const byLast = sort.key === "last";
  const test = CARDS.find((c) => c.id === card).test;

  const base = useMemo(
    () => rows.filter((r) =>
      test(r)
      && (role === "all" || r.role === role || (role === "admin" && r.role === "superadmin"))
      && (dept === "all" || (dept === NO_DEPARTMENT ? !r.departmentId : r.departmentId === dept))
      && matchesWords(r, words)),
    [rows, test, role, dept, words]
  );
  const present = useMemo(() => new Set(base.map((r) => letterOf(r, byLast))), [base, byLast]);
  const list = useMemo(
    () => sortRows(letter ? base.filter((r) => letterOf(r, byLast) === letter) : base, sort.key, sort.dir),
    [base, letter, byLast, sort]
  );

  // Any filter or sort change starts again from the first page
  useEffect(() => { setPage(1); }, [query, card, role, dept, letter, sort, pageSize]);
  const pages = Math.max(1, Math.ceil(list.length / pageSize));
  const current = Math.min(page, pages);
  const shown = list.slice((current - 1) * pageSize, current * pageSize);

  const change = (set) => (value) => { set(value); setLetter(""); };
  const sortBy = (key) => { setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" })); setLetter(""); };
  const clearAll = () => { setQuery(""); setCard("all"); setRole("all"); setDept("all"); setLetter(""); };

  const sortValue = `${sort.key}:${sort.dir}`;
  const sortOptions = SORT_MENU.includes(sortValue) ? SORT_MENU : [...SORT_MENU, sortValue];
  const columns = COLUMNS.filter((c) => visible.includes(c.value));
  const departmentsUsed = new Set(rows.map((r) => r.departmentId).filter(Boolean)).size;

  const chips = [
    query.trim() && { label: `“${query.trim()}”`, remove: () => setQuery("") },
    card !== "all" && { label: CARDS.find((c) => c.id === card).label, remove: () => setCard("all") },
    role !== "all" && { label: `Role: ${ROLE_LABELS[role]}`, remove: () => setRole("all") },
    dept !== "all" && { label: dept === NO_DEPARTMENT ? "No department" : departments.find((d) => d.id === dept)?.name || "Department", remove: () => setDept("all") },
    letter && { label: `${byLast ? "Last" : "First"} name ${letter}…`, remove: () => setLetter("") },
  ].filter(Boolean);

  const iconButton = "h-8 w-8 text-muted-foreground hover:text-foreground";

  return (
    <div className="space-y-4">
      {/* Cards double as quick filters */}
      <div role="group" aria-label="Quick filters" className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {CARDS.map((c) => {
          const on = card === c.id;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              onClick={() => { setCard(on ? "all" : c.id); setLetter(""); }}
              className={cn(
                "flex flex-col gap-0.5 rounded-xl border bg-card px-4 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-orange-500 bg-orange-50 dark:bg-orange-950/30" : "hover:border-orange-300"
              )}
            >
              <span className="text-sm font-medium text-muted-foreground">{c.label}</span>
              <span className={cn("text-2xl font-bold", c.color)}>{loading && !rows.length ? "–" : rows.filter(c.test).length}</span>
              <span className="text-xs text-muted-foreground">
                {c.hint || (departmentsUsed === 1 ? "1 department" : `${departmentsUsed} departments`)}
              </span>
            </button>
          );
        })}
      </div>

      <section aria-labelledby="employees-heading" className="overflow-hidden rounded-xl border bg-card">
        <div className="space-y-3 border-b p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="employees-heading" className="mr-2 font-semibold">Employees <span className="text-muted-foreground">{list.length}</span></h2>
            <div className="relative min-w-[14rem] max-w-md flex-1">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => change(setQuery)(e.target.value)}
                placeholder="Search name, email, username or employee ID"
                aria-label="Search employees"
                className="h-9 px-8"
              />
              {query && (
                <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Select value={role} onValueChange={change(setRole)}>
              <SelectTrigger className="h-9 w-36" aria-label="Role"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All roles</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="supervisor">Supervisor</SelectItem>
                <SelectItem value="employee">Employee</SelectItem>
              </SelectContent>
            </Select>
            <Select value={dept} onValueChange={change(setDept)}>
              <SelectTrigger className="h-9 w-44" aria-label="Department"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All departments</SelectItem>
                {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                <SelectItem value={NO_DEPARTMENT}>No department</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sortValue} onValueChange={(v) => { const [key, dir] = v.split(":"); setSort({ key, dir }); setLetter(""); }}>
              <SelectTrigger className="h-9 w-44" aria-label="Sort"><SelectValue /></SelectTrigger>
              <SelectContent>
                {sortOptions.map((v) => <SelectItem key={v} value={v}>{SORT_NAMES[v]}</SelectItem>)}
              </SelectContent>
            </Select>
            <ColumnSelector options={COLUMNS.map(({ value, label }) => ({ value, label }))} visible={visible} setVisible={setVisible} />
            <Button variant="ghost" size="icon" className="h-9 w-9" onClick={onRefresh} disabled={refreshing || loading} aria-label="Refresh" title="Refresh">
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
            </Button>
          </div>

          <div role="group" aria-label={`${byLast ? "Last" : "First"} name starts with`} className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-muted-foreground">{byLast ? "Last" : "First"} name starts with</span>
            {LETTERS.map((l) => {
              const on = letter === l;
              return (
                <button
                  key={l}
                  type="button"
                  aria-pressed={on}
                  disabled={!on && !present.has(l)}
                  onClick={() => setLetter(on ? "" : l)}
                  className={cn(
                    "h-6 w-6 rounded text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    on ? "bg-orange-500 text-white" : "enabled:hover:bg-muted disabled:text-muted-foreground/40"
                  )}
                >
                  {l}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
            <span>Showing {list.length} of {rows.length}</span>
            {chips.map((c) => (
              <button key={c.label} type="button" onClick={c.remove} aria-label={`Remove filter ${c.label}`} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-foreground hover:border-orange-300">
                {c.label}<X className="h-3 w-3" />
              </button>
            ))}
            {chips.length > 0 && <button type="button" onClick={clearAll} className="font-medium text-orange-700 hover:underline dark:text-orange-300">Clear all</button>}
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <SortHead
                label={byLast ? "Name (last, first)" : "Name"}
                sortKey={byLast ? "last" : "first"}
                sort={sort}
                onSort={sortBy}
                title="Click to reverse. Use the sort menu to switch between first and last name."
              />
              {columns.map((c) => c.sort
                ? <SortHead key={c.value} label={c.label} sortKey={c.sort} sort={sort} onSort={sortBy} />
                : <TableHead key={c.value} className="text-left">{c.label}</TableHead>)}
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && !rows.length ? (
              Array.from({ length: 8 }).map((_, i) => (
                <TableRow key={i}><TableCell colSpan={columns.length + 2}><Skeleton className="h-9 w-full" /></TableCell></TableRow>
              ))
            ) : shown.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length + 2} className="py-12">
                  {error ? (
                    <div className="space-y-3">
                      <p className="text-destructive">{error}</p>
                      <Button variant="outline" size="sm" onClick={onRefresh}>Try again</Button>
                    </div>
                  ) : rows.length === 0 ? (
                    <p className="text-muted-foreground">No employees yet.</p>
                  ) : (
                    <div className="space-y-3">
                      <p className="font-semibold">{norm(query).trim() ? `No employees match “${query.trim()}”` : "No employees match these filters"}</p>
                      <p className="text-muted-foreground">Search looks at first and last name, email, username and employee ID. Accents and capitals don&apos;t matter.</p>
                      <Button variant="outline" size="sm" onClick={clearAll}>Clear search and filters</Button>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ) : shown.map((r) => {
              const self = r.id === selfId;
              const active = isActive(r);
              const selfNote = "You can't change your own account here";
              return (
                <TableRow key={r.id} onClick={() => onView(r)} className="cursor-pointer">
                  <TableCell className="text-left">
                    <div className={cn("flex items-center gap-3", !active && "opacity-70")}>
                      <EmployeeAvatar row={r} />
                      <div className="min-w-0">
                        <button type="button" onClick={(e) => { e.stopPropagation(); onView(r); }} className="text-left font-medium text-foreground hover:underline">
                          {highlight(byLast && r.last ? `${r.last}, ${r.first}` : r.name, words).map((p, i) =>
                            p.hit ? <mark key={i} className="rounded-sm bg-orange-200 text-inherit dark:bg-orange-900">{p.text}</mark> : <span key={i}>{p.text}</span>)}
                        </button>
                        {r.isDriver && <Car className="ml-1.5 inline h-3.5 w-3.5 text-muted-foreground" aria-label="Driver schedule" />}
                        <div className="text-xs text-muted-foreground">{r.email}</div>
                      </div>
                    </div>
                  </TableCell>
                  {columns.map((c) => <TableCell key={c.value} className={cn("whitespace-nowrap text-left", !active && "opacity-70")}>{c.render(r)}</TableCell>)}
                  <TableCell className="whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                    <Button variant="ghost" size="icon" className={iconButton} onClick={() => onView(r)} aria-label={`View ${r.name}`} title="View"><Eye className="h-4 w-4" /></Button>
                    {canManage && (
                      <>
                        <Button variant="ghost" size="icon" className={iconButton} onClick={() => onEdit(r)} disabled={self} aria-label={`Edit ${r.name}`} title={self ? selfNote : "Edit"}><Pencil className="h-4 w-4" /></Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className={cn(iconButton, active && "hover:text-destructive")}
                          onClick={() => onToggleActive(r)}
                          disabled={self}
                          aria-label={`${active ? "Deactivate" : "Reactivate"} ${r.name}`}
                          title={self ? selfNote : active ? "Deactivate" : "Reactivate"}
                        >
                          {active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                        </Button>
                      </>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        {list.length > PAGE_SIZES[0] && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-sm text-muted-foreground">
            <div className="flex items-center gap-2">
              <span>Rows</span>
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger className="h-8 w-20" aria-label="Rows per page"><SelectValue /></SelectTrigger>
                <SelectContent>{PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <span>{(current - 1) * pageSize + 1}–{Math.min(current * pageSize, list.length)} of {list.length}</span>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage(current - 1)} disabled={current <= 1} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => setPage(current + 1)} disabled={current >= pages} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
