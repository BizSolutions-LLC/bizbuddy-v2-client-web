// app/dashboard/company/(Organizations&People)/patients/page.jsx
// BB-154: Patients (only while patient billing is on; supervisors view only)

import Patients from "@/components/Dashboard/DashboardContent/CompanyPanel/Organizations&People/Patients";
import DashboardSkeleton from "@/app/dashboard/DashboardSkeleton";
import { Suspense } from "react";

export const dynamic = "force-dynamic";

export default function PatientsPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Patients />
    </Suspense>
  );
}
