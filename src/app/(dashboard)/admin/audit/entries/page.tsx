import type { Metadata } from "next";
import { FilePlus2, Trash2, UsersRound } from "lucide-react";
import { entryHref, loadEntries, loadUserOptions } from "@/features/audit/activity";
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
/** A change of status is named after where it went, where that has a word of its own. */
const STATUS_ACTIONS = ["posted", "void", "approved", "cancelled", "completed", "confirmed"] as const;

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).audit.tabs.entries };
}

export default async function EntriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx, t } = await pageContext();
  const a = t.audit;
  const e = a.entries;
  const query = await searchParams;
  const today = businessToday();
  const period = parsePeriod(query, today);
  const userId = uuidParam(query.user);
  const tables = e.tables as Record<string, string>;
  const table = typeof query.type === "string" && query.type in tables ? query.type : null;
  const [rows, people] = await Promise.all([loadEntries(period, userId, table), loadUserOptions(can(ctx, "users.view"))]);
  const options = people ?? [...new Map(rows.flatMap((r) => (r.user_id ? [[r.user_id, r.full_name || r.user_id] as const] : []))).entries()].map(([value, label]) => ({ value, label }));

  const statuses = e.statuses as Record<string, string>;
  const fields = e.fields as Record<string, string>;
  const status = (s: string | null) => (s ? statuses[s] ?? s : "—");
  const details = (r: (typeof rows)[number]) => {
    if (r.action === "status") return [fill(e.statusChange, { from: status(r.status_from), to: status(r.status_to) }), r.reason].filter(Boolean).join(" · ");
    if (r.action !== "changed" || !r.changed?.length) return null;
    const named = [...new Set(r.changed.map((k) => fields[k]).filter(Boolean))];
    const other = r.changed.some((k) => !fields[k]);
    return fill(e.changedFields, { fields: [...named, ...(other ? [e.otherDetails] : [])].join(", ") });
  };
  const action = (r: (typeof rows)[number]) =>
    r.action === "status" ? (STATUS_ACTIONS.find((s) => s === r.status_to) ?? "status") : r.action;
  const tone = { added: "green", changed: "blue", removed: "red", status: "blue", posted: "green", void: "red", approved: "green", cancelled: "amber", completed: "green", confirmed: "blue" } as const;

  return (
    <>
      <PageHeader title={a.title} description={e.hint} />
      <PeriodFrame compact key={`${period.preset}-${period.from}-${period.to}`} period={period} today={today} title={a.tabs.entries} description={e.hint}>
        <StatGrid>
          <StatCard label={e.count} value={rows.length} icon={FilePlus2} />
          <StatCard label={e.removed} value={rows.filter((r) => r.action === "removed").length} icon={Trash2} />
          <StatCard label={a.signIns.people} value={new Set(rows.map((r) => r.user_id)).size} icon={UsersRound} />
        </StatGrid>
        {rows.length === LIMIT && <FormAlert tone="info">{fill(t.table.latest, { count: LIMIT })}</FormAlert>}
        <SpecTable
          caption={a.tabs.entries}
          exportName={`entries-${period.from}-${period.to}`}
          pageSize={50}
          rows={rows.map((r) => ({
            id: String(r.id), when: r.occurred_at, who: r.full_name || a.system, what: action(r),
            entry: r.label || "—", entryHref: r.action === "removed" ? undefined : entryHref(r.table_name, r.record_id), type: tables[r.table_name] ?? r.table_name,
            amount: r.amount, details: details(r),
          }))}
          columns={[
            { key: "when", label: a.when, kind: "datetime" },
            { key: "who", label: a.user, kind: "text" },
            { key: "what", label: a.signIns.what, kind: "status", options: Object.fromEntries(Object.entries(tone).map(([k, tn]) => [k, { label: (e.actions as Record<string, string>)[k] ?? k, tone: tn }])) },
            { key: "entry", sub: "type", label: e.entry, kind: "link", primary: true },
            { key: "amount", label: e.amount, kind: "money", hideBelow: "lg" },
            { key: "details", label: e.details, kind: "text", hideBelow: "xl" },
          ]}
          searchKeys={["who", "entry", "type", "details"]}
          toolbar={
            <>
              <UrlSelect param="user" label={a.allUsers} options={options} />
              <UrlSelect param="type" label={e.allTypes} options={Object.entries(tables).map(([value, label]) => ({ value, label })).sort((x, y) => x.label.localeCompare(y.label))} />
            </>
          }
          empty={{ title: e.empty }}
        />
      </PeriodFrame>
    </>
  );
}

