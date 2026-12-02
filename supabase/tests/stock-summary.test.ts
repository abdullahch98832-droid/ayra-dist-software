// Received and sold: per product, start + received - returned - sold + customer returns + other = remaining = on hand.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, one, type TestDb } from "./helpers";
import { basics, customer, directSale, openingStock, product, receive, stock, supplier, type Basics } from "./fixtures";

let db: TestDb;
let b: Basics;
let today: string;

beforeAll(async () => {
  db = await createTestDb();
  b = await basics(db);
  today = one(await db.sql("select private.business_today()::text as d")).d as string;
});
afterAll(() => db.close());

const summary = (user: string, from: string, to: string, warehouse: string | null = null) =>
  db.as(user, (q) => q("select * from public.stock_summary($1, $2, $3)", [from, to, warehouse]));
const tomorrow = () => { const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

describe("received and sold", () => {
  it("adds up to what is in the warehouse, with Ayra apart from other vendors", async () => {
    const p = await product(db, b);
    const ayra = one(await db.sql("select id from public.suppliers where is_principal")).id as string;
    await openingStock(db, b, p, 50, "8.00");
    await receive(db, b, ayra, p, 100, b.units.PCS, "10.00");
    await receive(db, b, await supplier(db), p, 20, b.units.PCS, "11.00");
    await directSale(db, b, await customer(db), p, 30, b.units.PCS, "15.00");
    await db.as(b.admin, async (q) => {
      const r = one(await q("insert into public.supplier_returns (supplier_id, warehouse_id) values ($1, $2) returning id", [ayra, b.mainWarehouse])).id;
      await q("insert into public.supplier_return_items (supplier_return_id, product_id, unit_id, quantity, unit_price) values ($1, $2, $3, 5, 10)", [r, p, b.units.PCS]);
      await q("select public.post_supplier_return($1)", [r]);
    });

    const row = (await summary(b.admin, today, today)).find((r) => r.product_id === p);
    expect(row).toMatchObject({ opening: "0", from_company: "100", from_vendors: "20", to_company: "5", to_vendors: "0", sold: "30", customer_returns: "0", other: "50", closing: "135" });
    expect(Number(row?.closing)).toBe((await stock(db, p, b.mainWarehouse)).onHand);

    // A period after today starts with all of it, and nothing moves in it.
    expect((await summary(b.admin, tomorrow(), tomorrow())).find((r) => r.product_id === p)).toMatchObject({ opening: "135", from_company: "0", sold: "0", other: "0", closing: "135" });
    // Another warehouse holds none of it.
    expect((await summary(b.admin, today, today, b.damagedWarehouse)).some((r) => r.product_id === p)).toBe(false);
  });

  it("takes products Ayra sent that were not on the order, beside the ordered ones", async () => {
    const [ordered, extra] = [await product(db, b), await product(db, b)];
    const ayra = one(await db.sql("select id from public.suppliers where is_principal")).id as string;
    const receipt = await db.as(b.admin, async (q) => {
      const po = one(await q("insert into public.purchase_orders (supplier_id, warehouse_id) values ($1, $2) returning id", [ayra, b.mainWarehouse])).id as string;
      const item = one(await q("insert into public.purchase_order_items (purchase_order_id, product_id, unit_id, quantity, unit_price) values ($1, $2, $3, 2, 240) returning id", [po, ordered, b.units.CTN])).id as string;
      await q("select public.approve_purchase_order($1)", [po]);
      const id = one(await q("select public.save_goods_receipt(null, $1, $2) r", [
        JSON.stringify({ supplier_id: ayra, purchase_order_id: po, warehouse_id: b.mainWarehouse, date: today }),
        JSON.stringify([
          { purchase_order_item_id: item, product_id: ordered, unit_id: b.units.CTN, quantity: "2", unit_cost: "240" },
          { purchase_order_item_id: null, product_id: extra, unit_id: b.units.PCS, quantity: "30", unit_cost: "9.50" },
        ]),
      ])).r as string;
      await q("select public.post_goods_receipt($1)", [id]);
      return id;
    });
    expect(receipt).toBeTruthy();
    const ctn = Number(one(await db.sql("select factor from public.product_units where product_id = $1 and unit_id = $2", [ordered, b.units.CTN])).factor);
    expect([(await stock(db, ordered, b.mainWarehouse)).onHand, (await stock(db, extra, b.mainWarehouse)).onHand]).toEqual([2 * ctn, 30]);
    const rows = await summary(b.admin, today, today);
    expect([rows.find((r) => r.product_id === ordered)?.from_company, rows.find((r) => r.product_id === extra)?.from_company]).toEqual([String(2 * ctn), "30"]);
  });

  it("needs the permission to see stock, and a period that makes sense", async () => {
    await expect(summary(await db.createUser(null), today, today)).rejects.toMatchObject({ code: "42501" });
    await expect(summary(b.admin, tomorrow(), today)).rejects.toMatchObject({ code: "22023" });
  });
});
