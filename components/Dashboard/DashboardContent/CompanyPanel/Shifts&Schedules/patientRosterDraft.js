"use client";

// BB-173: the unsaved changes of the Patient Roster's edit mode. Nothing here talks to the server:
// the view turns `changes` into POST /api/usershifts/patient-roster/changes on Save.
//
// A cell (built by the view) = one slot on one day:
//   { cellId, shiftId, date, startTime, endTime, custom, timeZone, label, patientName, list, lockedText }
// A change = { ref, action: "add" | "move" | "remove", userId, person, userShiftId?, from?, to?, error? }
// `from` / `to` are cells as they were when the change was made.

import { useCallback, useMemo, useRef, useState } from "react";

export const MAX_CHANGES = 100; // server limit per save

export const cellIdOf = (slotKey, date) => `${slotKey}@${date}`;

// "Jordan B." (first name + last initial); falls back to the full name
export const shortName = (p) => {
  const first = p.firstName?.trim();
  const last = p.lastName?.trim();
  if (first && last) return `${first} ${last[0]}.`;
  return p.name || first || last || "—";
};

const minutesOf = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
};
const windowOf = (cell) => {
  const day = Date.parse(`${cell.date}T00:00:00Z`) / 60000;
  const start = day + minutesOf(cell.startTime);
  let end = day + minutesOf(cell.endTime);
  if (end <= start) end += 1440; // overnight
  return { start, end };
};
/** Same-zone slots only; with different zones the server decides on Save. */
export const cellsOverlap = (a, b) => {
  if ((a.timeZone || "") !== (b.timeZone || "")) return false;
  const x = windowOf(a);
  const y = windowOf(b);
  return x.start < y.end && x.end > y.start;
};

const toServer = (c) => {
  if (c.action === "remove") return { ref: c.ref, action: c.action, userShiftId: c.userShiftId };
  return {
    ref: c.ref,
    action: c.action,
    ...(c.action === "add" ? { userId: c.userId } : { userShiftId: c.userShiftId }),
    shiftId: c.to.shiftId,
    date: c.to.date,
    ...(c.to.custom && { startTime: c.to.startTime, endTime: c.to.endTime }),
  };
};

export function useRosterDraft() {
  const [changes, setChanges] = useState([]);
  const nextRef = useRef(1);
  const newRef = () => `c${nextRef.current++}`;

  // userShiftId → the change that takes it out of its saved cell (moved or removed)
  const goneById = useMemo(() => new Map(changes.filter((c) => c.userShiftId).map((c) => [c.userShiftId, c])), [changes]);
  // cellId → changes that put someone in that cell (added or moved here)
  const intoCell = useMemo(() => {
    const map = new Map();
    changes.filter((c) => c.to).forEach((c) => map.set(c.to.cellId, [...(map.get(c.to.cellId) || []), c]));
    return map;
  }, [changes]);

  const undo = useCallback((ref) => setChanges((list) => list.filter((c) => c.ref !== ref)), []);
  const clear = useCallback(() => setChanges([]), []);

  const remove = (row, cell) => {
    if (changes.length >= MAX_CHANGES) return `Save first: at most ${MAX_CHANGES} changes can be saved at once.`;
    setChanges((list) => [...list, { ref: newRef(), action: "remove", userId: row.userId, person: row, userShiftId: row.userShiftId, from: cell }]);
    return null;
  };

  /**
   * Put someone in a cell. item = { type: "employee", person } (from the panel)
   * | { type: "row", person, userShiftId, from } (a saved name) | { type: "draft", person, ref } (an unsaved name).
   * Returns a message when it can't be done, else null.
   */
  const place = (item, cell) => {
    if (cell.lockedText) return cell.lockedText;
    const own = item.type === "draft" ? changes.find((c) => c.ref === item.ref) : null;
    if (item.type === "draft" && !own) return null;
    if (item.type === "row" && item.from.cellId === cell.cellId) return null; // dropped where it was
    if (own?.to?.cellId === cell.cellId) return null;
    if (own?.from?.cellId === cell.cellId) { undo(own.ref); return null; } // moved back home

    const userId = item.person.userId;
    const name = shortName(item.person);
    const here = cell.list.some((u) => u.userId === userId && !goneById.has(u.userShiftId))
      || (intoCell.get(cell.cellId) || []).some((c) => c.userId === userId && c.ref !== own?.ref);
    if (here) return `${name} is already on this shift.`;
    const clash = changes.find((c) => c.to && c.userId === userId && c.ref !== own?.ref && cellsOverlap(c.to, cell));
    if (clash) return `${name} is already added at ${clash.to.label} in your changes.`;

    if (own) {
      setChanges((list) => list.map((c) => (c.ref === own.ref ? { ...c, to: cell, error: undefined } : c)));
      return null;
    }
    if (changes.length >= MAX_CHANGES) return `Save first: at most ${MAX_CHANGES} changes can be saved at once.`;
    const base = { ref: newRef(), userId, person: item.person, to: cell };
    setChanges((list) => [...list, item.type === "row"
      ? { ...base, action: "move", userShiftId: item.userShiftId, from: item.from }
      : { ...base, action: "add" }]);
    return null;
  };

  /** errors = [{ ref, code, message }] from 409 ROSTER_CHANGES_REFUSED */
  const markErrors = (errors) => {
    const byRef = new Map(errors.map((e) => [String(e.ref), e.message || "This change can't be saved."]));
    setChanges((list) => list.map((c) => ({ ...c, error: byRef.get(c.ref) })));
  };

  return { changes, goneById, intoCell, place, remove, undo, clear, markErrors, payload: () => changes.map(toServer) };
}
