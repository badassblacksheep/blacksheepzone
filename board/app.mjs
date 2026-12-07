import {isPhotoUpload, photoFormLimit} from './build/photo.mjs';
import {Buffer} from 'node:buffer';
import {readFileSync} from 'node:fs';
import {DAY, now, token, digest, transaction, issueCode, passwordHash, matchesPassword, BoardError} from './store.mjs';
import {buildRoute} from './build/routes.mjs';
import * as view from './views.mjs';

const pageSize = 30;
const bad = (status, message) => {
  throw new BoardError(status, message);
};
const publicFiles = new Map([
  ['/board.css', ['board.css', 'text/css; charset=utf-8']], ['/ram.webp', ['ram.webp', 'image/webp']],
  ['/build-model.js', ['build-model.js', 'text/javascript']],
  ['/build-counts.js', ['build-counts.js', 'text/javascript']],
  ['/earl.jpg', ['earl.jpg', 'image/jpeg']]
].map(([path, [file, type]]) => [path, {body: readFileSync(new URL('./public/' + file, import.meta.url)), type}]));

function field(data, name, max) {
  const value = (data.get(name) ?? '').trim();
  if (!value || value.length > max) bad(400, 'Please fill in ' + name + ' (up to ' + max + ' characters).');
  return value;
}
function cookieValue(headers, name) {
  const pair = (headers.get('cookie') || '').split(';').map(v => v.trim()).find(v => v.startsWith(name + '='));
  return pair?.slice(name.length + 1) || '';
}
function text(body, status = 200) {
  return new Response(body, {status, headers: {'content-type': 'text/html; charset=utf-8'}});
}
function redirect(path) {
  return new Response(null, {status: 303, headers: {location: path}});
}
export function validOrigin(value) {
  const url = new URL(value);
  if (url.origin !== value ||
      (url.protocol !== 'https:' &&
       !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))))
    throw Error(
        'BOARD_ORIGIN must be an exact HTTPS origin or an HTTP loopback origin, without a trailing slash.');
  return url.origin;
}
export function makeBoard(db, origin) {
  validOrigin(origin);
  const https = origin.startsWith('https:');
  const cookieName = https ? '__Host-bsz' : 'bsz';
  const ticket = (value, age) =>
      cookieName + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + (https ? '; Secure' : '');
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const many = (sql, ...p) => db.prepare(sql).all(...p);
  const run = (sql, ...p) => db.prepare(sql).run(...p);
  function newSession(memberId, oldKey) {
    if (oldKey) run('DELETE FROM sessions WHERE digest=?', oldKey);
    const value = token();
    run('INSERT INTO sessions VALUES(?,?,?)', digest(value), memberId, now() + 30 * DAY);
    const response = redirect('/');
    response.headers.set('set-cookie', ticket(value, 30 * DAY));
    return response;
  }
  function throttle(key, limit) {
    const n = now();
    const result =
        one(`INSERT INTO attempts(key,count,expires) VALUES(?,1,?)
      ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,
      expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count`,
            digest(key), n + 600, n, n);
    if (result.count > limit) bad(429, 'Too many attempts. Try again in ten minutes.');
  }
  let nextCleanup = 0;
  async function route(req, address) {
    const url = new URL(req.url), path = url.pathname, post = req.method === 'POST';
    if (url.origin !== origin) bad(400, 'Unexpected board address.');
    if (!post && req.method !== 'GET') bad(405, 'Use a board link or form.');
    if (now() >= nextCleanup) {
      const n = now();
      run('DELETE FROM sessions WHERE expires<=?', n);
      run('DELETE FROM invites WHERE expires<=?', n);
      run('DELETE FROM attempts WHERE expires<=?', n);
      nextCleanup = n + 600;
    }
    if (!post && publicFiles.has(path)) {
      const asset = publicFiles.get(path);
      return new Response(
          asset.body, {headers: {'content-type': asset.type, 'cache-control': 'public, max-age=3600'}});
    }
    let data;
    if (post) {
      if (req.headers.get('origin') !== origin)
        bad(403, 'Reopen the board at its configured address and submit again.');
      if (isPhotoUpload(path)) {
        if (req.headers.get('content-type')?.split(';')[0] !== 'multipart/form-data') bad(415, 'Use the photo form.');
        if (Number(req.headers.get('content-length')) > photoFormLimit) bad(413, 'Photo too large.');
      } else {
        if (req.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
          bad(415, 'Use the board form.');
        const body = await req.text();
        if (Buffer.byteLength(body) > 65536) bad(413, 'This submission is too large.');
        data = new URLSearchParams(body);
      }
    }
    const supplied = cookieValue(req.headers, cookieName);
    const sessionKey = /^[\w-]{43}$/.test(supplied) ? digest(supplied) : null;
    const member = sessionKey ?
        one('SELECT m.id,m.handle,m.owner FROM sessions s JOIN members m ON m.id=s.member_id WHERE s.digest=? AND s.expires>?',
            sessionKey, now()) :
        null;
    if (path === '/build' || path.startsWith('/build/'))
      return buildRoute({db, member, path, post, data, text, redirect, req, url});
    const page = Number(url.searchParams.get('page') || 0);
    if (!Number.isSafeInteger(page) || page < 0 || page > 1_000_000) bad(400, 'Invalid page.');
    if (path === '/login' && post) {
      const handle = field(data, 'handle', 24), password = data.get('password') || '';
      if (password.length > 128) bad(400, 'Passphrase is too long.');
      throttle('login-ip:' + address, 36);
      throttle('login-handle:' + handle.toLowerCase(), 12);
      const record = one('SELECT id,password FROM members WHERE handle=?', handle);
      if (!(await matchesPassword(password, record?.password)))
        bad(401, 'Handle or passphrase was not recognized.');
      return transaction(db, () => {
        if (!one('SELECT 1 FROM members WHERE id=? AND password=?', record.id, record.password))
          bad(401, 'Please sign in again.');
        run('DELETE FROM attempts WHERE key=?', digest('login-handle:' + handle.toLowerCase()));
        return newSession(record.id, sessionKey);
      });
    }
    if (path === '/join') {
      if (!post) return text(view.entrance(true));
      throttle('join:' + address, 30);
      const code = field(data, 'code', 80), handle = field(data, 'handle', 24),
            password = data.get('password') ?? '';
      if (!/^[A-Za-z0-9_]{2,24}$/.test(handle))
        bad(400, 'Use 2–24 letters, numbers or underscores for your handle.');
      if (password.length < 12 || password.length > 128) bad(400, 'Choose a passphrase of 12–128 characters.');
      const key = digest(code);
      const failure = 'That code is invalid, expired, or already used.';
      if (!one('SELECT id FROM invites WHERE digest=? AND expires>?', key, now())) bad(403, failure);
      const hash = await passwordHash(password);
      return transaction(db, () => {
        const invite = one('DELETE FROM invites WHERE digest=? AND expires>? RETURNING *', key, now());
        if (!invite) bad(403, failure);
        const existing = one('SELECT id FROM members WHERE handle=?', handle);
        if (invite.kind === 'reset') {
          if (!existing || existing.id !== invite.member_id)
            bad(400, 'Use the original handle for this recovery code.');
          run('UPDATE members SET password=? WHERE id=?', hash, existing.id);
          run('DELETE FROM sessions WHERE member_id=?', existing.id);
          return newSession(existing.id, sessionKey);
        }
        if (existing) bad(409, 'That handle is already in use. Choose another.');
        if (invite.kind === 'owner' && one('SELECT 1 FROM members WHERE owner=1')) bad(403, failure);
        const {lastInsertRowid} =
            run('INSERT INTO members(handle,password,owner) VALUES(?,?,?)', handle, hash,
                Number(invite.kind === 'owner'));
        return newSession(lastInsertRowid, sessionKey);
      });
    }
    if (!member) {
      if (!post && path === '/') return text(view.entrance());
      return post ? text(view.problem(401, 'Please sign in first.'), 401) : redirect('/');
    }
    if (post && path === '/logout') {
      run('DELETE FROM sessions WHERE digest=?', sessionKey);
      const response = redirect('/');
      response.headers.set('set-cookie', ticket('', 0));
      return response;
    }
    if (path === '/' && !post) {
      const c = url.searchParams.get('category') || '';
      if (c && !view.categories.includes(c)) bad(404, 'Unknown category.');
      const filter = c ? 'WHERE t.category=?' : '';
      const rows = many(
          `SELECT t.*,m.handle,(SELECT count(*) FROM replies r WHERE r.topic_id=t.id) AS replies
        FROM topics t JOIN members m ON m.id=t.member_id ${
              filter} ORDER BY updated DESC,t.id DESC LIMIT ? OFFSET ?`,
          ...(c ? [c] : []), pageSize + 1, page * pageSize);
      return text(view.board(member, rows.slice(0, pageSize), c, page, rows.length > pageSize));
    }
    if (path === '/roster' && !post) {
      const campers = many(
          `SELECT m.id, m.handle, c.name, c.playa_name, c.phone, c.address, c.email, c.notes FROM members m
           LEFT JOIN roster_contacts c ON c.member_id = m.id
           WHERE m.id <> ? ORDER BY m.handle COLLATE NOCASE`, member.id);
      return text(view.roster(member, campers, url.searchParams.get('saved') === '1'));
    }
    if (path === '/roster/me') {
      if (!post) {
        const contact = one('SELECT * FROM roster_contacts WHERE member_id = ?', member.id);
        return text(view.editContact(member, contact ?? {}));
      }
      const contact = {};
      // A camper may still have the three-field form open from before the upgrade.
      const newFields = ['playa_name', 'address', 'notes'];
      const oldForm = newFields.every(key => !data.has(key));
      for (const {key} of view.contactFields) {
        if (oldForm && newFields.includes(key)) continue;
        if (!data.has(key)) bad(400, 'Incomplete contact form. Reopen your contact details and try again.');
        contact[key] = data.get(key).replace(/\r\n?/g, '\n').trim();
      }
      for (const {key, label, max, type} of view.contactFields) {
        if (!(key in contact)) continue;
        const multiline = type === 'textarea';
        const invalidChars = multiline ? /[\x00-\x09\x0b-\x1f\x7f]/ : /[\x00-\x1f\x7f]/;
        if (contact[key].length > max || invalidChars.test(contact[key])) {
          return text(view.editContact(member, contact,
              `Enter ${label.toLowerCase()} as plain text${multiline ? '' : ' on one line'}, up to ${max} characters.`), 400);
        }
      }
      if (contact.email && !/^[^\s@]+@[^\s@]+$/.test(contact.email)) {
        return text(view.editContact(member, contact, 'Enter a valid email address or leave it blank.'), 400);
      }
      run(`INSERT INTO roster_contacts(member_id, name, playa_name, phone, address, email, notes)
           VALUES($id, $name, COALESCE($playa_name,''), $phone, COALESCE($address,''), $email, COALESCE($notes,''))
           ON CONFLICT(member_id) DO UPDATE SET name=excluded.name, phone=excluded.phone, email=excluded.email,
           playa_name=COALESCE($playa_name,roster_contacts.playa_name), address=COALESCE($address,roster_contacts.address),
           notes=COALESCE($notes,roster_contacts.notes)`,
          {id: member.id, playa_name: null, address: null, notes: null, ...contact});
      return redirect('/roster?saved=1');
    }
    if (path === '/new') {
      if (!post) return text(view.newTopic(member));
      const category = field(data, 'category', 30);
      if (!view.categories.includes(category)) bad(400, 'Select a board category.');
      const {lastInsertRowid} =
          run('INSERT INTO topics(member_id,subject,category,body,created,updated) VALUES(?,?,?,?,?,?)', member.id,
              field(data, 'subject', 100), category, field(data, 'body', 6000), now(), now());
      return redirect('/topic/' + lastInsertRowid);
    }
    const item = path.match(/^\/(topic|mail)\/([1-9]\d{0,14})$/);
    if (item?.[1] === 'topic') {
      const t = one(
          'SELECT t.*,m.handle FROM topics t JOIN members m ON m.id=t.member_id WHERE t.id=?', Number(item[2]));
      if (!t) bad(404, 'Topic not found.');
      if (post)
        return transaction(db, () => {
          run('INSERT INTO replies(topic_id,member_id,body,created) VALUES(?,?,?,?)', t.id, member.id,
              field(data, 'body', 6000), now());
          run('UPDATE topics SET updated=? WHERE id=?', now(), t.id);
          const last =
              Math.floor((one('SELECT count(*) AS n FROM replies WHERE topic_id=?', t.id).n - 1) / pageSize);
          return redirect(path + (last ? '?page=' + last : ''));
        });
      const rows = many(
          'SELECT r.*,m.handle FROM replies r JOIN members m ON m.id=r.member_id WHERE topic_id=? ORDER BY r.id LIMIT ? OFFSET ?',
          t.id, pageSize + 1, page * pageSize);
      return text(view.thread(member, t, rows.slice(0, pageSize), page, rows.length > pageSize));
    }
    if (path === '/mail' && !post) {
      const peers = many(
          `WITH contacts AS (SELECT recipient AS peer,created FROM messages WHERE sender=?
        UNION ALL SELECT sender AS peer,created FROM messages WHERE recipient=?)
        SELECT m.id,m.handle,max(c.created) AS last FROM members m LEFT JOIN contacts c ON m.id=c.peer
        WHERE m.id<>? GROUP BY m.id ORDER BY last DESC,m.handle COLLATE NOCASE`,
          member.id, member.id, member.id);
      return text(view.mailbox(member, peers));
    }
    if (item?.[1] === 'mail') {
      const other = one('SELECT id,handle FROM members WHERE id=? AND id<>?', Number(item[2]), member.id);
      if (!other) bad(404, 'Member not found.');
      if (post) {
        run('INSERT INTO messages(sender,recipient,body,created) VALUES(?,?,?,?)', member.id, other.id,
            field(data, 'body', 6000), now());
        return redirect(path);
      }
      const rows = many(
          `SELECT x.*,m.handle FROM messages x JOIN members m ON x.sender=m.id
        WHERE (sender=? AND recipient=?) OR (sender=? AND recipient=?) ORDER BY x.id DESC LIMIT ? OFFSET ?`,
          member.id, other.id, other.id, member.id, pageSize + 1, page * pageSize);
      return text(
          view.conversation(member, other, rows.slice(0, pageSize).reverse(), page, rows.length > pageSize));
    }
    if (path === '/invites' || /^\/invites\/[1-9]\d{0,14}\/revoke$/.test(path)) {
      if (!member.owner) bad(403, 'Invitations are managed by the board owner.');
      if (path !== '/invites') {
        if (!post) bad(405, 'Use the invitation form.');
        run('DELETE FROM invites WHERE id=? AND kind=\'member\'', Number(path.split('/')[2]));
        return redirect('/invites');
      }
      const code = post ? issueCode(db, 'member', field(data, 'label', 60)) : '';
      const open =
          many('SELECT id,label,expires FROM invites WHERE kind=\'member\' AND expires>? ORDER BY id DESC', now());
      return text(view.invitations(member, open, code));
    }
    bad(404, 'Page not found.');
  }
  return async (req, address = 'local') => {
    let response;
    try {
      response = await route(req, address);
    } catch (error) {
      if (!(error instanceof BoardError)) console.error('Board error:', error.name, error.code ?? 'internal');
      const status = error instanceof BoardError ? error.status : 500;
      response = text(
          view.problem(status, status === 500 ? 'The board could not complete this request.' : error.message),
          status);
    }
    if (!response.headers.has('cache-control')) response.headers.set('cache-control', 'private, no-store');
    const buildPolicy = new URL(req.url).pathname.startsWith('/build') ? "; script-src 'self'; connect-src 'self'" : '';
    response.headers.set(
        'content-security-policy',
        'default-src \'none\'; img-src \'self\'; style-src \'self\'; form-action \'self\'; frame-ancestors \'none\'; base-uri \'none\'' + buildPolicy);
    response.headers.set('referrer-policy', 'same-origin');
    response.headers.set('x-content-type-options', 'nosniff');
    return response;
  };
}
