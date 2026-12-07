const express = require('express');
const { OAuth2Client } = require('google-auth-library');
const router = express.Router();
const { planeApiUrl, publicConfig } = require('../config/appConfig');
const { readCookie, verifyCampusToken } = require('../lib/campusSso');

const TOKEN_ROLES = ['ADMIN', 'WING_MEMBER', 'WING_MASTER'];

// GET /auth/config - the login page's Google client id (the same one tokens are checked against
// below, so the two can't disagree) and the VJOS admin link. Public values only.
router.get('/config', (req, res) => {
  // Not cached by browsers: a fixed setting should show at once, and pages ask only once a visit.
  res.set('Cache-Control', 'no-cache');
  res.json({ success: true, ...publicConfig() });
});

class SessionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireLoginSetup() {
  if (!planeApiUrl() || !process.env.PLANE_INTERNAL_TOKEN) {
    console.error('Login is not set up: PLANE_API_URL and PLANE_INTERNAL_TOKEN are required.');
    throw new SessionError(503, 'Login is not set up on this server yet');
  }
}

// Creates or finds the user for an email someone has proved they own (by a Google ID token or a
// campus SSO session) and returns the user object the frontend keeps.
async function startSession({ email, firstName, lastName, picture }) {
  const normalizedEmail = String(email || '').toLowerCase();

  // Determine if this email should be auto-promoted to admin
  const adminEmails = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  const shouldBeAdmin = adminEmails.includes(normalizedEmail);

  // User creation/lookup happens in Django now, not here - see
  // public_auth.py for why (it owns the users table, needs to fire its own
  // onboarding signals, and has ~30 bookkeeping columns Prisma shouldn't
  // touch directly). The caller has already proved the email above, so
  // this internal call is trusted purely by the shared secret, not a user
  // session - it must never be reachable from a browser.
  const planeResponse = await fetch(`${planeApiUrl()}/api/vj-startups/public-auth/upsert-user/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Internal-Token': process.env.PLANE_INTERNAL_TOKEN,
    },
    body: JSON.stringify({
      email: normalizedEmail,
      first_name: firstName || '',
      last_name: lastName || '',
      picture: picture || '',
      should_be_admin: shouldBeAdmin,
    }),
  });

  if (!planeResponse.ok) {
    const errBody = await planeResponse.text();
    console.error('Plane user-upsert failed:', planeResponse.status, errBody);
    throw new SessionError(502, 'Failed to reach the identity service');
  }

  const dbUser = await planeResponse.json();

  return {
    id: dbUser.id,
    name: [dbUser.first_name, dbUser.last_name].filter(Boolean).join(' ') || normalizedEmail,
    email: dbUser.email,
    picture: dbUser.avatar,
    role: dbUser.public_role.toLowerCase(),
    sessionToken: dbUser.public_session_token,
    // WING_MEMBER/WING_MASTER also get an adminToken since problem/idea
    // verification and posting announcements are gated on it too, not just ADMIN.
    ...(TOKEN_ROLES.includes(dbUser.public_role) && { adminToken: dbUser.public_admin_token }),
  };
}

router.post('/google', async (req, res) => {
  const { token } = req.body;

  if (!token) {
    return res.status(400).json({ success: false, message: 'Token is required' });
  }

  try {
    if (!process.env.GOOGLE_CLIENT_ID) {
      console.error('Login is not set up: GOOGLE_CLIENT_ID is required.');
      throw new SessionError(503, 'Login is not set up on this server yet');
    }
    requireLoginSetup();
  } catch (err) {
    return res.status(err.status).json({ success: false, message: err.message });
  }

  // Create client inside the handler so it always reads the env var at runtime
  const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch (err) {
    console.error('Google login error:', err.message);
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }

  try {
    const user = await startSession({
      email: payload.email,
      firstName: payload.given_name,
      lastName: payload.family_name,
      picture: payload.picture,
    });
    return res.json({ success: true, user });
  } catch (err) {
    if (err instanceof SessionError) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    console.error('Google login error:', err.message);
    return res.status(500).json({ success: false, message: 'Sign-in failed' });
  }
});

// POST /auth/sso - signs in someone who already has a campus SSO session (the userToken cookie
// set by the shared auth server for every vjstartup.com app). 401 when there is no valid session,
// so the page simply stays signed out.
router.post('/sso', async (req, res) => {
  const campusToken = readCookie(req.headers.cookie);
  if (!campusToken) {
    return res.status(401).json({ success: false, message: 'No campus session' });
  }

  try {
    requireLoginSetup();
  } catch (err) {
    return res.status(err.status).json({ success: false, message: err.message });
  }

  let identity;
  try {
    identity = await verifyCampusToken(campusToken);
  } catch (err) {
    console.error('Campus SSO check failed:', err.message);
    return res.status(503).json({ success: false, message: 'Campus sign-in is unavailable' });
  }
  if (!identity) {
    return res.status(401).json({ success: false, message: 'Campus session is not valid for this site' });
  }

  try {
    const user = await startSession(identity);
    return res.json({ success: true, user });
  } catch (err) {
    if (err instanceof SessionError) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    console.error('Campus SSO sign-in error:', err.message);
    return res.status(500).json({ success: false, message: 'Sign-in failed' });
  }
});

module.exports = router;
