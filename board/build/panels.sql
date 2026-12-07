CREATE TABLE IF NOT EXISTS build_catalogs(
  revision TEXT PRIMARY KEY, label TEXT NOT NULL, asset TEXT NOT NULL, current INTEGER NOT NULL CHECK(current IN (0,1))
);
CREATE UNIQUE INDEX IF NOT EXISTS build_current_catalog ON build_catalogs(current) WHERE current=1;
CREATE TABLE IF NOT EXISTS build_panels(
  revision TEXT NOT NULL REFERENCES build_catalogs, id TEXT NOT NULL, name TEXT NOT NULL,
  fingerprint TEXT NOT NULL, lineage TEXT NOT NULL, surface TEXT NOT NULL, geometry TEXT NOT NULL,
  PRIMARY KEY(revision,id)
);
CREATE TABLE IF NOT EXISTS build_assignments(
  party_id INTEGER NOT NULL REFERENCES build_parties, revision TEXT NOT NULL, panel TEXT NOT NULL,
  outcome TEXT CHECK(outcome IN ('finished','unfinished')), PRIMARY KEY(party_id,panel),
  FOREIGN KEY(revision,panel) REFERENCES build_panels(revision,id)
);
CREATE INDEX IF NOT EXISTS build_panel_history ON build_assignments(panel,revision,outcome);
CREATE TABLE IF NOT EXISTS build_panel_reviews(
  revision TEXT NOT NULL REFERENCES build_catalogs, previous TEXT NOT NULL, panel TEXT NOT NULL,
  reason TEXT NOT NULL, reviewed_by INTEGER REFERENCES members, PRIMARY KEY(revision,previous,panel)
);
CREATE TABLE IF NOT EXISTS build_photos(
  party_id INTEGER PRIMARY KEY REFERENCES build_parties, png BLOB NOT NULL,
  caption TEXT NOT NULL, version TEXT NOT NULL, published INTEGER NOT NULL CHECK(published IN (0,1))
);
