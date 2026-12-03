import { describe, expect, it, vi } from "vitest";
import { MAX_PERIOD_DAYS, sinceFirst } from "@/features/dashboard/period";

vi.mock("server-only", () => ({}));
vi.mock("@/features/expenses/queries", () => ({
  // Out of order, as the database may give them.
  expenseRegister: async () => [12, 3, 100, 1, 25].map((n) => ({
    expense_id: String(n), doc_no: `EXP-${String(n).padStart(6, "0")}`, expense_date: "2026-12-01", title: n === 3 ? "Office stationery" : null, category_en: "Other expenses", category_ur: null,
    description: "Pens", payee: null, method: "cash", reference: null, account: "Aftab Chattha (90.00), Mudassar Rao (90.00)", vehicle: null, job_no: null, amount: 180, has_receipt: true,
    status: "posted", recorded_by: "A", decided_by: "A", decided_at: null, reason: null,
  })),
  loadAllCategories: async () => [],
  reportExpenses: async () => [],
}));
vi.mock("../checks", () => ({ ledgerChecks: async () => [] }));

describe("the list of expense vouchers", () => {
  it("is in the order of the voucher numbers, newest first, and names each voucher", async () => {
    const { operationsReports } = await import("./operations");
    const definition = operationsReports.find((d) => d.slug === "expenses");
    const model = await definition?.load({ period: { preset: "custom", from: "2026-12-01", to: "2026-12-03" }, filter: () => null, ctx: { permissions: new Set() } } as never);
    const table = model?.tables.find((t) => t.key === "vouchers");
    expect(table?.rows.map((r) => r.no)).toEqual(["EXP-000100", "EXP-000025", "EXP-000012", "EXP-000003", "EXP-000001"]);
    expect(table?.rows[3]).toMatchObject({ expense: "Office stationery", details: "Other expenses · Pens", account: "Aftab Chattha (90.00),\nMudassar Rao (90.00)" });
    expect(table?.rows[4]).toMatchObject({ expense: "Other expenses", details: "Pens" });
    expect(table?.portrait).toBe(true);
  });

  it("is printed from the first voucher to today", () => {
    expect(sinceFirst("2026-11-20", "2026-12-03")).toEqual({ range: "custom", from: "2026-11-20", to: "2026-12-03" });
    expect(sinceFirst("2020-01-01", "2026-12-03")?.from).toBe(new Date(Date.UTC(2026, 11, 3 - MAX_PERIOD_DAYS)).toISOString().slice(0, 10));
    expect(sinceFirst(null, "2026-12-03")).toBeNull();
    expect(sinceFirst("2026-12-04", "2026-12-03")).toBeNull();
  });
});
