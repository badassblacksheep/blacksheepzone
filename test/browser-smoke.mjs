// Exercises native HTML form navigation, including the browser-generated Origin header.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const temp = await mkdtemp(join(tmpdir(), 'bsz-browser-'));
const local = 'http://127.0.0.1:18788';
const driver = 'http://127.0.0.1:19515';
const env = { ...process.env, PORT: '18788', BOARD_ORIGIN: local, BOARD_DB: join(temp, 'test.sqlite') };
const children = [];
let session;

function start(program, args, options) {
  const child = spawn(program, args, options);
  const done = once(child, 'exit').catch(() => {});
  children.push({ child, done });
}
async function waitFor(url) {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await delay(125);
  }
  throw Error('Timed out waiting for ' + url);
}
async function call(path, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(driver + path, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const { value } = await response.json();
  if (!response.ok) throw Error('Browser command failed: ' + method + ' ' + path + ' (' + value.error + ')');
  return value;
}
async function element(selector) {
  const el = await call(session + '/element', { using: 'css selector', value: selector });
  return session + '/element/' + el['element-6066-11e4-a52e-4f735466cecf'];
}
async function fill(selector, text) {
  await call(await element(selector) + '/value', { text });
}
async function click(selector) {
  await call(await element(selector) + '/click', {});
}
try {
  const output = execFileSync(process.execPath, ['board/manage.mjs', 'owner'], { env, encoding: 'utf8' });
  const code = output.trim().split('\n').at(-1);
  assert.match(code, /^[\w-]{43}$/);
  start(process.execPath, ['board/server.mjs'], { env, stdio: 'ignore' });
  start('chromedriver', ['--port=19515'], { stdio: 'ignore' });
  await Promise.all([waitFor(local), waitFor(driver + '/status')]);
  const chromeOptions = { args: ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage'] };
  const result = await call('/session', { capabilities: { alwaysMatch: {
    browserName: 'chrome', 'goog:chromeOptions': chromeOptions,
  } } });
  session = '/session/' + result.sessionId;
  await call(session + '/timeouts', { implicit: 3500 });
  await call(session + '/url', { url: local + '/join' });
  await fill('[name=code]', code);
  await fill('[name=handle]', 'Fleece');
  await fill('[name=password]', 'camp board test passphrase');
  await click('form[action="/join"] button');
  assert.equal(await call(session + '/title'), 'Topic board · Black Sheep Zone');
  await click('a[href="/roster"]');
  assert.equal(await call(session + '/title'), 'Camp Roster · Black Sheep Zone');
  await click('a[href="/roster/me"]');
  await fill('[name=name]', 'Fleece');
  await fill('[name=playa_name]', 'Night Kite');
  await fill('[name=address]', '101 Test Lane');
  await fill('[name=notes]', 'Ride share');
  await click('form[action="/roster/me"] button');
  assert.equal(await call(await element('[role=status]') + '/text'), 'Your contact details were saved.');
  await click('a[href="/roster/me"]');
  assert.equal(await call(await element('[name=playa_name]') + '/property/value'), 'Night Kite');
  assert.equal(await call(await element('[name=address]') + '/property/value'), '101 Test Lane');
  assert.equal(await call(await element('[name=notes]') + '/property/value'), 'Ride share');
  await click('a[href="/invites"]');
  await fill('[name=label]', 'guest');
  await click('form[action="/invites"] button');
  assert.match(await call(await element('aside.notice code') + '/text'), /^[\w-]{43}$/);
  console.log('Chrome submitted the owner and invitation forms successfully.');
} catch (error) {
  if (session) {
    const view = await call(session + '/execute/sync', {
      script: "return {title: document.title, path: location.pathname, heading: document.querySelector('h1')?.textContent, notices: [...document.querySelectorAll('main .pad > p')].map(p => p.textContent).join(' ').slice(0,300)}",
      args: [],
    }).catch(() => ({}));
    console.error('Visible browser state:', JSON.stringify(view).replace(/[\w-]{40,}/g, '[redacted]'));
  }
  throw error;
} finally {
  if (session) await call(session, undefined, 'DELETE').catch(() => {});
  for (const { child } of children) child.kill('SIGTERM');
  await Promise.all(children.map(c => c.done));
  await rm(temp, { recursive: true, force: true });
}
