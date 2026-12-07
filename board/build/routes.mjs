import {BoardError, now, transaction} from '../store.mjs';
import {eventFields, fail, ownSeat, requireParty, rolesFor, rosterFor, saveRole, signup} from './parties.mjs';
import * as v from './views.mjs';

const requireOwner = m => { if (!m?.owner) fail(m ? 403 : 401, 'Only the organizer can do that.'); };
export function buildRoute({db, member, path, post, data, text, redirect}) {
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  if (path === '/build' && !post) {
    const upcoming = all("SELECT * FROM build_parties WHERE state='published' AND starts>? ORDER BY starts,id",now());
    for (const p of upcoming) p.roles = rolesFor(db, p.id);
    const recaps = all("SELECT id,title,starts,ends,zone FROM build_parties WHERE state='closed' ORDER BY starts DESC,id DESC");
    const queue = member?.owner ? all("SELECT * FROM build_parties WHERE state='draft' OR (state='published' AND starts<=?) ORDER BY starts,id",now()) : [];
    return text(v.board(member, upcoming, recaps, queue));
  }
  if (path === '/build/new') {
    requireOwner(member);
    if (!post) return text(v.editor(member));
    return transaction(db, () => {
      const {lastInsertRowid:id} = db.prepare(`INSERT INTO build_parties(owner_id,title,description,location,arrival,starts,ends,zone)
        VALUES(?,?,?,?,?,?,?,?)`).run(member.id,...eventFields(data));
      saveRole(db, id, data);
      return redirect(v.partyUrl(id));
    });
  }
  const match = /^\/build\/parties\/([1-9]\d{0,14})(?:\/([a-z-]+))?$/.exec(path);
  if (!match) fail(404, 'Build page not found.');
  const id = Number(match[1]), action = match[2], url = v.partyUrl(id);
  const display = (notice = '', status = 200) => {
    const p = requireParty(db,id,member);
    const seat = ownSeat(db,id,member);
    return text(v.detail(member,p,rolesFor(db,id),seat,member?.owner ? rosterFor(db,id) : [], notice),status);
  };
  if (!post && !action) return display();
  if (!post && action === 'counts') {
    requireParty(db,id,member);
    return Response.json({roles: rolesFor(db,id).map(({id,open}) => ({id,open}))});
  }
  if (post && ['claim','release'].includes(action)) {
    if (!member) fail(401,'Sign in to manage your role.');
    try { signup(db,id,member,data.get('role'),action === 'release'); }
    catch (e) { if (e instanceof BoardError && e.status === 409) return display(e.message,409); throw e; }
    return redirect(url);
  }
  requireOwner(member);
  if (!post && action === 'edit') {
    const p = requireParty(db,id,member);
    if (p.state !== 'draft' && !(p.state === 'published' && p.starts > now())) fail(409,'Editing has ended.');
    return text(v.editor(member,p));
  }
  if (!post) fail(404,'Build page not found.');
  return transaction(db, () => {
    const p = requireParty(db,id,member);
    const editable = p.state === 'draft' || (p.state === 'published' && p.starts > now());
    switch (action) {
      case 'edit': {
        if (!editable) fail(409,'Editing has ended.');
        const fields = eventFields(data);
        if (p.state === 'published' && fields[4] <= now()) fail(409,'Choose an upcoming start time.');
        db.prepare('UPDATE build_parties SET title=?,description=?,location=?,arrival=?,starts=?,ends=?,zone=? WHERE id=?').run(...fields,id);
        break;
      }
      case 'role':
        if (!editable) fail(409,'Editing has ended.');
        saveRole(db,id,data);
        break;
      case 'publish':
        if (p.state !== 'draft' || p.starts <= now()) fail(409,'Only an upcoming draft can be published.');
        db.prepare("UPDATE build_parties SET state='published' WHERE id=?").run(id);
        break;
      case 'cancel':
        if (p.state !== 'published') fail(409,'Only a published party can be cancelled.');
        db.prepare("UPDATE build_parties SET state='cancelled' WHERE id=?").run(id);
        db.prepare('UPDATE build_signups SET active=0 WHERE party_id=?').run(id);
        break;
      case 'close':
        if (p.state === 'closed') break;
        if (p.state !== 'published' || p.starts > now()) fail(409,'Closeout opens when the party begins.');
        db.prepare("UPDATE build_parties SET state='closed' WHERE id=?").run(id);
        break;
      default: fail(404,'Unknown party action.');
    }
    return redirect(url);
  });
}
