// app/dashboard/company/(Settings)/deletion/page.jsx
// BB-131: moved into Configurations; old links keep working.
import { redirect } from "next/navigation";
import { withQuery } from "@/lib/settingsRedirect";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }) {
  redirect(withQuery("/dashboard/company/configurations/deletion", await searchParams));
}
