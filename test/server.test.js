'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { after, before, test } = require('node:test');

let directory;
let server;
let closed;
let baseUrl;

before(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'haven-test-'));
    server = spawn(process.execPath, [path.join(__dirname, '..', 'Server.js')], {
        env: {
            ...process.env,
            HOST: '127.0.0.1',
            PORT: '0',
            HAVEN_DB: path.join(directory, 'test.sqlite'),
            COOKIE_SECURE: '0',
            TWILIO_AUTH_TOKEN: '',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    closed = new Promise(resolve => server.once('close', resolve));
    let stderr = '';
    server.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    const lines = createInterface({ input: server.stdout });
    try {
        const line = await Promise.race([
            once(lines, 'line', { signal: AbortSignal.timeout(5000) }).then(([line]) => line),
            closed.then(code => { throw new Error(`Haven exited during startup (${code}): ${stderr}`); }),
        ]);
        assert.match(line, /^Haven listening at http:\/\/127\.0\.0\.1:\d+$/);
        baseUrl = line.slice('Haven listening at '.length);
    } finally {
        lines.close();
    }
});

after(async () => {
    if (server) {
        server.kill();
        await closed;
    }
    if (directory) await rm(directory, { recursive: true, force: true });
});

async function request(route, { data, cookie, status = 200, contentType = 'application/json', raw } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (data !== undefined || raw !== undefined) headers['Content-Type'] = contentType;
    const body = raw ?? JSON.stringify(data);
    const response = await fetch(baseUrl + route, { method: body === undefined ? 'GET' : 'POST', headers, body });
    const payload = await response.json();
    assert.equal(response.status, status, `${route}: ${JSON.stringify(payload)}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { payload, setCookie: response.headers.get('set-cookie') };
}

function signup(email) {
    return request('/api/signup', { data: { email, name: 'Demo Traveler', password: 'sample-passphrase' } });
}

function sessionCookie(setCookie) {
    assert.match(setCookie, /^haven=[a-f0-9]{64}; Max-Age=604800; Path=\/; HttpOnly; SameSite=Strict$/);
    return setCookie.split(';')[0];
}

test('serves the dashboard and reports health', async () => {
    const home = await fetch(baseUrl + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /^text\/html/);
    assert.match(await home.text(), /<title>Haven/);
    assert.deepEqual((await request('/health')).payload, { ok: true });
});

test('signup normalizes email, login authenticates, and logout revokes the session', async () => {
    assert.equal((await request('/api/session')).payload, null);
    const created = await signup('  Traveler@Example.com  ');
    assert.deepEqual(created.payload, {
        email: 'traveler@example.com',
        name: 'Demo Traveler',
        phone: '',
        locationEnabled: false,
        notificationsEnabled: false,
    });
    const cookie = sessionCookie(created.setCookie);
    assert.deepEqual((await request('/api/session', { cookie })).payload, created.payload);

    await request('/api/signup', {
        data: { email: 'TRAVELER@example.com', name: 'Another name', password: 'sample-passphrase' },
        status: 409,
    });
    await request('/api/login', {
        data: { email: 'traveler@example.com', password: 'wrong-password' },
        status: 401,
    });

    const loggedIn = await request('/api/login', {
        cookie, data: { email: 'traveler@example.com', password: 'sample-passphrase' },
    });
    const newCookie = sessionCookie(loggedIn.setCookie);
    assert.deepEqual(loggedIn.payload, created.payload);
    assert.notEqual(newCookie, cookie);
    assert.equal((await request('/api/session', { cookie })).payload, null);

    const loggedOut = await request('/api/logout', { cookie: newCookie, data: {} });
    assert.match(loggedOut.setCookie, /^haven=; Max-Age=0;/);
    assert.equal((await request('/api/session', { cookie: newCookie })).payload, null);
});

test('keeps saved contacts and preferences scoped to the signed-in account', async () => {
    const cookie = sessionCookie((await signup('owner@example.com')).setCookie);
    const other = sessionCookie((await signup('other@example.com')).setCookie);
    const contact = { name: '  Demo Contact  ', phone: '+1 202-555-0101' };

    await request('/api/contacts/add', { data: contact, status: 401 });
    await request('/api/preferences', { data: { locationEnabled: true }, status: 401 });
    await request('/api/contacts/add', { cookie, data: { ...contact, phone: 'abc' }, status: 400 });
    const { payload: [saved] } = await request('/api/contacts/add', { cookie, data: contact });
    assert.ok(saved.id);
    assert.deepEqual(saved, { id: saved.id, name: 'Demo Contact', phone: contact.phone, initial: 'D' });

    await request('/api/preferences', { cookie, data: { locationEnabled: true, notificationsEnabled: 'true' } });
    const { payload: profile } = await request('/api/session', { cookie });
    assert.equal(profile.locationEnabled, true);
    assert.equal(profile.notificationsEnabled, false);
    assert.deepEqual(profile.contacts, [saved]);

    await request('/api/contacts/remove', { cookie: other, data: { id: saved.id } });
    const { payload: otherProfile } = await request('/api/session', { cookie: other });
    assert.deepEqual(otherProfile.contacts, []);
    assert.equal(otherProfile.locationEnabled, false);
    assert.deepEqual((await request('/api/session', { cookie })).payload.contacts, [saved]);

    assert.deepEqual((await request('/api/contacts/remove', { cookie, data: { id: saved.id } })).payload, []);
    assert.deepEqual((await request('/api/session', { cookie })).payload.contacts, []);
});

test('rejects invalid bodies and unknown routes', async () => {
    await request('/missing', { status: 404 });
    await request('/api/signup', { raw: '{', status: 400 });
    await request('/api/signup', { data: [], status: 400 });
    await request('/api/signup', { data: {}, contentType: 'text/plain', status: 415 });
    await request('/api/signup', { data: { name: 'x'.repeat(8192) }, status: 413 });
    await request('/api/signup', {
        data: { email: 'example@example.com', name: 'Demo Traveler', password: 'short' },
        status: 400,
    });
});

test('server-assisted calls require authentication and configured credentials', async () => {
    const data = { to: '+12025550101' };
    await request('/call', { data, status: 401 });
    const cookie = sessionCookie((await signup('calls@example.com')).setCookie);
    const { payload } = await request('/call', { cookie, data, status: 503 });
    assert.deepEqual(payload, { error: 'Server calling is disabled.' });
});
