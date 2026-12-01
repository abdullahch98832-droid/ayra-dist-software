import "server-only";
import type { Period } from "@/features/dashboard/period";
import { createClient } from "@/lib/supabase/server";

/** Who signed in and out in a period; the newest first. */
export async function loadSignIns(period: Pick<Period, "from" | "to">, userId: string | null) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sign_in_history", { p_from: period.from, p_to: period.to, ...(userId ? { p_user_id: userId } : {}) });
  if (error) throw error;
  return data;
}

/** Who added, changed or removed an entry in a period; the newest first. */
export async function loadEntries(period: Pick<Period, "from" | "to">, userId: string | null, table: string | null) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("entry_history", {
    p_from: period.from, p_to: period.to, ...(userId ? { p_user_id: userId } : {}), ...(table ? { p_table: table } : {}),
  });
  if (error) throw error;
  return data;
}

/** Everyone with a login, for a filter; null when this user may not list them. */
export async function loadUserOptions(allowed: boolean) {
  if (!allowed) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_users");
  if (error) return null;
  return data.map((u) => ({ value: u.id, label: u.full_name || u.email }));
}

/** "Chrome" and "Windows" from a browser's user agent; null where it says nothing known. */
export function deviceOf(userAgent: string | null): { browser: string; system: string } | null {
  if (!userAgent) return null;
  const browser = /Edg\//.test(userAgent) ? "Edge"
    : /OPR\/|Opera/.test(userAgent) ? "Opera"
    : /SamsungBrowser/.test(userAgent) ? "Samsung Internet"
    : /Firefox\//.test(userAgent) ? "Firefox"
    : /Chrome\/|CriOS\//.test(userAgent) ? "Chrome"
    : /Safari\//.test(userAgent) ? "Safari" : null;
  const system = /iPhone/.test(userAgent) ? "iPhone"
    : /iPad/.test(userAgent) ? "iPad"
    : /Android/.test(userAgent) ? "Android"
    : /Windows/.test(userAgent) ? "Windows"
    : /Mac OS X|Macintosh/.test(userAgent) ? "macOS"
    : /Linux/.test(userAgent) ? "Linux" : null;
  return browser && system ? { browser, system } : null;
}

/** The page of an entry, where it has one of its own. */
const PAGES: Record<string, string> = {
  expenses: "/expenses", customer_payments: "/receivables/payments", customer_notes: "/receivables/notes", sales_invoices: "/sales/invoices", sales_orders: "/sales/orders",
  deliveries: "/sales/deliveries", customer_returns: "/sales/returns", customers: "/customers", products: "/products", employees: "/employees", vehicles: "/vehicles",
  sol_jobs: "/sol/jobs", sol_deliveries: "/sol/deliveries", stock_adjustments: "/inventory/adjustments", stock_transfers: "/inventory/transfers", stock_counts: "/inventory/counts",
  payroll_runs: "/payroll", journal_entries: "/accounting/journal",
};
export const entryHref = (table: string, id: string | null) => (id && PAGES[table] ? `${PAGES[table]}/${id}` : undefined);
