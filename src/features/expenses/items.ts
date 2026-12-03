import { parseRupees, sumPaisa, toDbAmount, toPaisa, type Paisa } from "@/lib/utils/money";

/** One thing bought on a voucher, as typed in. */
export interface ExpenseItem { name: string; quantity: string; price: string }

/** Quantity in hundredths: "2.5" → 250. Null when it is not a number with at most two decimals. */
function hundredths(text: string | undefined): bigint | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec((text ?? "").trim());
  return m ? BigInt(m[1] ?? "0") * BigInt(100) + BigInt((m[2] ?? "").padEnd(2, "0")) : null;
}

/** Quantity x price to the paisa, half up, as the database rounds it. Null while incomplete. */
export function itemAmount(item: Partial<ExpenseItem>): Paisa | null {
  const q = hundredths(item.quantity);
  let price: Paisa;
  try {
    price = parseRupees(item.price ?? "");
  } catch {
    return null;
  }
  if (q === null || price < BigInt(0)) return null;
  return (price * q * BigInt(2) + BigInt(100)) / BigInt(200);
}

/** The voucher's total from its items; null while any of them is incomplete. */
export function itemsTotal(items: Partial<ExpenseItem>[]): Paisa | null {
  const amounts = items.map(itemAmount);
  return amounts.every((a): a is Paisa => a !== null) ? sumPaisa(amounts) : null;
}

/** Saved items as form rows. */
export function readItems(value: unknown): ExpenseItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((i) => (i && typeof i === "object" && typeof i.name === "string" && i.quantity != null && i.price != null
    ? [{ name: i.name, quantity: String(i.quantity), price: toDbAmount(toPaisa(String(i.price))) }] : []));
}
