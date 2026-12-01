// Access history: sign-ins written by each user for themselves, and who added, changed or removed an entry.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, one, type TestDb } from "./helpers";
import { basics, type Basics } from "./fixtures";

let db: TestDb;
let b: Basics;
let today: string;
let cash: string;

beforeAll(async () => {
  db = await createTestDb();
  b = await basics(db);
  today = one(await db.sql("select private.business_today()::text as d")).d as string;
  cash = one(await db.sql("insert into public.financial_accounts (name, account_type) values ('Cash in hand', 'cash') returning id")).id as string;
});
afterAll(() => db.close());

const signIns = (user: string, who: string | null = null) => db.as(user, (q) => q("select * from public.sign_in_history($1, $1, $2)", [today, who]));
const entries = (user: string, table: string | null = null) => db.as(user, (q) => q("select * from public.entry_history($1, $1, null, $2)", [today, table]));
const refused = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: "42501" });

describe("sign-ins", () => {
  it("are written by each user for themselves, and read only with the access history permission", async () => {
    const clerk = await db.createUser("data_entry");
    await db.as(clerk, (q) => q("insert into public.sign_in_events (kind, ip, user_agent) values ('sign_in', '203.0.113.7', 'Mozilla/5.0 Chrome/130')"));
    await db.as(clerk, (q) => q("insert into public.sign_in_events (kind) values ('sign_out')"));
    // Not for someone else, not at another time, never changed or removed.
    await expect(db.as(clerk, (q) => q("insert into public.sign_in_events (user_id, kind) values ($1, 'sign_in')", [b.admin]))).rejects.toMatchObject({ code: "42501" });
    await refused(db.as(clerk, (q) => q("insert into public.sign_in_events (occurred_at, kind) values (now() - interval '1 day', 'sign_in')")));
    await refused(db.as(b.admin, (q) => q("update public.sign_in_events set kind = 'sign_out'")));
    await refused(db.as(b.admin, (q) => q("delete from public.sign_in_events")));
    await expect(db.as(clerk, (q) => q("insert into public.sign_in_events (kind) values ('hacked')"))).rejects.toMatchObject({ code: "23514" });

    expect(await db.as(clerk, (q) => q("select * from public.sign_in_events"))).toEqual([]);
    await refused(signIns(clerk));
    const seen = await signIns(b.admin, clerk);
    expect(seen.map((r) => [r.kind, r.ip])).toEqual([["sign_out", null], ["sign_in", "203.0.113.7"]]);
    expect(seen[1]).toMatchObject({ user_id: clerk, user_agent: "Mozilla/5.0 Chrome/130", email: expect.stringContaining("@") });
  });
});

describe("entries", () => {
  it("say who added, posted, voided and removed what, without the system's own updates", async () => {
    const clerk = await db.createUser("data_entry");
    const rent = one(await db.sql("select id from public.expense_categories where code = 'RENT'")).id;
    const id = one(await db.as(clerk, (q) => q("select public.record_expense($1) r", [JSON.stringify({
      category_id: rent, amount: "1500.00", financial_account_id: cash, method: "cash", payee: "Landlord", description: "Rent", no_receipt_reason: "none", client_request_id: randomUUID(),
    })]))).r as string;
    await db.as(b.admin, (q) => q("select public.post_expense($1)", [id]));
    await db.as(b.admin, (q) => q("select public.void_expense($1, 'Paid twice')", [id]));
    const doc = one(await db.sql("select doc_no from public.expenses where id = $1", [id])).doc_no;

    const rows = (await entries(b.admin, "expenses")).filter((r) => r.record_id === id).reverse();
    expect(rows.map((r) => [r.action, r.user_id, r.status_from, r.status_to])).toEqual([
      ["added", clerk, null, "draft"], ["status", b.admin, "draft", "posted"], ["status", b.admin, "posted", "void"],
    ]);
    expect(rows[0]).toMatchObject({ label: doc, amount: "1500.00" });
    expect(rows[2]).toMatchObject({ reason: "Paid twice" });

    const draft = one(await db.as(b.admin, (q) => q("insert into public.customers (name) values ('Corner Shop') returning id"))).id as string;
    await db.as(b.admin, (q) => q("update public.customers set phone = '0300-1234567' where id = $1", [draft]));
    await db.as(b.admin, (q) => q("delete from public.customers where id = $1", [draft]));
    const shop = (await entries(b.admin, "customers")).filter((r) => r.record_id === draft).reverse();
    expect(shop.map((r) => [r.action, r.label])).toEqual([["added", "Corner Shop"], ["changed", "Corner Shop"], ["removed", "Corner Shop"]]);
    expect(shop[1]?.changed).toEqual(["phone"]);
    expect(shop[0]?.amount).toBeNull();

    // A posting's own journal entry is not an entry someone made; salaries and access are not listed here.
    expect((await entries(b.admin)).some((r) => r.table_name === "journal_entries" || r.table_name === "profiles" || r.table_name === "employee_salaries")).toBe(false);
    await refused(entries(clerk));
  });
});
