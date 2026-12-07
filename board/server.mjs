import {isPhotoUpload, photoFormLimit} from './build/photo.mjs';
import http from 'node:http';
import { isIP } from 'node:net';
import { openStore } from './store.mjs';
import { makeBoard, validOrigin } from './app.mjs';

process.umask(0o077);
const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
const origin = validOrigin(process.env.BOARD_ORIGIN || 'http://127.0.0.1:' + port);
const host = new URL(origin).host;
const secure = origin.startsWith('https:');
const db = openStore();
const serve = makeBoard(db, origin);

const server = http.createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (incoming, out) => {
  function fail(status, message) {
    out.writeHead(status, { 'content-type': 'text/plain', 'cache-control': 'no-store', connection: 'close' });
    out.end(message);
  }
  try {
    if (incoming.headers.host !== host) return fail(400, 'Unexpected Host. Open the configured board address.');
    if (!incoming.url.startsWith('/') || incoming.url.startsWith('//')) return fail(400, 'Invalid path.');
    if (secure && incoming.headers['x-forwarded-proto'] === 'http') {
      if (!['GET', 'HEAD'].includes(incoming.method)) return fail(403, 'Open the board using HTTPS.');
      out.writeHead(308, { location: origin + incoming.url, 'cache-control': 'no-store' });
      return out.end();
    }
    if (!['GET', 'HEAD', 'POST'].includes(incoming.method)) return fail(405, 'Unsupported method.');
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(name, value);
    }
    const limit = incoming.method === 'POST' && isPhotoUpload(incoming.url.split('?')[0]) ? photoFormLimit : 65536;
    const parts = [];
    let size = 0;
    for await (const part of incoming) {
      size += part.length;
      if (size > limit) return fail(413, 'Submission too large.');
      parts.push(part);
    }
    const request = new Request(origin + incoming.url, {
      method: incoming.method === 'HEAD' ? 'GET' : incoming.method,
      headers,
      body: incoming.method === 'POST' ? Buffer.concat(parts) : undefined,
    });
    const peer = headers.get('cf-connecting-ip');
    const address = secure && peer && isIP(peer) ? peer : incoming.socket.remoteAddress;
    const response = await serve(request, address);
    out.writeHead(response.status, Object.fromEntries(response.headers));
    out.end(incoming.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
  } catch {
    if (out.headersSent) out.end();
    else fail(400, 'Request could not be processed.');
  }
});
server.on('error', error => {
  console.error('Board listener:', error.code);
  process.exitCode = 1;
  db.close();
});
server.listen(port, '127.0.0.1', () => console.log('Black Sheep Zone listening on 127.0.0.1:' + port + ' for ' + origin));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
}
