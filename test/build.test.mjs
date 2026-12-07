import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore, now, token, digest} from '../board/store.mjs';
import {makeBoard} from '../board/app.mjs';
import {installCatalog} from '../board/build/catalog.mjs';
import {transaction} from '../board/store.mjs';
import {eventFields} from '../board/build/parties.mjs';

const origin = 'https://board.example.test';
const tomorrow = new Date((now() + 86400) * 1000).toISOString().slice(0, 10);
const fields = {
  title: 'Shade practice',
  description: 'Pitch the shade together',
  location: 'SODO, Seattle',
  arrival: 'Private blue gate',
  zone: 'America/Los_Angeles',
  starts: tomorrow + ' 09:00',
  ends: tomorrow + ' 13:00',
  name: 'Shade crew',
  capacity: '2'
};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'build-test-')), file = join(dir, 'db.sqlite');
  let db = openStore(file), app = makeBoard(db, origin);
  t.after(() => {
    db.close();
    rmSync(dir, {recursive: true, force: true});
  });
  const cookies = ['Skippo', 'Wool', 'Aster', 'Fleece'].map((handle, i) => {
    db.prepare('INSERT INTO members(id,handle,password,owner) VALUES(?,?,?,?)')
        .run(i + 1, handle, 'fixture', Number(!i));
    const key = token();
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(key), i + 1, now() + 86400);
    return '__Host-bsz=' + key;
  });
  function request(path, user, data) {
    const headers = new Headers();
    if (user !== undefined) headers.set('cookie', cookies[user]);
    if (data) headers.set('origin', origin);
    return app(new Request(origin + path, {
      headers,
      method: data ? 'POST' : 'GET',
      body: data instanceof FormData ? data : data && new URLSearchParams(data)
    }));
  }
  const html = async (path, user) => (await request(path, user)).text();
  const post = async (path, user, data = {}) => {
    const r = await request(path, user, data);
    assert.equal(r.status, 303, await r.text());
    return r.headers.get('location');
  };
  return {
    get db() {
      return db;
    },
    request,
    html,
    post,
    restart() {
      db.close();
      db = openStore(file);
      app = makeBoard(db, origin);
    }
  };
}

test('zero-panel flow, last seat, switches, roster privacy, restart and cancellation', async t => {
  const f = fixture(t), event = await f.post('/build/new', 0, fields);
  assert.equal((await f.request(event)).status, 404);
  assert.equal((await f.request(event + '/publish', 1, {})).status, 403);
  await f.post(event + '/role', 0, {name: 'Lead', capacity: '1'});
  await f.post(event + '/publish', 0);
  assert.match(await f.html('/build'), /Shade practice/);
  await f.post(event + '/claim', 1, {role: '1'});
  await f.post(event + '/claim', 1, {role: '1'});
  const race = await Promise.all([2, 3].map(u => f.request(event + '/claim', u, {role: '1'})));
  assert.deepEqual(race.map(r => r.status).sort(), [303, 409]);
  const winner = race[0].status === 303 ? 2 : 3, other = 5 - winner;
  assert.match(await race.find(r => r.status === 409).text(), /is full/);
  await f.post(event + '/claim', other, {role: '2'});
  assert.equal((await f.request(event + '/claim', 1, {role: '2'})).status, 409);
  assert.equal((await f.request(event + '/role', 0, {role: '1', name: 'Shade crew', capacity: '1'})).status, 409);
  assert.equal((await f.request(event + '/edit', 1)).status, 403);
  f.restart();
  assert.match(await f.html(event, 1), /Your signup[\s\S]*Shade crew[\s\S]*Private blue gate/);
  for (const suffix of ['', '/counts'])
    assert.doesNotMatch(await f.html(event + suffix), /Private blue gate|@Wool|@Aster|@Fleece/);
  assert.match(await f.html(event, 0), /Crew roster[\s\S]+@Wool/);
  await f.post(event + '/release', 1);
  await f.post(event + '/release', 1);
  assert.match(await f.html(event, 1), /1 seat open/);
  assert.doesNotMatch(await f.html(event, 1), /Private blue gate/);
  await f.post(event + '/cancel', 0);
  assert.match(await f.html(event), /Cancelled/);
  assert.doesNotMatch(await f.html(event, winner), /Private blue gate/);
  assert.equal(f.db.prepare('SELECT sum(active) n FROM build_signups').get().n, 0);
  assert.match(await f.html('/build'), /No upcoming work parties/);
});

test('party schedule rejects DST gaps and resolves an explicitly chosen repeated local hour', () => {
  const times = (starts, ends) => eventFields(new URLSearchParams({...fields, starts, ends}));
  assert.throws(() => times('2027-03-14 02:30', '2027-03-14 04:00'));
  assert.throws(() => times('2027-11-07 01:30', '2027-11-07 02:30'));
  const v = times('2027-11-07 01:30-07:00', '2027-11-07 01:30-08:00');
  assert.equal(v[5] - v[4], 3600);
});

test('six-panel reference session, closeout, retryable photo, carry-forward and revised geometry', async t => {
  const f = fixture(t);
  const catalog = JSON.parse(readFileSync(new URL('../board/build/catalog.json', import.meta.url)));
  const ids = catalog.panels.slice(0, 6).map(p => p.id);
  const chosen = ids.map(id => ['panel', id]);
  const event = await f.post('/build/new', 0, {...fields, title: 'Cut and deburr', name: 'Deburr'});
  const next = await f.post('/build/new', 0, {...fields, title: 'Next shop session'});
  await f.post(event + '/assign', 0, chosen);
  await f.post(next + '/assign', 0, chosen);
  await f.post(event + '/publish', 0);
  assert.equal((await f.request(next + '/publish', 0, {})).status, 409);
  const progress = async () => (await f.request('/build/progress')).json();
  assert.equal((await progress()).panels.length, catalog.panels.length);
  assert.equal((await progress()).panels.filter(p => p.finished).length, 0);
  assert.match(await f.html('/build/panels/' + ids[0]), new RegExp('href="' + event + '"'));
  assert.match(await f.html(event), new RegExp('data-panels="' + ids.join(' ') + '"'));
  assert.match(await f.html(event), /2 seats open/);
  assert.match(await f.html('/build/panels/' + ids[0]), new RegExp('the_build.html#' + ids[0]));
  await f.post(event + '/claim', 1, {role: '1'});
  for (const path
           of [event, event + '/counts', '/build', '/build/progress', '/build/geometry',
               '/build/panels/' + ids[0]]) {
    assert.doesNotMatch(await f.html(path), /Private blue gate|@Wool|@Skippo/);
  }
  assert.match(await f.html(event + '/signup/2', 1), /Private blue gate/);
  assert.equal((await f.request(event + '/signup/2', 2)).status, 403);
  assert.equal((await f.request(event + '/signup/2')).status, 401);
  assert.equal((await f.request(event + '/close', 0, {})).status, 409);
  f.db.prepare('UPDATE build_parties SET starts=? WHERE id=1').run(now() - 60);
  assert.equal((await f.request(event + '/claim', 2, {role: '1'})).status, 409);
  const outcomes = Object.fromEntries(ids.map((id, i) => ['outcome-' + id, i < 4 ? 'finished' : 'unfinished']));
  const incomplete = {...outcomes};
  delete incomplete['outcome-' + ids[5]];
  assert.equal((await f.request(event + '/close', 0, incomplete)).status, 400);
  assert.equal(f.db.prepare('SELECT count(*) n FROM build_assignments WHERE outcome IS NOT NULL').get().n, 0);
  await f.post(event + '/close', 0, outcomes);
  await f.post(event + '/close', 0, {});
  assert.equal((await progress()).panels.filter(p => p.finished).length, 4);
  assert.equal((await f.request(next + '/publish', 0, {})).status, 409);
  await f.post(next + '/unassign', 0, chosen);
  await f.post('/build/carry', 0, [['draft', '2'], ...chosen.slice(4)]);
  assert.deepEqual(
      f.db.prepare('SELECT panel FROM build_assignments WHERE party_id=2 ORDER BY panel').all().map(p => p.panel),
      ids.slice(4));
  assert.equal((await f.request(event + '/photo')).status, 404);
  const photoForm = bytes => {
    const data = new FormData();
    data.set('caption', 'Crew at the deburring table');
    data.set('photo', new Blob([bytes], {type: 'image/jpeg'}), 'private-shop-address.jpg');
    return data;
  };
  assert.equal((await f.request(event + '/photo', 0, photoForm([0]))).status, 400);
  assert.equal((await progress()).panels.filter(p => p.finished).length, 4);
  const original = readFileSync(new URL('../board/public/earl.jpg', import.meta.url));
  const tag = Buffer.from('Private GPS location');
  const marked = Buffer.concat(
      [original.subarray(0, 2), Buffer.from([255, 254, 0, tag.length + 2]), tag, original.subarray(2)]);
  assert.equal((await f.request(event + '/photo', 1, photoForm(marked))).status, 403);
  await f.post(event + '/photo', 0, photoForm(marked));
  assert.equal((await f.request(event + '/photo')).status, 404);
  assert.doesNotMatch(await f.html(event), /Crew at the deburring table/);
  assert.equal((await f.request(event + '/publish-photo', 0, {version: 'stale-preview'})).status, 409);
  const preview = await f.html(event, 0);
  const version = preview.match(/name="version" value="([\w-]+)"/)[1];
  await f.post(event + '/publish-photo', 0, {version});
  f.restart();
  const image = await f.request(event + '/photo');
  assert.equal(image.headers.get('content-type'), 'image/png');
  const bytes = Buffer.from(await image.arrayBuffer());
  assert.ok(!bytes.includes(tag));
  const chunks = [];
  for (let i = 8; i < bytes.length; i += bytes.readUInt32BE(i) + 12)
    chunks.push(bytes.toString('ascii', i + 4, i + 8));
  assert.ok(chunks.includes('IDAT') && chunks.every(c => ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(c)));
  const recap = await f.html(event);
  assert.match(recap, /alt="Crew at the deburring table"/);
  assert.doesNotMatch(recap, /private-shop-address|Private blue gate|@Wool/);
  assert.equal(
      f.db.prepare('SELECT count(*) n FROM build_assignments WHERE party_id=1 AND outcome IS NOT NULL').get().n, 6);
  const changed = structuredClone(catalog);
  changed.revision = 'd'.repeat(40);
  const [split] = changed.panels.splice(0, 1);
  changed.panels[0].hash = 'different geometry';
  changed.panels.push(...['a', 'b'].map(s => ({...split, id: split.id + '-' + s})));
  transaction(f.db, () => installCatalog(f.db, changed));
  const after = await progress();
  assert.equal(after.panels.filter(p => p.finished).length, 2);
  assert.ok(after.panels.filter(p => p.id.startsWith(split.id + '-')).every(p => !p.finished));
  assert.match(await f.html('/build', 0), /Retired or replaced/);
  assert.match(await f.html(event), new RegExp('data-revision="' + catalog.revision + '"'));
  assert.match(await f.html('/build/panels/' + split.id + '?rev=' + catalog.revision), /Finished/);
  assert.equal((await f.request(next + '/publish', 0, {})).status, 409);
  f.restart();
  assert.equal((await progress()).revision, changed.revision);
});
