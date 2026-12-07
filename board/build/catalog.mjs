import {readFileSync} from 'node:fs';
import {fail} from './parties.mjs';
import {now} from '../store.mjs';

// Called inside the startup migration's write transaction. A deployment that reopens
// a previously seen catalog cannot roll the database back to that revision.
export function installCatalog(db, catalog) {
  const {revision, panels, label, asset} = catalog;
  if (db.prepare('SELECT 1 FROM build_catalogs WHERE revision=?').get(revision)) return;
  const previous = db.prepare('SELECT revision FROM build_catalogs WHERE current=1').get()?.revision;
  const old = new Map((previous ? db.prepare('SELECT * FROM build_panels WHERE revision=?').all(previous) : [])
                          .map(p => [p.id, p]));
  const ids = new Map(panels.map(p => [p.id, p]));
  if (!panels.length || ids.size !== panels.length) throw Error('Invalid panel register');
  db.exec('UPDATE build_catalogs SET current=0 WHERE current=1');
  db.prepare('INSERT INTO build_catalogs VALUES(?,?,?,1)').run(revision, label, asset);
  const insert = db.prepare('INSERT INTO build_panels VALUES(?,?,?,?,?,?,?)');
  for (const p of panels) {
    const prior = old.get(p.id);
    const lineage = prior?.fingerprint === p.hash ? prior.lineage : revision;
    insert.run(revision, p.id, p.name, p.hash, lineage, p.surface, JSON.stringify([p.vertices, ...p.holes]));
  }
  const review = db.prepare('INSERT INTO build_panel_reviews(revision,previous,panel,reason) VALUES(?,?,?,?)');
  for (const p of old.values()) {
    const updated = ids.get(p.id);
    if (updated?.hash !== p.fingerprint)
      review.run(revision, previous, p.id, updated ? 'Geometry changed' : 'Retired or replaced');
  }
}

export function loadBundledCatalog(db) {
  let raw;
  try {
    raw = readFileSync(new URL('./catalog.json', import.meta.url), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return;
    throw e;
  }
  installCatalog(db, JSON.parse(raw));
}
export const currentRevision = db =>
    db.prepare('SELECT revision FROM build_catalogs WHERE current=1').get()?.revision;
export const assignments = (db, party) =>
    db.prepare(`SELECT a.panel,a.revision,a.outcome,p.name FROM build_assignments a
  JOIN build_panels p ON p.revision=a.revision AND p.id=a.panel WHERE a.party_id=? ORDER BY a.panel`)
        .all(party);

function catalogRows(db, revision) {
  if (!revision) return [];
  return db
      .prepare(`WITH finished AS (
      SELECT DISTINCT p.id,p.lineage FROM build_assignments a JOIN build_panels p ON p.id=a.panel AND p.revision=a.revision
      WHERE a.outcome='finished'
    ), reserved AS (
      SELECT a.panel,e.id,e.title,e.starts,assigned.lineage FROM build_assignments a JOIN build_parties e ON e.id=a.party_id
      JOIN build_panels assigned ON assigned.id=a.panel AND assigned.revision=a.revision
      WHERE e.state='published'
    )
    SELECT p.id,p.name, f.id IS NOT NULL AS finished, r.id AS party,r.title,r.starts,r.lineage=p.lineage AS sameSurface FROM build_panels p
    LEFT JOIN finished f ON f.id=p.id AND f.lineage=p.lineage
    LEFT JOIN reserved r ON r.panel=p.id WHERE p.revision=? ORDER BY p.id`)
      .all(revision);
}
export function projection(db, revision = currentRevision(db)) {
  return {
    revision: revision ?? null,
    panels:
        catalogRows(db, revision).map(({id, name, finished, party, title, starts, sameSurface}) => ({
                                        id,
                                        name,
                                        finished: Boolean(finished),
                                        event: party && sameSurface && starts > now() ? {id: party, title} : null
                                      }))
  };
}
export function geometry(db, revision) {
  const panels =
      db.prepare('SELECT id,surface,geometry FROM build_panels WHERE revision=? ORDER BY id').all(revision);
  if (!panels.length) fail(404, 'Panel geometry is unavailable.');
  return {revision, panels: panels.map(({id, surface, geometry}) => ({id, surface, rings: JSON.parse(geometry)}))};
}

export function attach(db, party, ids) {
  if (party.state !== 'draft') fail(409, 'Choose a draft to assign panels.');
  const revision = currentRevision(db);
  const rows = new Map(catalogRows(db, revision).map(p => [p.id, p]));
  if (!ids.length) fail(400, 'Choose one or more panels.');
  const insert =
      db.prepare('INSERT INTO build_assignments(party_id,revision,panel) VALUES(?,?,?) ON CONFLICT DO NOTHING');
  for (const id of new Set(ids)) {
    const p = rows.get(id);
    if (!p || p.finished || p.party) fail(409, id + ' is unavailable for assignment.');
    insert.run(party.id, revision, id);
  }
}
export function validatePublish(db, id) {
  const revision = currentRevision(db);
  const available = new Map(catalogRows(db, revision).map(p => [p.id, p]));
  for (const row of assignments(db, id)) {
    const p = available.get(row.panel);
    if (row.revision !== revision || !p || p.finished || p.party)
      fail(409, row.panel + ' needs review. Remove the old assignment or choose an available panel.');
  }
}
export function closePanels(db, id, data) {
  const update = db.prepare('UPDATE build_assignments SET outcome=? WHERE party_id=? AND panel=?');
  for (const {panel} of assignments(db, id)) {
    const result = data.get('outcome-' + panel);
    if (!['finished', 'unfinished'].includes(result)) fail(400, 'Choose an outcome for ' + panel + '.');
    update.run(result, id, panel);
  }
}
export function carryList(db) {
  const revision = currentRevision(db);
  if (!revision) return [];
  const pending = new Set(db.prepare(`SELECT DISTINCT p.id FROM build_assignments a
    JOIN build_panels old ON old.revision=a.revision AND old.id=a.panel
    JOIN build_panels p ON p.id=old.id AND p.lineage=old.lineage
    WHERE a.outcome='unfinished' AND p.revision=?`)
                              .all(revision)
                              .map(p => p.id));
  return catalogRows(db, revision).filter(p => pending.has(p.id) && !p.finished && !p.party);
}
