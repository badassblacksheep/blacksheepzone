import * as catalog from './catalog.mjs';
import * as panels from './panel-views.mjs';
import {readPhoto} from './photo.mjs';
import {BoardError, now, token, transaction} from '../store.mjs';
import {eventFields, fail, ownSeat, requireParty, rolesFor, rosterFor, saveRole, signup} from './parties.mjs';
import * as v from './views.mjs';

const requireOwner = m => {
  if (!m?.owner) fail(m ? 403 : 401, 'Only the organizer can do that.');
};
export async function buildRoute({db, member, path, post, data, text, redirect, req, url: requestUrl}) {
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  if (path === '/build' && !post) {
    const upcoming =
        all('SELECT * FROM build_parties WHERE state=\'published\' AND starts>? ORDER BY starts,id', now());
    for (const p of upcoming) p.roles = rolesFor(db, p.id);
    const recaps = all(
        'SELECT id,title,starts,ends,zone FROM build_parties WHERE state=\'closed\' ORDER BY starts DESC,id DESC');
    const queue = member?.owner ?
        all('SELECT * FROM build_parties WHERE state=\'draft\' OR (state=\'published\' AND starts<=?) ORDER BY starts,id',
            now()) :
        [];
    const carry = member?.owner ?
        panels.organizerQueue(
            catalog.carryList(db), queue.filter(p => p.state === 'draft'),
            all('SELECT * FROM build_panel_reviews WHERE reviewed_by IS NULL ORDER BY rowid DESC')) :
        '';
    return text(v.board(member, upcoming, recaps, queue, panels.overview(catalog.projection(db)) + carry));
  }
  if (path === '/build/review' && post) {
    requireOwner(member);
    db.prepare('UPDATE build_panel_reviews SET reviewed_by=? WHERE previous=? AND revision=? AND panel=?')
        .run(member.id, data.get('previous'), data.get('revision'), data.get('panel'));
    return redirect('/build');
  }
  if (path === '/build/carry' && post) {
    requireOwner(member);
    return transaction(db, () => {
      const draft = requireParty(db, Number(data.get('draft')), member), ids = data.getAll('panel');
      const pending = new Set(catalog.carryList(db).map(p => p.id));
      if (ids.some(id => !pending.has(id))) fail(409, 'Refresh the carry-forward list.');
      catalog.attach(db, draft, ids);
      return redirect(v.partyUrl(draft.id));
    });
  }
  if (!post &&
      (['/build/progress', '/build/geometry', '/build/panels'].includes(path) ||
       path.startsWith('/build/panels/'))) {
    const rev = requestUrl.searchParams.get('rev') || catalog.currentRevision(db);
    if (path === '/build/geometry') return Response.json(catalog.geometry(db, rev ?? ''));
    const result = catalog.projection(db, rev);
    if (path === '/build/progress') return Response.json(result);
    if (path === '/build/panels') return text(panels.panelIndex(member, result));
    const p = result.panels.find(p => p.id === path.slice('/build/panels/'.length));
    if (!p) fail(404, 'Panel not in this register.');
    return text(panels.panelPage(member, p, rev));
  }
  if (path === '/build/new') {
    requireOwner(member);
    if (!post) return text(v.editor(member));
    return transaction(db, () => {
      const {lastInsertRowid: id} =
          db.prepare(`INSERT INTO build_parties(owner_id,title,description,location,arrival,starts,ends,zone)
        VALUES(?,?,?,?,?,?,?,?)`)
              .run(member.id, ...eventFields(data));
      saveRole(db, id, data);
      return redirect(v.partyUrl(id));
    });
  }
  const confirmation = /^\/build\/parties\/([1-9]\d{0,14})\/signup\/([1-9]\d{0,14})$/.exec(path);
  if (!post && confirmation) {
    const party = requireParty(db, Number(confirmation[1]), member), attendee = Number(confirmation[2]);
    if (!member || (member.id !== attendee && !member.owner)) fail(member ? 403 : 401, 'This signup is private.');
    const seat = ownSeat(db, party.id, {id: attendee});
    if (!seat) fail(404, 'No active signup.');
    return text(v.confirmation(member, party, seat));
  }
  const match = /^\/build\/parties\/([1-9]\d{0,14})(?:\/([a-z-]+))?$/.exec(path);
  if (!match) fail(404, 'Build page not found.');
  const id = Number(match[1]), action = match[2], url = v.partyUrl(id);
  const display = (notice = '', status = 200) => {
    const p = requireParty(db, id, member);
    const seat = ownSeat(db, id, member);
    const photo =
        db.prepare('SELECT caption,version,published FROM build_photos WHERE party_id=? AND (published=1 OR ?)')
            .get(id, member?.owner ?? 0);
    const extras = panels.partyPanels(
        p, catalog.assignments(db, id), member?.owner && p.state === 'draft' ? catalog.projection(db) : null, photo,
        member?.owner);
    return text(
        v.detail(member, p, rolesFor(db, id), seat, member?.owner ? rosterFor(db, id) : [], notice, extras),
        status);
  };
  if (!post && !action) return display();
  if (!post && action === 'counts') {
    const p = requireParty(db, id, member);
    return Response.json({
      open: p.state === 'published' && p.starts > now(),
      roles: rolesFor(db, id).map(({id, name, open}) => ({id, name, open}))
    });
  }
  if (post && ['claim', 'release'].includes(action)) {
    if (!member) fail(401, 'Sign in to manage your role.');
    try {
      signup(db, id, member, data.get('role'), action === 'release');
    } catch (e) {
      if (e instanceof BoardError && e.status === 409) return display(e.message, 409);
      throw e;
    }
    return redirect(url);
  }
  if (action === 'photo' && !post) {
    const p = requireParty(db, id, member);
    const photo = db.prepare('SELECT png FROM build_photos WHERE party_id=? AND (published=1 OR ?)')
                      .get(id, member?.owner ?? 0);
    if (p.state !== 'closed' || !photo) fail(404, 'Photo not found.');
    return new Response(photo.png, {headers: {'content-type': 'image/png'}});
  }
  requireOwner(member);
  if (action === 'photo' && post) {
    if (requireParty(db, id, member).state !== 'closed') fail(409, 'Close the party before adding a photo.');
    const photo = await readPhoto(req);
    db.prepare(`INSERT INTO build_photos VALUES(?,?,?,?,0) ON CONFLICT(party_id) DO UPDATE SET
      png=excluded.png,caption=excluded.caption,version=excluded.version,published=0`)
        .run(id, photo.png, photo.caption, token());
    return redirect(url);
  }
  if (!post && action === 'edit') {
    const p = requireParty(db, id, member);
    if (p.state !== 'draft' && !(p.state === 'published' && p.starts > now())) fail(409, 'Editing has ended.');
    return text(v.editor(member, p));
  }
  if (!post) fail(404, 'Build page not found.');
  return transaction(db, () => {
    const p = requireParty(db, id, member);
    const editable = p.state === 'draft' || (p.state === 'published' && p.starts > now());
    switch (action) {
      case 'edit': {
        if (!editable) fail(409, 'Editing has ended.');
        const fields = eventFields(data);
        if (p.state === 'published' && fields[4] <= now()) fail(409, 'Choose an upcoming start time.');
        db.prepare(
              'UPDATE build_parties SET title=?,description=?,location=?,arrival=?,starts=?,ends=?,zone=? WHERE id=?')
            .run(...fields, id);
        break;
      }
      case 'role':
        if (!editable) fail(409, 'Editing has ended.');
        saveRole(db, id, data);
        break;
      case 'assign':
        catalog.attach(db, p, data.getAll('panel'));
        break;
      case 'unassign':
        if (p.state !== 'draft') fail(409, 'Only a draft can change assignments.');
        for (const panel of data.getAll('panel'))
          db.prepare('DELETE FROM build_assignments WHERE party_id=? AND panel=?').run(id, panel);
        break;
      case 'publish-photo':
        if (p.state !== 'closed' ||
            !db.prepare('UPDATE build_photos SET published=1 WHERE party_id=? AND version=?')
                 .run(id, data.get('version'))
                 .changes)
          fail(409, 'Reopen the party to review its current photo before publishing.');
        break;
      case 'publish':
        if (p.state !== 'draft' || p.starts <= now()) fail(409, 'Only an upcoming draft can be published.');
        catalog.validatePublish(db, id);
        db.prepare('UPDATE build_parties SET state=\'published\' WHERE id=?').run(id);
        break;
      case 'cancel':
        if (p.state !== 'published') fail(409, 'Only a published party can be cancelled.');
        db.prepare('UPDATE build_parties SET state=\'cancelled\' WHERE id=?').run(id);
        db.prepare('UPDATE build_signups SET active=0 WHERE party_id=?').run(id);
        break;
      case 'close':
        if (p.state === 'closed') break;
        if (p.state !== 'published' || p.starts > now()) fail(409, 'Closeout opens when the party begins.');
        catalog.closePanels(db, id, data);
        db.prepare('UPDATE build_parties SET state=\'closed\' WHERE id=?').run(id);
        break;
      default:
        fail(404, 'Unknown party action.');
    }
    return redirect(url);
  });
}
