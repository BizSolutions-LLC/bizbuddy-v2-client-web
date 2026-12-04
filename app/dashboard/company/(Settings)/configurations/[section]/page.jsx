// app/dashboard/company/(Settings)/configurations/[section]/page.jsx
// BB-131: one Configurations section (lib/settingsCatalog.js). Clock-out forms has its own folder.
import { notFound } from "next/navigation";
import { sectionById } from "@/lib/settingsCatalog";
import SettingsSectionPage from "@/components/Dashboard/DashboardContent/CompanyPanel/Settings/SettingsSectionPage";

export const dynamic = "force-dynamic";

export default async function ConfigurationsSectionPage({ params }) {
  const { section } = await params;
  if (!sectionById(section)) notFound();
  return <SettingsSectionPage section={section} />;
}
