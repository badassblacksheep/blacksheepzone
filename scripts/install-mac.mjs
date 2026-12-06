import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import http from 'node:http';
import { validOrigin } from '../board/app.mjs';
import { openStore } from '../board/store.mjs';

const local = 'http://127.0.0.1:8787';
const publicSite = 'https://badassblacksheep.org';
const label = 'org.badassblacksheep.board';
const support = join(homedir(), 'Library/Application Support/BlackSheepZone');
const app = join(support, 'app');
const database = join(support, 'board.sqlite');
const config = join(support, 'origin');
const plist = join(homedir(), 'Library/LaunchAgents', label + '.plist');
const log = join(support, 'server.log');
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const string = value => '<string>' + xml(value) + '</string>';

function responds(origin) {
  return new Promise(resolve => {
    const request = http.get(local, { headers: { host: new URL(origin).host }, timeout: 1000 }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve(response.statusCode === 200 && body.includes('Members’ entrance')));
      response.on('error', () => resolve(false));
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

async function install() {
  if (process.platform !== 'darwin') throw Error('This installer runs on macOS.');
  const arg = process.argv[2];
  if (process.argv.length > 3 || (arg && !['--local', '--public'].includes(arg))) throw Error('Options: --local or --public');
  const saved = existsSync(config) ? readFileSync(config, 'utf8').trim() : local;
  const origin = validOrigin(arg === '--public' ? publicSite : arg === '--local' ? local : saved);
  const domain = 'gui/' + process.getuid();
  const service = domain + '/' + label;
  process.umask(0o077);
  mkdirSync(support, { recursive: true, mode: 0o700 });
  mkdirSync(dirname(plist), { recursive: true });
  const node = ['/opt/homebrew/bin/node', '/usr/local/bin/node'].find(path =>
    existsSync(path) && realpathSync(path) === realpathSync(process.execPath)) || process.execPath;
  const args = ['/usr/bin/caffeinate', '-s', node, join(app, 'server.mjs')];
  const contents = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key>${string(label)}
<key>ProgramArguments</key><array>${args.map(string).join('')}</array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>10</integer><key>Umask</key><integer>63</integer>
<key>WorkingDirectory</key>${string(support)}
<key>EnvironmentVariables</key><dict><key>BOARD_DB</key>${string(database)}<key>BOARD_ORIGIN</key>${string(origin)}<key>PORT</key><string>8787</string></dict>
<key>StandardErrorPath</key>${string(log)}<key>StandardOutPath</key>${string(log)}
</dict></plist>\n`;
  const pending = plist + '.new';
  writeFileSync(pending, contents, { mode: 0o600 });
  execFileSync('/usr/bin/plutil', ['-lint', pending]);
  const ctl = (args, options = {}) => execFileSync('/bin/launchctl', args, options);
  if (spawnSync('/bin/launchctl', ['print', service], { stdio: 'ignore' }).status === 0) ctl(['bootout', service]);
  cpSync(new URL('../board/', import.meta.url), app, { recursive: true });
  renameSync(pending, plist);
  chmodSync(plist, 0o600);
  ctl(['bootstrap', domain, plist]);
  for (let attempt = 0; attempt < 30; attempt++) {
    if (await responds(origin) && ctl(['print', service], { encoding: 'utf8' }).includes('state = running')) {
      writeFileSync(config, origin + '\n', { mode: 0o600 });
      console.log('Board is running on this Mac. Configured address: ' + origin);
      const db = openStore(database);
      const exists = Boolean(db.prepare('SELECT 1 FROM members WHERE owner=1').get());
      db.close();
      if (!exists) {
        console.log('Open ' + origin + '/join to create the owner account.');
        execFileSync(node, [join(app, 'manage.mjs'), 'owner'], { env: { ...process.env, BOARD_DB: database }, stdio: 'inherit' });
      }
      return;
    }
    await delay(350);
  }
  throw Error('Could not verify the board on port 8787. Check ' + log);
}
install().catch(error => { console.error(error.message); process.exitCode = 1; });
