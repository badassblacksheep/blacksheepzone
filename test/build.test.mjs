import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore,now,token,digest} from '../board/store.mjs';
import {makeBoard} from '../board/app.mjs';
import {eventFields} from '../board/build/parties.mjs';

const origin = 'https://board.example.test';
const tomorrow = new Date((now()+86400)*1000).toISOString().slice(0,10);
const fields = {title:'Shade practice',description:'Pitch the shade together',location:'SODO, Seattle',
  arrival:'Private blue gate',zone:'America/Los_Angeles',starts:tomorrow+' 09:00',ends:tomorrow+' 13:00',
  name:'Shade crew',capacity:'2'};

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'build-test-')), file = join(dir,'db.sqlite');
  let db = openStore(file), app = makeBoard(db,origin);
  t.after(() => { db.close(); rmSync(dir,{recursive:true,force:true}); });
  const cookies = ['Skippo','Wool','Aster','Fleece'].map((handle,i) => {
    db.prepare('INSERT INTO members(id,handle,password,owner) VALUES(?,?,?,?)').run(i+1,handle,'fixture',Number(!i));
    const key=token();
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(key),i+1,now()+86400);
    return '__Host-bsz='+key;
  });
  function request(path, user, data) {
    const headers = new Headers();
    if (user !== undefined) headers.set('cookie',cookies[user]);
    if (data) headers.set('origin',origin);
    return app(new Request(origin+path,{headers,method:data?'POST':'GET',body:data && new URLSearchParams(data)}));
  }
  const html = async (path,user) => (await request(path,user)).text();
  const post = async (path,user,data={}) => {
    const r = await request(path,user,data);
    assert.equal(r.status,303,await r.text());
    return r.headers.get('location');
  };
  return {get db(){return db;},request,html,post,
    restart(){db.close(); db=openStore(file);app=makeBoard(db,origin);}};
}

test('zero-panel flow, last seat, switches, roster privacy, restart and cancellation',async t=>{
  const f=fixture(t), event=await f.post('/build/new',0,fields);
  assert.equal((await f.request(event)).status,404);
  assert.equal((await f.request(event+'/publish',1,{})).status,403);
  await f.post(event+'/role',0,{name:'Lead',capacity:'1'});
  await f.post(event+'/publish',0);
  assert.match(await f.html('/build'),/Shade practice/);
  await f.post(event+'/claim',1,{role:'1'});
  await f.post(event+'/claim',1,{role:'1'});
  const race=await Promise.all([2,3].map(u=>f.request(event+'/claim',u,{role:'1'})));
  assert.deepEqual(race.map(r=>r.status).sort(),[303,409]);
  const winner=race[0].status===303?2:3, other=5-winner;
  assert.match(await race.find(r=>r.status===409).text(),/is full/);
  await f.post(event+'/claim',other,{role:'2'});
  assert.equal((await f.request(event+'/claim',1,{role:'2'})).status,409);
  assert.equal((await f.request(event+'/role',0,{role:'1',name:'Shade crew',capacity:'1'})).status,409);
  assert.equal((await f.request(event+'/edit',1)).status,403);
  f.restart();
  assert.match(await f.html(event,1),/Your signup[\s\S]*Shade crew[\s\S]*Private blue gate/);
  for(const suffix of ['', '/counts']) assert.doesNotMatch(await f.html(event+suffix),/Private blue gate|@Wool|@Aster|@Fleece/);
  assert.match(await f.html(event,0),/Crew roster[\s\S]+@Wool/);
  await f.post(event+'/release',1); await f.post(event+'/release',1);
  assert.match(await f.html(event,1),/1 seat open/);
  assert.doesNotMatch(await f.html(event,1),/Private blue gate/);
  await f.post(event+'/cancel',0);
  assert.match(await f.html(event),/Cancelled/);
  assert.doesNotMatch(await f.html(event,winner),/Private blue gate/);
  assert.equal(f.db.prepare('SELECT sum(active) n FROM build_signups').get().n,0);
  assert.match(await f.html('/build'),/No upcoming work parties/);
});

test('party schedule rejects DST gaps and resolves an explicitly chosen repeated local hour',()=>{
  const times=(starts,ends)=>eventFields(new URLSearchParams({...fields,starts,ends}));
  assert.throws(()=>times('2027-03-14 02:30','2027-03-14 04:00'));
  assert.throws(()=>times('2027-11-07 01:30','2027-11-07 02:30'));
  const v=times('2027-11-07 01:30-07:00','2027-11-07 01:30-08:00');
  assert.equal(v[5]-v[4],3600);
});
