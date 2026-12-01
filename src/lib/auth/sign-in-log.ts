export type SignInKind = "sign_in" | "sign_out" | "timed_out";

/** Any Supabase client of the signed-in user; the database takes the user and the time from the session. */
interface Writer {
  from(table: "sign_in_events"): { insert(row: { kind: SignInKind; ip: string | null; user_agent: string | null }): PromiseLike<{ error: { message: string } | null }> };
}

/** The visitor's address as the hosting platform passes it on. */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return (forwarded || headers.get("x-real-ip") || "").slice(0, 64) || null;
}

/** Notes a sign-in or sign-out in the access history. It never stops the sign-in or sign-out itself. */
export async function recordSignIn(supabase: Writer, kind: SignInKind, headers: Headers): Promise<void> {
  try {
    const { error } = await supabase.from("sign_in_events").insert({ kind, ip: clientIp(headers), user_agent: headers.get("user-agent")?.slice(0, 400) || null });
    if (error) console.error("Access history: the sign-in could not be noted", error.message);
  } catch (error) {
    console.error("Access history: the sign-in could not be noted", error);
  }
}
