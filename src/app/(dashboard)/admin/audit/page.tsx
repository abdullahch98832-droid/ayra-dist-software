import type { Metadata } from "next";
import { LogIn, Users } from "lucide-react";
import { deviceOf, loadSignIns, loadUserOptions } from "@/features/audit/activity";
import { businessToday, parsePeriod } from "@/features/dashboard/period";
import { fill } from "@/i18n/format";
import { getT } from "@/i18n/server";
import { can } from "@/lib/auth/session";
import { pageContext, uuidParam } from "@/lib/page-context";
import { PeriodFrame } from "@/components/dashboard/period-frame";
import { FormAlert } from "@/components/forms/field";
import { PageHeader } from "@/components/layout/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { StatGrid } from "@/components/shared/stat-grid";
import { SpecTable } from "@/components/tables/spec-table";
import { UrlSelect } from "@/components/tables/url-filters";

const LIMIT = 1000;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).audit.tabs.signIns };
}

export default async function SignInsPage({ searchParams }: PageProps<"/admin/audit">) {
  const { ctx, t } = await pageContext();
  const a = t.audit;
  const query = await searchParams;
  const today = businessToday();
  const period = parsePeriod(query, today);
  const userId = uuidParam(query.user);
  const [rows, people] = await Promise.all([loadSignIns(period, userId), loadUserOptions(can(ctx, "users.view"))]);
  const signedIn = rows.filter((r) => r.kind === "sign_in");
  const options = people ?? [...new Map(rows.map((r) => [r.user_id, r.full_name || r.email || r.user_id])).entries()].map(([value, label]) => ({ value, label }));
  const device = (ua: string | null) => {
    const d = deviceOf(ua);
    return d ? fill(a.signIns.on, d) : null;
  };
  return (
    <>
      <PageHeader title={a.title} description={a.signIns.hint} />
      <PeriodFrame compact key={`${period.preset}-${period.from}-${period.to}`} period={period} today={today} title={a.tabs.signIns} description={a.signIns.hint}>
        <StatGrid>
          <StatCard label={a.signIns.count} value={signedIn.length} icon={LogIn} />
          <StatCard label={a.signIns.people} value={new Set(signedIn.map((r) => r.user_id)).size} icon={Users} />
        </StatGrid>
        {rows.length === LIMIT && <FormAlert tone="info">{fill(t.table.latest, { count: LIMIT })}</FormAlert>}
        <SpecTable
          caption={a.tabs.signIns}
          exportName={`sign-ins-${period.from}-${period.to}`}
          pageSize={50}
          rows={rows.map((r) => ({
            id: String(r.id), when: r.occurred_at, who: r.full_name || r.email, email: r.full_name ? r.email : null, what: r.kind, device: device(r.user_agent), ip: r.ip,
          }))}
          columns={[
            { key: "when", label: a.when, kind: "datetime" },
            { key: "who", sub: "email", label: a.user, kind: "text", primary: true },
            { key: "what", label: a.signIns.what, kind: "status", options: { sign_in: { label: a.signIns.kinds.sign_in, tone: "green" }, sign_out: { label: a.signIns.kinds.sign_out, tone: "gray" }, timed_out: { label: a.signIns.kinds.timed_out, tone: "amber" } } },
            { key: "device", label: a.signIns.device, kind: "text", hideBelow: "lg" },
            { key: "ip", label: a.signIns.ip, kind: "code", hideBelow: "xl" },
          ]}
          searchKeys={["who", "email", "device", "ip"]}
          toolbar={<UrlSelect param="user" label={a.allUsers} options={options} />}
          empty={{ title: a.signIns.empty }}
        />
      </PeriodFrame>
    </>
  );
}

