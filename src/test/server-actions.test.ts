import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase } from "./fake-supabase";

// Server-level enforcement: actions must reject callers lacking the permission
// BEFORE touching the database or the secret-key admin client.
let current = fakeSupabase([]);
const adminClient = { auth: { admin: { inviteUserByEmail: vi.fn(), createUser: vi.fn(), updateUserById: vi.fn(), deleteUser: vi.fn(), getUserById: vi.fn() } } };

vi.mock("@/lib/supabase/env", () => ({ getSupabasePublicEnv: () => ({ url: "http://x", publishableKey: "k" }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => current.client }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn(() => adminClient) }));
vi.mock("@/lib/site-url", () => ({ getSiteUrl: async () => "http://localhost:3000" }));
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

const { createUserAction, inviteUserAction, setUserPasswordAction, setUserStatusAction, assignRoleAction } = await import("@/app/(dashboard)/admin/users/actions");
const { createRoleAction, setRolePermissionAction } = await import("@/app/(dashboard)/admin/roles/actions");
const { saveEmployeeAction } = await import("@/app/(dashboard)/employees/actions");
const { saveReceiptAction } = await import("@/features/purchasing/actions");

const UUID = "00000000-0000-4000-8000-000000000002";
const employee = {
  employeeCode: "", fullName: "Ali", fullNameUr: "", fatherName: "", cnic: "", phone: "", whatsapp: "", email: "",
  address: "", department: "", jobTitle: "", hireDate: "", status: "active", emergencyContact: "", notes: "", salary: "",
};

beforeEach(() => vi.clearAllMocks());

describe("user administration actions", () => {
  it.each([[["employees.manage"]], [["users.view"]], [[]]])("refuse a caller with %j and never use the secret key", async (perms) => {
    current = fakeSupabase(perms);
    const results = await Promise.all([
      inviteUserAction({ email: "a@b.co", fullName: "A", roleId: UUID, employeeId: "" }),
      createUserAction({ email: "a@b.co", fullName: "A", password: "long-enough-1", roleId: UUID, employeeId: "" }),
      setUserPasswordAction({ userId: UUID, password: "long-enough-1" }),
      setUserStatusAction({ userId: UUID, status: "suspended", roleId: "" }),
      assignRoleAction(UUID, UUID),
      createRoleAction({ code: "x_role", nameEn: "X", nameUr: "X", description: "" }),
      setRolePermissionAction(UUID, "costs.view", true),
    ]);
    for (const r of results) expect(r).toEqual({ ok: false, code: "permissionDenied" });
    expect(adminClient.auth.admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(adminClient.auth.admin.createUser).not.toHaveBeenCalled();
    expect(adminClient.auth.admin.updateUserById).not.toHaveBeenCalled();
    expect(current.touched.rpcs).toEqual([]);
    expect(current.touched.tables).toEqual([]);
  });

  it("validates input on the server even for administrators", async () => {
    current = fakeSupabase(["users.manage"]);
    const r = await inviteUserAction({ email: "not-an-email", fullName: "", roleId: "x", employeeId: "" });
    expect(r).toMatchObject({ ok: false, code: "validation" });
    expect(adminClient.auth.admin.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it("creates a user with a password: signed up at once, no email, with the chosen role", async () => {
    current = fakeSupabase(["users.manage"]);
    expect(await createUserAction({ email: "a@b.co", fullName: "Ali", password: "short", roleId: UUID, employeeId: "" })).toMatchObject({ ok: false, code: "validation" });
    expect(adminClient.auth.admin.createUser).not.toHaveBeenCalled();
    adminClient.auth.admin.createUser.mockResolvedValueOnce({ data: { user: { id: UUID } }, error: null });
    expect(await createUserAction({ email: "a@b.co", fullName: "Ali", password: "long-enough-1", roleId: UUID, employeeId: "" })).toEqual({ ok: true });
    expect(adminClient.auth.admin.createUser).toHaveBeenCalledWith({ email: "a@b.co", password: "long-enough-1", email_confirm: true, user_metadata: { full_name: "Ali" } });
    expect(adminClient.auth.admin.inviteUserByEmail).not.toHaveBeenCalled();
    expect(current.touched.rpcs).toEqual(["admin_assign_role"]);
    adminClient.auth.admin.createUser.mockResolvedValueOnce({ data: { user: null }, error: { code: "email_exists", status: 422, message: "already registered" } });
    expect(await createUserAction({ email: "a@b.co", fullName: "Ali", password: "long-enough-1", roleId: UUID, employeeId: "" })).toEqual({ ok: false, code: "duplicate" });
  });

  it("removes the new account again when its role cannot be given", async () => {
    current = fakeSupabase(["users.manage"]);
    current.client.rpc.mockImplementation((async (fn: string) => (fn === "my_permissions" ? { data: ["users.manage"], error: null } : { data: null, error: { code: "P0002", message: "User not found" } })) as never);
    adminClient.auth.admin.createUser.mockResolvedValueOnce({ data: { user: { id: UUID } }, error: null });
    expect(await createUserAction({ email: "a@b.co", fullName: "Ali", password: "long-enough-1", roleId: UUID, employeeId: "" })).toMatchObject({ ok: false, code: "notFound" });
    expect(adminClient.auth.admin.deleteUser).toHaveBeenCalledWith(UUID);
  });

  it("sets a password only for a user in the list, and shows why Supabase refused one", async () => {
    current = fakeSupabase(["users.manage"]);
    const list = (status: string) => current.client.rpc.mockImplementation((async (fn: string) => (fn === "my_permissions" ? { data: ["users.manage"], error: null } : { data: [{ id: UUID, status }], error: null })) as never);
    list("active");
    expect(await setUserPasswordAction({ userId: "00000000-0000-4000-8000-000000000003", password: "long-enough-1" })).toEqual({ ok: false, code: "notFound" });
    adminClient.auth.admin.updateUserById.mockResolvedValueOnce({ data: {}, error: null });
    expect(await setUserPasswordAction({ userId: UUID, password: "long-enough-1" })).toEqual({ ok: true });
    expect(adminClient.auth.admin.updateUserById).toHaveBeenCalledWith(UUID, { password: "long-enough-1", email_confirm: true });
    adminClient.auth.admin.updateUserById.mockResolvedValueOnce({ data: {}, error: { status: 422, code: "weak_password", message: "Password is known to be weak" } });
    expect(await setUserPasswordAction({ userId: UUID, password: "long-enough-1" })).toEqual({ ok: false, code: "rule", message: "Password is known to be weak" });
    list("removed");
    expect(await setUserPasswordAction({ userId: UUID, password: "long-enough-1" })).toMatchObject({ ok: false, code: "rule" });
  });

  it("refuses to change the caller's own access", async () => {
    current = fakeSupabase(["users.manage"]);
    const r = await setUserStatusAction({ userId: "00000000-0000-4000-8000-000000000001", status: "suspended", roleId: "" });
    expect(r).toMatchObject({ ok: false, code: "rule" });
    expect(current.touched.rpcs).toEqual([]);
  });
});

describe("employee actions", () => {
  it("refuse callers without employees.manage", async () => {
    current = fakeSupabase(["employees.view"]);
    expect(await saveEmployeeAction(null, employee)).toEqual({ ok: false, code: "permissionDenied" });
    expect(current.touched.tables).toEqual([]);
  });

  it("refuse setting a salary without payroll.manage", async () => {
    current = fakeSupabase(["employees.manage"]);
    expect(await saveEmployeeAction(null, { ...employee, salary: "50000" })).toEqual({ ok: false, code: "permissionDenied" });
    expect(current.touched.tables).toEqual([]);
  });

  it("save an employee and salary for a payroll manager", async () => {
    current = fakeSupabase(["employees.manage", "payroll.manage"]);
    expect(await saveEmployeeAction(null, { ...employee, salary: "50000.50" })).toMatchObject({ ok: true });
    expect(current.touched.tables).toEqual(["employees", "employee_salaries"]);
  });
});

describe("goods received", () => {
  const receipt = {
    supplierId: UUID, orderId: "", warehouseId: UUID, damagedWarehouseId: "", date: "2026-12-02", reference: "", notes: "", requestId: UUID,
    lines: [{ productId: UUID, unitId: UUID, orderItemId: "", expected: "", accepted: "5", damaged: "", rejected: "", cost: "10.00", notes: "" }],
  };

  it("go into stock on saving when asked, for those who may post", async () => {
    current = fakeSupabase(["purchasing.create", "purchasing.post"]);
    expect(await saveReceiptAction(null, receipt, true)).toMatchObject({ ok: true });
    expect(current.touched.rpcs).toEqual(["save_goods_receipt", "post_goods_receipt"]);
  });

  it("stay a draft without the tick, or without the permission to post", async () => {
    current = fakeSupabase(["purchasing.create", "purchasing.post"]);
    await saveReceiptAction(null, receipt);
    expect(current.touched.rpcs).toEqual(["save_goods_receipt"]);
    current = fakeSupabase(["purchasing.create"]);
    await saveReceiptAction(null, receipt, true);
    expect(current.touched.rpcs).toEqual(["save_goods_receipt"]);
  });
});
