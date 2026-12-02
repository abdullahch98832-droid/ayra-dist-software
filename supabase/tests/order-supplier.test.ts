// The supplier (one of our own staff) chosen on a sales order: kept with the order, only an active supplier.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, one, type TestDb } from "./helpers";
import { basics, customer, employee, product, type Basics } from "./fixtures";

let db: TestDb;
let b: Basics;
let today: string;

beforeAll(async () => {
  db = await createTestDb();
  b = await basics(db);
  today = one(await db.sql("select private.business_today()::text as d")).d as string;
});
afterAll(() => db.close());

const call = async (user: string, fn: string, ...args: unknown[]) => one(await db.as(user, (q) => q(`select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as r`, args))).r as string;
const json = (v: unknown) => JSON.stringify(v);

describe("the supplier of a sales order", () => {
  it("is kept with the order and can be changed, but only to an active supplier", async () => {
    const supplier = await call(b.admin, "save_supply_staff", null, json({ full_name: "Bilal Supplier" }));
    const other = await call(b.admin, "save_supply_staff", null, json({ full_name: "Kamran Supplier" }));
    const [c, p] = [await customer(db), await product(db, b)];
    const lines = json([{ product_id: p, unit_id: b.units.PCS, quantity: 2, unit_price: "10" }]);
    const order = (supplied: string | null, id: string | null = null) =>
      call(b.admin, "save_sales_order", id, json({ customer_id: c, warehouse_id: b.mainWarehouse, date: today, supplied_by: supplied }), lines);
    const supplierOf = async (id: string) => one(await db.sql("select supplied_by from public.sales_orders where id = $1", [id])).supplied_by;

    const id = await order(supplier);
    expect(await supplierOf(id)).toBe(supplier);
    await order(other, id);
    expect(await supplierOf(id)).toBe(other);
    await order(null, id);
    expect(await supplierOf(id)).toBeNull();

    // Someone who is not a supplier, or no longer supplies, cannot be chosen.
    await expect(order(await employee(db))).rejects.toMatchObject({ code: "P0002" });
    await db.sql("update public.order_takers set supplier_active = false where employee_id = $1", [other]);
    await expect(order(other, id)).rejects.toMatchObject({ code: "P0002" });
  });
});
