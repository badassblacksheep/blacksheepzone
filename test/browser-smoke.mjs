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
  const chromeOptions = { args: ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-webgl'] };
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
  await click('a[href="/build"]');
  await click('a[href="/build/new"]');
  const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  for (const [name, value] of Object.entries({
    title: 'Cut and deburr', description: 'Prep the skirt panels', location: 'SODO', name: 'Deburr',
    starts: date + ' 09:00', ends: date + ' 12:00', arrival: 'Test crew entrance',
  })) await fill('[name="' + name + '"]', value);
  const invalidFields = await call(session + '/execute/sync', {
    script: "return [...document.querySelector('form[action=\"/build/new\"]').elements].filter(el=>el.willValidate && !el.validity.valid).map(el=>[el.name, el.validationMessage]);",
    args: [],
  });
  assert.deepEqual(invalidFields, []);
  await click('form[action="/build/new"] button');
  await element('form[action$="/publish"]');
  const event = new URL(await call(session + '/url')).pathname;
  assert.match(event, /^\/build\/parties\/\d+$/);
  await call(session + '/execute/sync', {
    script: "const options = document.querySelector('select[name=panel]').options; Array.from(options).slice(0,6).forEach(o=>o.selected=true);", args: [],
  });
  await click('form[action$="/assign"] button');
  await element('.build-model[data-panels]');
  await click('form[action$="/publish"] button');
  await click('form[action$="/claim"] button');
  await element('form[action$="/release"]');
  assert.match(await call(await element('main') + '/text'), /Your signup[\s\S]*Test crew entrance/i);
  assert.equal(await call(await element('[data-count]') + '/text'), 'Full');
  // Rendering and pointer picking work on the lightweight model even with WebGL disabled.
  await element('canvas:not([hidden])');
  await click('button[data-turn="1"]');
  await call(session + '/execute/sync', {script:"document.querySelector('canvas').scrollIntoView({block:'center'})",args:[]});
  const hit = await call(session + '/execute/sync', {
    script: `const c=document.querySelector('canvas'), ctx=c.getContext('2d'), r=c.getBoundingClientRect();
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      const solid=(x,y)=>pixels[4*(y*c.width+x)+3]===255;
      for(let y=5;y<c.height-5;y+=3) for(let x=5;x<c.width-5;x+=3) {
        if(!solid(x,y)||!solid(x-4,y)||!solid(x+4,y)||!solid(x,y-4)||!solid(x,y+4)) continue;
        return {x:Math.round(r.width*(x+.5)/c.width-r.width/2),y:Math.round(r.height*(y+.5)/c.height-r.height/2)};
      } return null;`, args: [],
  });
  assert.ok(hit, 'The model painted panel geometry');
  const canvas = await call(session + '/element', {using:'css selector',value:'canvas'});
  await call(session + '/actions', {actions:[{type:'pointer',id:'mouse',parameters:{pointerType:'mouse'},actions:[
    {type:'pointerMove',duration:0,origin:canvas,x:hit.x,y:hit.y},{type:'pointerDown',button:0},{type:'pointerUp',button:0}]}]});
  await element('a[href^="https://baaabs.org/the_build.html#"]');
  assert.match(new URL(await call(session + '/url')).pathname, /^\/build\/panels\//);
  await call(session + '/url', {url: local + event});
  await click('form[action$="/release"] button');
  await element('form[action$="/claim"] button');
  assert.equal(await call(await element('[data-count]') + '/text'), '1 seat open');
  console.log('Chrome exercised invitations, roster, signup, release and panel selection.');
} catch (error) {
  if (session) {
    const view = await call(session + '/execute/sync', {
      script: "return {title: document.title, path: location.pathname, heading: document.querySelector('h1')?.textContent, invalid: [...document.querySelectorAll('main input:invalid, main textarea:invalid')].map(e=>[e.name,e.validationMessage]), notices: [...document.querySelectorAll('main .pad > p')].map(p => p.textContent).join(' ').slice(0,300)}",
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
