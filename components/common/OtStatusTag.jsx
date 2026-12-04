// components/common/OtStatusTag.jsx
// BB-161: status of an OT request made ahead of time (pending | approved | rejected | cancelled).
// Restrained: text colour + thin border, no filled pills.
import { cn } from "@/lib/utils";

const STATUS = {
  pending:   { label: "Pending",   cls: "border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300" },
  approved:  { label: "Approved",  cls: "border-green-300 text-green-700 dark:border-green-800 dark:text-green-300" },
  rejected:  { label: "Rejected",  cls: "border-red-300 text-red-700 dark:border-red-800 dark:text-red-300" },
  cancelled: { label: "Cancelled", cls: "border-border text-muted-foreground" },
};

export default function OtStatusTag({ status, className }) {
  const s = STATUS[status] || { label: status || "—", cls: "border-border text-muted-foreground" };
  return (
    <span className={cn("inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none", s.cls, className)}>
      {s.label}
    </span>
  );
}
