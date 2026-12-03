/** The person an account belongs to: its holder, or the account itself when it has none. */
export const personOf = (a: { name: string; holder?: string | null }) => a.holder?.trim() || a.name;

/** An account's name led by its holder, when the holder is someone other than the name says. */
export const withHolder = (a: { name: string; holder?: string | null }, label = a.name) =>
  a.holder?.trim() && a.holder.trim() !== a.name ? `${a.holder.trim()} · ${label}` : label;

/** Accounts of one person together, cash before bank. */
export const byPerson = <T extends { name: string; holder?: string | null; type?: string | null; account_type?: string | null }>(list: T[]) =>
  list.toSorted((x, y) => personOf(x).localeCompare(personOf(y)) || String(x.type ?? x.account_type).localeCompare(String(y.type ?? y.account_type)) || x.name.localeCompare(y.name));
