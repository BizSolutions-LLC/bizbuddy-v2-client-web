// app/dashboard/company/(Settings)/configurations/layout.jsx
// BB-131: every company setting under one GitHub-style menu (SettingsShell).
import SettingsShell from "@/components/Dashboard/DashboardContent/CompanyPanel/Settings/SettingsShell";

export const metadata = {
  title: "Configurations | BizBuddy",
};

export default function ConfigurationsLayout({ children }) {
  return <SettingsShell>{children}</SettingsShell>;
}
