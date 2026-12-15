// Shared by the Company Employees page parts: labels, search, sorting, form <-> API shapes.

export const val = (v) => (v?.trim() ? v.trim() : undefined);

export const ROLE_LABELS = { superadmin: "Super admin", admin: "Admin", supervisor: "Supervisor", employee: "Employee" };
const ROLE_RANK = { superadmin: 0, admin: 1, supervisor: 2, employee: 3 };
export const ROLE_PILL = {
  superadmin: "bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300",
  admin: "bg-orange-100 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300",
  supervisor: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300",
  employee: "bg-muted text-foreground",
};

export const EMPLOYMENT_STATUS = { full_time: "Full-time", part_time: "Part-time", contract: "Contract" };
export const EXEMPT_STATUS = { exempt: "Exempt", non_exempt: "Non-exempt" };
export const EMPLOYMENT_TYPE = { employee_W2: "W-2 Employee", contractor_1099: "1099 Contractor" };
export const WORK_LOCATION = { onsite: "On-site", remote: "Remote", hybrid: "Hybrid" };

export const isActive = (e) => e.status === "active";
export const nameOf = (e) => `${e.profile?.firstName || ""} ${e.profile?.lastName || ""}`.trim() || e.email || "Unknown";

// Hire and probation dates are calendar dates kept at UTC midnight: read them in UTC, so they
// don't show a day early west of Greenwich.
export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "";
export const fmtStamp = (d) =>
  d ? new Date(d).toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** One flat row per employee, "" for anything not set. */
export function toRow(e) {
  const detail = e.employmentDetail || {};
  const direct = detail.supervisor || null;
  const sup = direct || e.department?.supervisor || null;
  const first = e.profile?.firstName || "";
  const last = e.profile?.lastName || "";
  return {
    ...e,
    first, last,
    name: nameOf(e),
    departmentId: e.department?.id || "",
    departmentName: e.department?.name || "",
    title: detail.jobTitle || "",
    isDriver: detail.isDriver ?? false,
    supervisorName: sup ? nameOf(sup) : "",
    supervisorKind: direct ? "direct" : sup ? "department" : "",
    employmentStatusText: EMPLOYMENT_STATUS[detail.employmentStatus] || "",
    exemptStatusText: EXEMPT_STATUS[detail.exemptStatus] || "",
    employmentTypeText: EMPLOYMENT_TYPE[detail.employmentType] || "",
    workLocationText: WORK_LOCATION[detail.workLocation] || "",
    timeZoneText: detail.timeZone || "",
    probationText: fmtDate(detail.probationEndDate),
    address: [
      e.profile?.addressLine,
      e.profile?.city,
      [e.profile?.state, e.profile?.postalCode].filter(Boolean).join(" "),
    ].filter(Boolean).join(", "),
  };
}

export const needsSetup = (r) => !r.employeeId || !r.departmentId || !r.title;
export const isLead = (r) => r.role !== "employee";

// ── Search: accents and capitals don't matter ────────────────────────────────
export const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const wordsOf = (q) => norm(q).split(/\s+/).filter(Boolean);
export const matchesWords = (r, words) => {
  if (!words.length) return true;
  const hay = norm([r.first, r.last, r.first, r.email, r.username, r.employeeId, r.id].join(" "));
  return words.every((w) => hay.includes(w));
};

/** "Chloé" + ["chlo"] → [{ text, hit }] */
export function highlight(text, words) {
  const chars = Array.from(text);
  if (!words.length) return [{ text, hit: false }];
  const owner = []; // normalized position → index in chars
  let flat = "";
  chars.forEach((c, i) => { for (const n of norm(c)) { flat += n; owner.push(i); } });
  const marks = new Set();
  words.forEach((w) => {
    for (let i = flat.indexOf(w); i >= 0; i = flat.indexOf(w, i + w.length)) {
      for (let k = i; k < i + w.length; k++) marks.add(owner[k]);
    }
  });
  const parts = [];
  chars.forEach((c, i) => {
    const hit = marks.has(i);
    if (!parts.length || parts[parts.length - 1].hit !== hit) parts.push({ text: "", hit });
    parts[parts.length - 1].text += c;
  });
  return parts;
}

// ── Sorting: empty values always last ────────────────────────────────────────
export const SORT_NAMES = {
  "first:asc": "First name A–Z", "first:desc": "First name Z–A",
  "last:asc": "Last name A–Z", "last:desc": "Last name Z–A",
  "employeeId:asc": "Employee ID", "employeeId:desc": "Employee ID, reversed",
  "department:asc": "Department A–Z", "department:desc": "Department Z–A",
  "hire:desc": "Newest hire first", "hire:asc": "Oldest hire first",
  "role:asc": "Role", "role:desc": "Role, reversed",
  "title:asc": "Job title A–Z", "title:desc": "Job title Z–A",
  "status:asc": "Status", "status:desc": "Status, reversed",
};
export const SORT_MENU = ["first:asc", "first:desc", "last:asc", "last:desc", "employeeId:asc", "department:asc", "hire:desc"];

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true, ignorePunctuation: true });
const SORT_KEY = {
  first: (r) => `${r.first} ${r.last}`.trim(),
  last: (r) => `${r.last} ${r.first}`.trim(),
  employeeId: (r) => r.employeeId || "",
  department: (r) => r.departmentName,
  hire: (r) => r.hireDate || "",
  role: (r) => String(ROLE_RANK[r.role] ?? 9),
  title: (r) => r.title,
  status: (r) => r.status || "",
};
export function sortRows(rows, key, dir) {
  const get = SORT_KEY[key];
  const sign = dir === "desc" ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (!x !== !y) return x ? -1 : 1;
    return collator.compare(x, y) * sign || collator.compare(a.name, b.name);
  });
}
export const letterOf = (r, byLast) => norm(byLast ? r.last : r.first).replace(/^[^a-z]+/, "").charAt(0).toUpperCase();

// ── Form ─────────────────────────────────────────────────────────────────────
export const NONE = "none"; // the Select primitive can't hold an empty value

export function toForm(e) {
  const d = e?.employmentDetail || {};
  return {
    firstName: e?.profile?.firstName || "",
    lastName: e?.profile?.lastName || "",
    email: e?.email || "",
    password: "",
    role: e?.role || "employee",
    status: e?.status || "active",
    departmentId: e?.department?.id || NONE,
    employeeId: e?.employeeId || "",
    hireDate: e?.hireDate ? e.hireDate.split("T")[0] : "",
    phone: e?.profile?.phoneNumber || "",
    jobTitle: d.jobTitle || "",
    employmentStatus: d.employmentStatus || NONE,
    exemptStatus: d.exemptStatus || NONE,
    employmentType: d.employmentType || NONE,
    workLocation: d.workLocation || NONE,
    probationEndDate: d.probationEndDate ? d.probationEndDate.split("T")[0] : "",
    timeZone: d.timeZone || "",
    isDriver: d.isDriver ?? false,
    supervisorId: d.supervisor?.id || NONE,
    addressLine: e?.profile?.addressLine || "",
    city: e?.profile?.city || "",
    state: e?.profile?.state || "",
    postalCode: e?.profile?.postalCode || "",
  };
}

const pick = (v) => (v === NONE ? undefined : val(v));

export function toCreatePayload(f) {
  return {
    firstName: val(f.firstName),
    lastName: val(f.lastName),
    email: val(f.email),
    password: val(f.password),
    role: f.role,
    departmentId: pick(f.departmentId),
    employeeId: val(f.employeeId),
    hireDate: val(f.hireDate),
    phone: val(f.phone),
    jobTitle: val(f.jobTitle),
    employmentStatus: pick(f.employmentStatus),
    exemptStatus: pick(f.exemptStatus),
    employmentType: pick(f.employmentType),
    workLocation: pick(f.workLocation),
    probationEndDate: val(f.probationEndDate),
    timeZone: val(f.timeZone),
  };
}

/**
 * Only what changed. A cleared field goes as null, because the server ignores a missing one; an
 * untouched empty one isn't sent, so saving never creates an empty employment record.
 * (Employment status, exempt status, type and work location can't be set back to "Not set": the
 * server has no way to clear them. The form keeps a chosen one.)
 */
export function toUpdatePayload(f, original, { hasDetail }) {
  const before = toForm(original);
  const out = {};
  const put = (key) => {
    const now = pick(f[key]) ?? null;
    if (now !== (pick(before[key]) ?? null)) out[key] = now;
  };
  [
    "firstName", "lastName", "email", "role", "status", "departmentId", "employeeId", "hireDate", "phone", "jobTitle",
    "probationEndDate", "timeZone", "addressLine", "city", "state", "postalCode",
  ].forEach(put);
  ["employmentStatus", "exemptStatus", "employmentType", "workLocation"].forEach((key) => {
    if (f[key] !== before[key] && f[key] !== NONE) out[key] = f[key];
  });
  if (f.isDriver !== before.isDriver) out.isDriver = f.isDriver;
  if (hasDetail) put("supervisorId");
  if (val(f.password)) out.password = val(f.password);
  return out;
}
