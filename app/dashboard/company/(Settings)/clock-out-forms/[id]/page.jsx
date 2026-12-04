// app/dashboard/company/(Settings)/clock-out-forms/[id]/page.jsx
// BB-131: moved into Configurations; old links keep working.
import { redirect } from "next/navigation";
import { withQuery } from "@/lib/settingsRedirect";

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }) {
  const { id } = await params;
  redirect(withQuery(`/dashboard/company/configurations/clock-out-forms/${encodeURIComponent(id)}`, await searchParams));
}
