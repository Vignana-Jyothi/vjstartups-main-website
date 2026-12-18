'use strict';

// Run with: npm test   (uses Node's built-in test runner, no extra packages)
const test = require('node:test');
const assert = require('node:assert/strict');
const { readCookie, verifyCampusToken, campusAuthUrl, campusAppName } = require('../lib/campusSso');

function fakeFetch(status, body, calls = []) {
  return async (url, options) => {
    calls.push({ url, options });
    return { status, ok: status >= 200 && status < 300, json: async () => body };
  };
}

test('readCookie finds the campus token among other cookies', () => {
  assert.equal(readCookie('g_state={"i_l":0}; userToken=abc.def.ghi; user=%7B%7D'), 'abc.def.ghi');
  assert.equal(readCookie('userToken=a%2Bb'), 'a+b');
});

test('readCookie returns null when the cookie is missing or empty', () => {
  assert.equal(readCookie(undefined), null);
  assert.equal(readCookie(''), null);
  assert.equal(readCookie('user=x; otheruserToken=y'), null);
  assert.equal(readCookie('userToken='), null);
});

test('the auth server and app name default to authv2 and www, and follow the environment', () => {
  assert.equal(campusAuthUrl({}), 'https://authv2.vjstartup.com');
  assert.equal(campusAuthUrl({ CAMPUS_AUTH_URL: 'https://auth.example.test/' }), 'https://auth.example.test');
  assert.equal(campusAppName({}), 'www');
  assert.equal(campusAppName({ CAMPUS_SSO_APP: 'vjstartups' }), 'vjstartups');
});

test('a valid campus token gives the email, given name, family name and picture', async () => {
  const calls = [];
  const fetchImpl = fakeFetch(200, {
    valid: true,
    user: { email: 'Someone@VNRVJIET.in', name: 'Asha Rani Kumar', family_name: 'Kumar', picture: 'p.png' },
  }, calls);
  const identity = await verifyCampusToken('tok', { env: {}, fetchImpl });
  assert.deepEqual(identity, { email: 'someone@vnrvjiet.in', firstName: 'Asha Rani', lastName: 'Kumar', picture: 'p.png' });
  assert.equal(calls[0].url, 'https://authv2.vjstartup.com/verify-token');
  assert.deepEqual(JSON.parse(calls[0].options.body), { token: 'tok', app: 'www' });
});

test('a rejected or empty token gives null without asking twice', async () => {
  assert.equal(await verifyCampusToken('tok', { env: {}, fetchImpl: fakeFetch(403, { valid: false }) }), null);
  assert.equal(await verifyCampusToken('tok', { env: {}, fetchImpl: fakeFetch(401, {}) }), null);
  assert.equal(await verifyCampusToken('tok', { env: {}, fetchImpl: fakeFetch(200, { valid: false }) }), null);
  const calls = [];
  assert.equal(await verifyCampusToken('', { env: {}, fetchImpl: fakeFetch(200, {}, calls) }), null);
  assert.equal(calls.length, 0);
});

test('an auth server error is reported, not treated as signed out', async () => {
  await assert.rejects(verifyCampusToken('tok', { env: {}, fetchImpl: fakeFetch(502, {}) }), /502/);
});
