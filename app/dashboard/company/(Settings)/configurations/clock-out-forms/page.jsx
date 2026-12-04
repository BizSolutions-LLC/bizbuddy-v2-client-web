// app/dashboard/company/(Settings)/configurations/clock-out-forms/page.jsx
// BB-131: a section of Configurations (moved from /company/clock-out-forms).
// BB-129 phase 1: custom clock-out forms (admin / superadmin only).
import TaskReportForms from "@/components/Dashboard/DashboardContent/CompanyPanel/Settings/TaskReportForms";

export const metadata = {
  title: "Clock-out Forms | BizBuddy",
  description: "Build questionnaires for employees to answer after a shift",
};

export default function ClockOutFormsPage() {
  return <TaskReportForms embedded />;
}
