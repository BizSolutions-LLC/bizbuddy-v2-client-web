"use client";
// components/Dashboard/DashboardContent/CompanyPanel/Settings/settingsUi.jsx
// BB-131: small shared pieces for the Configurations (settings) pages.

import { cn } from "@/lib/utils";
import { isNewSetting, newSettingById, sectionById } from "@/lib/settingsCatalog";

// "New" next to a recently added setting (lib/settingsCatalog.js NEW_SETTINGS). Hidden once it's old.
export function NewBadge({ id, className }) {
  const item = newSettingById(id);
  if (!isNewSetting(item)) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border border-orange-300 px-1.5 py-px text-[10px] font-semibold uppercase leading-4 tracking-wide text-orange-600 align-middle dark:border-orange-800 dark:text-orange-400",
        className
      )}
      title={`Added ${new Date(`${item.addedOn}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`}
    >
      New
    </span>
  );
}

// GitHub-style section header: title, one-line description, actions on the right, a rule under it
export function SettingsSectionHeader({ sectionId, title, description, actions, className }) {
  const s = sectionId ? sectionById(sectionId) : null;
  return (
    <div className={cn("flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-3", className)}>
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight">{title || s?.label}</h2>
        {(description || s?.description) && (
          <p className="text-sm text-muted-foreground mt-0.5">{description || s?.description}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
    </div>
  );
}
