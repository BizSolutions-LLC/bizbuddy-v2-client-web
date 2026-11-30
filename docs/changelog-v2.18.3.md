# Changelog — v2.18.3

BB-145 follow-up (landing page): the **Offline punch** slide shows a new iPhone screenshot. It has Network **Disconnected**, the **Pending offline punches · Will sync when you are back online** card with the Time In, and **On the Clock**. The GPS coordinates on the Time In are blurred.

**Server:** none.

**Not in this release:** the BB-121 Calendar cutoff pages (still in testing, uncommitted).

---

## BB-145 follow-up — Offline punch slide image

**Status:** Built 2026-11-30, untested on the live page.

**Why:**
- The old image only showed "Network Disconnected".
- The new screenshot (from the mobile app, Nov 26) shows the whole offline flow in one frame: the punch is saved, it waits to sync, and the employee is on the clock.

### Changes
- **`public/landing/phone-offline.png`:**
  - replaced with the new screenshot;
  - the coordinates under Time In ("14.26…, 121.07…") are blurred, following the public-copy privacy rule;
  - resized to the phone frame's 602×1306 (cropped 3px at the bottom) and compressed to ~41 KB, from ~198 KB.
- **`components/Home/landing/content.js`** (`offline-punch` story):
  - caption: "Punch on iPhone, no signal: saved and waiting to sync";
  - alt text: "iPhone punch screen showing Network Disconnected, a pending offline Time In that syncs when back online, and On the Clock".

### Not changed
- The other slides, the layout (`HeroRail.jsx`) and the copy.

### To test
1. Landing → hero rail → **Offline punch**: the new phone screen shows, sharp, with the coordinates unreadable.
2. Light and dark page themes; phone width.

---

## Open items
- **Unused images kept** (Carlo, 2026-11-30): `public/landing/punch-web.png` (committed, no references since BB-145) and the uncommitted `public/landing/employee-map.png` / `employee-map-street.png`.
- **BB-121 Calendar cutoff pages:** uncommitted, in testing; next release with the server BB-121 work.
- The source screenshots (`docs/IMG_0662–0664.PNG`) were deleted after processing.
