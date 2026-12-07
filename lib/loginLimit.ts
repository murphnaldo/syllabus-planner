// Login lockout: after MAX_FAILS wrong tries from one IP address in WINDOW_MIN minutes,
// that address has to wait. Stored in Supabase so it works across Vercel's servers.
const URL = process.env.SUPABASE_URL || "https://flqrbluoyueylutkuheb.supabase.co";
const MAX_FAILS = 5;
const WINDOW_MIN = 15;

function headers() {
  const key = process.env.SUPABASE_SECRET_KEY ?? "";
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim();
}

const since = () => new Date(Date.now() - WINDOW_MIN * 60_000).toISOString();

/** True when this IP has too many recent failures. Fails open if the database is down. */
export async function isLockedOut(ip: string): Promise<boolean> {
  try {
    const res = await fetch(
      `${URL}/rest/v1/login_attempts?ip=eq.${encodeURIComponent(ip)}&at=gte.${encodeURIComponent(since())}&select=id`,
      { method: "HEAD", headers: { ...headers(), Prefer: "count=exact" }, cache: "no-store" }
    );
    const total = Number((res.headers.get("content-range") ?? "").split("/")[1] || 0);
    return total >= MAX_FAILS;
  } catch {
    return false;
  }
}

export async function recordFailure(ip: string): Promise<void> {
  await fetch(`${URL}/rest/v1/login_attempts`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ ip }),
    cache: "no-store",
  }).catch(() => null);
}

export async function clearFailures(ip: string): Promise<void> {
  await fetch(`${URL}/rest/v1/login_attempts?ip=eq.${encodeURIComponent(ip)}`, {
    method: "DELETE",
    headers: headers(),
    cache: "no-store",
  }).catch(() => null);
}

export const lockoutMessage = `Too many wrong tries. Wait ${WINDOW_MIN} minutes and try again.`;
