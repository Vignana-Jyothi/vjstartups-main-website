import { API_BASE } from "@/config/api";

// Campus single sign-on, shared with the other vjstartup.com apps (campus, thrive, openhouse, mou).
//
// The shared auth server keeps a campus session in an HttpOnly cookie on .vjstartup.com:
// - someone already signed in to a campus app is signed in here by POST /auth/sso, where the
//   backend checks that cookie with the auth server;
// - signing in here also starts the campus session, so the other apps see it;
// - logging out here ends it, or the next page load would sign the user straight back in;
// - logging out of campus (in any app) signs a campus-linked user out here on the next load or
//   when they come back to the tab.
// Accounts the auth server doesn't accept (outside @vnrvjiet.in) keep using this site's own
// Google sign-in exactly as before.
//
// Set VITE_CAMPUS_AUTH_URL to use another auth server.
export const CAMPUS_AUTH_URL = (
  (import.meta.env.VITE_CAMPUS_AUTH_URL as string | undefined)?.trim() || "https://authv2.vjstartup.com"
).replace(/\/+$/, "");

const CAMPUS_APP = "www";

/** The signed-in user from an existing campus session, or null when there is none. */
export async function signInFromCampusSession<T = unknown>(): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}/auth/sso`, { method: "POST", credentials: "include" });
    if (!res.ok) return null;
    const data = await res.json().catch(() => ({}));
    return data?.success && data.user ? (data.user as T) : null;
  } catch {
    return null;
  }
}

export type CampusSession =
  | { status: "in"; email: string }
  | { status: "out" }
  | { status: "unknown" }; // auth server unreachable: change nothing

/** Asks the auth server whether a campus session exists right now, and for whom. */
export async function checkCampusSession(): Promise<CampusSession> {
  try {
    const res = await fetch(`${CAMPUS_AUTH_URL}/check-auth?app=${CAMPUS_APP}`, { credentials: "include" });
    if (!res.ok) return { status: "unknown" };
    const data = await res.json().catch(() => null);
    if (!data || typeof data.logged_in !== "boolean") return { status: "unknown" };
    const email = String(data.user?.email || "").trim().toLowerCase();
    return data.logged_in && email ? { status: "in", email } : { status: "out" };
  } catch {
    return { status: "unknown" };
  }
}

/**
 * Starts the campus session with the Google ID token the user just signed in with here.
 * Resolves to true when the auth server accepted it (the account is now campus-linked).
 */
export async function shareSignInWithCampus(googleCredential: string): Promise<boolean> {
  try {
    const res = await fetch(`${CAMPUS_AUTH_URL}/auth/google`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: googleCredential, app: CAMPUS_APP }),
    });
    return res.ok;
  } catch {
    // Not fatal: the user is signed in to this site either way.
    return false;
  }
}

/** Ends the campus session (signs the user out of every campus app). */
export async function endCampusSession(): Promise<void> {
  try {
    await fetch(`${CAMPUS_AUTH_URL}/logout`, { method: "POST", credentials: "include" });
  } catch {
    // Not fatal: this site's own session is cleared regardless.
  }
}
