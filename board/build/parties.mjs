import {BoardError, now, transaction} from '../store.mjs';

export function fail(status, message) {
  throw new BoardError(status, message);
}

export function value(data, key, max, optional = false) {
  const v = (data.get(key) ?? '').trim();
  if ((!v && !optional) || v.length > max) fail(400, 'Check the ' + key + ' field.');
  return v;
}

const clock = zone => new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
export const localTime = (seconds, zone) => clock(zone).format(seconds * 1000);

// Resolve wall times against the event zone, independent of the host time zone.
// During a repeated hour the organizer can choose the instant with an explicit offset.
function instant(input, zone) {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(Z|[+-]\d\d:\d\d)?$/.exec(input);
  if (!match) fail(400, 'Enter a date and time as YYYY-MM-DD HH:MM.');
  const [, date, time, offset] = match;
  const wall = date + ' ' + time, iso = date + 'T' + time;
  const naive = Date.parse(iso + 'Z');
  const candidates = new Set();
  if (offset)
    candidates.add(Date.parse(iso + offset));
  else if (Number.isFinite(naive)) {
    for (const day of [-1, 0, 1]) {
      const probe = naive + day * 86400000;
      const wallProbe = Date.parse(localTime(probe / 1000, zone).replace(' ', 'T') + 'Z');
      candidates.add(naive - (wallProbe - probe));
    }
  }
  const valid = [...candidates].filter(ms => Number.isFinite(ms) && localTime(ms / 1000, zone) === wall);
  if (valid.length !== 1)
    fail(400, 'Check the local time. For a repeated hour, append its UTC offset (for example, -07:00).');
  return valid[0] / 1000;
}

export function eventFields(data) {
  const zone = value(data, 'zone', 80, true) || 'America/Los_Angeles';
  try {
    clock(zone);
  } catch {
    fail(400, 'Enter a valid display time zone.');
  }
  const starts = instant(value(data, 'starts', 40), zone), ends = instant(value(data, 'ends', 40), zone);
  if (ends <= starts) fail(400, 'End time must follow start time.');
  return [
    value(data, 'title', 120), value(data, 'description', 4000), value(data, 'location', 160),
    value(data, 'arrival', 2000, true), starts, ends, zone
  ];
}

export function requireParty(db, id, member) {
  const p = db.prepare('SELECT * FROM build_parties WHERE id=?').get(id);
  if (!p || (p.state === 'draft' && !member?.owner)) fail(404, 'Party not found.');
  return p;
}
export const rolesFor = (db, id) => db.prepare(`SELECT r.*, r.capacity - count(s.member_id) AS open
  FROM build_roles r LEFT JOIN build_signups s ON s.party_id=r.party_id AND s.role_id=r.id AND s.active=1
  WHERE r.party_id=? GROUP BY r.id ORDER BY r.id`)
                                        .all(id);
export const ownSeat = (db, party, member) => member &&
    db.prepare(`SELECT r.id, r.name FROM build_signups s
  JOIN build_roles r ON r.id=s.role_id WHERE s.party_id=? AND s.member_id=? AND s.active=1`)
        .get(party, member.id);
export const rosterFor = (db, id) => db.prepare(`SELECT r.id AS role, m.handle FROM build_signups s
  JOIN members m ON m.id=s.member_id JOIN build_roles r ON r.id=s.role_id
  WHERE s.party_id=? AND s.active=1 ORDER BY r.id,m.handle`)
                                         .all(id);

export function saveRole(db, party, data) {
  const role = data.get('role') || '', name = value(data, 'name', 80);
  const capacity = Number(data.get('capacity'));
  if (!Number.isSafeInteger(capacity) || capacity < 1) fail(400, 'Capacity must be a positive whole number.');
  const roles = rolesFor(db, party);
  const target = roles.find(r => String(r.id) === role);
  if (role && !target) fail(404, 'Role not found.');
  if (target && capacity < target.capacity - target.open)
    fail(409, 'Capacity cannot drop below the number signed up.');
  if (db.prepare('SELECT 1 FROM build_roles WHERE party_id=? AND name=? AND id<>?')
          .get(party, name, target?.id ?? 0))
    fail(409, 'Choose a different role name.');
  if (target)
    db.prepare('UPDATE build_roles SET name=?, capacity=? WHERE id=?').run(name, capacity, target.id);
  else
    db.prepare('INSERT INTO build_roles(party_id,name,capacity) VALUES(?,?,?)').run(party, name, capacity);
}

export function signup(db, id, member, roleId, release) {
  return transaction(db, () => {
    const party = requireParty(db, id, member);
    if (party.state !== 'published' || now() >= party.starts) fail(409, 'Signup has ended for this party.');
    if (release) {
      db.prepare('UPDATE build_signups SET active=0 WHERE party_id=? AND member_id=?').run(id, member.id);
      return;
    }
    const role = rolesFor(db, id).find(r => String(r.id) === roleId);
    if (!role) fail(400, 'Select a role at this party.');
    if (ownSeat(db, id, member)?.id === role.id) return;
    if (!role.open) fail(409, role.name + ' is full. Choose another open role.');
    db.prepare(`INSERT INTO build_signups VALUES(?,?,?,1) ON CONFLICT(party_id,member_id)
      DO UPDATE SET role_id=excluded.role_id,active=1`)
        .run(id, member.id, role.id);
  });
}
