// lib/holidaysApi.js
//
// BB-169: company holidays + Identified Holiday Leave (server /api/holidays).
// Read: admins + supervisors. Write / compute / apply: admins + superadmins.
// Every call returns the server JSON; a failed call throws an Error with `code` and `status`.

const API = process.env.NEXT_PUBLIC_API_URL;

export const HOLIDAY_TYPES = [
  { value: "regular", label: "Regular" },
  { value: "special", label: "Special" },
  { value: "double", label: "Double" },
];
export const holidayTypeLabel = (t) => HOLIDAY_TYPES.find((x) => x.value === t)?.label || "Regular";

export const HOLIDAY_NAME_MAX = 100;
export const HOLIDAY_DESC_MAX = 500;

async function call(token, path, { method = "GET", body } = {}) {
  const res = await fetch(`${API}/api/holidays${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(j?.message || j?.error || "Something went wrong with holidays.");
    err.code = j?.code || null;
    err.status = res.status;
    throw err;
  }
  return j;
}

export const listHolidays = (token, year) => call(token, `?year=${encodeURIComponent(year)}`);
export const createHoliday = (token, body) => call(token, "", { method: "POST", body });
export const updateHoliday = (token, id, body) => call(token, `/${id}`, { method: "PATCH", body });
export const deleteHoliday = (token, id) => call(token, `/${id}`, { method: "DELETE" });
export const computeHolidayLeave = (token, id) => call(token, `/${id}/compute`, { method: "POST" });
export const applyHolidayLeave = (token, id) => call(token, `/${id}/apply`, { method: "POST" });

// "Dec 25" / "Thu, Dec 25, 2026" from a YYYY-MM-DD company calendar date (no zone shift)
export function fmtHolidayDate(ymd, { weekday = false, year = false } = {}) {
  if (!ymd) return "—";
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", {
    ...(weekday && { weekday: "short" }),
    month: "short",
    day: "numeric",
    ...(year && { year: "numeric" }),
    timeZone: "UTC",
  });
}

export const fmtHours = (h) => {
  const n = Number(h) || 0;
  return `${Number.isInteger(n) ? n : +n.toFixed(2)}h`;
};

// "2 departments, 3 employees"
export function appliesToText(appliesTo) {
  const d = appliesTo?.departments?.length || 0;
  const e = appliesTo?.employees?.length || 0;
  const parts = [];
  if (d) parts.push(`${d} department${d === 1 ? "" : "s"}`);
  if (e) parts.push(`${e} employee${e === 1 ? "" : "s"}`);
  return parts.join(", ") || "nobody picked";
}
