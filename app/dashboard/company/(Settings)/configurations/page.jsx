// app/dashboard/company/(Settings)/configurations/page.jsx
// BB-131: Configurations opens on its first section. Old ?tab= links (setup guide, bookmarks)
// go to the matching section.
import { redirect } from "next/navigation";
import { TAB_TO_SECTION } from "@/lib/settingsCatalog";

export const dynamic = "force-dynamic";

export default async function ConfigurationsPage({ searchParams }) {
  const sp = await searchParams;
  const tab = Array.isArray(sp?.tab) ? sp.tab[0] : sp?.tab;
  redirect(`/dashboard/company/configurations/${TAB_TO_SECTION[tab] || "time"}`);
}
