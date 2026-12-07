import {loadBundledCatalog} from './build/catalog.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomBytes, scrypt, timingSafeEqual} from 'node:crypto';
import {mkdirSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {promisify} from 'node:util';

export const DAY = 86_400;
export const now = () => Math.floor(Date.now() / 1000);
export const token = () => randomBytes(32).toString('base64url');
export const digest = value => createHash('sha256').update(value).digest('hex');

export function openStore(file = process.env.BOARD_DB || 'data/board.sqlite') {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), {recursive: true, mode: 0o700});
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS members(
      id INTEGER PRIMARY KEY, handle TEXT UNIQUE COLLATE NOCASE NOT NULL,
      password TEXT NOT NULL, owner INTEGER NOT NULL DEFAULT 0 CHECK(owner IN (0,1)));
    CREATE UNIQUE INDEX IF NOT EXISTS one_owner ON members(owner) WHERE owner=1;
    CREATE TABLE IF NOT EXISTS roster_contacts(
      member_id INTEGER PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
      name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS invites(
      id INTEGER PRIMARY KEY, digest TEXT NOT NULL UNIQUE, label TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('owner','member','reset')),
      member_id INTEGER REFERENCES members, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(
      digest TEXT PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS topics(
      id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL REFERENCES members, subject TEXT NOT NULL,
      category TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS topic_activity ON topics(updated DESC,id DESC);
    CREATE TABLE IF NOT EXISTS replies(
      id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL REFERENCES topics,
      member_id INTEGER NOT NULL REFERENCES members, body TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS topic_replies ON replies(topic_id,id);
    CREATE TABLE IF NOT EXISTS messages(
      id INTEGER PRIMARY KEY, sender INTEGER NOT NULL REFERENCES members, recipient INTEGER NOT NULL REFERENCES members,
      body TEXT NOT NULL, created INTEGER NOT NULL, CHECK(sender<>recipient));
    CREATE INDEX IF NOT EXISTS sent_mail ON messages(sender,recipient,id);
    CREATE INDEX IF NOT EXISTS received_mail ON messages(recipient,sender,id);
    CREATE TABLE IF NOT EXISTS attempts(key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS attempt_expiry ON attempts(expires);
  `);
  transaction(db, () => {
    db.exec(readFileSync(new URL('./build/schema.sql', import.meta.url), 'utf8'));
    db.exec(readFileSync(new URL('./build/panels.sql', import.meta.url), 'utf8'));
    loadBundledCatalog(db);
    const columns = new Set(db.prepare('PRAGMA table_info(roster_contacts)').all().map(column => column.name));
    for (const column of ['playa_name', 'address', 'notes']) {
      if (!columns.has(column)) db.exec(`ALTER TABLE roster_contacts ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
    }
  });
  return db;
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function issueCode(db, kind, label, memberId = null) {
  const code = token();
  const expires = now() + (kind === 'member' ? 7 * DAY : 3600);
  db.prepare('INSERT INTO invites(digest,label,kind,member_id,expires) VALUES(?,?,?,?,?)')
      .run(digest(code), label, kind, memberId, expires);
  return code;
}

const derive = promisify(scrypt);
const options = {
  N: 32768,
  r: 8,
  p: 3,
  maxmem: 64 * 1024 * 1024
};
let active = 0;
async function key(password, salt) {
  if (active >= 2) throw new BoardError(429, 'Two sign-ins are in progress. Try again in a moment.');
  active++;
  try {
    return await derive(password, salt, 32, options);
  } finally {
    active--;
  }
}
export async function passwordHash(password) {
  const salt = randomBytes(16);
  const hash = await key(password, salt);
  return salt.toString('hex') + ':' + hash.toString('hex');
}
export async function matchesPassword(password, stored) {
  const [salt, hash] = (stored ||
                        '00000000000000000000000000000000:' +
                            '00'.repeat(32))
                           .split(':');
  const result = await key(password, Buffer.from(salt, 'hex'));
  return timingSafeEqual(result, Buffer.from(hash, 'hex')) && Boolean(stored);
}
export class BoardError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
