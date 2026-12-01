import { getT } from "@/i18n/server";
import { can, requireActiveSession } from "@/lib/auth/session";
import { Forbidden } from "@/components/layout/forbidden";
import { SubNav } from "@/components/layout/sub-nav";

export default async function AccessHistoryLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireActiveSession();
  if (!can(ctx, "audit.view")) return <Forbidden />;
  const { audit: a } = await getT();
  return (
    <>
      <SubNav label={a.title} items={[
        { href: "/admin/audit", label: a.tabs.signIns, exact: true },
        { href: "/admin/audit/entries", label: a.tabs.entries },
        { href: "/admin/audit/access", label: a.tabs.access },
      ]} />
      {children}
    </>
  );
}
