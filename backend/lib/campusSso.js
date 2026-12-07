'use strict';

/**
 * Campus single sign-on.
 *
 * The vjstartup.com campus apps (campus, thrive, openhouse, mou, ...) share one
 * auth server. It keeps the session in an HttpOnly `userToken` cookie on
 * .vjstartup.com, which the browser also sends to this backend. Asking the auth
 * server whether that cookie is valid lets someone who is signed in to any
 * campus app arrive here signed in.
 *
 * Settings:
 *   CAMPUS_AUTH_URL  auth server base URL (default https://authv2.vjstartup.com)
 *   CAMPUS_SSO_APP   app name the auth server checks access for (default www)
 */

const DEFAULT_AUTH_URL = 'https://authv2.vjstartup.com';
const DEFAULT_APP = 'www';
const COOKIE_NAME = 'userToken';

function campusAuthUrl(env = process.env) {
  return String(env.CAMPUS_AUTH_URL || DEFAULT_AUTH_URL).trim().replace(/\/+$/, '');
}

function campusAppName(env = process.env) {
  return String(env.CAMPUS_SSO_APP || DEFAULT_APP).trim();
}

/** The value of one cookie from a Cookie header, or null. */
function readCookie(header, name = COOKIE_NAME) {
  if (!header) return null;
  for (const part of String(header).split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    if (!raw) return null;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

/**
 * Asks the auth server about a campus session token.
 * Resolves to { email, firstName, lastName, picture } when it is valid for this
 * app, or null when it is not. Rejects when the auth server can't be reached.
 */
async function verifyCampusToken(token, { env = process.env, fetchImpl = fetch } = {}) {
  if (!token) return null;

  const response = await fetchImpl(`${campusAuthUrl(env)}/verify-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, app: campusAppName(env) }),
    signal: AbortSignal.timeout(5000),
  });

  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error(`auth server answered ${response.status}`);

  const data = await response.json();
  const user = data && data.valid ? data.user : null;
  if (!user || !user.email) return null;

  // The campus token carries the full name and the family name; derive the given name.
  const fullName = String(user.name || '').trim();
  const lastName = String(user.family_name || '').trim();
  const firstName = lastName && fullName.endsWith(lastName)
    ? fullName.slice(0, fullName.length - lastName.length).trim()
    : fullName;

  return {
    email: String(user.email).trim().toLowerCase(),
    firstName,
    lastName,
    picture: user.picture || '',
  };
}

module.exports = { readCookie, verifyCampusToken, campusAuthUrl, campusAppName, COOKIE_NAME };
