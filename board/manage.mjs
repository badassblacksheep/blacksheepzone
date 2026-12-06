import {openStore, issueCode, transaction} from './store.mjs';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';

process.umask(0o077);
const [command, arg] = process.argv.slice(2);
const db = openStore();
try {
  if (command === 'owner') {
    const code = transaction(db, () => {
      if (db.prepare('SELECT 1 FROM members WHERE owner=1').get())
        throw Error('Owner already exists. Use reset HANDLE for recovery.');
      db.prepare('DELETE FROM invites WHERE kind=\'owner\'').run();
      return issueCode(db, 'owner', 'Board owner');
    });
    console.log('Owner setup code (one hour). Open /join on your board and paste this code:\n' + code);
  } else if (command === 'reset' && arg) {
    const code = transaction(db, () => {
      const member = db.prepare('SELECT id,handle FROM members WHERE handle=?').get(arg);
      if (!member) throw Error('Unknown handle.');
      db.prepare('DELETE FROM invites WHERE kind=\'reset\' AND member_id=?').run(member.id);
      return issueCode(db, 'reset', member.handle, member.id);
    });
    console.log(
        'Give this one-hour recovery code privately to the account holder. Use /join with the existing handle:\n' +
        code);
  } else if (command === 'backup' && arg) {
    if (existsSync(arg)) throw Error('Choose a new backup filename.');
    db.prepare('VACUUM INTO ?').run(resolve(arg));
    console.log('Snapshot written to ' + resolve(arg));
  } else
    throw Error('Usage: node board/manage.mjs owner | reset HANDLE | backup NEW_FILE');
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  db.close();
}
