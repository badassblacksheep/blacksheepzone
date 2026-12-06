import {afterEach, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openStore, issueCode, now, digest} from '../board/store.mjs';
import {makeBoard} from '../board/app.mjs';

const home = 'https://board.example.org';
let db, app;
beforeEach(() => {
  db = openStore(':memory:');
  app = makeBoard(db, home)
});
afterEach(() => db.close());
function request(path, fields, cookie, origin = home) {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  if (fields) headers.set('origin', origin);
  return app(new Request(
      home + path,
      {method: fields ? 'POST' : 'GET', headers, body: fields ? new URLSearchParams(fields) : undefined}));
}
const cookieFrom = r => r.headers.get('set-cookie').split(';')[0];
const pass = 'the sheep know the way';
async function claim(code, handle) {
  return request('/join', {code, handle, password: pass});
}
async function member(handle, kind = 'member') {
  const r = await claim(issueCode(db, kind, handle), handle);
  assert.equal(r.status, 303);
  return cookieFrom(r);
}
test('private board, owner setup, owner-only invitations and one-use redemption', async () => {
  assert.match(await (await request('/')).text(), /Members’ entrance/);
  for (const path of ['/topic/1', '/mail', '/invites', '/new']) assert.equal((await request(path)).status, 303);
  assert.equal((await claim('invalid-code', 'visitor')).status, 403);
  const owner = await member('Skippo', 'owner');
  const issued = await request('/invites', {label: 'guest'}, owner);
  const code = (await issued.text()).match(/<code>([\w-]+)<\/code>/)[1];
  assert.equal(db.prepare('SELECT digest FROM invites').get().digest, digest(code));
  const results = await Promise.all([claim(code, 'Aster'), claim(code, 'Bramble')]);
  assert.deepEqual(results.map(r => r.status).sort(), [303, 403]);
  const guest = cookieFrom(results.find(r => r.status === 303));
  assert.equal((await request('/invites', undefined, guest)).status, 403);
  assert.equal((await request('/invites', {label: 'another'}, guest)).status, 403);
  const invite = issueCode(db, 'member', 'withdrawn');
  const id = db.prepare('SELECT id FROM invites WHERE digest=?').get(digest(invite)).id;
  assert.equal((await request('/invites/' + id + '/revoke', {}, guest)).status, 403);
  await request('/invites/' + id + '/revoke', {}, owner);
  assert.equal((await claim(invite, 'Nope')).status, 403);
});
test('login, logout, CSRF and password recovery invalidate old sessions', async () => {
  const c = await member('Fleece');
  assert.equal((await request('/logout', {}, c, 'https://elsewhere.example')).status, 403);
  const login = await request('/login', {handle: 'fleece', password: pass});
  assert.equal(login.status, 303);
  assert.match(login.headers.get('set-cookie'), /__Host-bsz=.*HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/);
  const other = cookieFrom(login);
  await request('/logout', {}, c);
  assert.equal((await request('/new', undefined, c)).status, 303);
  const id = db.prepare('SELECT id FROM members').get().id;
  const reset = issueCode(db, 'reset', 'Fleece', id);
  assert.equal((await claim(reset, 'WrongName')).status, 400);
  assert.equal(
      (await request('/join', {code: reset, handle: 'Fleece', password: 'an even better passphrase'})).status,
      303);
  assert.equal((await request('/mail', undefined, other)).status, 303);
  assert.equal((await request('/login', {handle: 'Fleece', password: pass})).status, 401);
});
test('topics, replies and private two-person mail through the normal forms', async () => {
  const a = await member('Alice', 'owner'), b = await member('Bob'), c = await member('Cedar');
  const result = await request('/new', {subject: 'Shade & camp', category: 'Build nights', body: 'First post'}, a);
  const path = result.headers.get('location');
  assert.equal(result.status, 303);
  await request(path, {body: 'Reply with <angles>'}, b);
  assert.match(await (await request(path, undefined, c)).text(), /Reply with &lt;angles&gt;/);
  assert.match(await (await request('/?category=Build%20nights', undefined, c)).text(), /Shade &amp; camp/);
  assert.doesNotMatch(await (await request('/?category=Snow%20days', undefined, c)).text(), /Shade &amp; camp/);
  const row = h => db.prepare('SELECT id FROM members WHERE handle=?').get(h).id;
  const alice = '/mail/' + row('Alice'), bob = '/mail/' + row('Bob');
  assert.equal((await request(bob, {body: 'Private carpool details'}, a)).status, 303);
  assert.match(await (await request(alice, undefined, b)).text(), /Private carpool details/);
  assert.match(await (await request(bob, undefined, a)).text(), /Private carpool details/);
  for (const peer of [alice, bob])
    assert.doesNotMatch(await (await request(peer, undefined, c)).text(), /Private carpool details/);
  assert.equal((await request('/mail/99999', undefined, c)).status, 404);
  assert.match((await request(bob, undefined, a)).headers.get('cache-control'), /no-store/);
});
test('expired codes and sessions are denied; account handle conflicts preserve the invite', async () => {
  const m = await member('Wool');
  const code = issueCode(db, 'member', 'later');
  assert.equal((await claim(code, 'wool')).status, 409);
  assert.equal((await claim(code, 'Yarn')).status, 303);
  const stale = issueCode(db, 'member', 'old');
  db.prepare('UPDATE invites SET expires=?').run(now() - 1);
  assert.equal((await claim(stale, 'Lamb')).status, 403);
  db.prepare('UPDATE sessions SET expires=?').run(now() - 1);
  assert.equal((await request('/mail', undefined, m)).status, 303);
});

test('roster is members-only, lists every other camper once, and lets members edit only their own contact', async () => {
  const contact = {name: 'Fleece & Wool', playa_name: 'Night Kite', phone: '+1 (206) 555-0100',
    address: '101 Test Lane\r\nApt 2', email: 'fleece+camp@example.test', notes: 'Ride share\r\nAsk <first>.'};
  for (const path of ['/', '/join']) assert.doesNotMatch(await (await request(path)).text(), /Camp Roster/);
  for (const path of ['/roster', '/roster/me']) {
    const response = await request(path);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), '/');
    assert.match(response.headers.get('cache-control'), /private, no-store/);
  }
  assert.equal((await request('/roster/me', contact)).status, 401);
  const owner = await member('Wool', 'owner');
  const empty = await (await request('/roster', undefined, owner)).text();
  assert.match(empty, /colspan="6">No other campers have joined/);
  assert.deepEqual([...empty.matchAll(/<th scope="col">([^<]+)<\/th>/g)].map(m => m[1]),
      ['Name', 'Playa Name', 'Phone Number', 'Address', 'Email', 'Notes']);
  const first = await member('Fleece'), second = await member('Aster');
  const ownerId = db.prepare('SELECT id FROM members WHERE owner=1').get().id;
  const write = await request('/roster/me', {...contact, member_id: ownerId}, first);
  assert.equal(write.status, 303);
  assert.equal((await request('/roster/me', contact, second, 'https://other.example')).status, 403);
  const getRoster = async cookie => {
    const res = await request('/roster', undefined, cookie);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /private, no-store/);
    const html = await res.text();
    assert.match(html, /href="\/roster" aria-current="page">Camp Roster/);
    return html.match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
  };
  const rows = await getRoster(owner);
  assert.equal((rows.match(/<tr>/g) || []).length, 2);
  assert.match(rows, /@Aster[\s\S]+@Fleece/);
  assert.match(rows, /Fleece &amp; Wool/);
  assert.match(rows, /Night Kite/);
  assert.match(rows, /101 Test Lane\nApt 2/);
  assert.match(rows, /Ride share\nAsk &lt;first&gt;\./);
  const edit = await (await request('/roster/me', undefined, first)).text();
  assert.match(edit, /name="playa_name"[^>]+value="Night Kite"/);
  assert.match(edit, /<textarea name="address"[^>]*>101 Test Lane\nApt 2<\/textarea>/);
  assert.match(edit, /<textarea name="notes"[^>]*>Ride share\nAsk &lt;first&gt;\.<\/textarea>/);
  assert.ok(rows.includes(contact.email) && rows.includes(contact.phone));
  assert.doesNotMatch(rows, /@Wool/);
  assert.doesNotMatch(await getRoster(first), /@Fleece|fleece\+camp|555-0100|Test Lane|Night Kite|Ride share/);
  assert.match(await getRoster(second), /@Wool/);
  assert.equal((await request('/roster/me', {...contact, email: 'invalid'}, first)).status, 400);
  assert.equal((await request('/roster/me', {...contact, name: 'x'.repeat(81)}, first)).status, 400);
  assert.equal((await request('/roster/me', {...contact, playa_name: 'Night\nKite'}, first)).status, 400);
  assert.equal((await request('/roster/me', {...contact, notes: 'x'.repeat(2001)}, first)).status, 400);
  assert.equal((await request('/roster/me', {name: 'Old form', phone: '', email: '', address: ''}, first)).status, 400);
  assert.equal((await request('/roster/me', {name: 'Old form', phone: '', email: contact.email}, first)).status, 303);
  const legacyEdit = await getRoster(owner);
  assert.ok([contact.email, 'Old form', 'Night Kite', 'Test Lane', 'Ride share'].every(value => legacyEdit.includes(value)));
  assert.equal((await request('/roster/me', {name: '', playa_name: '', phone: '', address: '', email: '', notes: ''}, first)).status, 303);
  assert.doesNotMatch(await getRoster(owner), /fleece\+camp|555-0100|Test Lane|Night Kite|Ride share/);
});

test('a previous roster keeps the saved name, phone and email through upgrade and restart', t => {
  const dir = mkdtempSync(join(tmpdir(), 'bsz-roster-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const file = join(dir, 'board.sqlite');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE members(id INTEGER PRIMARY KEY, handle TEXT UNIQUE COLLATE NOCASE NOT NULL,
      password TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0 CHECK(owner IN (0,1)));
    CREATE TABLE roster_contacts(member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
      name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL);
    INSERT INTO members VALUES(1,'Fleece','fixture',0);
    INSERT INTO roster_contacts VALUES(1,'Fleece','fleece@example.test','555-0100');`);
  old.close();
  for (let i = 0; i < 2; i++) {
    const upgraded = openStore(file);
    try {
      assert.deepEqual({...upgraded.prepare('SELECT * FROM roster_contacts WHERE member_id=1').get()},
          {member_id: 1, name: 'Fleece', email: 'fleece@example.test', phone: '555-0100',
            playa_name: '', address: '', notes: ''});
    } finally { upgraded.close(); }
  }
});
