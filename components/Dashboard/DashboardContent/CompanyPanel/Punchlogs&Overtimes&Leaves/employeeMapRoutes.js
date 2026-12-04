// BB-128: helpers for the Employee Map, shared by the map (EmployeeMapCanvas) and the page
// (EmployeeMap): route (breadcrumb) drawing, distances, Live labels and the map styles.
// Map views (2026-11-25): every person carries the server's `initials` + `color`, so the old
// per-response track palette is gone; one person has one colour on every tab.

// Route Start / End markers: the legend's hollow and solid black dots, never a person's colour.
export const ROUTE_START_CLASS = "fill-white stroke-neutral-900";
export const ROUTE_END_CLASS = "fill-neutral-900 stroke-neutral-900";

// Split a track's points (time order) into solid runs, gap segments (dashed in the route colour since
// BB-163; solid 2026-11-26 → BB-163) and dashed red jump segments.
// - Gap: no point for 3× the interval or more (3 min at the fixed 1-minute interval, BB-163).
// - Jump (BB-128 2b): the server marks a point `jumpedHere` when it was reached by an
//   impossible move (> 120 mph over > 1 km). The segment INTO that point is a jump, never
//   part of the normal route line. A jump wins over a gap for the same segment.
// BB-163: a gap the server calls `stationary` (both sides under 150 m apart) is a stop, not lost data,
// so its leg stays in the solid route. Matched by the time of the point after the gap (gaps[].to).
export function splitTrack(points, intervalMinutes = 1, serverGaps = []) {
  const gapMs = 3 * intervalMinutes * 60 * 1000;
  const stationaryEnds = new Set(
    (serverGaps || []).filter((g) => g.cause === "stationary" && g.to).map((g) => Date.parse(g.to))
  );
  const solid = [];
  const gaps = [];
  const jumps = [];
  let run = [];
  points.forEach((pt, i) => {
    const ll = [pt.lat, pt.lng];
    if (i > 0) {
      const prev = points[i - 1];
      const seg = [[prev.lat, prev.lng], ll];
      if (pt.jumpedHere) {
        if (run.length > 1) solid.push(run);
        jumps.push(seg);
        run = [];
      } else if (Date.parse(pt.at) - Date.parse(prev.at) >= gapMs && !stationaryEnds.has(Date.parse(pt.at))) {
        if (run.length > 1) solid.push(run);
        gaps.push(seg);
        run = [];
      }
    }
    run.push(ll);
  });
  if (run.length > 1) solid.push(run);
  return { solid, gaps, jumps };
}

// ── Stops ("here for", BB-128 follow-up) ───────────────────────────────────
// A stop is a run of consecutive points that all stay within STOP_RADIUS_M of the run's first
// accurate point, lasting at least STOP_MIN_SECONDS. Worked out from the route points only.
// Same rule as the server's Live `position.hereSince`: low-accuracy points (> 100 m) are skipped,
// so one bad fix doesn't end a stay, and a gap with no points at the same spot still counts.
export const STOP_RADIUS_M = 100;
export const STOP_MIN_SECONDS = 5 * 60;

function metersBetween(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// → [{ start, end, seconds }] with start/end as point indexes (inclusive), time order
export function findStops(points) {
  const stops = [];
  let start = -1; // first accurate point of the current run
  let end = -1;   // last accurate point of the current run
  const close = () => {
    if (start < 0 || end <= start) return;
    const seconds = (Date.parse(points[end].at) - Date.parse(points[start].at)) / 1000;
    if (seconds >= STOP_MIN_SECONDS) stops.push({ start, end, seconds });
  };
  points.forEach((pt, i) => {
    if (pt.lowAccuracy) return;
    if (start >= 0 && metersBetween(points[start], pt) <= STOP_RADIUS_M) { end = i; return; }
    close();
    start = i;
    end = i;
  });
  close();
  return stops;
}

// Stay at a punch pin (Routes): the stop at that end of the route, stretched to the punch time
// when the pin is within STOP_RADIUS_M of it (clock-in → first stop starts at the clock-in;
// clock-out → last stop ends at the clock-out). Like the server's rule: a clock-in more than
// 100 m away doesn't count, the stay then starts at the first point. → seconds or null
export function stayAtPin(points, stops, pin, end) {
  if (!points.length || !pin) return null;
  const idx = end === "in" ? 0 : points.length - 1;
  const stop = stops.find((s) => (end === "in" ? s.start : s.end) === firstAccurate(points, end));
  const anchor = stop ? points[end === "in" ? stop.start : stop.end] : points[idx];
  const pinNear = metersBetween(pin, anchor) <= STOP_RADIUS_M;
  const pinMs = Date.parse(pin.at);
  let from = stop ? Date.parse(points[stop.start].at) : null;
  let to = stop ? Date.parse(points[stop.end].at) : null;
  if (pinNear && Number.isFinite(pinMs)) {
    if (end === "in") { from = pinMs; to = to ?? Date.parse(anchor.at); }
    else { to = pinMs; from = from ?? Date.parse(anchor.at); }
  }
  if (from == null || to == null) return null;
  const seconds = (to - from) / 1000;
  return seconds >= STOP_MIN_SECONDS ? seconds : null;
}

function firstAccurate(points, end) {
  const order = end === "in" ? points.keys() : [...points.keys()].reverse();
  for (const i of order) if (!points[i].lowAccuracy) return i;
  return -1;
}

export const stopAt = (stops, index) => stops.find((s) => index >= s.start && index <= s.end) || null;

// "14 hr, 53 min" / "2 hr" / "35 min" (Life360 style)
export function fmtStay(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  const m = Math.max(1, Math.floor(seconds / 60));
  const h = Math.floor(m / 60);
  if (!h) return `${m} min`;
  return m % 60 ? `${h} hr, ${m % 60} min` : `${h} hr`;
}

// ── Suspicious movement (BB-128 2b) ──────────────────────────────────────────
// Long distances for jump labels: "4,862 mi" / "7,825 km" (no decimals once it's big).
export function fmtJumpDistance(meters, unit) {
  if (meters == null) return "—";
  const value = unit === "km" ? meters / 1000 : meters / 1609.344;
  if (value < 10) return fmtTrackDistance(meters, unit);
  return `${Math.round(value).toLocaleString("en-US")} ${unit === "km" ? "km" : "mi"}`;
}

function fmtDuration(seconds) {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

// "4,862 mi in 1 min", or "… instantly" when both moments have the same time (mph is null)
export function fmtMove(move, unit) {
  const dist = fmtJumpDistance(move?.meters, unit);
  if (!move?.seconds || move.mph == null) return `${dist} instantly`;
  return `${dist} in ${fmtDuration(move.seconds)}`;
}

// Lines for the track's suspicious-movement tooltip: each jump, then failed pin checks.
export function suspiciousLines(track, unit, tz) {
  const lines = (track.jumps || []).map((j) => `${fmtMove(j, unit)} at ${fmtClock(j.to?.at, tz)}`);
  if (track.pinChecks?.clockIn?.suspicious) lines.push(`Clock-in pin → route start: ${fmtMove(track.pinChecks.clockIn, unit)}`);
  if (track.pinChecks?.clockOut?.suspicious) lines.push(`Route end → clock-out pin: ${fmtMove(track.pinChecks.clockOut, unit)}`);
  return lines;
}

export const DISTANCE_UNITS = [
  { id: "mi", label: "mi" },
  { id: "km", label: "km" },
];

export function fmtTrackDistance(meters, unit) {
  if (meters == null) return "—";
  if (unit === "km") return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
  const mi = meters / 1609.344;
  return mi < 0.1 ? `${Math.round(meters * 3.28084)} ft` : `${mi.toFixed(1)} mi`;
}

export function fmtClock(iso, tz) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz || "UTC" });
}

// ── Gaps in a route (BB-163) ─────────────────────────────────────────────────
// The server lists each stretch with no points (3+ min at the 1-minute interval) on tracks[].gaps:
// { from, to, minutes, movedMeters, cause, edge: "start" | "end" | null, open }.
export const GAP_CAUSE_TEXT = {
  stationary: "Stayed in one place", // not a problem: shown neutral, kept out of "No updates"
  app_closed: "App wasn't sending in the background",
  background_paused: "Phone paused background location",
  low_battery: "Low battery",
  // unknown → no reason shown
};
const MOVED_MIN_METERS = 50; // below this it's GPS noise, not movement

// "79 min" / "2 h 5 min"
export function fmtMinutes(minutes) {
  const m = Math.round(Number(minutes) || 0);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

// Compact time range: "12:05–12:39 AM" when both share AM/PM, else "11:50 PM–12:10 AM"
export function fmtRange(fromIso, toIso, tz) {
  const a = fmtClock(fromIso, tz);
  const b = fmtClock(toIso, tz);
  const [ta, pa] = a.split(" ");
  const [, pb] = b.split(" ");
  return pa && pa === pb ? `${ta}–${b}` : `${a}–${b}`;
}

// Routes card gap list (BB-163 follow-up): missing-data gaps of LONG_GAP_MINUTES or more get a row (an
// open gap always does); shorter ones fold into one "+N short gaps" line. The reason shows once when every
// missing-data gap has the same one, otherwise on each listed row. Stationary gaps (stayed in one place)
// are kept apart in `stays`: neutral rows, 10+ min only, never counted as missing data.
export const LONG_GAP_MINUTES = 10;
export const isStationary = (g) => g?.cause === "stationary";
export function gapSummary(gaps, unit, tz) {
  const all = gaps || [];
  const list = all.filter((g) => !isStationary(g));
  const causes = new Set(list.map((g) => GAP_CAUSE_TEXT[g.cause]).filter(Boolean));
  const sharedCause = causes.size === 1 ? [...causes][0] : null;
  const label = (g) => {
    if (g.open) return `Since ${fmtClock(g.from, tz)}`;
    if (g.edge === "start") return `Clock-in–${fmtClock(g.to, tz)}`;
    if (g.edge === "end") return `${fmtClock(g.from, tz)}–clock-out`;
    return fmtRange(g.from, g.to, tz);
  };
  const rows = [];
  let shortCount = 0;
  let shortMinutes = 0;
  list.forEach((g) => {
    if (!g.open && (Number(g.minutes) || 0) < LONG_GAP_MINUTES) {
      shortCount += 1;
      shortMinutes += Number(g.minutes) || 0;
      return;
    }
    rows.push({
      label: label(g),
      minutes: fmtMinutes(g.minutes),
      moved: g.movedMeters != null && g.movedMeters >= MOVED_MIN_METERS ? `moved ${fmtTrackDistance(g.movedMeters, unit)}` : null,
      cause: sharedCause ? null : GAP_CAUSE_TEXT[g.cause] || null,
    });
  });
  const stays = all
    .filter((g) => isStationary(g) && (Number(g.minutes) || 0) >= LONG_GAP_MINUTES)
    .map((g) => ({ label: label(g), minutes: fmtMinutes(g.minutes) }));
  return { rows, shortCount, shortMinutes: fmtMinutes(shortMinutes), sharedCause, stays, missingCount: list.length };
}

// Coverage colour on the percentage text only (UI restraint): under 50% amber, under 20% red
export function coverageClass(coverage) {
  if (coverage == null) return "";
  if (coverage < 0.2) return "text-red-600 dark:text-red-400";
  if (coverage < 0.5) return "text-amber-600 dark:text-amber-400";
  return "";
}

// ── Live tab ─────────────────────────────────────────────────────────────────
// Live redesign (2026-11-26): one status per clocked-in person, drives the pin colour, the side-panel
// groups and the popup badge. Site state comes from the server's position.site (requested in
// docs/server-request-BB-128-live-site.md); until it ships, people with a fresh position are "unknown".
// Pin colours are runtime values for Leaflet divIcons (not Tailwind classes), Tailwind palette hexes.
export const LIVE_STATUS = {
  mocked:  { label: "Fake GPS flagged", pin: "#171717", text: "text-red-600 dark:text-red-400", needsLook: true, rank: 0 },
  none:    { label: "No location yet",  pin: "#a3a3a3", text: "text-muted-foreground", needsLook: true, rank: 1 },
  stale:   { label: "No recent update", pin: "#a3a3a3", text: "text-foreground", needsLook: true, rank: 2 },
  outside: { label: "Outside a site",   pin: "#171717", text: "text-orange-700 dark:text-orange-400", needsLook: true, rank: 3 },
  onsite:  { label: "On site",          pin: "#c2410c", text: "text-orange-700 dark:text-orange-400", needsLook: false, rank: 4 }, // orange-700: white initials stay readable
  unknown: { label: "Clocked in",       pin: "#525252", text: "text-muted-foreground", needsLook: false, rank: 5 },
};

export function liveStatus(e) {
  const p = e?.position;
  if (!p) return "none";
  if (p.isMocked) return "mocked";
  if (p.stale) return "stale";
  if (p.site?.inside === true) return "onsite";
  if (p.site?.inside === false) return "outside";
  return "unknown";
}

// "1h 42m" / "42m" / "just now" (compact, for "Clocked in 3:52 PM · 1h 42m ago")
export function fmtShortSpan(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return null;
  const m = Math.floor(Math.max(0, seconds) / 60);
  if (m < 1) return "just now";
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

// "here for" seconds from position.hereSince; a stale position counts only up to its last point
export function hereSeconds(pos, nowMs = Date.now()) {
  if (!pos?.hereSince) return null;
  const until = pos.stale ? Date.parse(pos.at) : nowMs;
  const s = (until - Date.parse(pos.hereSince)) / 1000;
  return Number.isFinite(s) && s >= 60 ? s : null;
}

// "just now", "3 min ago", "2 h 5 min ago" from a number of seconds
export function fmtAgo(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return "—";
  const m = Math.floor(Math.max(0, seconds) / 60);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min ago` : `${h} h ago`;
}

// Battery is a fraction 0–1 from the server (0.42 = 42%)
export function fmtBattery(fraction) {
  if (fraction == null || !Number.isFinite(Number(fraction))) return null;
  return `${Math.round(Math.min(1, Math.max(0, Number(fraction))) * 100)}%`;
}

// ── Map styles (basemaps) ────────────────────────────────────────────────────
// Street (OpenStreetMap) needs no key and is always there. Light and Satellite use the Esri key
// NEXT_PUBLIC_MAP_SATELLITE_KEY (ArcGIS Location Platform, a public, referrer-restricted token
// with only the "Static basemap tiles" privilege) and show only when it is set.
// 2026-11-25: Light moved from CARTO to Esri Light Gray. CARTO raster tiles now need their own
// key (keyless requests get "API KEY REQUIRED" tiles), and their free tier is non-commercial.
// Satellite can instead come from MapTiler (NEXT_PUBLIC_MAP_SATELLITE_PROVIDER=maptiler, a MapTiler
// key); Light is Esri-only, so it is hidden in that case.
const MAP_KEY = process.env.NEXT_PUBLIC_MAP_SATELLITE_KEY;
const SATELLITE_PROVIDER = (process.env.NEXT_PUBLIC_MAP_SATELLITE_PROVIDER || "esri").toLowerCase();
const ESRI_KEY = MAP_KEY && SATELLITE_PROVIDER !== "maptiler" ? MAP_KEY : null;
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const SATELLITE = !MAP_KEY
  ? null
  : SATELLITE_PROVIDER === "maptiler"
    ? {
        url: `https://api.maptiler.com/maps/satellite/256/{z}/{x}/{y}.jpg?key=${encodeURIComponent(MAP_KEY)}`,
        attribution: '&copy; <a href="https://www.maptiler.com/copyright/">MapTiler</a> ' + OSM_ATTRIBUTION,
        maxZoom: 20,
      }
    : {
        url: `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(MAP_KEY)}`,
        attribution: "Powered by Esri | Esri, Maxar, Earthstar Geographics, and the GIS User Community",
        maxZoom: 19,
      };

// Esri static basemap tiles are 512 px with levels one lower than 256 px services, hence
// tileSize 512 + zoomOffset -1 (and minZoom 1, so no level -1 is ever requested).
const LIGHT = !ESRI_KEY
  ? null
  : {
      url: `https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/light-gray/static/tile/{z}/{y}/{x}?token=${encodeURIComponent(ESRI_KEY)}`,
      attribution: "Powered by Esri | Esri, TomTom, Garmin, FAO, NOAA, USGS, " + OSM_ATTRIBUTION + ", and the GIS User Community",
      tileSize: 512,
      zoomOffset: -1,
      minZoom: 1,
      maxZoom: 20,
    };

export const BASEMAPS = {
  street: { id: "street", label: "Street", url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: OSM_ATTRIBUTION, maxZoom: 19 },
  ...(LIGHT ? { light: { id: "light", label: "Light", ...LIGHT } } : {}),
  ...(SATELLITE ? { satellite: { id: "satellite", label: "Satellite", ...SATELLITE } } : {}),
};
export const BASEMAP_OPTIONS = Object.values(BASEMAPS).map(({ id, label }) => ({ id, label }));
// Light is pre-selected on every map (Carlo, 2026-11-26); Street when the Esri key is missing.
export const DEFAULT_BASEMAP = BASEMAPS.light ? "light" : "street";
// Per-browser convenience only: just the style id, never any location data.
// v2: earlier saved choices are dropped once, so everyone starts on Light.
export const BASEMAP_STORAGE_KEY = "employeeMap.basemap.v2";

// ── BB-153: route playback ───────────────────────────────────────────────────
// A replay timeline for one track. Every point already has its own time (`at`), so the replay follows the
// real order and pace. With skipStops, a stop (findStops) or a long gap with no points plays in a couple
// of seconds instead of its real length, so a day with hours parked doesn't replay hours of nothing.
// Times are "virtual" ms from the start of the replay; at 60× one real minute plays in one second.
export const PLAYBACK_STOP_MS = 90 * 1000;   // a stop / long gap lasts 90 real seconds in the replay
export const PLAYBACK_GAP_MS = 15 * 60 * 1000; // no points for longer than this = a long gap

export function buildPlayback(points, { skipStops = true } = {}) {
  const pts = (points || []).filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng) && p.at);
  if (pts.length < 2) return null;
  const stops = skipStops ? findStops(pts) : [];
  const stopOf = (i) => stops.find((s) => i > s.start && i <= s.end) || null;
  const frames = [{ t: 0, i: 0, lat: pts[0].lat, lng: pts[0].lng, at: pts[0].at }];
  let t = 0;
  for (let i = 1; i < pts.length; i++) {
    const real = Math.max(0, Date.parse(pts[i].at) - Date.parse(pts[i - 1].at));
    const st = stopOf(i);
    let dt = real;
    if (st) dt = PLAYBACK_STOP_MS / Math.max(1, st.end - st.start);   // the whole stop takes PLAYBACK_STOP_MS
    else if (skipStops && real > PLAYBACK_GAP_MS) dt = PLAYBACK_STOP_MS;
    t += dt;
    frames.push({ t, i, lat: pts[i].lat, lng: pts[i].lng, at: pts[i].at, stop: st });
  }
  return { frames, total: t, stops, points: pts };
}

/** Where the replay is at virtual time vt: interpolated position, the real clock time, the last point passed */
export function playbackAt(pb, vt) {
  if (!pb) return null;
  const f = pb.frames;
  if (vt <= 0) return { lat: f[0].lat, lng: f[0].lng, at: f[0].at, i: 0, stop: null };
  if (vt >= pb.total) { const z = f[f.length - 1]; return { lat: z.lat, lng: z.lng, at: z.at, i: z.i, stop: null, done: true }; }
  let lo = 0, hi = f.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f[mid].t <= vt) lo = mid; else hi = mid; }
  const a = f[lo], b = f[hi];
  const k = b.t > a.t ? (vt - a.t) / (b.t - a.t) : 1;
  const at = new Date(Date.parse(a.at) + (Date.parse(b.at) - Date.parse(a.at)) * k).toISOString();
  return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k, at, i: a.i, stop: b.stop || null };
}

// BB-153 follow-up: everyone on one clock. Real time only (no skipping: each person stops at different
// times). Before a person's first point they aren't shown; after their last point they stay there (ended).
export function realPosAt(points, ms) {
  const pts = (points || []).filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng) && p.at);
  if (!pts.length) return null;
  const first = Date.parse(pts[0].at), lastT = Date.parse(pts[pts.length - 1].at);
  if (ms < first) return null;
  if (ms >= lastT) { const z = pts[pts.length - 1]; return { lat: z.lat, lng: z.lng, i: pts.length - 1, ended: true }; }
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (Date.parse(pts[mid].at) <= ms) lo = mid; else hi = mid; }
  const a = pts[lo], b = pts[hi];
  const ta = Date.parse(a.at), tb = Date.parse(b.at);
  const k = tb > ta ? (ms - ta) / (tb - ta) : 1;
  return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k, i: lo, ended: false };
}
