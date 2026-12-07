'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const derive = promisify(crypto.scrypt);
const db = new DatabaseSync(process.env.HAVEN_DB || path.join(__dirname, 'haven.sqlite'));
db.exec(`CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, profile TEXT, salt TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, email TEXT, expires INTEGER);`);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const attempts = new Map();
const cooling = new Map();
function limit(map, key, max, duration) {
    const now = Date.now();
    for (const [id, item] of map) if (item.end <= now) map.delete(id);
    const item = map.get(key) || { count: 0, end: now + duration };
    if (++item.count > max) fail(429, 'Please wait before trying again.');
    map.set(key, item);
}
async function body(req) {
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, 'Send JSON.');
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
        if ((size += chunk.length) > 8192) fail(413, 'Request too large.');
        chunks.push(chunk);
    }
    try {
        const value = JSON.parse(Buffer.concat(chunks));
        if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {}
    fail(400, 'Invalid JSON object.');
}
const html = fs.readFileSync(path.join(__dirname, 'Haven.html'));
const server = http.createServer(async (req, res) => {
    const route = req.url.split('?')[0];
    const send = data => { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(data)); };
    res.setHeader('Cache-Control','no-store');
    try {
        if (req.method === 'GET' && ['/', '/Haven.html'].includes(route)) {
            res.setHeader('Content-Type','text/html; charset=utf-8'); return res.end(html);
        }
        if (req.method === 'GET' && route === '/health') return send({ok:true});
        const id = digest((req.headers.cookie || '').match(/(?:^|; *)haven=([a-f0-9]{64})(?:;|$)/)?.[1] || '');
        const user = db.prepare('SELECT users.* FROM users JOIN sessions USING(email) WHERE id=? AND expires>?').get(id, Date.now());
        if (req.method === 'GET' && route === '/api/session') return send(user ? JSON.parse(user.profile) : null);
        if (req.method !== 'POST') fail(404, 'Unknown endpoint.');
        const data = await body(req);
        const cookie = '; Path=/; HttpOnly; SameSite=Strict' + (process.env.COOKIE_SECURE === '1' ? '; Secure' : '');
        if (route === '/api/logout') {
            db.prepare('DELETE FROM sessions WHERE id=?').run(id);
            res.setHeader('Set-Cookie','haven=; Max-Age=0'+cookie); return send({ok:true});
        }
        if (route === '/api/signup' || route === '/api/login') {
            limit(attempts, req.socket.remoteAddress, 40, 600000);
            const email = String(data.email || '').trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
                typeof data.password !== 'string' || data.password.length > 256) fail(400,'Check email and password.');
            let record = db.prepare('SELECT * FROM users WHERE email=?').get(email);
            if (route === '/api/signup') {
                if (!String(data.name || '').trim() || data.password.length < 8) fail(400,'Enter a name and at least 8 password characters.');
                const salt = crypto.randomBytes(16).toString('hex');
                const hash = await derive(data.password,salt,64);
                const profile = JSON.stringify({email,name:String(data.name).trim().slice(0,120),phone:String(data.phone || '').slice(0,40),
                    locationEnabled:data.locationEnabled === true,notificationsEnabled:data.notificationsEnabled === true});
                if (!db.prepare('INSERT OR IGNORE INTO users VALUES(?,?,?,?)').run(email,profile,salt,hash.toString('hex')).changes) fail(409,'Email already registered.');
                record = {profile};
            } else {
                const hash = await derive(data.password,record?.salt || 'unknown-account',64);
                if (!record || !crypto.timingSafeEqual(hash,Buffer.from(record.hash,'hex'))) fail(401,'Incorrect email or password.');
            }
            const token = crypto.randomBytes(32).toString('hex');
            db.prepare('DELETE FROM sessions WHERE expires<=? OR id=?').run(Date.now(),id);
            db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),email,Date.now()+604800000);
            res.setHeader('Set-Cookie','haven='+token+'; Max-Age=604800'+cookie);
            return send(JSON.parse(record.profile));
        }
        if (!user) fail(401,'Sign in first.');
        if (['/api/contacts/add','/api/contacts/remove'].includes(route)) {
            const profile = JSON.parse(db.prepare('SELECT profile FROM users WHERE email=?').get(user.email).profile);
            const contacts = profile.contacts || [];
            if (route.endsWith('/add')) {
                const name = String(data.name || '').trim();
                const phone = String(data.phone || '').trim();
                if (!name || name.length > 100 || !/^\+?[0-9 ()-]{5,30}$/.test(phone)) fail(400,'Enter a name and phone number.');
                if (contacts.length >= 100) fail(400,'Contact limit reached.');
                contacts.push({id:crypto.randomUUID(),name,phone,initial:name[0].toUpperCase()});
                profile.contacts = contacts;
            } else {
                profile.contacts = contacts.filter(contact=>contact.id !== data.id);
            }
            db.prepare('UPDATE users SET profile=? WHERE email=?').run(JSON.stringify(profile),user.email);
            return send(profile.contacts);
        }
        if (route === '/api/preferences') {
            const profile = JSON.parse(db.prepare('SELECT profile FROM users WHERE email=?').get(user.email).profile);
            for (const field of ['locationEnabled','notificationsEnabled']) if (typeof data[field] === 'boolean') profile[field]=data[field];
            db.prepare('UPDATE users SET profile=? WHERE email=?').run(JSON.stringify(profile),user.email);
            return send(profile);
        }
        if (route === '/call') {
            const env = process.env;
            const to = String(data.to || '');
            if (!env.TWILIO_AUTH_TOKEN || !env.TWILIO_ACCOUNT_SID || !env.TWILIO_PHONE_NUMBER) fail(503,'Server calling is disabled.');
            if (!/^\+[1-9]\d{7,14}$/.test(to) || !(env.CALL_ALLOWED_NUMBERS || '').split(',').map(s=>s.trim()).includes(to) || user.email !== env.CALL_OWNER_EMAIL) fail(403,'Server calling is unavailable for this contact.');
            limit(cooling,to,1,60000);
            const reply = await fetch('https://api.twilio.com/2010-04-01/Accounts/'+encodeURIComponent(env.TWILIO_ACCOUNT_SID)+'/Calls.json',{
                method:'POST',headers:{Authorization:'Basic '+Buffer.from(env.TWILIO_ACCOUNT_SID+':'+env.TWILIO_AUTH_TOKEN).toString('base64')},
                body:new URLSearchParams({To:to,From:env.TWILIO_PHONE_NUMBER,Twiml:'<Response><Say>A Haven user has requested a check-in. Please contact them directly.</Say></Response>'}),signal:AbortSignal.timeout(12000)});
            if (!reply.ok) fail(502,'Call provider could not confirm the call.');
            return send({status:'queued'});
        }
        fail(404,'Unknown endpoint.');
    } catch (err) { res.statusCode=err.status || 500; send({error:err.status ? err.message : 'Service unavailable.'}); }
});
server.listen(Number(process.env.PORT || 3001), process.env.HOST || '127.0.0.1', () => {
    const { address, port, family } = server.address();
    const host = family === 'IPv6' ? `[${address}]` : address;
    console.log(`Haven listening at http://${host}:${port}`);
});
