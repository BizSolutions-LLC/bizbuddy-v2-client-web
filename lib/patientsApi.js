// lib/patientsApi.js
// BB-154 (patient billing, slice 1): the company switch, the Patients list and the patient on shift templates.
// Server: GET /api/company-settings → patientBillingEnabled; /api/patients (list, one, create, update, delete).
// Every error is { message, code }: PATIENT_BILLING_OFF (403), INVALID_PATIENT (400), PATIENT_NUMBER_TAKEN (409),
// PATIENT_NOT_FOUND (404), PATIENT_INACTIVE (400), PATIENT_IN_USE (409).

/** Configurations announces a change so the sidebar shows / hides "Patients" without a reload */
export const PATIENT_BILLING_SETTING_EVENT = "bizbuddy:patient-billing-setting";

export function announcePatientBillingSetting(enabled) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PATIENT_BILLING_SETTING_EVENT, { detail: { enabled: Boolean(enabled) } }));
}

/** Patient Number: 1–30 letters, digits, - or _ (unique per company, case-insensitive — the server checks that) */
export const PATIENT_NUMBER_RE = /^[A-Za-z0-9_-]{1,30}$/;
export const PATIENT_LABEL_MAX = 60;

const MESSAGES = {
  PATIENT_BILLING_OFF: "Patient billing is off for this company.",
  INVALID_PATIENT: "Check the patient number and name.",
  PATIENT_NUMBER_TAKEN: "That patient number is already used.",
  PATIENT_NOT_FOUND: "That patient no longer exists.",
  PATIENT_INACTIVE: "That patient is inactive. Set it active first, or pick another patient.",
  PATIENT_IN_USE: "Shift templates still bill to this patient, so it can't be deleted.",
};

export class PatientsApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code || null;
  }
}

/** A readable message for a server error (the server's own text first) */
export const patientErrorText = (e) => e?.message || MESSAGES[e?.code] || "Something went wrong";

async function call(apiUrl, token, path, { method = "GET", body } = {}) {
  const res = await fetch(`${apiUrl}/api/patients${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new PatientsApiError(j.message || MESSAGES[j.code] || `Request failed (${res.status})`, res.status, j.code);
  return j;
}

export async function fetchPatientBillingEnabled(apiUrl, token) {
  const res = await fetch(`${apiUrl}/api/company-settings`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new PatientsApiError(j.message || "Failed to load company settings", res.status, j.code);
  return Boolean(j.data?.patientBillingEnabled);
}

/** status: active | inactive | all; q: search number or name */
export async function listPatients(apiUrl, token, { status = "active", q = "" } = {}) {
  const params = new URLSearchParams({ status });
  if (q.trim()) params.set("q", q.trim());
  const j = await call(apiUrl, token, `?${params}`);
  return j.data || [];
}

/** One patient, with shifts[] billed to it */
export async function getPatient(apiUrl, token, id) {
  const j = await call(apiUrl, token, `/${encodeURIComponent(id)}`);
  return j.data;
}

export async function createPatient(apiUrl, token, { patientNumber, label }) {
  const j = await call(apiUrl, token, "", { method: "POST", body: { patientNumber, label } });
  return j.data;
}

export async function updatePatient(apiUrl, token, id, patch) {
  const j = await call(apiUrl, token, `/${encodeURIComponent(id)}`, { method: "PATCH", body: patch });
  return j.data;
}

export async function deletePatient(apiUrl, token, id) {
  await call(apiUrl, token, `/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** "1234 – Carlo C." (the server sends displayName; built here when only number + label are known) */
export const patientName = (p) => (p ? p.displayName || `${p.patientNumber} – ${p.label}` : "");
