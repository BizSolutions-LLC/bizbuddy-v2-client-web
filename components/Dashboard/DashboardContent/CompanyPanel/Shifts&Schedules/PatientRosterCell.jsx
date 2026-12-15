"use client";

// BB-173: one cell of the Patient Roster in edit mode: the saved names (draggable when the server
// says `editable`), the unsaved ones (dashed orange), removed ones struck through. View mode
// keeps its own plain cells in SchedulesPatientRosterView.

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { Lock, Plus, RotateCcw, X } from "lucide-react";
import { TableCell } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { shortName } from "./patientRosterDraft";

const LOCKED = {
  PAST: "This shift is already over.",
  PUNCHED: "Already clocked in for this shift.",
  ON_LEAVE: "On leave: add a replacement next to them.",
};

const stop = (e) => e.stopPropagation();

// × / undo on a name. Stops the press so it never starts a drag.
function ChipButton({ label, icon: Icon, onClick, always }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onMouseDown={stop}
      onTouchStart={stop}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={cn(
        "absolute inset-y-0 right-0 flex items-center rounded-r bg-background/90 px-1 text-muted-foreground hover:text-destructive",
        "focus:outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
        !always && "opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      )}
    >
      <Icon className="h-3 w-3" />
    </button>
  );
}

function Chip({ id, data, draggable, title, className, children }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, data, disabled: !draggable });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      title={title}
      className={cn(
        "group relative select-none truncate rounded border leading-tight touch-manipulation",
        draggable && "cursor-grab",
        isDragging && "opacity-40",
        className
      )}
    >
      {children}
    </div>
  );
}

export default function PatientRosterCell({
  cell, draft, selected, canDrag, busy, sz, small, className,
  onSelect, onRemove, leaveText, leaveTitle,
}) {
  const locked = Boolean(cell.lockedText);
  const { setNodeRef, isOver } = useDroppable({ id: cell.cellId, data: { cell } });
  const added = draft.intoCell.get(cell.cellId) || [];
  const staying = cell.list.filter((u) => !draft.goneById.has(u.userShiftId));
  const uncovered = added.length === 0 && staying.length > 0 && staying.every((u) => u.leave);

  return (
    <TableCell
      ref={setNodeRef}
      data-cell={cell.cellId}
      onClick={locked ? undefined : () => onSelect(cell.cellId)}
      title={locked ? cell.lockedText : undefined}
      className={cn(
        "h-px align-top",
        sz.cell,
        className,
        locked ? "cursor-not-allowed bg-muted/60" : "cursor-pointer hover:bg-muted/50",
        selected && "ring-2 ring-inset ring-orange-500",
        isOver && (locked
          ? "bg-red-100 ring-2 ring-inset ring-red-500 dark:bg-red-950/60"
          : "bg-green-100 ring-2 ring-inset ring-green-600 dark:bg-green-950/60")
      )}
    >
      <div className={cn("flex flex-col", small ? "gap-0.5" : "gap-1")}>
        {uncovered && <div className={cn("font-bold text-red-600", sz.foot)}>Needs cover</div>}

        {cell.list.map((u) => {
          const gone = draft.goneById.get(u.userShiftId);
          const l = u.leave;
          const why = !u.editable ? LOCKED[u.lockedReason] || "This shift can't be changed." : null;
          const title = [
            u.name, u.department?.name, l && leaveTitle(l), why,
            gone && (gone.action === "move" ? "Moved in your changes" : "Removed in your changes"),
            gone?.action === "remove" && gone.error,
          ].filter(Boolean).join(" · ");
          return (
            <Chip
              key={u.userShiftId}
              id={`row:${u.userShiftId}`}
              data={{ type: "row", person: u, userShiftId: u.userShiftId, from: cell }}
              draggable={canDrag && u.editable === true && !gone}
              title={title}
              className={cn(
                sz.chip,
                !l && "bg-card",
                l?.status === "approved" && "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200",
                l?.status === "pending" && "border-yellow-200 bg-yellow-50 text-yellow-900 dark:border-yellow-900 dark:bg-yellow-950/40 dark:text-yellow-200",
                gone && "text-muted-foreground",
                gone?.action === "remove" && gone.error && "border-red-500 text-red-700 dark:text-red-300"
              )}
            >
              {why && !small && <Lock className="mr-1 inline h-2.5 w-2.5 align-baseline" aria-label={why} />}
              {l && <span className="font-semibold">{leaveText(l)} · </span>}
              <span className={cn(gone && "line-through")}>{shortName(u)}</span>
              {gone && !busy && <ChipButton always label={gone.action === "move" ? "Undo the move" : "Undo the removal"} icon={RotateCcw} onClick={() => draft.undo(gone.ref)} />}
              {!gone && u.editable === true && !busy && <ChipButton label={`Remove ${shortName(u)}`} icon={X} onClick={() => onRemove(u, cell)} />}
            </Chip>
          );
        })}

        {added.map((c) => (
          <Chip
            key={c.ref}
            id={`draft:${c.ref}`}
            data={{ type: "draft", person: c.person, ref: c.ref }}
            draggable={canDrag}
            title={[c.person.name, c.action === "move" ? "Moved here, not saved yet" : "Added, not saved yet", c.error].filter(Boolean).join(" · ")}
            className={cn(
              sz.chip,
              "border-dashed",
              c.error
                ? "border-red-500 bg-red-50 text-red-900 dark:bg-red-950/40 dark:text-red-200"
                : "border-orange-400 bg-orange-50 text-orange-900 dark:bg-orange-950/40 dark:text-orange-200"
            )}
          >
            {shortName(c.person)}
            {!busy && <ChipButton label={c.action === "move" ? "Undo the move" : `Remove ${shortName(c.person)}`} icon={X} onClick={() => draft.undo(c.ref)} />}
          </Chip>
        ))}

        {!locked && (
          // No handler of its own: the click reaches the cell. Gives keyboards something to focus.
          <button
            type="button"
            aria-pressed={selected}
            aria-label={`Select ${cell.patientName}, ${cell.label}, ${cell.date}`}
            className="flex w-full items-center justify-center rounded text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="h-3 w-3" />
          </button>
        )}
      </div>
    </TableCell>
  );
}
