"use client";
// components/Dashboard/DashboardContent/CompanyPanel/Settings/SettingsSectionPage.jsx
//
// BB-131: what each Configurations section shows (lib/settingsCatalog.js). Sections with a `tab`
// are parts of CompanyConfigurations; the others are the pages that used to have their own
// sidebar entry, now shown without their own title (the section header gives it).
// Each page loads on its own (next/dynamic), so opening one section doesn't load the others.

import { Suspense } from "react";
import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import { sectionById } from "@/lib/settingsCatalog";
import { SettingsSectionHeader } from "./settingsUi";

const Loading = () => (
  <div className="space-y-4">
    <Skeleton className="h-8 w-56" />
    <Skeleton className="h-40 w-full" />
  </div>
);
const load = (fn) => dynamic(fn, { loading: Loading });

const CompanyConfigurations = load(() => import("./CompanyConfigurations"));
const LeaveSettings = load(() => import("./LeaveSettings"));
const NotificationSettings = load(() => import("./NotificationSettings"));
const SettingsHistory = load(() => import("./SettingsHistory"));
const Holidays = load(() => import("./Holidays")); // BB-169
const CompanySubscription = load(() => import("./CompanySubscription"));
const CompanyAndAccsDeletion = load(() => import("./Company&AccsDeletion"));

const PAGES = {
  leave: LeaveSettings,
  holidays: Holidays,
  notifications: NotificationSettings,
  history: SettingsHistory,
  subscription: CompanySubscription,
  deletion: CompanyAndAccsDeletion,
};

export default function SettingsSectionPage({ section }) {
  const s = sectionById(section);
  if (!s) return null;

  if (s.tab) {
    return (
      <Suspense fallback={<Loading />}>
        <CompanyConfigurations tab={s.tab} />
      </Suspense>
    );
  }

  const Page = PAGES[section];
  if (!Page) return null;
  return (
    <div className="space-y-5">
      <SettingsSectionHeader sectionId={section} />
      <Suspense fallback={<Loading />}>
        <Page embedded />
      </Suspense>
    </div>
  );
}
