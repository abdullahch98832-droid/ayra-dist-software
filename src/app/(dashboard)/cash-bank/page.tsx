import type { Metadata } from "next";
import { businessToday, parsePeriod } from "@/features/dashboard/period";
import { byPerson, personOf } from "@/features/cash-bank/holder";
import { loadAccounts, loadOpenings, reportCashAccounts, type Account } from "@/features/cash-bank/queries";
import { getT } from "@/i18n/server";
import { can } from "@/lib/auth/session";
import { pageContext } from "@/lib/page-context";
import { sumPaisa, toDbAmount, toPaisa } from "@/lib/utils/money";
import { PeriodFrame } from "@/components/dashboard/period-frame";
import { Forbidden } from "@/components/layout/forbidden";
import { PageHeader } from "@/components/layout/page-header";
import { SectionHeading } from "@/components/shared/section-heading";
import { SpecTable } from "@/components/tables/spec-table";
import { AccountsTable } from "./accounts-table";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).cashBank.title };
}

export default async function CashBankPage({ searchParams }: PageProps<"/cash-bank">) {
  const { ctx, t } = await pageContext();
  if (!can(ctx, "cash_bank.view")) return <Forbidden />;
  const c = t.cashBank;
  const today = businessToday();
  const period = parsePeriod(await searchParams, today);
  const [accounts, openings, report] = await Promise.all([loadAccounts(), loadOpenings(), reportCashAccounts(period.from, period.to)]);
  const opened = new Map(openings.map((o) => [o.financial_account_id, { id: o.id, amount: toDbAmount(toPaisa(o.amount)), date: o.opening_date }]));
  return (
    <>
      <PageHeader title={c.title} description={c.subtitle} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        <PeopleBalances accounts={accounts} />
        <AccountsTable accounts={byPerson(accounts)} manage={can(ctx, "cash_bank.manage")} openings={Object.fromEntries(opened)} today={today} />
        {accounts.length > 0 && (
          <PeriodFrame key={`${period.preset}-${period.from}-${period.to}`} period={period} today={today} title={c.summary} description={c.summaryHint}>
            <SpecTable
              caption={c.summary}
              exportName={`cash-bank-${period.from}-${period.to}`}
              rows={report.map((r) => ({ id: r.account_id, name: r.name, nameHref: `/cash-bank/book?account=${r.account_id}`, type: c.types[r.account_type], opening: r.opening, receipts: r.receipts, payments: r.payments, deposits: r.deposits, withdrawals: r.withdrawals, transfers: r.transfers, closing: r.closing, until: r.closed_until }))}
              columns={[
                { key: "name", sub: "type", label: c.name, kind: "link", primary: true }, { key: "opening", label: c.opening, kind: "money", total: true }, { key: "receipts", label: c.receipts, kind: "money", total: true }, { key: "payments", label: c.payments, kind: "money", total: true },
                { key: "deposits", label: c.deposits, kind: "money", hideBelow: "lg", total: true }, { key: "withdrawals", label: c.withdrawals, kind: "money", hideBelow: "lg", total: true }, { key: "transfers", label: c.transfersNet, kind: "money", hideBelow: "xl", total: true },
                { key: "closing", label: c.closingOf, kind: "money", total: true },
              ]}
              empty={{ title: c.empty }}
            />
          </PeriodFrame>
        )}
      </div>
    </>
  );
}

/** One line per person: their cash, their bank and both together. Shown once someone has more than one account. */
async function PeopleBalances({ accounts }: { accounts: Account[] }) {
  const t = await getT();
  const c = t.cashBank;
  const groups = new Map<string, Account[]>();
  for (const a of byPerson(accounts)) groups.set(personOf(a), [...(groups.get(personOf(a)) ?? []), a]);
  if (![...groups.values()].some((list) => list.length > 1)) return null;
  const sum = (list: Account[]) => toDbAmount(sumPaisa(list.map((a) => toPaisa(a.balance))));
  return (
    <section className="grid gap-3">
      <SectionHeading title={c.byPerson} description={c.byPersonHint} />
      <SpecTable
        caption={c.byPerson}
        rows={[...groups].map(([person, list]) => ({
          id: person, person, accounts: list.map((a) => `${c.types[a.type]}: ${a.bankName ? `${a.name} (${a.bankName})` : a.name}`).join(" · "),
          cash: sum(list.filter((a) => a.type === "cash")), bank: sum(list.filter((a) => a.type === "bank")), total: sum(list),
        }))}
        columns={[
          { key: "person", sub: "accounts", label: c.person, kind: "text", primary: true },
          { key: "cash", label: c.types.cash, kind: "money", total: true },
          { key: "bank", label: c.types.bank, kind: "money", total: true },
          { key: "total", label: t.documents.total, kind: "money", total: true },
        ]}
        empty={{ title: c.empty }}
      />
    </section>
  );
}
