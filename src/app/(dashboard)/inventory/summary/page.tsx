import type { Metadata } from "next";
import { Boxes, PackageCheck, ShoppingCart } from "lucide-react";
import { OTHER_VENDORS } from "@/config/vendors";
import { loadWarehouseChoices } from "@/features/catalog/queries";
import { businessToday, parsePeriod } from "@/features/dashboard/period";
import { inventoryPage, uuidParam } from "@/features/inventory/page-context";
import { loadStockSummary } from "@/features/inventory/queries";
import { getT } from "@/i18n/server";
import { can } from "@/lib/auth/session";
import { PeriodFrame } from "@/components/dashboard/period-frame";
import { DocumentLink } from "@/components/documents/document-link";
import { Forbidden } from "@/components/layout/forbidden";
import { PageHeader } from "@/components/layout/page-header";
import { formatNumber } from "@/components/shared/format";
import { StatCard } from "@/components/shared/stat-card";
import { StatGrid } from "@/components/shared/stat-grid";
import { SpecTable, type SpecColumn } from "@/components/tables/spec-table";
import { UrlSelect } from "@/components/tables/url-filters";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).stock.summary.title };
}

export default async function ReceivedAndSoldPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx, t, locale, local } = await inventoryPage();
  if (!can(ctx, "inventory.view")) return <Forbidden />;
  const s = t.stock.summary;
  const query = await searchParams;
  const today = businessToday();
  const period = parsePeriod(query, today);
  const warehouseId = uuidParam(query.warehouse);
  const [rows, warehouses] = await Promise.all([loadStockSummary(period, warehouseId), loadWarehouseChoices()]);
  const vendors = OTHER_VENDORS || rows.some((r) => r.from_vendors !== 0 || r.to_vendors !== 0);
  const count = (n: number) => formatNumber(n, locale);
  const columns: SpecColumn[] = [
    { key: "name", sub: "sku", label: t.documents.product, kind: "link", primary: true },
    { key: "unit", label: t.documents.unit, kind: "text", hideBelow: "lg" },
    { key: "start", label: s.atStart, kind: "quantity", hideBelow: "lg" },
    { key: "fromCompany", label: s.fromCompany, kind: "quantity" },
    ...(vendors ? [{ key: "fromVendors", label: s.fromVendors, kind: "quantity" as const, hideBelow: "xl" as const }] : []),
    { key: "toCompany", label: s.toCompany, kind: "quantity", hideBelow: "xl" },
    ...(vendors ? [{ key: "toVendors", label: s.toVendors, kind: "quantity" as const, hideBelow: "xl" as const }] : []),
    { key: "sold", label: s.sold, kind: "quantity" },
    { key: "returns", label: s.customerReturns, kind: "quantity", hideBelow: "lg" },
    { key: "other", label: s.other, kind: "quantity", hideBelow: "xl" },
    { key: "left", label: s.remaining, kind: "quantity" },
  ];
  return (
    <>
      <PageHeader
        title={s.title} description={s.hint}
        actions={can(ctx, "reports.export") && <DocumentLink kind="report" params={{ report: "stock-summary", table: "products", range: "custom", from: period.from, to: period.to, warehouse: warehouseId }} label={t.docs.pdf} />}
      />
      <PeriodFrame compact key={`${period.preset}-${period.from}-${period.to}`} period={period} today={today} title={s.title} description={s.otherHint}>
        <StatGrid>
          <StatCard label={s.receivedProducts} value={count(rows.filter((r) => r.from_company > 0).length)} icon={PackageCheck} />
          <StatCard label={s.soldProducts} value={count(rows.filter((r) => r.sold > 0).length)} icon={ShoppingCart} />
          <StatCard label={s.inStock} value={count(rows.filter((r) => r.closing > 0).length)} icon={Boxes} />
        </StatGrid>
        <SpecTable
          caption={s.title}
          exportName={`received-and-sold-${period.from}-${period.to}`}
          rows={rows.map((r) => ({
            id: r.product_id, name: local(r.name_en, r.name_ur), nameHref: `/inventory/movements?product=${r.product_id}`, sku: r.sku, unit: local(r.unit_en, r.unit_ur),
            start: r.opening, fromCompany: r.from_company, fromVendors: r.from_vendors, toCompany: r.to_company, toVendors: r.to_vendors,
            sold: r.sold, returns: r.customer_returns, other: r.other, left: r.closing,
          }))}
          columns={columns}
          searchKeys={["name", "sku"]}
          toolbar={<UrlSelect param="warehouse" label={s.allWarehouses} options={warehouses.map((w) => ({ value: w.id, label: local(w.nameEn, w.nameUr) }))} />}
          empty={{ title: s.empty }}
        />
      </PeriodFrame>
    </>
  );
}
