// lib/otRequestsApi.js
//
// BB-161: OT approval mode. `otPreApprovalEnabled` false = post-approval (default: request OT
// after the punch, POST /api/overtime/submit), true = pre-approval: the employee requests OT
// during TODAY's shift (or later the same day), and the cutoff page pays only
// shift start → shift end + the day's approved OT hours.
// Reworked 2026-12-04: no lead days any more (otPreApprovalLeadDays is ignored, never sent).
// Server:
//   Employee  GET  /api/overtime/requests/my?from&to&status → { rule: { enabled, mode: "pre"|"post", today, earliestDate }, requests }
//             POST /api/overtime/requests { hours, reason, approverId }  (always today, company zone; needs a punch today)
//             PUT  /api/overtime/requests/:id/cancel  (pending only)
//   Approvers GET  /api/overtime/requests?status&from&to&userId&departmentId → { rule, requests, counts }
//             PUT  /api/overtime/requests/:id/approve { note?, hours? }  (hours may only lower it)
//             PUT  /api/overtime/requests/:id/reject  { note? }
// Request: { id, userId, employee: { id, name, employeeId, department }, date, hours, reason,
//            approverId, approver, status: pending|approved|rejected|cancelled,
//            decidedBy, decidedAt, decisionNote, createdAt }

export const OT_HOURS_MIN = 0.25;
export const OT_HOURS_MAX = 16;

const MESSAGES = {
  OT_PREAPPROVAL_OFF: "Your company approves OT after the punch. Request it from Punch Logs instead.",
  OT_PREAPPROVAL_REQUIRED: "Your company approves OT before it's worked. Request it from the Punch page during your shift.",
  OT_REQUEST_EXISTS: "You already have an open OT request for today.",
  OT_REQUEST_NEEDS_PUNCH: "Clock in first, then request OT for today.",
  OT_REQUEST_TODAY_ONLY: "OT can only be requested for today.",
  APPROVER_REQUIRED: "Choose who should approve it.",
  OT_REQUEST_LOCKED: "This request is already approved. Ask your approver to change it.",
  OT_REQUEST_CLOSED: "This request was already decided.",
  OT_REQUEST_PENDING: "This day has a pending OT request. Approve or reject it first, then approve the punch.",
};

export class OtRequestError extends Error {
  constructor(message, status, code, body) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

// "Dec 10, 2026" from "YYYY-MM-DD" (a calendar date, no zone shift)
export const fmtOtDate = (ymd) => {
  if (!ymd) return "";
  const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
};

export const fmtOtHours = (h) => `${Number(Number(h || 0).toFixed(2))}h`;

export const otErrorMessage = (j, fallback) => MESSAGES[j?.code] || j?.message || j?.error || fallback;

async function call(apiUrl, token, path, { method = "GET", body } = {}) {
  const res = await fetch(`${apiUrl}/api/overtime/requests${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: "no-store",
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new OtRequestError(otErrorMessage(j, `Request failed (${res.status})`), res.status, j.code, j);
  return j;
}

const qs = (params) => {
  const p = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => { if (v != null && v !== "" && v !== "all") p.set(k, v); });
  const s = p.toString();
  return s ? `?${s}` : "";
};

/** Employee: { rule, requests } */
export async function getMyOtRequests(apiUrl, token, params) {
  const j = await call(apiUrl, token, `/my${qs(params)}`);
  return { rule: j.data?.rule || { enabled: false }, requests: j.data?.requests || [] };
}

// Always for today (company zone); the server picks the date
export async function createOtRequest(apiUrl, token, { hours, reason, approverId }) {
  const j = await call(apiUrl, token, "", { method: "POST", body: { hours, reason, approverId } });
  return j.data;
}

export async function cancelOtRequest(apiUrl, token, id) {
  const j = await call(apiUrl, token, `/${encodeURIComponent(id)}/cancel`, { method: "PUT" });
  return j.data;
}

/** Approvers: { rule, requests, counts: { pending, approved } } */
export async function listOtRequests(apiUrl, token, params) {
  const j = await call(apiUrl, token, qs(params));
  return {
    rule: j.data?.rule || { enabled: false },
    requests: j.data?.requests || [],
    counts: j.data?.counts || { pending: 0, approved: 0 },
  };
}

export async function approveOtRequest(apiUrl, token, id, { note, hours } = {}) {
  const body = {};
  if (note?.trim()) body.note = note.trim();
  if (hours != null && hours !== "") body.hours = Number(hours);
  const j = await call(apiUrl, token, `/${encodeURIComponent(id)}/approve`, { method: "PUT", body });
  return j.data;
}

export async function rejectOtRequest(apiUrl, token, id, { note } = {}) {
  const j = await call(apiUrl, token, `/${encodeURIComponent(id)}/reject`, {
    method: "PUT",
    body: note?.trim() ? { note: note.trim() } : {},
  });
  return j.data;
}

/** Same people as the leave form (GET /api/leaves/approvers): supervisors + approvers, no duplicates */
export async function getOtApprovers(apiUrl, token) {
  const res = await fetch(`${apiUrl}/api/leaves/approvers`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.message || "Failed to load approvers");
  const seen = new Set();
  return [...(j.data?.supervisors || []), ...(j.data?.approvers || [])]
    .filter((a) => a?.id && !seen.has(a.id) && seen.add(a.id))
    .map((a) => ({ id: a.id, label: a.name || a.email || a.username || `User ${a.id}` }));
}

// Round to quarter hours, like the server
export const roundQuarter = (h) => Math.round(Number(h) * 4) / 4;

// "YYYY-MM-DD" of a moment in a time zone (company zone); null zone = the browser's
export const ymdInZone = (ms, timeZone) => {
  if (ms == null) return "";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString("en-CA");
  }
};
