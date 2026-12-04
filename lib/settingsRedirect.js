// lib/settingsRedirect.js
// BB-131: old settings URLs (Leave Settings, Clock-out Forms, Notifications, History,
// Subscription, Deletion, ?tab= on Configurations) now live under Configurations.
// Builds the new URL and keeps the query (e.g. ?section=leave-credits, a payment return).
export function withQuery(path, searchParams) {
  const qs = new URLSearchParams();
  Object.entries(searchParams || {}).forEach(([k, v]) => {
    if (Array.isArray(v)) v.forEach((x) => qs.append(k, x));
    else if (v != null) qs.append(k, v);
  });
  const s = qs.toString();
  return s ? `${path}?${s}` : path;
}
