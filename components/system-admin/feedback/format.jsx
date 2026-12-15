// components/system-admin/feedback/format.jsx
//
// BB-112: labels and badges shared by System Admin → Feedback (list and detail).
// The server sends categoryLabel / statusLabel too; these are the fallbacks and the
// filter options.

"use client";

import { Badge } from "@/components/ui/badge";

export const CATEGORY_OPTIONS = [
  { value: "bug", label: "Bug Report" },
  { value: "suggestion", label: "Suggestion" },
  { value: "question", label: "Question" },
  { value: "other", label: "Other" },
];

export const STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "resolved", label: "Resolved" },
];

export const categoryLabel = (value, label) => label || CATEGORY_OPTIONS.find((c) => c.value === value)?.label || value || "—";
export const statusLabel = (value, label) => label || STATUS_OPTIONS.find((s) => s.value === value)?.label || value || "—";

const STATUS_CLASS = {
  open: "text-orange-700 border-orange-300 dark:text-orange-400 dark:border-orange-800",
  in_progress: "text-blue-700 border-blue-300 dark:text-blue-400 dark:border-blue-800",
  resolved: "text-green-700 border-green-300 dark:text-green-400 dark:border-green-800",
};

// Open / In progress / Resolved, outline badge like the Emails page's Sent / Failed
export function FeedbackStatusBadge({ status, label }) {
  return (
    <Badge variant="outline" className={`whitespace-nowrap ${STATUS_CLASS[status] || ""}`}>
      {statusLabel(status, label)}
    </Badge>
  );
}

// Bug reports stand out a little; the rest are plain text
export function CategoryText({ category, label }) {
  return (
    <span className={category === "bug" ? "text-red-700 dark:text-red-400 font-medium" : ""}>
      {categoryLabel(category, label)}
    </span>
  );
}

// "admin" → "Admin", "in_progress" → "In progress"
export const humanize = (value) => {
  if (!value) return "—";
  const s = String(value).replace(/[_-]+/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
