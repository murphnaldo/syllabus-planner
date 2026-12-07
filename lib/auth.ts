// Signed session cookie. Works in middleware (edge) and route handlers (node): Web Crypto only.
export const SESSION_COOKIE = "sp_session";

export type Session = { role: "owner" } | { role: "guest"; code: string; name: string };

/** How long a sign-in lasts. Owner sign-ins are short so a forgotten lab computer can't stay in /admin. */
export const OWNER_SESSION_DAYS = 7;
export const GUEST_SESSION_DAYS = 120;

function secret(): string {
  return process.env.SESSION_SECRET || `sp-session:${process.env.APP_PASSWORD ?? ""}`;
}

const enc = new TextEncoder();

function toB64Url(s: string): string {
  return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64Url(s: string): string {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  return decodeURIComponent(escape(atob(pad)));
}

async function sign(data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createSessionToken(session: Session): Promise<string> {
  const days = session.role === "owner" ? OWNER_SESSION_DAYS : GUEST_SESSION_DAYS;
  const exp = Date.now() + days * 24 * 60 * 60 * 1000;
  const payload = toB64Url(JSON.stringify({ ...session, exp }));
  return `${payload}.${await sign(payload)}`;
}

export async function readSession(token: string | undefined): Promise<Session | null> {
  if (!token || !process.env.APP_PASSWORD) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  if (!safeEqual(await sign(payload), sig)) return null;
  try {
    const s = JSON.parse(fromB64Url(payload));
    // Expiry is checked here, not just by the cookie, so a copied cookie stops working too.
    // Owner tokens from before Dec 7 have no expiry and are no longer accepted.
    if (typeof s?.exp === "number" && Date.now() > s.exp) return null;
    if (s?.role === "owner" && typeof s.exp !== "number") return null;
    if (s?.role === "owner") return { role: "owner" };
    if (s?.role === "guest" && typeof s.code === "string") return { role: "guest", code: s.code, name: String(s.name ?? "") };
  } catch {}
  return null;
}

/** Compares two strings in constant time, so response timing doesn't leak how close a guess was. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
