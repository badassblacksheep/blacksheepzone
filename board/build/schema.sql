CREATE TABLE IF NOT EXISTS build_parties (
  id INTEGER PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES members,
  state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','closed','cancelled')),
  title TEXT NOT NULL, description TEXT NOT NULL, location TEXT NOT NULL, arrival TEXT NOT NULL,
  starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends > starts), zone TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS build_schedule ON build_parties(state, starts);
CREATE TABLE IF NOT EXISTS build_roles (
  id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES build_parties,
  name TEXT NOT NULL COLLATE NOCASE, capacity INTEGER NOT NULL CHECK(capacity > 0),
  UNIQUE(party_id, name), UNIQUE(party_id, id)
);
CREATE TABLE IF NOT EXISTS build_signups (
  party_id INTEGER NOT NULL, member_id INTEGER NOT NULL REFERENCES members,
  role_id INTEGER NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
  PRIMARY KEY(party_id, member_id),
  FOREIGN KEY(party_id, role_id) REFERENCES build_roles(party_id, id)
);
CREATE INDEX IF NOT EXISTS build_role_seats ON build_signups(party_id, role_id) WHERE active=1;
