import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const dir = await mkdtemp(join(tmpdir(), 'bsz-http-'));
const port = 18787;
const host = 'badassblacksheep.org';
const child = spawn(process.execPath, ['board/server.mjs'], {
  env: { ...process.env, PORT: String(port), BOARD_ORIGIN: 'https://' + host, BOARD_DB: join(dir, 'smoke.sqlite') },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const exit = once(child, 'exit');
function request(path, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers: { host, ...headers } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}
try {
  await Promise.race([
    once(child.stdout, 'data'),
    exit.then(([code]) => { throw Error('Board exited at startup: ' + code); }),
    delay(8000, undefined, { ref: false }).then(() => { throw Error('Startup timed out'); }),
  ]);
  const home = await request('/');
  assert.equal(home.status, 200);
  assert.match(home.body, /Members’ entrance/);
  assert.equal((await request('/join', {}, 'HEAD')).body, '');
  assert.match((await request('/ram.webp')).headers['content-type'], /image\/webp/);
  assert.equal((await request('/mail')).status, 303);
  assert.equal((await request('/', { host: 'unexpected.invalid' })).status, 400);
  assert.equal((await request('/join', { 'x-forwarded-proto': 'http' })).headers.location, 'https://' + host + '/join');
  assert.equal((await request('/login', { 'x-forwarded-proto': 'http' }, 'POST')).status, 403);
  console.log('Real HTTP listener, asset, private route, host validation and HTTPS checks passed.');
} finally {
  child.kill('SIGTERM');
  await exit;
  await rm(dir, { recursive: true, force: true });
}
