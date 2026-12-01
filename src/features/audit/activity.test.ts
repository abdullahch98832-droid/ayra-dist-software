import { describe, expect, it, vi } from "vitest";
import { clientIp, recordSignIn } from "@/lib/auth/sign-in-log";
import { deviceOf, entryHref } from "./activity";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

describe("sign-ins", () => {
  it("name the browser and the device", () => {
    expect(deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toEqual({ browser: "Chrome", system: "Windows" });
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toEqual({ browser: "Safari", system: "iPhone" });
    expect(deviceOf("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 Edg/131.0")).toEqual({ browser: "Edge", system: "Android" });
    expect(deviceOf("curl/8.4")).toBeNull();
    expect(deviceOf(null)).toBeNull();
  });

  it("take the visitor's address from the first forwarded one", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBeNull();
  });

  it("are noted without ever stopping the sign-in", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    await recordSignIn({ from: () => ({ insert }) }, "sign_in", new Headers({ "user-agent": "x".repeat(500) }));
    expect(insert).toHaveBeenCalledWith({ kind: "sign_in", ip: null, user_agent: "x".repeat(400) });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordSignIn({ from: () => { throw new Error("offline"); } }, "sign_out", new Headers())).resolves.toBeUndefined();
    await expect(recordSignIn({ from: () => ({ insert: async () => ({ error: { message: "denied" } }) }) }, "timed_out", new Headers())).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});

describe("entries", () => {
  it("link to their own page where they have one", () => {
    expect(entryHref("expenses", "abc")).toBe("/expenses/abc");
    expect(entryHref("company_extra_payments", "abc")).toBeUndefined();
    expect(entryHref("expenses", null)).toBeUndefined();
  });
});
