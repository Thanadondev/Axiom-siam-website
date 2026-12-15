const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

export interface ApiOptions extends RequestInit {
  token?: string | null;
}

/** Error carrying the API's response body, so callers can read flags like `twoFactorRequired`. */
export interface ApiError extends Error {
  status?: number;
  body?: Record<string, any>;
}

// ---------- the access token runs out (15 min): a page left open gets a new one from the refresh cookie
/** the newest access token this tab holds, and who to tell when it changes (the AuthProvider) */
let latest: string | null = null;
let onNewToken: ((t: string) => void) | null = null;
/** the refresh going on: one at a time, since each refresh revokes the cookie it was sent with */
let refreshing: Promise<string | null> | null = null;

/** the AuthProvider's token, as it signs in, restores or signs out; and how it hears of a new one */
export function useTokenFrom(token: string | null, onNew: (t: string) => void) {
  latest = token;
  onNewToken = onNew;
}

function refreshAccess(): Promise<string | null> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, { method: "POST", credentials: "include" });
      const t = res.ok ? ((await res.json()) as { accessToken?: string }).accessToken ?? null : null;
      if (t) { latest = t; onNewToken?.(t); }
      return t;
    } catch { return null; } finally { refreshing = null; }
  })();
  return refreshing;
}

/**
 * Fetch wrapper for the Axiom API. Sends cookies (for refresh token) + optional Bearer.
 * A request turned away because its access token ran out is sent once more with a new one.
 */
export async function apiFetch<T = any>(path: string, opts: ApiOptions = {}): Promise<T> {
  const { token, headers, ...rest } = opts;
  const send = (bearer?: string | null) => fetch(`${API_BASE}/api/v1${path}`, {
    ...rest,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      ...(headers ?? {}),
    },
  });
  let res = await send(token);
  // the guard's "token ran out" (code token_expired); a 401 for a wrong password is the caller's to show
  if (res.status === 401 && token && path !== "/auth/refresh"
    && (await res.clone().json().catch(() => null))?.code === "token_expired") {
    // a newer token than the page had (another request already refreshed), else a refresh
    const fresh = latest && latest !== token ? latest : await refreshAccess();
    if (fresh) res = await send(fresh);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data && (data.message as string)) || `เกิดข้อผิดพลาด (${res.status})`) as ApiError;
    err.status = res.status;
    err.body = data; // callers read flags like `twoFactorRequired`
    throw err;
  }
  return data as T;
}
