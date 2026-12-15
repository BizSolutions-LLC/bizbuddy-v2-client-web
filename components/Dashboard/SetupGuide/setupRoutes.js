// components/Dashboard/SetupGuide/setupRoutes.js
// BB-115 — maps the server's step `page` to a client route. `navId` is the sidebar nav id
// used for plan locking (lockChildByPlan). `null` = no page on web yet.

const PAGES = {
  company_profile:     { navId: "company/profile",        route: "/dashboard/company/profile" },
  departments:         { navId: "company/departments",    route: "/dashboard/company/departments" },
  locations:           { navId: "company/locations",      route: "/dashboard/company/locations" },
  employees:           { navId: "company/employees",      route: "/dashboard/company/employees" },
  shifts:              { navId: "company/shifts",         route: "/dashboard/company/shifts" },
  schedules:           { navId: "company/schedules",      route: "/dashboard/company/schedules" },
  cutoff_settings:     { navId: "company/configurations", route: "/dashboard/company/configurations/overtime" },
  cutoff_periods:      { navId: "company/cutoff-periods", route: "/dashboard/company/cutoff-periods" },
  attendance_settings: { navId: "company/configurations", route: "/dashboard/company/configurations/time" },
  leave_policies:      { navId: "company/configurations", route: "/dashboard/company/configurations/leave?section=leave-types" },
  leave_settings:      { navId: "company/configurations", route: "/dashboard/company/configurations/leave?section=leave-credits" },
  payroll_settings:    { navId: "employee/payroll",       route: "/dashboard/employee/payroll?tab=company" },
  holidays:            { navId: "company/configurations", route: "/dashboard/company/configurations/holidays" }, // BB-169
};

export function resolveStepPage(page) {
  return PAGES[page] || null;
}
