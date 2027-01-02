import assert from "node:assert/strict";
import { before, beforeEach, after, test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import * as nodeCrypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";

let db, load, accounts, usage, inventory, auth;
const jar = new Map();
const origin = "https://tidigo.test";
const env = { DATABASE_URL:"in-memory-test-only", NODE_ENV:"production", AUTH_SETUP_TOKEN:"test-only-activation-secret-at-least-32-characters" };
const cookieJar = { get: name => jar.has(name) ? { value:jar.get(name) } : undefined, set:(name,value,options) => options?.maxAge === 0 ? jar.delete(name) : jar.set(name,value) };
before(async () => {
  db = new PGlite();
  const sql = (parts,...params) => {
    const query = parts.reduce((out,part,index)=>out+(index?`$${index}`:"")+part,"");
    return { query, params, then:(yes,no)=>db.query(query,params).then(result=>result.rows).then(yes,no) };
  };
  sql.transaction = queries => db.transaction(async tx => {
    const results = [];
    for (const query of queries) results.push((await tx.query(query.query, query.params)).rows);
    return results;
  });
  const cache=new Map();
  load = file => {
    const filename=resolve(file.endsWith(".ts")?file:`src/lib/${file}.ts`);
    if(cache.has(filename)) return cache.get(filename);
    const loadedModule={exports:{}}; cache.set(filename,loadedModule.exports);
    const code=ts.transpileModule(readFileSync(filename,"utf8"), { compilerOptions:{ module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022 } }).outputText;
    runInNewContext(code,{ exports:loadedModule.exports, process:{env}, crypto:{randomUUID:nodeCrypto.randomUUID}, Date, Intl, Request, Response, URL, Buffer, Error,
      require: name => {
        if(name === "server-only") return {};
        if(name === "@neondatabase/serverless") return {neon:()=>sql};
        if(name === "node:crypto") return nodeCrypto;
        if(name === "next/headers") return {cookies:async()=>cookieJar};
        if(name.startsWith("@/lib/")) return load(name.slice(6));
        if(name.startsWith("./")) return load(name.slice(2));
        throw Error(`Unexpected import ${name}`);
      }
    });
    return loadedModule.exports;
  };
  accounts=load("account-db"); usage=load("usage-db"); inventory=load("inventory-db"); auth=load("auth");
  await accounts.ensureAccountSchema(); await usage.ensureUsageSchema(); await load("receipts-db").ensureReceiptSchema();
});
beforeEach(async()=> { jar.clear(); await db.exec("TRUNCATE app_sessions,app_users,audit_events,usage_session_items,usage_sessions,inventory_items,goods_receipt_items,goods_receipts,auth_attempts CASCADE; UPDATE account_guard SET bootstrapped=false"); });
after(async()=>db.close());
const password = "kata sandi pribadi uji 2026";
const temporary = "TIDIGO sementara uji 2026";
const request = (path, method="GET", body, headers={}) => new Request(origin+path,{method,headers:{origin,"content-type":"application/json",...headers},...(body === undefined?{}:{body:JSON.stringify(body)})});
const context = id => ({params:Promise.resolve({id})});
async function owner() { await accounts.bootstrapOwner({name:"Owner",email:"owner@tidigo.test",password,setupToken:env.AUTH_SETUP_TOKEN}); return accounts.signInPassword("owner@tidigo.test",password); }
async function addUser(owner, email="coach@tidigo.test",role="COACH") { const user=await accounts.createUser(accounts.parseUser({email,name:email.split("@")[0],role,password:temporary}),owner); return (await accounts.changePassword(user,temporary,password)).user; }
const access = (actor, userId, home, centers=[]) => { const lib=load("center-access"); return lib.saveCoachAccess(lib.coachAccess({userId,home,centers}),actor); };
async function login(email) { const result=await accounts.signInPassword(email,password); jar.set(auth.sessionCookie,result.token); return result; }
async function stock(actor) { return inventory.createInventoryItem({code:`FLM-${nodeCrypto.randomUUID().slice(0,8).toUpperCase()}`,product:"PLA Basic",material:"PLA",color:"Black",packagingType:"WITH_SPOOL",remainingGrams:1000,status:"AVAILABLE",unitCost:125000,supplier:"Test supplier"},actor); }

test("center stock reconciles a historical delivery once and protects counts during concurrent use", async () => {
  const admin = (await owner()).user;
  const coach = await addUser(admin), other = await addUser(admin,"other@tidigo.test");
  const {saveCenter,centerDetail,centerDirectory}=load("center-db"), {centerCommand}=load("center-input");
  const branch="CENTER TEST", id=()=>nodeCrypto.randomUUID();
  const write=(action,data={},actor=admin)=>saveCenter(centerCommand({id:id(),branch,action,...data},actor),actor);
  await write("create");
  await access(admin,coach.id,branch);
  assert.equal((await centerDirectory(coach)).branches[0].name,branch);
  await assert.rejects(centerDetail(branch,other),/CENTER_ACCESS/);
  const doc={day:"2026-12-09",deliveryDay:"2026-12-08",accessories:[{label:"Part A",physical:12,delivery:8}],spools:[{brand:"Test",color:"Black",grams:250}]};
  const manual = {id:id(), day:"2020-01-01", spools:doc.spools};
  await write("filamentOpening",manual);
  await write("filamentOpening",manual);
  assert.equal((await centerDirectory(admin)).branches.find(b=>b.name===branch).grams,250);
  assert.deepEqual((await centerDetail(branch,admin)).snapshot.accessories,[]);
  await assert.rejects(write("snapshot",doc),/CENTER_SNAPSHOT_EXISTS/);
  doc.day = manual.day;
  doc.deliveryDay = manual.day;
  await write("snapshot",doc);
  let state=await centerDetail(branch,coach);
  assert.equal(state.stock.length,0);
  assert.equal(state.history[0].delta,null);
  const commandId=id();
  const opening={id:commandId,items:[{label:"Part A",quantity:12}]};
  await write("opening",opening);
  await write("opening",opening);
  state=await centerDetail(branch,coach);
  assert.equal(state.stock[0].quantity,12);
  const countId=id();
  await write("count",{id:countId,kind:"accessory",key:"part a",book:12,physical:11,note:"Hitung fisik"},coach);
  await write("use",{label:"Part A",reason:"CLASS8",quantity:2,note:"Kelas Senin"},coach);
  await assert.rejects(write("review",{countId,approve:true}),/ACCESSORY_STALE_COUNT/);
  await write("review",{countId,approve:false});
  const second=id();
  await write("count",{id:second,kind:"accessory",key:"part a",book:10,physical:9,note:"Hitung ulang"},coach);
  assert.throws(()=>centerCommand({id:id(),branch,action:"review",countId:second,approve:true},coach),/Admin Stok/);
  const review={id:id(),countId:second,approve:true};
  await write("review",review); await write("review",review);
  const spool=await stock(admin);
  await write("link",{code:spool.code,row:1});
  const weigh=id();await write("count",{id:weigh,kind:"filament",key:spool.id,book:1000,physical:250,note:"Timbang spool"},coach);
  await write("review",{countId:weigh,approve:true});
  state=await centerDetail(branch,admin);
  assert.equal(state.stock.find(s=>s.kind==="accessory").quantity,9);
  assert.equal(state.stock.find(s=>s.kind==="filament").quantity,250);
  assert.equal(state.history.find(s=>s.reason==="CENTER_STOCKTAKE").delta,-750);
  assert.equal(state.linkedRows[0],1);
  assert.equal((await centerDirectory(admin)).branches.find(b=>b.name===branch).grams,250);
  assert.equal(state.counts.filter(c=>c.state==="APPROVED").length,2);
});

test("class needs share one stock between Workshop and Reguler without changing balances", async () => {
  const session=await owner(), admin=session.user, branch="CENTER KEBUTUHAN", id=nodeCrypto.randomUUID;
  const {saveCenter,centerDetail}=load("center-db"), {centerCommand}=load("center-input"), {classNeeds}=load("center-data");
  const coach=await addUser(admin,"kebutuhan@tidigo.test");
  const post=(action,data={},actor=admin)=>saveCenter(centerCommand({id:id(),branch,action,...data},actor),actor);
  const read=async()=>Object.fromEntries(classNeeds(await centerDetail(branch,admin)).map(r=>[r.kind+":"+r.key,r]));
  await post("create"); await access(admin,coach.id,branch);
  await post("manageItem",{mode:"add",kind:"accessory",label:"NFC",quantity:10});
  for(const [label,quantity] of [["Elegoo",900],["Indocart",200]]) await post("manageItem",{mode:"add",kind:"manual",label,color:"Hitam",quantity});
  let rows=await read();
  assert.deepEqual([rows["accessory:nfc"].workshop,rows["accessory:nfc"].regular,rows["accessory:nfc"].status],[0,null,"UNSET"]);
  assert.deepEqual([rows["filament:hitam"].stock,rows["filament:hitam"].workshop,rows["filament:hitam"].regular],[1100,0,0]);

  assert.throws(()=>centerCommand({id:id(),branch,action:"need",kind:"accessory",label:"NFC",workshop:1,regular:null},coach),/Admin Stok/);
  assert.throws(()=>centerCommand({id:id(),branch,action:"need",kind:"accessory",label:"NFC",workshop:null,regular:null},admin),/Pilih Workshop/);
  assert.throws(()=>centerCommand({id:id(),branch,action:"need",kind:"accessory",label:"NFC",workshop:-1,regular:null},admin),/kebutuhan Workshop/);
  await post("need",{kind:"accessory",label:"NFC",workshop:8,regular:5});
  await post("need",{kind:"filament",label:"hitam",workshop:300,regular:500});
  await post("need",{kind:"accessory",label:"Dowel",workshop:null,regular:20});
  rows=await read();
  assert.deepEqual([rows["accessory:nfc"].stock,rows["accessory:nfc"].short,rows["accessory:nfc"].status],[10,3,"SHORT"]);
  assert.equal(rows["filament:hitam"].status,"ENOUGH");
  assert.deepEqual([rows["accessory:dowel"].stock,rows["accessory:dowel"].status],[null,"UNLISTED"]);

  await post("use",{label:"NFC",reason:"REGULAR",quantity:2,note:"Kelas Reguler Senin"},coach);
  await post("use",{label:"NFC",reason:"CLASS8",quantity:1,note:"Workshop Rabu"},coach);
  const detail=await centerDetail(branch,coach);
  assert.deepEqual(Array.from(detail.history.filter(h=>h.delta<0),h=>[h.reason,h.delta]),[["CLASS8",-1],["REGULAR",-2]]);
  assert.equal(detail.stock.find(s=>s.key==="nfc").quantity,7);

  const edit=(mode,key,label,quantity,next)=>post("manageItem",{mode,kind:"accessory",key,oldLabel:label,oldQuantity:quantity,label:next,quantity});
  await edit("edit","nfc","NFC",7,"Chip NFC");
  rows=await read();
  assert.equal(rows["accessory:nfc"],undefined);
  assert.deepEqual([rows["accessory:chip nfc"].workshop,rows["accessory:chip nfc"].regular,rows["accessory:chip nfc"].short],[8,5,6]);
  await edit("remove","chip nfc","Chip NFC",7);
  await post("need",{kind:"accessory",label:"Dowel",remove:true});
  assert.deepEqual(Object.keys(await read()),["filament:hitam"]);
});

test("coaches are grouped by home center and only open the centers they were given", async () => {
  const admin=(await owner()).user, coach=await addUser(admin), free=await addUser(admin,"bebas@tidigo.test"), id=nodeCrypto.randomUUID;
  const [home,extra,closed]=["ZZ UTAMA","AA TAMBAHAN","CENTER TERTUTUP"];
  const {saveCenter,centerDetail,centerDirectory}=load("center-db"), {centerCommand}=load("center-input"), {readPrinting,writePrinting}=load("printing-db");
  const api=(name,method,query="",body)=>load(`src/app/api/v1/${name}/route.ts`)[method](request(`/api/v1/${name}${query}`,method,body));
  const at=branch=>"?branch="+encodeURIComponent(branch);
  for(const branch of [home,extra,closed]) {
    await saveCenter(centerCommand({id:id(),branch,action:"create"},admin),admin);
    await saveCenter(centerCommand({id:id(),branch,action:"manageItem",mode:"add",kind:"accessory",label:"NFC",quantity:9},admin),admin);
  }
  await login(coach.email);
  assert.equal((await api("centers","PUT","",{userId:coach.id,home:closed,centers:[]})).status,403,"coach tidak bisa mengatur aksesnya sendiri");
  assert.equal((await api("accessories","GET")).status,403);
  await login("owner@tidigo.test");
  assert.equal((await api("centers","PUT","",{userId:coach.id,home,centers:[extra,home,extra]})).status,200);
  assert.equal((await api("centers","PUT","",{userId:coach.id,home:null,centers:[extra]})).status,400);
  assert.equal((await api("centers","PUT","",{userId:coach.id,home,centers:["TIDAK ADA"]})).status,409);
  assert.equal((await api("centers","PUT","",{userId:admin.id,home,centers:[]})).status,409);
  const people=(await centerDirectory(admin)).coaches;
  assert.deepEqual(Array.from(people,c=>[c.name,c.branch,Array.from(c.centers)]),[["bebas",null,[]],["coach",home,[extra]]]);
  assert.ok((await load("audit-db").listAuditEvents()).some(e=>e.action==="COACH_ACCESS_UPDATED" && e.entityId===coach.id && e.after.home===home));

  assert.deepEqual(Array.from((await centerDirectory(coach)).branches,b=>b.name),[home,extra],"center utama terbuka pertama");
  const use=branch=>saveCenter(centerCommand({id:id(),branch,action:"use",label:"NFC",reason:"REGULAR",quantity:1,note:"Kelas Senin"},coach),coach);
  await use(home); await use(extra);
  assert.equal((await centerDetail(extra,coach)).stock[0].quantity,8);
  await assert.rejects(use(closed),/CENTER_ACCESS/); await assert.rejects(centerDetail(closed,coach),/CENTER_ACCESS/);
  const board=await readPrinting(coach,null);
  assert.equal(board.branch,home); assert.deepEqual(Array.from(board.centers,c=>c.name),[extra,home]);
  await assert.rejects(readPrinting(coach,closed),/tidak tersedia/);
  await assert.rejects(writePrinting(coach,{id:id(),branch:closed,revision:0,action:"plate",printerId:id(),students:"M",project:"P",minutes:10,afterClass:false,session:"",note:"",ready:Date.now(),classEnd:Date.now()}),/tidak tersedia/);

  await login(coach.email);
  const own=await (await api("accessories","GET")).json();
  assert.equal(own.branch,home); assert.deepEqual(own.branches,[extra,home]);
  assert.equal((await api("accessories","GET",at(closed))).status,403);
  const damage=branch=>({id:id(),branch,kind:"move",reason:"DAMAGE",label:"NFC",quantity:1,note:"Rusak"});
  assert.equal((await api("accessories","POST","",damage(extra))).status,201);
  assert.equal((await api("accessories","POST","",damage(closed))).status,403);
  const order=branch=>({id:id(),action:"submit",branch,purpose:"WORKSHOP",category:"ACCESSORY",label:"NFC",quantity:2,note:"Kelas",neededOn:load("procurement-data").earliestProcurementDate()});
  assert.equal((await api("procurement","POST","",order(extra))).status,201);
  assert.equal((await api("procurement","POST","",order(closed))).status,403);
  assert.equal((await api("procurement","POST","",order("CENTER KARANGAN"))).status,403);
  assert.equal((await db.query("select 1 from accessory_branches where name='CENTER KARANGAN'")).rows.length,0);
  let page=await (await api("procurement","GET")).json();
  assert.deepEqual([page.centers,page.rows.map(r=>r.branch)],[[extra,home],[extra]]);

  // Setiap center punya warna tetap yang sama di semua halaman dan untuk semua akun.
  const colors=async actor=>Object.fromEntries(Array.from((await centerDirectory(actor)).branches,b=>[b.name,b.color]));
  const all=await colors(admin), mine=await colors(coach);
  assert.equal(new Set(Object.values(all)).size,Object.keys(all).length);
  assert.deepEqual([mine[home],mine[extra]],[all[home],all[extra]]);
  assert.ok((await readPrinting(coach,null)).centers.every(c=>c.color===all[c.name]));
  assert.ok(page.rows.every(r=>r.centerColor===all[r.branch]));
  await saveCenter(centerCommand({id:id(),branch:"AAA CENTER BARU",action:"create"},admin),admin);
  const later=await colors(admin);
  assert.ok(Object.keys(all).every(name=>later[name]===all[name])); assert.ok(!Object.values(all).includes(later["AAA CENTER BARU"]));

  await access(admin,coach.id,home);
  await assert.rejects(use(extra),/CENTER_ACCESS/);
  page=await (await api("procurement","GET")).json(); assert.deepEqual([page.centers,page.rows],[[home],[]]);
  await access(admin,coach.id,null);
  assert.equal((await centerDirectory(coach)).branches.length,0); assert.equal((await centerDirectory(free)).branches.length,0);
  assert.equal((await centerDirectory(admin)).branches.filter(b=>[home,extra,closed].includes(b.name)).length,3);
});

test("attention list has one row per item, shortages first", () => {
  const {classNeeds,attentionRows}=load("center-data"), {filamentColor}=load("filament-color");
  const accessory=(label,quantity)=>({kind:"accessory",key:label.toLowerCase(),label,code:"",color:"",quantity,status:""});
  const need=(kind,label,workshop,regular)=>({kind,key:label.toLowerCase(),label,workshop,regular});
  const rows=classNeeds({stock:[accessory("NFC",0),accessory("Switch",37),accessory("Tali",10),accessory("Baut",5),accessory("Ring Besi Biru",3)],linkedRows:[],
    snapshot:{spools:[{brand:"eSun",color:"Hitam",grams:600},{brand:"eSun",color:"Hitam",grams:100},{brand:"eSun",color:"Merah",grams:499}]},
    needs:[need("accessory","Ring Besi",20,0),need("accessory","Switch",30,null),need("accessory","Lem",2,null)]});
  const low=[{key:"tali",actor:"Coach A",at:"2026-12-23T00:00:00Z"},{key:"nfc",actor:"Coach A",at:"2026-12-23T00:00:00Z"}];
  assert.deepEqual(Array.from(attentionRows(rows,low),r=>[r.need.label,r.need.short,r.reporter]),
    [["Lem",2,null],["Ring Besi",17,null],["NFC",0,"Coach A"],["Baut",0,null],["Tali",0,"Coach A"],["Merah",0,null]]);
  assert.deepEqual(["Sky Blue","Cokelat","Coklat","Oranye","Oak (Hijau)","Tembus"].map(filamentColor),["#6fb7e8","#7b4a2c","#7b4a2c","#f0862a","#8b8f52",null]);
});

test("ring colours are one class need while stock and recap stay per item", async () => {
  const admin=(await owner()).user, branch="CENTER RING", id=nodeCrypto.randomUUID;
  const {saveCenter,centerDetail,centerDirectory}=load("center-db"), {centerCommand}=load("center-input"), {classNeeds,recapRows,recapWeek,needLabel}=load("center-data");
  const post=(action,data={})=>saveCenter(centerCommand({id:id(),branch,action,...data},admin),admin);
  const read=async()=>{const detail=await centerDetail(branch,admin);return {detail,rows:classNeeds(detail)};};
  const pick=(rows,key)=>rows.find(r=>r.key===key);
  assert.deepEqual(["Ring Besi (Hijau)","ring besi · Pink","Ring Besi","Ring 3D Print Pink","Ring dari 3D Print","Tali Ring Kain","Ring Besitua"].map(needLabel),["Ring Besi","Ring Besi","Ring Besi","Ring 3D","Ring 3D","Tali Ring Kain","Ring Besitua"]);
  await post("create");
  for(const [label,quantity] of [["Ring 3D Print Hijau",17],["Ring 3D Print Pink",10],["Ring Besi (Hijau)",7],["Ring Besi Hijau",5],["Ring Besi Biru",2],["Tali Ring Kain",10]]) await post("manageItem",{mode:"add",kind:"accessory",label,quantity});
  let {detail,rows}=await read();
  assert.deepEqual(Array.from(rows,r=>[r.label,r.stock,r.items]),[["Ring 3D",27,2],["Ring Besi",14,3],["Tali Ring Kain",10,1]]);
  // Angka lama per warna tidak hilang, lalu digantikan satu angka gabungan.
  for(const [key,label,workshop,regular] of [["ring besi biru","Ring Besi Biru",4,null],["ring besi hijau","Ring Besi Hijau",6,3]]) await db.query("insert into center_needs(branch,kind,item_key,label,workshop,regular) values($1,'accessory',$2,$3,$4,$5)",[branch,key,label,workshop,regular]);
  assert.deepEqual([pick((await read()).rows,"ring besi").workshop,pick((await read()).rows,"ring besi").regular],[10,3]);
  await post("need",{kind:"accessory",label:"Ring Besi",workshop:20,regular:null});
  await post("need",{kind:"accessory",label:"Ring 3D Print Ungu",workshop:25,regular:null});
  ({detail,rows}=await read());
  assert.equal(rows.length,3);
  assert.deepEqual([pick(rows,"ring besi").workshop,pick(rows,"ring besi").short,pick(rows,"ring 3d").status],[20,6,"ENOUGH"]);
  await post("low",{key:"ring besi"});
  assert.deepEqual(Array.from((await read()).detail.low,l=>l.key),["ring besi"]);
  assert.equal((await centerDirectory(admin)).branches.find(b=>b.name===branch).low,1);
  await post("manageItem",{mode:"remove",kind:"accessory",key:"ring besi biru",oldLabel:"Ring Besi Biru",oldQuantity:2,label:"Ring Besi Biru",quantity:2});
  ({detail,rows}=await read());
  assert.deepEqual([pick(rows,"ring besi").stock,pick(rows,"ring besi").workshop],[12,20]);
  const recap=recapRows(detail,rows);
  assert.deepEqual(Array.from(recap,r=>[r.label,r.stock]),[["Ring 3D Print Hijau",17],["Ring 3D Print Pink",10],["Ring Besi (Hijau)",7],["Ring Besi Hijau",5],["Tali Ring Kain",10]]);
  await post("recap",{week:recapWeek().start,items:Array.from(recap,r=>({key:r.key,book:r.stock,physical:r.stock-1,workshop:1,regular:0}))});
  assert.equal(pick((await read()).rows,"ring besi").stock,10);
  const added=id(); await db.query("insert into accessory_commands(id,branch,actor_id,actor_name,payload) values($1,$2,$3,'Admin','{\"kind\":\"move\"}')",[added,branch,admin.id]);
  await db.query("select tidigo_accessory_post($1,$2,'Ring Besi Hijau','IN',5,'Kiriman uji',null,null)",[added,branch]);
  assert.equal((await read()).detail.low.length,0,"kiriman warna apa pun menutup laporan gabungan");
});

test("weekly recap turns remaining stock into class usage once per center and week", async () => {
  const {recapWeek,classNeeds}=load("center-data");
  for(const [now,start] of [["2026-12-22T03:00:00Z","2026-12-14"],["2026-12-25T16:59:00Z","2026-12-14"],["2026-12-25T17:00:00Z","2026-12-21"],["2026-12-27T10:00:00Z","2026-12-21"],["2026-12-27T17:00:00Z","2026-12-21"]])
    assert.equal(recapWeek(new Date(now)).start,start,now);
  const admin=(await owner()).user, branch="CENTER REKAP", id=nodeCrypto.randomUUID;
  const {saveCenter,centerDetail,centerDirectory}=load("center-db"), {centerCommand}=load("center-input");
  const coach=await addUser(admin,"rekap@tidigo.test"), outsider=await addUser(admin,"luar@tidigo.test");
  const post=(action,data={},actor=admin,key=id())=>saveCenter(centerCommand({id:key,branch,action,...data},actor),actor);
  const read=()=>centerDetail(branch,admin), week=recapWeek().start;
  await post("create"); await access(admin,coach.id,branch);
  for(const [label,quantity] of [["Switch",40],["Ring",17],["NFC",8],["Tali",4]]) await post("manageItem",{mode:"add",kind:"accessory",label,quantity});
  await post("need",{kind:"accessory",label:"Ring",workshop:5,regular:5});
  await post("low",{key:"nfc"},coach);
  assert.deepEqual(Array.from((await read()).low,l=>l.key),["nfc"]);
  assert.equal((await centerDirectory(admin)).branches.find(b=>b.name===branch).low,1);
  await assert.rejects(post("low",{key:"tidak ada"},coach),/ACCESSORY_UNKNOWN_ITEM/);

  const item=(key,book,physical,workshop,regular)=>({key,book,physical,workshop,regular});
  const items=[item("switch",40,37,3,0),item("ring",17,12,3,2),item("nfc",8,8,0,0),item("tali",4,6,0,0)];
  assert.throws(()=>centerCommand({id:id(),branch,action:"recap",week,items:[item("switch",40,37,1,1)]},coach),/Pembagian/);
  assert.throws(()=>centerCommand({id:id(),branch,action:"recap",week:"2020-01-06",items},coach),/sudah berganti/);
  assert.throws(()=>centerCommand({id:id(),branch,action:"recap",week,items:[items[0],items[0]]},coach),/dua kali/);
  await assert.rejects(post("recap",{week,items},outsider),/CENTER_ACCESS/);
  await assert.rejects(post("recap",{week,items:items.slice(1)},coach),/CENTER_RECAP_STALE/);
  await assert.rejects(post("recap",{week,items:[item("switch",39,37,2,0),...items.slice(1)]},coach),/CENTER_RECAP_STALE/);
  assert.equal((await read()).recap,null);
  const key=id(); await post("recap",{week,items},coach,key); await post("recap",{week,items},coach,key);

  const done=await read(), stock=Object.fromEntries(done.stock.map(s=>[s.key,s.quantity]));
  assert.deepEqual(stock,{nfc:8,ring:12,switch:37,tali:4});
  assert.deepEqual([done.recap.week,done.recap.actor],[week,coach.name]);
  const used=Array.from(done.history.filter(h=>h.delta<0),h=>[h.label,h.reason,h.delta]).sort();
  assert.deepEqual(used,[["Ring","REGULAR",-2],["Ring","WORKSHOP",-3],["Switch","WORKSHOP",-3]]);
  assert.match(done.history.find(h=>h.delta<0).note,/^Rekap mingguan /);
  assert.deepEqual(Array.from(done.counts,c=>[c.label,c.book,c.physical,c.state]),[["Tali",4,6,"PENDING"]]);
  await post("review",{countId:done.counts[0].id,approve:true});
  assert.equal((await read()).stock.find(s=>s.key==="tali").quantity,6);
  await assert.rejects(post("recap",{week,items:[item("switch",37,37,0,0),item("ring",12,12,0,0),item("nfc",8,8,0,0),item("tali",6,6,0,0)]},admin),/CENTER_WEEK_DONE/);
  assert.equal(classNeeds(done).find(n=>n.key==="ring").stock,12);
  await post("low",{key:"nfc",active:false},coach);
  assert.equal((await read()).low.length,0);
  await post("low",{key:"tali"},coach);
  await db.query("update accessory_balances set quantity=0 where branch=$1 and item_key='tali'",[branch]);
  const added=id(); await db.query("insert into accessory_commands(id,branch,actor_id,actor_name,payload) values($1,$2,$3,'Admin','{\"kind\":\"move\"}')",[added,branch,admin.id]);
  await db.query("select tidigo_accessory_post($1,$2,'Tali','IN',5,'Kiriman uji',null,null)",[added,branch]);
  assert.equal((await read()).low.length,0,"kiriman menutup laporan hampir habis");
});
test("unlabelled spools are charged before use with their class", async () => {
  const admin=(await owner()).user, branch="CENTER GULUNGAN", id=nodeCrypto.randomUUID;
  const {saveCenter,centerDetail}=load("center-db"), {centerCommand}=load("center-input");
  const coach=await addUser(admin,"gulungan@tidigo.test");
  const post=(action,data={},actor=admin)=>saveCenter(centerCommand({id:id(),branch,action,...data},actor),actor);
  await post("create"); await access(admin,coach.id,branch);
  await post("filamentOpening",{day:"2026-12-09",spools:[{brand:"Elegoo",color:"Hitam",grams:900},{brand:"Elegoo",color:"Biru",grams:100.5}]});
  const {codes}=await centerDetail(branch,admin);
  assert.equal(codes.length,2); for(const code of codes) assert.match(code,/^[0-9A-F]{4}$/);
  const use=(row,color,book,grams,purpose)=>({row,brand:"Elegoo",color,book,grams,purpose,note:"Sesi 4",code:codes[row-1]??"0000"});
  // Coach wajib scan: tanpa kode, atau dengan kode gulungan lain, stok tidak berubah.
  const bare={...use(1,"Hitam",900,5,"REGULAR"),code:undefined}, wrong=codes[0]==="0000"?"1111":"0000";
  await assert.rejects(async()=>post("spool",bare,coach),/Scan label gulungan dahulu/);
  await assert.rejects(post("spool",{...bare,code:wrong},coach),/CENTER_SCAN/);
  assert.equal((await centerDetail(branch,coach)).snapshot.spools[0].grams,900);
  await post("spool",use(1,"Hitam",900,40.25,"WORKSHOP"),coach);
  await post("spool",use(1,"Hitam",859.75,9.75,"REGULAR"),coach);
  await post("spool",use(2,"Biru",100.5,100.5,"NON_CLASS"),coach);
  await assert.rejects(post("spool",use(1,"Hitam",900,10,"REGULAR"),coach),/CENTER_STALE/);
  await assert.rejects(post("spool",use(9,"Hitam",900,10,"REGULAR"),admin),/CENTER_STALE/);
  assert.throws(()=>centerCommand({id:id(),branch,action:"spool",...use(1,"Hitam",850,851,"REGULAR")},coach),/melebihi/);
  assert.throws(()=>centerCommand({id:id(),branch,action:"spool",...use(1,"Hitam",850,5,"LAIN")},coach),/Workshop, Reguler/);
  const code=(await stock(admin)).code; await post("link",{code,row:2});
  await assert.rejects(post("spool",use(2,"Biru",10,1,"REGULAR"),coach),/CENTER_STALE/);
  const detail=await centerDetail(branch,coach);
  assert.deepEqual(Array.from(detail.codes),Array.from(codes),"kode label tetap sama setelah gulungan dipakai");
  assert.deepEqual(Array.from(detail.snapshot.spools,s=>s.grams),[850,0]);
  assert.deepEqual(Array.from(detail.history.filter(h=>h.reason==="SPOOL_USED"),h=>[h.note,h.delta,h.balance]).sort((a,b)=>b[2]-a[2]),
    [["Workshop · Sesi 4",-40.25,859.75],["Reguler · Sesi 4",-9.75,850],["Nonkelas · Sesi 4",-100.5,0]]);
});
test("received filament becomes center spools and stays out of TIGOLAB stock", async () => {
  const admin=(await owner()).user, branch="CENTER TERIMA", id=nodeCrypto.randomUUID;
  const {parseProcurement}=load("procurement-input"), {saveProcurement}=load("procurement-db"), {centerDetail,saveCenter}=load("center-db"), {centerCommand}=load("center-input");
  const proc=(action,data,key=id())=>saveProcurement(parseProcurement({id:key,action,...data},admin),admin);
  const requestId=id(), before=(await db.query("select count(*)::int n from inventory_items")).rows[0].n;
  await proc("submit",{branch,label:"PLA Merah",purpose:"REGULAR",category:"FILAMENT",unit:"spool",quantity:3,note:"Kelas uji",neededOn:load("procurement-data").earliestProcurementDate()},requestId);
  await proc("ship",{requestId}); // Pengajuan Owner langsung disetujui.
  await assert.rejects(proc("receive",{requestId,quantity:1}),/merek, warna/);
  assert.throws(()=>parseProcurement({id:id(),action:"receive",requestId,quantity:1,brand:"Elegoo",color:"Merah",grams:0},admin),/berat per gulungan/);
  const spool={brand:"Elegoo",color:"Merah",grams:1000}, key=id();
  await proc("receive",{requestId,quantity:2,...spool},key); await proc("receive",{requestId,quantity:2,...spool},key);
  await proc("receive",{requestId,quantity:1,brand:"Indocart",color:"Merah",grams:750.5});
  await assert.rejects(proc("receive",{requestId,quantity:1,...spool}),/sudah berubah/);
  await saveCenter(centerCommand({id:id(),branch,action:"spool",row:2,...spool,book:1000,grams:100,purpose:"REGULAR",note:"Sesi 1"},admin),admin);
  const detail=await centerDetail(branch,admin);
  assert.deepEqual(Array.from(detail.snapshot.spools,s=>[s.brand,s.color,s.grams]),[["Elegoo","Merah",1000],["Elegoo","Merah",900],["Indocart","Merah",750.5]]);
  assert.deepEqual(Array.from(detail.history.filter(h=>h.reason==="SPOOL_RECEIVED"),h=>[h.label,h.delta]).sort(),[["Gulungan 1 · Elegoo Merah",1000],["Gulungan 2 · Elegoo Merah",1000],["Gulungan 3 · Indocart Merah",750.5]]);
  assert.equal((await db.query("select count(*)::int n from inventory_items")).rows[0].n,before);
});
test("center CRUD handles manual and registered filament, accessories and products", async () => {
  const actor=(await owner()).user, branch="CRUD TEST";
  const {centerCommand}=load("center-input"), {saveCenter,centerDetail,centerDirectory}=load("center-db");
  const post=(action,values={})=>saveCenter(centerCommand({id:nodeCrypto.randomUUID(),branch,action,...values},actor),actor);
  await post("create");
  for(const kind of ["accessory","product","manual"]){
    const cmd={kind,label:"Test item",color:"Pink",quantity:7};
    await post("manageItem",{...cmd,mode:"add"});
    const old={key:kind==="manual"?1:"test item",oldLabel:cmd.label,oldColor:cmd.color,oldQuantity:7};
    await post("manageItem",{...cmd,...old,mode:"edit",label:"Updated",quantity:5});
    await assert.rejects(post("manageItem",{...cmd,...old,mode:"remove"}),/CENTER_STALE/);
    const updated=await centerDetail(branch,actor);
    if(kind==="manual")assert.equal(updated.snapshot.spools[0].grams,5);
    else assert.equal(updated.stock.find(s=>s.kind===kind&&s.label==="Updated").quantity,5);
    await post("manageItem",{...cmd,...old,key:kind==="manual"?1:"updated",oldLabel:"Updated",oldQuantity:5,mode:"remove"});
    assert.equal((await centerDetail(branch,actor)).stock.filter(s=>s.kind===kind).length,0);
  }
  const item=await stock(actor);
  await post("link",{code:item.code});
  let row=(await centerDetail(branch,actor)).stock.find(s=>s.kind==="filament");
  await post("manageItem",{mode:"edit",kind:"filament",key:row.key,oldLabel:row.label,oldColor:row.color,
    oldQuantity:row.quantity,label:"Updated PLA",color:"Red",quantity:333});
  await post("manageItem",{mode:"remove",kind:"filament",key:row.key,oldLabel:"Updated PLA",oldColor:"Red",oldQuantity:333});
  const summary=(await centerDirectory(actor)).branches.find(b=>b.name===branch);
  assert.deepEqual([summary.grams,summary.unlinked,summary.units,summary.productItems],[0,0,0,0]);
});

test("center management moves open shipments on archive without posting a receipt", async () => {
  const actor=(await owner()).user;
  const {centerCommand}=load("center-input"), {saveCenter,centerDirectory,centerDetail}=load("center-db");
  const {parseProcurement}=load("procurement-input"), {saveProcurement}=load("procurement-db");
  const source="DUPLICATE CENTER", target="TARGET CENTER", uuid=()=>nodeCrypto.randomUUID();
  const write=(branch,action,fields={})=>saveCenter(centerCommand({branch,action,id:uuid(),...fields},actor),actor);
  await write(source,"create"); await write(target,"create");
  await write(target,"rename",{label:"Center Utama"});
  const requestId=uuid();
  const order=(action,fields={})=>saveProcurement(parseProcurement({id:uuid(),requestId,action,note:"Kirim ke center",...fields},actor),actor);
  await order("submit",{id:requestId,branch:source,label:"Produk A",purpose:"REGULAR",category:"PRODUCT",quantity:3,neededOn:load("procurement-data").earliestProcurementDate()});
  await order("ship");
  await assert.rejects(write(source,"archive"),/CENTER_PENDING/);
  const id=uuid(); await write(source,"archive",{destination:target,id});
  await write(source,"archive",{destination:target,id});
  const directory=await centerDirectory(actor);
  assert.equal(directory.branches.some(b=>b.name===source),false);
  assert.equal(directory.branches.find(b=>b.name===target).displayName,"Center Utama");
  const detail=await centerDetail(target,actor);
  assert.equal(detail.shipping,1); assert.equal(detail.stock.length,0);
  await order("receive",{quantity:3});
  assert.equal((await centerDetail(target,actor)).stock[0].quantity,3);
  await assert.rejects(write(target,"archive"),/CENTER_IN_USE/);
});

test("center products keep separate balances, reviewed counts and idempotent procurement receipts", async () => {
  const admin=(await owner()).user, coach=await addUser(admin);
  const {saveCenter,centerDetail,centerDirectory}=load("center-db"), {centerCommand}=load("center-input");
  const branch="PRODUCT CENTER A", other="PRODUCT CENTER B", label="Training Kit", uuid=()=>nodeCrypto.randomUUID();
  const post=(action, fields={}, actor=admin) => saveCenter(centerCommand({id:uuid(),branch,action,...fields},actor),actor);
  const move=(reason,quantity,fields={},actor=admin)=>post("product",{label,reason,quantity,note:"Kegiatan center",...fields},actor);
  await post("create"); await post("create",{branch:other}); await access(admin,coach.id,branch);
  const first=uuid();
  await move("PRODUCT_OPEN",7,{id:first}); await move("PRODUCT_OPEN",7,{id:first});
  await assert.rejects(move("PRODUCT_OPEN",3),/PRODUCT_ALREADY_OPEN/);
  await assert.rejects(move("PRODUCT_OUT",8),/PRODUCT_SHORT/);
  await assert.rejects(move("PRODUCT_OUT",1,{branch:other},coach),/CENTER_ACCESS/);
  assert.throws(()=>move("PRODUCT_IN",3,{},coach),/Admin Stok/);
  const count=uuid();
  await post("count",{id:count,kind:"product",key:label,book:7,physical:4,note:"Hitung fisik"},coach);
  await move("PRODUCT_OUT",2,{},coach);
  await assert.rejects(post("review",{countId:count,approve:true}),/CENTER_STALE/);
  const counted=uuid();
  await post("count",{id:counted,kind:"product",key:label,book:5,physical:4,note:"Hitung ulang"},coach);
  await post("review",{countId:counted,approve:true});
  const requestId=uuid(), {saveProcurement}=load("procurement-db"), {parseProcurement}=load("procurement-input");
  const proc=(action,fields={})=>saveProcurement(parseProcurement({id:uuid(),requestId,action,note:"Kirim ke center",...fields},admin),admin);
  await proc("submit",{id:requestId,branch,label,purpose:"REGULAR",category:"PRODUCT",quantity:4,neededOn:load("procurement-data").earliestProcurementDate()});
  await proc("ship");
  const receipt=uuid(); await proc("receive",{id:receipt,quantity:1}); await proc("receive",{id:receipt,quantity:1}); await proc("receive",{quantity:3});
  const state=await centerDetail(branch,coach);
  assert.equal(state.stock.length,1); assert.equal(state.stock[0].kind,"product"); assert.equal(state.stock[0].quantity,8);
  assert.equal(state.history.length,5);
  assert.equal((await centerDirectory(coach)).branches[0].productUnits,8);
  assert.equal((await centerDetail(other,admin)).stock.length,0);
});

test("branch opening is recorded once; only a confirmed movement explains a decrease", async () => {
  const admin = await owner();
  jar.set(auth.sessionCookie, admin.token);
  const route = load("src/app/api/v1/accessories/route.ts");
  const matching = load("accessory-data");
  const items = [["Ring besi · Pink",11],["Switch",24],["NFC",5],["Ring dari 3D Print",7],["Keychain +Rp5.000",14],["Tali Montessori",16]].map(([label, quantity]) => ({ label, quantity }));
  const path = "/api/v1/accessories", branch = "CABANG LATIHAN";
  const send = (body) => route.POST(request(path, "POST", { id: nodeCrypto.randomUUID(), branch, ...body }));
  const branchUrl = `${path}?branch=${encodeURIComponent(branch)}`;
  const state = async () => (await route.GET(request(branchUrl))).json();
  assert.equal((await state()).ready, false);
  const open = { kind: "setup", id: nodeCrypto.randomUUID(),
    items, report: { longCount: 13, shortCount: 5, note: "Cek rak B" } };
  assert.equal((await send(open)).status, 201);
  assert.equal((await send(open)).status, 201);
  assert.equal((await send({ ...open, id: nodeCrypto.randomUUID() })).status, 409);
  let data = await state();
  assert.equal(data.stock.reduce((sum, row) => sum + row.quantity, 0), 77);
  assert.equal(data.report.longCount + data.report.shortCount, 18);
  assert.equal(data.ledger.length, 6);
  assert.ok(data.ledger.every(row => row.reason === "OPEN"));
  const move = { kind: "move", reason: "CLASS8", label: "NFC", quantity: 4, note: "Sesi uji, kelas A", actorName: "Nama dari form" };
  const id = nodeCrypto.randomUUID();
  assert.equal((await send({ ...move, id })).status, 201);
  assert.equal((await send({ ...move, id })).status, 201);
  assert.equal((await send({ ...move, id, quantity: 1 })).status, 409);
  assert.equal((await send(move)).status, 409);
  assert.equal((await send({ ...move, quantity: 0 })).status, 400);
  assert.equal((await send({ ...move, quantity: 1.5 })).status, 400);
  assert.equal((await send({ ...move, note: "" })).status, 400);
  assert.equal((await send({ ...move, quantity: 1, branch: "CABANG UJI KOSONG" })).status, 409);
  data = await state();
  const row = data.ledger.find(row => row.reason === "CLASS8");
  assert.deepEqual([row.actor, row.note, row.delta, row.after, row.after-row.delta], ["Owner", move.note, -4, 1, 5]);
  assert.equal(data.ledger.length, 7);
  assert.equal(data.stock.find(row => row.label === "Ring besi · Pink").quantity, 11);
  assert.equal(matching.summarizeUsage(data.ledger)[0].units, 4);
  assert.match(matching.branchSummary(branch, data, matching.jakartaDay(), matching.jakartaDay()), /NFC — 4 unit untuk Workshop 8 sesi/);
  const empty = await (await route.GET(request(`${branchUrl}&from=2020-01-01&to=2020-01-01`))).json();
  assert.equal(empty.ledger.length, 0);
  assert.equal(empty.stock.find(row => row.label === "NFC").quantity, 1);
  // A second writer cannot spend the final unit again, even when the two requests overlap.
  const finalUnit = { ...move, reason: "SALE", quantity: 1, note: "Penjualan NFC" };
  const competing = await Promise.all([send(finalUnit), send(finalUnit)]);
  assert.deepEqual(competing.map(response => response.status).sort(), [201, 409]);
  assert.equal((await state()).stock.find(item => item.label === "NFC").quantity, 0);
});

test("accessory requests, partial deliveries, physical counts, reports and coach access preserve branch balances", async () => {
  const admin = await owner();
  const coach = await addUser(admin.user);
  const path = "/api/v1/accessories", branch = "Cabang Uji";
  const route = load("src/app/api/v1/accessories/route.ts");
  const send = (body) => route.POST(request(path, "POST", { id: nodeCrypto.randomUUID(), branch, ...body }));
  const state = async () => (await route.GET(request(`${path}?branch=${encodeURIComponent(branch)}`))).json();
  assert.equal((await route.GET(request(path))).status, 401);
  assert.equal((await send({})).status, 401);
  jar.set(auth.sessionCookie, admin.token);
  const report = { longCount: 8, shortCount: 2, note: "Menunggu warna lain." };
  const setup = { kind: "setup", items: [{ label: "Ring · Pink", quantity: 6 }], report };
  assert.equal((await send(setup)).status, 201);
  const originalReport = (await state()).report;
  await login(coach.email);
  assert.equal((await send({ kind: "move", reason: "DAMAGE", label: "Ring · Pink", quantity: 1, note: "Tanpa akses" })).status, 403);
  await access(admin.user, coach.id, "Cabang Uji");
  assert.equal((await send({ ...setup, branch: "Lainnya" })).status, 403);
  assert.equal((await send({ kind: "move", reason: "IN", label: "Ring · Biru", quantity: 2, note: "Barang datang" })).status, 403);
  const need = { id: nodeCrypto.randomUUID(), kind: "need", label: "Ring · Biru", quantity: 4, note: "Pengambilan menunggu warna biru", neededOn: load("procurement-data").earliestProcurementDate() };
  assert.equal((await send(need)).status, 201);
  assert.equal((await state()).stock.length, 1);
  assert.equal((await send({ kind: "move", reason: "DAMAGE", label: "Ring · Pink", quantity: 1, note: "Pengait rusak" })).status, 201);
  const ownHistory = (await state()).ledger;
  assert.equal(ownHistory.length, 1);
  assert.equal(ownHistory[0].actor, coach.name);
  jar.set(auth.sessionCookie, admin.token);
  const delivery = { kind: "move", reason: "IN", label: need.label, requestId: need.id, quantity: 2, note: "Surat jalan 01" };
  assert.equal((await send(delivery)).status, 201);
  assert.equal((await send({ ...delivery, label: "Ring · Pink" })).status, 409);
  assert.equal((await send({ ...delivery, quantity: 4 })).status, 409);
  assert.equal((await state()).needs[0].received, 2);
  assert.equal((await send(delivery)).status, 201);
  let data = await state();
  assert.equal(data.needs[0].received, 4);
  assert.equal(data.stock.find(row => row.label === need.label).quantity, 4);
  const count = { kind: "move", reason: "COUNT", label: "Ring · Pink", quantity: 0, expected: 6, note: "Hitung ulang laci" };
  assert.equal((await send(count)).status, 409);
  assert.equal((await send({ ...count, expected: 5 })).status, 201);
  const updated = { kind: "report", previousReport: originalReport.id, report: { ...report, longCount: 20, note: "Sudah diambil." } };
  assert.equal((await send(updated)).status, 201);
  assert.equal((await send(updated)).status, 409);
  data = await state();
  assert.equal(data.report.longCount, 20);
  assert.equal(data.stock.find(row => row.label === "Ring · Pink").quantity, 0);
  assert.equal(data.ledger.length, 5);
  assert.equal((await route.GET(request(`${path}?from=2026-02-31&to=2026-03-07`))).status, 400);
});

test("H-14 uses Jakarta calendar dates across midnight, New Year and leap day", async () => {
  const { earliestProcurementDate, procurementLeadDays } = load("procurement-data");
  await load("accessory-db").ensureAccessorySchema();
  for (const [instant, earliest, tooSoon] of [
    ["2026-12-17T16:59:59Z", "2026-12-31", "2026-12-30"],
    ["2026-12-17T17:00:00Z", "2027-01-01", "2026-12-31"],
    ["2028-02-15T04:00:00Z", "2028-02-29", "2028-02-28"],
  ]) {
    assert.equal(earliestProcurementDate(new Date(instant)), earliest);
    const check = day => db.query("select tidigo_procurement_due($1::date,$2::timestamptz,$3::integer)::text as day", [day, instant, procurementLeadDays]);
    assert.equal((await check(earliest)).rows[0].day, earliest);
    await assert.rejects(check(tooSoon), /PROCUREMENT_LEAD_TIME/);
  }
});

test("both request routes require H-14, roll back rejected submissions and accept a corrected retry", async () => {
  const root = await owner(); jar.set(auth.sessionCookie, root.token);
  const branch = "CENTER UJI H14";
  const send = (api, body) => load(`src/app/api/v1/${api}/route.ts`).POST(request(`/api/v1/${api}`, "POST", { branch, ...body }));
  assert.equal((await send("accessories", { id: nodeCrypto.randomUUID(), kind: "setup", items: [{ label: "Pengait uji", quantity: 0 }], report: { longCount: null, shortCount: null, note: "" } })).status, 201);
  const coach = await addUser(root.user);
  await access(root.user, coach.id, branch);
  await login(coach.email);
  const { rows: [dates] } = await db.query("select (d + 13)::text as early, (d + 14)::text as allowed from (select (now() at time zone 'Asia/Jakarta')::date as d) calendar");
  for (const api of ["procurement", "accessories"]) {
    const body = { id: nodeCrypto.randomUUID(), label: "Pengait uji", quantity: 2, note: "Persiapan kelas",
      ...(api === "procurement" ? { action: "submit", purpose: "WORKSHOP", category: "ACCESSORY" } : { kind: "need" }) };
    for (const neededOn of [undefined, "", dates.early, "2020-01-01", "2026-02-30"]) {
      const response = await send(api, { ...body, neededOn });
      assert.equal(response.status, 400);
      assert.match((await response.json()).message, /H-14|Tanggal kebutuhan tidak valid/);
    }
    assert.equal((await db.query("select id from accessory_commands where id=$1", [body.id])).rows.length, 0);
    assert.equal((await send(api, { ...body, neededOn: dates.allowed })).status, 201);
    assert.equal((await send(api, { ...body, neededOn: dates.allowed })).status, 201);
    assert.equal((await db.query("select needed_on::text as day from accessory_needs where id=$1", [body.id])).rows[0].day, dates.allowed);
  }
});

test("procurement follows center approval, dispatch and partial receipt with one shared stock ledger", async () => {
  const root = await owner();
  const coach = await addUser(root.user, "pemohon@tidigo.test");
  const other = await addUser(root.user, "lain@tidigo.test");
  const admin = await addUser(root.user, "pusat@tidigo.test", "ADMIN");
  const branch = "CENTER UJI PENGADAAN", path = "/api/v1/procurement";
  const route = load("src/app/api/v1/procurement/route.ts"), accessories = load("src/app/api/v1/accessories/route.ts");
  const send = (body) => route.POST(request(path, "POST", { id: nodeCrypto.randomUUID(), ...body }));
  const page = async (query = "") => (await route.GET(request(path + "?branch=" + encodeURIComponent(branch) + query))).json();
  const stock = async () => (await accessories.GET(request("/api/v1/accessories?branch=" + encodeURIComponent(branch)))).json();
  const acc = (body) => accessories.POST(request("/api/v1/accessories", "POST", { id: nodeCrypto.randomUUID(), branch, ...body }));
  assert.equal((await route.GET(request(path))).status, 401);
  await load("center-db").saveCenter(load("center-input").centerCommand({ id: nodeCrypto.randomUUID(), branch, action: "create" }, root.user), root.user);
  for (const member of [coach, other]) await access(root.user, member.id, branch);
  await login(coach.email);
  const id = nodeCrypto.randomUUID();
  const order = { id, action: "submit", branch: "center  uji pengadaan", purpose: "WORKSHOP", category: "ACCESSORY", label: "Pengait biru", quantity: 5, note: "Proyek uji A", neededOn: load("procurement-data").earliestProcurementDate() };
  assert.equal((await send(order)).status, 201);
  assert.equal((await send(order)).status, 201);
  assert.equal((await send({ ...order, quantity: 6 })).status, 409);
  assert.equal((await send({ ...order, neededOn: "2027-02-31" })).status, 400);
  assert.equal((await send({ action: "approve", requestId: id })).status, 403);
  assert.equal((await send({ action: "receive", requestId: id, quantity: 1 })).status, 409);
  assert.equal((await stock()).ready, false);
  const [row] = (await page("&status=SUBMITTED")).rows;
  assert.equal(row.branch, branch);
  assert.equal(row.actor, coach.name);
  assert.equal(row.neededOn, order.neededOn);
  await login(other.email);
  assert.equal((await page()).rows.length, 0);
  assert.equal((await send({ action: "receive", requestId: id, quantity: 1 })).status, 404);
  await login(admin.email);
  const directReceipt = { kind: "move", reason: "IN", label: order.label, quantity: 1, note: "Kiriman contoh", requestId: id };
  assert.equal((await send({ action: "ship", requestId: id })).status, 409);
  assert.equal((await send({ action: "approve", requestId: id })).status, 201);
  assert.equal((await send({ action: "ship", requestId: id, note: "Surat jalan uji" })).status, 201);
  assert.equal((await page()).rows[0].needsOpening, true);
  assert.equal((await page()).rows[0].canConfirm, false);
  assert.equal((await send({ action: "receive", requestId: id, quantity: 1 })).status, 409);
  assert.equal((await acc({ kind: "setup", items: [{ label: order.label, quantity: 2 }], report: { longCount: null, shortCount: null, note: "" } })).status, 201);
  assert.equal((await stock()).needs[0].status, "SENT");
  await login(coach.email);
  assert.equal((await page()).rows[0].canConfirm, true);
  const receipt = { action: "receive", requestId: id, quantity: 2, note: "Paket pertama", id: nodeCrypto.randomUUID() };
  const repeats = await Promise.all([send(receipt), send(receipt)]);
  assert.deepEqual(repeats.map(r => r.status), [201, 201]);
  assert.equal((await page("&status=PARTIAL")).rows[0].received, 2);
  assert.equal((await send({ action: "receive", requestId: id, quantity: 4 })).status, 409);
  await login(admin.email);
  const competing = await Promise.all([acc({ ...directReceipt, quantity: 3 }), send({ action: "receive", requestId: id, quantity: 3, note: "Kiriman contoh" })]);
  assert.deepEqual(competing.map(r => r.status).sort(), [201, 409]);
  const done = (await page("&status=RECEIVED")).rows[0];
  assert.equal(done.received, 5);
  assert.deepEqual(done.history.map(event => event.action), ["submit", "approve", "ship", "receive", "receive"]);
  assert.equal(done.history[3].actor, coach.name);
  assert.equal(done.canConfirm, false);
  assert.equal((await stock()).stock[0].quantity, 7);
});

test("procurement filters multiple centers, preserves direct needs and keeps general receipts out of stock", async () => {
  const root = await owner(), admin = await addUser(root.user, "pusat@tidigo.test", "ADMIN"); await login(admin.email);
  const route = load("src/app/api/v1/procurement/route.ts"), acc = load("src/app/api/v1/accessories/route.ts");
  const path = "/api/v1/procurement", central = "CENTER UJI UMUM", second = "CENTER UJI TIMUR";
  const send = (body) => route.POST(request(path, "POST", { id: nodeCrypto.randomUUID(), ...body }));
  const list = async (branch, status) => (await route.GET(request(path + "?branch=" + encodeURIComponent(branch) + (status ? "&status=" + status : "")))).json();
  const writeStock = (body) => acc.POST(request("/api/v1/accessories", "POST", { id: nodeCrypto.randomUUID(), branch: central, ...body }));
  const general = { id: nodeCrypto.randomUUID(), action: "submit", branch: central, purpose: "NON_CLASS", label: "Papan uji", category: "GENERAL", unit: "pak", quantity: 2, note: "Persiapan kelas", neededOn: load("procurement-data").earliestProcurementDate() };
  assert.equal((await send(general)).status, 201);
  const filament = { ...general, id: nodeCrypto.randomUUID(), branch: second, category: "FILAMENT", unit: "spool" };
  assert.equal((await send(filament)).status, 201);
  assert.equal((await send({ action: "reject", requestId: filament.id })).status, 400);
  assert.equal((await send({ action: "reject", requestId: filament.id, note: "Spesifikasi belum lengkap" })).status, 201);
  assert.equal((await send({ action: "ship", requestId: filament.id })).status, 409);
  assert.equal((await list(second, "REJECTED")).rows[0].history[1].note, "Spesifikasi belum lengkap");
  assert.equal((await list(central, "REJECTED")).rows.length, 0);
  assert.equal((await send({ action: "approve", requestId: general.id })).status, 201);
  assert.equal((await send({ action: "ship", requestId: general.id })).status, 201);
  assert.equal((await send({ action: "receive", requestId: general.id, quantity: 2 })).status, 201);
  assert.equal((await list(central)).rows[0].status, "RECEIVED");
  assert.equal((await writeStock({ kind: "setup", items: [{ label: "Kancing uji", quantity: 1 }], report: { longCount: null, shortCount: null, note: "" } })).status, 201);
  const legacy = { id: nodeCrypto.randomUUID(), kind: "need", label: "Kancing uji", quantity: 4, note: "Permintaan terdahulu" };
  // An undated request saved before H-14 remains eligible for replay and receipt.
  await db.query("insert into accessory_commands(id,branch,actor_id,actor_name,payload) values($1,$2,$3,$4,$5::jsonb)",
    [legacy.id, central, admin.id, admin.name, JSON.stringify({ ...legacy, branch: central })]);
  await db.query("insert into accessory_needs(id,branch,label,quantity) values($1,$2,$3,$4)", [legacy.id, central, legacy.label, legacy.quantity]);
  assert.equal((await writeStock(legacy)).status, 201);
  assert.equal((await list(central, "DIRECT")).rows[0].id, legacy.id);
  assert.equal((await send({ action: "receive", requestId: legacy.id, quantity: 4 })).status, 201);
  const state = await (await acc.GET(request("/api/v1/accessories?branch=" + encodeURIComponent(central)))).json();
  assert.equal(state.stock.length, 1);
  assert.equal(state.stock[0].quantity, 5);
  assert.equal(state.needs.length, 1);
  assert.equal(state.needs[0].status, "RECEIVED");
  const pending = { ...general, id: nodeCrypto.randomUUID(), category: "ACCESSORY", label: "Kancing uji" };
  assert.equal((await send(pending)).status, 201);
  assert.equal((await writeStock({ kind: "move", reason: "IN", label: pending.label, requestId: pending.id, quantity: 1, note: "Belum dikirim" })).status, 409);
  assert.equal((await send({ action: "reject", requestId: pending.id, note: "Ditunda untuk kelas berikut" })).status, 201);
  assert.equal((await writeStock({ kind: "move", reason: "IN", label: pending.label, requestId: pending.id, quantity: 1, note: "Masih ditolak" })).status, 409);
  assert.equal((await route.GET(request(path + "?status=typo"))).status, 400);
  assert.equal((await route.GET(request(path + "?before=-7"))).status, 400);
});

test("procurement cursor keeps the next page within the same center without duplicating requests", async () => {
  const root = await owner(); jar.set(auth.sessionCookie, root.token);
  const route = load("src/app/api/v1/procurement/route.ts"), path = "/api/v1/procurement", branch = "UJI HALAMAN";
  const ids = [];
  for (let i = 1; i <= 31; i++) {
    const id = nodeCrypto.randomUUID();
    assert.equal((await route.POST(request(path, "POST", { id, branch, action: "submit", label: "Barang " + i, purpose: "REGULAR",
      category: "GENERAL", unit: "buah", quantity: 1, note: "Contoh paginasi", neededOn: load("procurement-data").earliestProcurementDate() }))).status, 201);
    ids.push(id);
  }
  const url = path + "?branch=" + encodeURIComponent(branch);
  const first = await (await route.GET(request(url))).json();
  const second = await (await route.GET(request(url + "&before=" + first.next))).json();
  assert.equal(first.rows.length, 30);
  assert.deepEqual([...first.rows, ...second.rows].map(row => row.id), ids.reverse());
  assert.equal(second.next, null);
});

test("first Owner requires the private activation code and setup closes atomically",async()=> {
  assert.equal((await accounts.accountSetupStatus()).setupRequired,true);
  const input={name:"Owner",email:"OWNER@tidigo.test",password,role:"COACH"};
  await assert.rejects(accounts.bootstrapOwner({...input,setupToken:"wrong"}),/SETUP_DENIED/);
  await assert.rejects(accounts.signInPassword(input.email,password),/INVALID_CREDENTIALS/);
  const first=await accounts.bootstrapOwner({...input,setupToken:env.AUTH_SETUP_TOKEN});
  assert.equal(first.role,"OWNER"); assert.equal(first.email,"owner@tidigo.test");
  assert.equal(first.mustChangePassword,false);
  await assert.rejects(accounts.bootstrapOwner({...input,email:"second@tidigo.test",setupToken:env.AUTH_SETUP_TOKEN}),/SETUP_CLOSED/);
  assert.equal((await accounts.listUsers()).length,1);
  assert.equal((await accounts.accountSetupStatus()).setupRequired,false);
});

test("opaque sessions expire, are revoked on disable and never store raw tokens",async()=> {
  const root=await owner(); const coach=await addUser(root.user); const session=await login(coach.email);
  assert.equal((await accounts.userForSession(session.token)).id,coach.id);
  const stored=(await db.query("SELECT token_hash FROM app_sessions WHERE user_id=$1",[coach.id])).rows[0].token_hash;
  assert.notEqual(stored,session.token); assert.equal(stored.length,64);
  await accounts.updateUser(coach.id,{name:coach.name,role:"COACH",status:"DISABLED"},root.user);
  assert.equal(await accounts.userForSession(session.token),null);
  await assert.rejects(accounts.signInPassword(coach.email,password),/INVALID_CREDENTIALS/);
  await db.query("UPDATE app_sessions SET expires_at=now()-interval '1 second'");
  assert.equal(await accounts.userForSession(root.token),null);
});
test("email/password accepts ordinary addresses and protects Owner roles",async()=> {
  const root=await owner(); const coach=await addUser(root.user,"coach@external.test");
  assert.equal((await accounts.signInPassword("COACH@external.test",password)).user.id,coach.id);
  await assert.rejects(accounts.signInPassword(coach.email,"wrong password"),/INVALID_CREDENTIALS/);
  const second=await addUser(root.user,"owner2@tidigo.test","OWNER");
  await assert.rejects(accounts.updateUser(second.id,{name:second.name,role:"COACH",status:"DISABLED"},root.user),/Owner/);
  await assert.rejects(accounts.updateUser(root.user.id,{name:root.user.name,role:"ADMIN",status:"ACTIVE"},root.user),/sendiri/);
});

test("all data routes reject anonymous requests before reading or changing stock",async()=> {
  const id=nodeCrypto.randomUUID();
  for(const [file,methods] of [["inventory",["GET","POST"]],["inventory/[id]",["GET","PATCH","DELETE"]],["receipts",["GET","POST"]],["receipts/[id]",["GET","PATCH","DELETE"]],["usages",["GET","POST"]],["usages/[id]",["GET"]],["usages/[id]/complete",["POST"]],["usages/[id]/corrections",["GET","POST"]],["usage-corrections",["GET"]],["usage-corrections/[id]",["PATCH"]],["usage-weighings",["GET"]],["usage-weighings/[id]",["PATCH"]],["reports",["GET"]],["users",["GET","POST"]],["users/[id]",["PATCH"]],["activity",["GET"]],["my-usage",["GET"]]]) {
    const route=load(`src/app/api/v1/${file}/route.ts`);
    for(const method of methods) assert.equal((await route[method](request(`/api/v1/${file.replace('[id]',id)}`,method,method==="GET"?undefined:{}),context(id))).status,401,`${method} ${file}`);
  }
});
test("only Owner and Admin can reach TIGOLAB; coach reads and writes are refused",async()=> {
  const root=await owner(); const coach=await addUser(root.user); const item=await stock(root.user); await login(coach.email);
  for(const file of ["reports","receipts","users","activity","usage-corrections","usage-weighings"]) assert.equal((await load(`src/app/api/v1/${file}/route.ts`).GET(request(`/api/v1/${file}`))).status,403,file);
  assert.equal((await load("src/app/api/v1/inventory/route.ts").POST(request("/api/v1/inventory","POST",{}))).status,403);
  const start=load("src/app/api/v1/usages/route.ts"), unit=context(item.id);
  const blocked=async()=>{
    for(const [file,path] of [["inventory","inventory"],["usages","usages"],["usages",`usages?barcode=${item.code}`],["my-usage","my-usage"]]) assert.equal((await load(`src/app/api/v1/${file}/route.ts`).GET(request(`/api/v1/${path}`))).status,403,path);
    for(const [file,method] of [["inventory/[id]","GET"],["inventory/[id]","PATCH"],["inventory/[id]","DELETE"],["usages/[id]","GET"],["usages/[id]/complete","POST"],["usages/[id]/corrections","GET"],["usages/[id]/corrections","POST"]]) assert.equal((await load(`src/app/api/v1/${file}/route.ts`)[method](request("/api/v1/unit",method,method==="GET"?undefined:{}),unit)).status,403,`${method} ${file}`);
  };
  await blocked();
  const input={borrowerUserId:coach.id,userName:"Forged name",activityName:"Workshop",usageType:"CLASS",classType:"REGULAR",inventoryItemIds:[item.id]};
  assert.equal((await start.POST(request("/api/v1/usages","POST",input))).status,403);
  const admin=await addUser(root.user,"admin@tidigo.test","ADMIN"); await login(admin.email);
  assert.equal((await start.POST(request("/api/v1/usages","POST",input,{origin:"https://attacker.test"}))).status,403);
  const unchosen=await start.POST(request("/api/v1/usages","POST",{...input,classType:"LAINNYA"})); assert.equal(unchosen.status,400); assert.match((await unchosen.json()).message,/Workshop atau Reguler/);
  const good=await start.POST(request("/api/v1/usages","POST",input)); assert.equal(good.status,201,JSON.stringify(await good.clone().json()));
  const session=(await good.json()).session; assert.equal(session.userName,coach.name); assert.equal(session.createdByName,admin.name); assert.equal(session.borrowerUserId,coach.id); assert.equal(session.classType,"REGULAR");
});
test("filament usage keeps Workshop and Reguler apart in center history and reports", async()=> {
  const root=await owner(), branch="CENTER KELAS FILAMEN", id=nodeCrypto.randomUUID;
  const {saveCenter,centerDetail}=load("center-db"), {centerCommand}=load("center-input");
  const post=(action,data={})=>saveCenter(centerCommand({id:id(),branch,action,...data},root.user),root.user);
  await post("create");
  for(const [classType,grams] of [["WORKSHOP",40],["REGULAR",25],[undefined,10]]) {
    const item=await stock(root.user); await post("link",{code:item.code});
    const session=await usage.createUsageSession(usage.parseUsageInput({userName:root.user.name,usageType:"CLASS",classType,activityName:"Sesi 1",inventoryItemIds:[item.id]}),root.user);
    await usage.completeUsageSession(session.id,usage.parseUsageCompletionInput({result:"SUCCESS",notes:"",items:[{inventoryItemId:item.id,barcode:item.code,usedGrams:grams}]}),root.user);
  }
  assert.equal(usage.parseUsageInput({userName:"Nama",usageType:"NON_CLASS",nonClassType:"SAMPLE",classType:"WORKSHOP",inventoryItemIds:[id()]}).classType,null);
  const used=(await centerDetail(branch,root.user)).history.filter(h=>h.reason==="USAGE_COMPLETED");
  assert.deepEqual(Array.from(used,h=>[h.note,h.delta]).sort((a,b)=>a[1]-b[1]),[["Workshop · Sesi 1",-40],["Reguler · Sesi 1",-25],["Sesi 1",-10]]);
  const reports=await load("reports-db").getReports();
  assert.deepEqual(Array.from(reports.usages,u=>[u.category,u.totalUsedGrams]).sort((a,b)=>b[1]-a[1]),[["Kelas Workshop",40],["Kelas Reguler",25],["Kelas",10]]);
});
test("ownership applies to barcode lookup, detail, completion, and personal history",async()=> {
  const root=await owner(), coach=await addUser(root.user), other=await addUser(root.user,"other@gmail.com");
  const item=await stock(root.user);
  const session=await usage.createUsageSession({...usage.parseUsageInput({userName:coach.name,usageType:"CLASS",activityName:"Workshop",inventoryItemIds:[item.id]}),borrowerUserId:coach.id},root.user);
  assert.equal(await usage.getUsageSession(session.id,other),null);
  assert.equal(await usage.findActiveUsageByBarcode(item.code,other),null);
  assert.equal((await usage.listMyUsageSessions(other)).length,0);
  assert.equal((await usage.listMyUsageSessions(coach)).length,1);
  const input=usage.parseUsageCompletionInput({result:"SUCCESS",notes:"",items:[{inventoryItemId:item.id,barcode:item.code,usedGrams:23.45}]});
  await assert.rejects(usage.completeUsageSession(session.id,input,other),/USAGE_NOT_FOUND/);
  assert.equal((await inventory.getInventoryItem(item.id)).remainingGrams,1000);
  const completed=await usage.completeUsageSession(session.id,input,coach); assert.equal(completed.completedByName,coach.name); assert.equal(completed.totalUsedGrams,23.45);
  assert.equal((await inventory.getInventoryItem(item.id)).remainingGrams,976.55);
  await assert.rejects(usage.completeUsageSession(session.id,input,coach),/USAGE_ALREADY_COMPLETED/);
  const events=await load("audit-db").listAuditEvents(); assert.ok(events.some(event=>event.action==="USAGE_STARTED" && event.actorName===root.user.name)); assert.ok(events.some(event=>event.action==="USAGE_COMPLETED" && event.actorName===coach.name));
});
test("inventory detail identifies the active borrower for Owner and Admin only", async () => {
  const root = await owner(), borrower = await addUser(root.user, "borrower@tidigo.test"), other = await addUser(root.user, "other@tidigo.test"), admin = await addUser(root.user, "admin@tidigo.test", "ADMIN");
  const item = await stock(root.user), secondItem = await stock(root.user), unused = await stock(root.user);
  const route = load("src/app/api/v1/inventory/[id]/route.ts");
  const read = async id => {
    const response = await route.GET(request(`/api/v1/inventory/${id}`), context(id));
    assert.equal(response.status, 200);
    return (await response.json()).item;
  };
  jar.set(auth.sessionCookie, root.token);
  assert.equal((await read(item.id)).activeUsage, null);
  const session = await usage.createUsageSession({ ...usage.parseUsageInput({ userName: borrower.name, usageType: "CLASS", activityName: "Kelas robotika", inventoryItemIds: [item.id, secondItem.id] }), borrowerUserId: borrower.id }, root.user);
  const expected = { number: session.number, userName: borrower.name, activityName: "Kelas robotika", startedAt: session.startedAt };
  for (const actor of [root.user, admin]) {
    await login(actor.email);
    const detail = await read(item.id);
    assert.deepEqual(detail.activeUsage, expected);
    assert.notEqual(detail.activeUsage.userName, root.user.name);
    assert.equal(detail.unitCost, item.unitCost);
    assert.deepEqual((await read(secondItem.id)).activeUsage, expected);
    assert.equal((await read(unused.id)).activeUsage, null);
  }
  await login(borrower.email);
  assert.equal((await route.GET(request(`/api/v1/inventory/${item.id}`), context(item.id))).status, 403);
  assert.equal((await load("src/app/api/v1/usages/[id]/route.ts").GET(request(`/api/v1/usages/${session.id}`), context(session.id))).status, 403);
  await login(admin.email);
  await usage.completeUsageSession(session.id, usage.parseUsageCompletionInput({ result: "SUCCESS", notes: "", items: [item, secondItem].map(unit => ({ inventoryItemId: unit.id, barcode: unit.code, usedGrams: 10 })) }), borrower);
  assert.equal((await read(item.id)).activeUsage, null);
  assert.equal((await read(secondItem.id)).activeUsage, null);
  const next = await usage.createUsageSession({ ...usage.parseUsageInput({ userName: other.name, usageType: "CLASS", inventoryItemIds: [item.id] }), borrowerUserId: other.id }, other);
  const current = await read(item.id);
  assert.equal(current.activeUsage.userName, other.name);
  assert.equal(current.activeUsage.number, next.number);
});

test("Super Admin corrects used grams from personal usage detail and updates the balance and audit", async () => {
  const root = await owner(), item = await stock(root.user);
  jar.set(auth.sessionCookie, root.token);
  const session = await usage.createUsageSession({ ...usage.parseUsageInput({ userName: root.user.name, usageType: "CLASS", inventoryItemIds: [item.id] }), borrowerUserId: root.user.id }, root.user);
  await usage.completeUsageSession(session.id, usage.parseUsageCompletionInput({ result: "SUCCESS", notes: "", items: [{ inventoryItemId: item.id, barcode: item.code, usedGrams: 200 }] }), root.user);
  const route = load("src/app/api/v1/usages/[id]/corrections/route.ts");
  const response = await route.POST(request(`/api/v1/usages/${session.id}/corrections`, "POST", { reason: "Salah input, pemakaian sebenarnya 20,25 gram", items: [{ inventoryItemId: item.id, usedGrams: 20.25 }] }), context(session.id));
  assert.equal(response.status, 200);
  const correction = (await response.json()).correction;
  assert.equal(correction.status, "APPROVED");
  assert.equal(correction.items[0].stockDeltaGrams, 179.75);
  assert.equal((await inventory.getInventoryItem(item.id)).remainingGrams, 979.75);
  const detailResponse = await load("src/app/api/v1/usages/[id]/route.ts").GET(request(`/api/v1/usages/${session.id}`), context(session.id));
  const detail = (await detailResponse.json()).session;
  assert.equal(detail.items[0].usedGrams, 20.25);
  assert.equal(detail.items[0].returnedGrams, 979.75);
  const personal = await load("src/app/api/v1/my-usage/route.ts").GET(request("/api/v1/my-usage"));
  assert.equal((await personal.json()).sessions[0].totalUsedGrams, 20.25);
  const events = await load("audit-db").listAuditEvents();
  assert.ok(events.some(event => event.action === "USAGE_CORRECTION_APPROVED" && event.actorName === root.user.name && event.reason === "Salah input, pemakaian sebenarnya 20,25 gram"));
});

test("stock corrections record exact balances and active stock cannot be edited",async()=> {
  const root=await owner(), item=await stock(root.user);
  await inventory.updateInventoryItem(item.id,{...item,remainingGrams:900},root.user,"Penimbangan ulang");
  const correction=(await load("audit-db").listAuditEvents()).find(event=>event.action==="STOCK_UPDATED");
  assert.equal(Number(correction.before.remaining_grams),1000); assert.equal(Number(correction.after.remaining_grams),900); assert.equal(correction.reason,"Penimbangan ulang");
  await usage.createUsageSession(usage.parseUsageInput({userName:root.user.name,usageType:"CLASS",inventoryItemIds:[item.id]}),root.user);
  assert.equal(await inventory.updateInventoryItem(item.id,{...item,remainingGrams:10},root.user,"Invalid correction"),null);
  assert.equal(await inventory.deleteInventoryItem(item.id,root.user,"Invalid removal"),false);
});
test("password hashes are salted and no credentials appear in API or audit data",async()=> {
  const hashing=load("password");
  const a=await hashing.hashPassword(password),b=await hashing.hashPassword(password);
  assert.notEqual(a,b); assert.ok(!a.includes(password));
  assert.equal(await hashing.verifyPassword(password,a),true);
  assert.equal(await hashing.verifyPassword("wrong",a),false);
  assert.equal(await hashing.verifyPassword(password,"scrypt$999999999$8$2$bad$bad"),false);
  await assert.rejects(hashing.hashPassword("short"));
  const root=await owner(); await addUser(root.user);
  const publicData=JSON.stringify([await accounts.listUsers(),await load("audit-db").listAuditEvents()]);
  assert.ok(!publicData.includes(password)); assert.ok(!publicData.includes(temporary)); assert.ok(!publicData.includes("scrypt$")); assert.ok(!publicData.includes("password_hash"));
});

test("temporary passwords restrict data access and changing/resetting revokes sessions",async()=> {
  const root=await owner();
  const coach=await accounts.createUser(accounts.parseUser({name:"Coach",email:"coach@tidigo.test",role:"COACH",password:temporary}),root.user);
  const initial=await accounts.signInPassword(coach.email,temporary); jar.set(auth.sessionCookie,initial.token);
  assert.equal(initial.user.mustChangePassword,true);
  assert.equal((await load("src/app/api/v1/inventory/route.ts").GET(request("/api/v1/inventory"))).status,403);
  const wrong=await load("src/app/api/v1/auth/password/route.ts").POST(request("/api/v1/auth/password","POST",{currentPassword:"incorrect",password})); assert.equal(wrong.status,401);
  const changed=await load("src/app/api/v1/auth/password/route.ts").POST(request("/api/v1/auth/password","POST",{currentPassword:temporary,password}));
  assert.equal(changed.status,200); assert.equal((await changed.json()).user.mustChangePassword,false);
  assert.equal(await accounts.userForSession(initial.token),null);
  const newToken=jar.get(auth.sessionCookie); assert.ok(await accounts.userForSession(newToken));
  await accounts.updateUser(coach.id,{name:coach.name,role:"COACH",status:"ACTIVE",password:temporary},root.user);
  assert.equal(await accounts.userForSession(newToken),null);
  await assert.rejects(accounts.signInPassword(coach.email,password),/INVALID_CREDENTIALS/);
  assert.equal((await accounts.signInPassword(coach.email,temporary)).user.mustChangePassword,true);
});

test("login and setup reject cross-origin requests and enforce persistent attempt limits",async()=> {
  const root=await owner(),route=load("src/app/api/v1/auth/login/route.ts");
  assert.equal((await route.POST(request("/api/v1/auth/login","POST",{email:root.user.email,password},{origin:"https://attacker.test"}))).status,403);
  assert.equal((await load("src/app/api/v1/auth/setup/route.ts").POST(request("/api/v1/auth/setup","POST",{},{origin:"https://attacker.test"}))).status,403);
  const good=await route.POST(request("/api/v1/auth/login","POST",{email:root.user.email,password}));
  assert.equal(good.status,200); assert.ok(jar.get(auth.sessionCookie));
  for(let i=0;i<10;i++) assert.equal((await route.POST(request("/api/v1/auth/login","POST",{email:root.user.email,password:"wrong password"}))).status,401);
  const limited=await route.POST(request("/api/v1/auth/login","POST",{email:root.user.email,password})); assert.equal(limited.status,429); assert.equal(limited.headers.get("retry-after"),"900");
  await db.exec("UPDATE auth_attempts SET window_start=now()-interval '16 minutes'");
  assert.equal((await route.POST(request("/api/v1/auth/login","POST",{email:root.user.email,password}))).status,200);
  for(let i=0;i<3;i++) await accounts.consumeAuthAttempt("shared-ip",3);
  await assert.rejects(accounts.consumeAuthAttempt("shared-ip",3),/TOO_MANY_ATTEMPTS/);
});

test("simultaneous activation requests create exactly one Owner",async()=> {
  const input={name:"Owner",password,setupToken:env.AUTH_SETUP_TOKEN};
  const results=await Promise.allSettled([accounts.bootstrapOwner({...input,email:"first@tidigo.test"}),accounts.bootstrapOwner({...input,email:"second@tidigo.test"})]);
  assert.equal(results.filter(result=>result.status==="fulfilled").length,1);
  assert.equal(results.filter(result=>result.status==="rejected" && /SETUP_CLOSED/.test(result.reason.message)).length,1);
  assert.equal((await accounts.listUsers()).length,1);
});

test("Printing Hub keeps ready plates in order, reserves gaps, and never auto-completes after class", () => {
  const {schedule, MINUTE, fromWib, wibInput}=load("printing");
  const now=fromWib("2026-12-14T23:45");
  const printer={id:"A",name:"A",gap:3,lastEnd:null};
  const plate=(id,fields={})=>({id,printerId:"A",ready:now,minutes:10,classEnd:now+15*MINUTE,afterClass:false,started:null,...fields});
  const jobs=[plate(1,{afterClass:true}),plate(2),plate(3,{printerId:"B"})];
  const plan=schedule(printer,jobs,now);
  assert.equal(plan.slots.length,2);
  assert.equal(plan.slots[0].job.id,2);
  assert.equal(plan.slots[0].late,false);
  assert.equal(wibInput(plan.slots[1].start),"2026-12-15T00:00");
  assert.equal(plan.slots[1].late,true);
  assert.equal(plan.canStart,true);
  jobs[1].started=now;
  const later=schedule(printer,jobs,now+25*MINUTE);
  assert.equal(later.canStart,false);
  assert.equal(later.active.id,2);
  assert.equal(later.slots[0].late,true);
  assert.equal(later.slots[1].start,now+28*MINUTE);
  assert.equal(schedule({...printer,lastEnd:now},[plate(4)],now).canStart,false);
});

test("Printing Hub API enforces branch, role, server start, idempotency and history",async()=>{
  const admin=(await owner()).user, coach=await addUser(admin), outsider=await addUser(admin,"other@tidigo.test");
  const branch="PRINT CENTER", id=()=>nodeCrypto.randomUUID(), url="/api/v1/printing";
  const {saveCenter}=load("center-db"), {centerCommand}=load("center-input");
  const center=(action,data={})=>saveCenter(centerCommand({id:id(),branch,action,...data},admin),admin);
  await center("create");
  await access(admin,coach.id,branch);
  const api=load("src/app/api/v1/printing/route.ts");
  const read=async()=>api.GET(request(url+"?branch="+encodeURIComponent(branch)));
  const post=async(revision,action,body={},status=200)=>{
    const r=await api.POST(request(url,"POST",{id:id(),branch,revision,action,...body}));
    assert.equal(r.status,status,(await r.json()).message);
  };
  assert.equal((await read()).status,401);
  await login(outsider.email);
  assert.equal((await read()).status,403);
  await post(0,"plate",{printerId:id(),students:"M",project:"P",minutes:10,afterClass:false,session:"",note:"",ready:Date.now(),classEnd:Date.now()},403);
  await login(admin.email);
  const a=id(), b=id(), first=id(), second=id();
  await post(0,"printer",{id:a,name:"A1",gap:0});
  await post(0,"printer",{id:a,name:"A1",gap:0});
  await post(1,"printer",{name:"a1",gap:1},409);
  await post(1,"printer",{id:b,name:"A2",gap:2});
  await login(coach.email);
  await post(2,"printer",{name:"A3",gap:2},403);
  const entry={project:"My 3D Token",students:"M1, M2",session:"S2",note:"",printerId:a,minutes:12,
    ready:Date.now()-60000,classEnd:Date.now()+60000,afterClass:false};
  await post(2,"plate",{...entry,minutes:0},400);
  await post(2,"plate",{...entry,printerId:id()},409);
  await post(2,"plate",{...entry,id:first});
  await post(2,"plate",{...entry,id:second},409);
  await post(3,"plate",{...entry,id:second,afterClass:true});
  await post(4,"start",{target:second},409);
  await post(4,"start",{target:first});
  await post(5,"start",{target:second},409);
  await post(5,"cancel",{target:first},409);
  await post(5,"extend",{target:first});
  await post(6,"plate",{...entry,target:second,printerId:b});
  await post(7,"start",{target:second});
  const data=await (await read()).json();
  assert.equal(data.jobs.length,2);
  assert.equal(data.jobs[0].minutes,17);
  assert.equal(data.jobs[0].coach,coach.name);
  assert.ok(data.jobs.every(j=>j.started));
  assert.equal(data.centers.length,1);
  await login(admin.email);
  await post(8,"removePrinter",{target:a},409);
  await assert.rejects(center("archive"),/CENTER_PRINTING/);
  await post(8,"complete",{target:first});
  await post(9,"fail",{target:second});
  await post(10,"removePrinter",{target:a});
  const result=await (await read()).json();
  assert.equal(result.jobs.length,0);
  assert.equal(result.printers.length,1);
  assert.equal(result.history.length,2);
  assert.equal(result.history.find(h=>h.id===first).printerName,"A1");
  assert.equal(result.history.find(h=>h.id===second).outcome,"fail");
  assert.ok(result.printers[0].lastEnd);
  assert.equal(result.revision,11);
  // Riwayat dibatasi 100 per Printing Hub, jadi cetakan sekolah yang ramai tidak menghapus riwayat center.
  const {sideOf}=load("printing");
  for(let i=0;i<105;i++) await db.query("insert into printing_history(id,branch,data) values($1,$2,$3)",[id(),branch,{...result.history[0],id:id(),items:[id()]}]);
  const later=(await (await read()).json()).history;
  assert.deepEqual([later.filter(h=>sideOf(h)==="school").length,later.filter(h=>sideOf(h)==="center").length],[100,2]);
});

test("Printing Hub reorders only waiting work and respects explicit after-class release", () => {
  const {schedule, MINUTE}=load("printing");
  const {applyPrintAction}=load("printing-input");
  const actor={name:"Test",role:"COACH"}, now=Date.now();
  const printer={id:"P",name:"A1",gap:2,lastEnd:null};
  const board={printers:[printer],jobs:[]};
  const add=(id,afterClass)=>applyPrintAction(board,{action:"plate",printerId:"P",project:id,
    minutes:10,afterClass,classEnd:now+30*MINUTE,ready:now-5*MINUTE},id,actor,now);
  const act=(action,target,at=now)=>applyPrintAction(board,{action,target},"cmd",actor,at);
  const sequence=()=>schedule(printer,board.jobs,now).slots.map(s=>s.job.id).join(",");
  add("one",false);add("two",false);add("later",true);
  act("prioritize","two");
  assert.equal(sequence(),"two,one,later");
  act("start","two");
  act("prioritize","later");
  assert.equal(sequence(),"two,one,later");
  assert.throws(()=>act("start","one"),/belum siap/);
  act("complete","two",now+10*MINUTE);
  assert.throws(()=>act("start","one",now+11*MINUTE),/belum siap/);
  assert.equal(act("cancel","one",now+12*MINUTE).outcome,"cancel");
  assert.throws(()=>act("start","later",now+29*MINUTE),/belum siap/);
  act("start","later",now+30*MINUTE);
  assert.equal(board.jobs[0].started,now+30*MINUTE);
});

test("School production honors editable WIB windows and leaves regular classes open",()=>{
  const {defaults,dueDate,nextOpening,dayOf}=load("printing-school");
  const {fromWib,schedule}=load("printing");
  const t=fromWib("2027-01-11T11:30"), h={...defaults,close:"17:00",pause:"12:00",resume:"13:00",holidays:["2027-01-15"]};
  assert.equal(dueDate("2027-01-18",h),"2027-01-14");
  assert.equal(nextOpening(t,60,h),fromWib("2027-01-11T13:00"));
  assert.equal(nextOpening(t,30,h),t);
  assert.equal(dayOf(nextOpening(fromWib("2027-01-14T16:15"),60,h)),"2027-01-18");
  const printer={id:"P",gap:15,lastEnd:null};
  const school={id:"school",printerId:"P",started:null,items:["M1"],minutes:45,ready:t,classEnd:t,afterClass:true};
  const regular={...school,id:"regular",items:undefined,afterClass:false};
  const {slots}=schedule(printer,[school,regular],t,h);
  assert.equal(slots[0].job.id,"regular");
  assert.equal(slots[1].start,fromWib("2027-01-11T13:00"));
  assert.equal(schedule(printer,[school],t,h).canStart,false);
});

test("School ERP saves editable sessions, grouped plates, individual QC and handover through the branch API",async()=>{
  const admin=(await owner()).user, coach=await addUser(admin);
  const {saveCenter}=load("center-db"), {centerCommand}=load("center-input");
  const id=()=>nodeCrypto.randomUUID(),branch="TEST SCHOOL",url="/api/v1/printing";
  const center=(action,data={})=>saveCenter(centerCommand({id:id(),branch,action,...data},admin),admin);
  await center("create");await access(admin,coach.id,branch);
  const api=load("src/app/api/v1/printing/route.ts"), {defaults}=load("printing-school");
  const read=async()=>(await api.GET(request(url+"?branch="+encodeURIComponent(branch)))).json();
  let rev=0;
  async function post(action,data={},status=200){
    const uid=id();
    const response=await api.POST(request(url,"POST",{id:uid,branch,revision:rev,action,...data}));
    assert.equal(response.status,status,(await response.json()).message);
    if(status===200)rev++;
    return uid;
  }
  await login(admin.email);
  const printerId=await post("printer",{name:"P01",gap:0});
  await post("hours",{hours:{...defaults,weekdays:[]}},400);
  await post("hours",{hours:{...defaults,pause:"12:00",resume:"14:00"}},400);
  const hours={...defaults,open:"00:00",close:"23:59",weekdays:[0,1,2,3,4,5,6]};
  await post("hours",{hours});
  await login(coach.email);
  await post("hours",{hours},403);
  const start=Date.parse("2025-01-06T09:00:00+07:00");
  const lesson={start,end:start+3600000,school:"Sekolah A",group:"Sesi 1",coach:"Coach A",learners:3,onsite:1,delivery:"2025-01-13"};
  const lessonId=await post("lesson",lesson);
  await post("lesson",{...lesson,target:lessonId,delivery:"2025-01-14",replacement:true});
  const work={student:"M01\nM02\nM03",title:"Token",lessonId,link:"",grams:10};
  await post("work",{...work,link:"javascript:alert(1)"},400);
  await post("work",work);
  await post("removeLesson",{target:lessonId},400);
  const data=await read();
  assert.equal(data.school.lessons[0].delivery,"2025-01-14");
  const [a,b,c]=data.school.works.map(w=>w.id);
  await post("work",{...work,student:"M01",target:b},400);
  await post("work",{...work,student:"Ben",target:b});
  const move=(target,to,status)=>post("advance",{target,to},status);
  await move(a,"qc");await move(a,"delivered",400);await move(b,"ready");await move(c,"ready");
  const plate={items:[b,c],minutes:1,printerId,note:"",ready:start};
  await post("enqueue",{...plate,minutes:1440},400);
  const target=await post("enqueue",plate);
  await post("enqueue",plate,400);
  await post("removeWork",{target:b},400);
  assert.equal((await read()).jobs[0].students,"Ben, M03");
  await post("cancel",{target});
  assert.equal((await read()).school.works[1].stage,"ready");
  await assert.rejects(center("archive"),/CENTER_PRINTING/);
  const {applyPrintAction}=load("printing-input");
  const board=await read();
  const job=id(), now=Date.parse("2025-01-07T09:00:00+07:00");
  const apply=cmd=>applyPrintAction(board,cmd,job,coach,now);
  apply({action:"enqueue",...plate});apply({action:"start",target:job});apply({action:"complete",target:job});
  assert.ok(board.school.works.every(w=>w.stage==="qc"));
  apply({action:"advance",target:b,to:"ready"});
  assert.equal(board.school.works[1].failures,1);assert.equal(board.school.works[2].stage,"qc");
  await move(a,"approved");await move(a,"handed");await move(a,"delivered");
  const saved=await read();
  assert.ok(saved.school.works[0].deliveredAt);
  assert.equal(saved.revision,rev);
});

test("Incoming school plates get earlier school slots for nearer deadlines without moving active jobs",()=>{
  const {insertSchoolPlate}=load("printing");
  const school={lessons:[{id:"a",delivery:"2027-02-02"}],works:[{id:"A",lessonId:"a"}]};
  const active={id:"running",items:["A"],started:1,printerId:"P"};
  const waiting={...active,id:"waiting",started:null};
  const early={...waiting,id:"early",items:["B"]};
  const jobs=[active,waiting];
  insertSchoolPlate(jobs,early,"2027-02-01",school);
  assert.deepEqual(jobs.map(j=>j.id),["running","early","waiting"]);
});

test("Coach quick recap saves one folder, supports late files and never reprocesses queued projects",async()=>{
 const admin=(await owner()).user, coach=await addUser(admin);
 const {saveCenter}=load("center-db"),{centerCommand}=load("center-input");
 const branch="QUICK TEST",id=()=>nodeCrypto.randomUUID();
 const setup=(action,data={})=>saveCenter(centerCommand({id:id(),branch,action,...data},admin),admin);
 await setup("create");await access(admin,coach.id,branch);
 const {writePrinting,readPrinting}=load("printing-db");
 const save=(revision,data)=>writePrinting(coach,{id:id(),branch,revision,...data});
 const target=id(),start=Date.parse("2027-01-11T09:00+07:00");
 await save(0,{id:target,action:"lesson",school:"School",group:"Class",coach:coach.name,start,end:start+3600000,delivery:"2027-01-18",learners:20,onsite:3});
 await save(1,{action:"work",lessonId:target,student:Array.from({length:20},(_,i)=>"M"+i).join("\n"),title:"Token",grams:0,link:""});
 const quick={action:"quick",target,marks:"222"+"1".repeat(16)+"0",folder:"https://drive.google.com/example",times:Array(20).fill(Date.now())};
 await assert.rejects(save(2,{...quick,folder:""}),/tautan/);
 await assert.rejects(save(2,{...quick,folder:"javascript:test"}),/HTTPS/);
 await save(2,quick);
 const s=(await readPrinting(coach,branch)).school;
 assert.equal(s.works.filter(w=>w.stage==="ready").length,16);
 assert.equal(s.works.filter(w=>w.stage==="qc"&&w.local).length,3);
 assert.ok(s.works[0].readyAt);assert.equal(s.lessons[0].folder,quick.folder);
 await assert.rejects(save(2,quick),/Antrean berubah/);
 await assert.rejects(save(3,quick),/sudah diproses/);
 await save(3,{...quick,marks:"0".repeat(19)+"1"});
 assert.equal((await readPrinting(coach,branch)).school.works.filter(w=>w.stage==="ready").length,17);
});

test("Panduan follows the role and opens the page that is on screen", () => {
  const {guides,guideSteps,guideLink,guideFromHash,isGuideHash,routines}=load("guide-data");
  assert.deepEqual(Array.from(guides,g=>g.view),["center","printing-school","printing-center","care","procurement"]);
  for(const guide of guides){
    assert.ok(guideSteps(guide,false).every(step=>!step.staff));
    assert.ok(guideSteps(guide,true).length>guideSteps(guide,false).length);
    assert.equal(guideFromHash(guideLink(guide.view)),guide);
    const times=Array.from(guide.steps).flatMap(step=>step.at===undefined?[]:[step.at]);
    assert.deepEqual(times,[...times].sort((a,b)=>a-b));
    assert.equal(times.length>0,!!guide.video);
    if(guide.video) for(const file of [guide.video.src,guide.video.poster]) assert.ok(readFileSync("public"+file).length>0);
  }
  for(const staff of [true,false]) assert.ok(routines(staff).every(r=>guides.some(g=>g.slug===r.slug)));
  assert.equal(guideLink("reports"),"#panduan");
  assert.equal(guideFromHash("#panduan/tidak-ada"),null);
  assert.ok(isGuideHash("#panduan")&&isGuideHash("#panduan/stok-center")&&!isGuideHash("#panduanku"));
});

test("pengadaan asks which class needs the item, filters by it, and leaves the shared stock alone", async () => {
  const root=(await owner()).user, admin=await addUser(root,"admin@tidigo.test","ADMIN"), coach=await addUser(root), branch="CENTER KELAS", id=nodeCrypto.randomUUID;
  const {parseProcurement,procurementFilter}=load("procurement-input"), {saveProcurement,getProcurement}=load("procurement-db"), {centerDetail,saveCenter}=load("center-db"), {centerCommand}=load("center-input");
  await saveCenter(centerCommand({id:id(),branch,action:"create"},admin),admin); await access(admin,coach.id,branch);
  const order=(fields)=>({id:id(),action:"submit",branch,category:"PRODUCT",label:"Kit uji",quantity:2,note:"Kelas uji",neededOn:load("procurement-data").earliestProcurementDate(),...fields});
  const send=(raw,actor=admin)=>saveProcurement(parseProcurement({id:id(),...raw},actor),actor);
  const list=(actor,query="")=>getProcurement(procurementFilter(new URLSearchParams("branch="+encodeURIComponent(branch)+query)),actor);
  for(const purpose of [undefined,"","SALE"]) assert.throws(()=>parseProcurement(order({purpose}),coach),/Workshop, Reguler, atau Nonkelas/);
  const workshop=order({purpose:"WORKSHOP"}), regular=order({purpose:"REGULAR"});
  await send(workshop,coach); await send(regular,coach); await send(order({purpose:"NON_CLASS",category:"GENERAL",unit:"buah"}));
  // Pengajuan lama belum punya kelas.
  const old=order({purpose:"WORKSHOP"}); await send(old);
  await db.query("update accessory_needs set purpose=null where id=$1",[old.id]);
  assert.deepEqual({...(await list(admin)).counts},{WORKSHOP:1,REGULAR:1,NON_CLASS:1,UNSET:1});
  assert.deepEqual({...(await list(coach,"&purpose=REGULAR")).counts},{WORKSHOP:1,REGULAR:1,NON_CLASS:0,UNSET:0});
  assert.deepEqual(Array.from((await list(coach,"&purpose=REGULAR")).rows,r=>r.id),[regular.id]);
  assert.deepEqual(Array.from((await list(admin,"&purpose=UNSET")).rows,r=>[r.id,r.purpose]),[[old.id,null]]);
  assert.throws(()=>procurementFilter(new URLSearchParams("purpose=apa")),/kelas tidak valid/);
  // Hanya Admin/Owner yang menentukan kelas, dan perubahannya tercatat.
  assert.throws(()=>parseProcurement({id:id(),action:"classify",requestId:workshop.id,purpose:"REGULAR"},coach),/Admin Stok atau Owner/);
  const classify={id:id(),action:"classify",requestId:old.id,purpose:"REGULAR"};
  await send(classify); await send(classify);
  await assert.rejects(send({action:"classify",requestId:id(),purpose:"REGULAR"}),/tidak ditemukan/);
  const row=(await list(admin,"&purpose=REGULAR")).rows.find(r=>r.id===old.id);
  assert.equal(row.status,"SUBMITTED");
  assert.deepEqual(Array.from(row.history,h=>[h.action,h.note]),[["submit","Kelas uji"],["classify","Reguler"]]);
  // Dua kelas, satu stok.
  for(const request of [workshop,regular]) for(const action of ["approve","ship","receive"]) await send({action,requestId:request.id,quantity:2});
  assert.deepEqual(Array.from((await centerDetail(branch,admin)).stock,s=>[s.label,s.quantity]),[["Kit uji",4]]);
});

test("Ajukan only prefills the class when the needs list already settles it",()=>{
  const {needPurpose}=load("center-data"), row=(workshop,regular,status="SHORT")=>needPurpose({workshop,regular,status});
  assert.equal(row(5,null),"WORKSHOP"); assert.equal(row(null,5),"REGULAR"); assert.equal(row(5,5),null); assert.equal(row(0,null,"UNSET"),null);
});

test("Owner desk approves and ships several requests at once, all or nothing", async () => {
  const root=(await owner()).user, admin=await addUser(root,"admin@tidigo.test","ADMIN"), coach=await addUser(root), id=nodeCrypto.randomUUID;
  const {parseProcurement,parseProcurementBatch,procurementFilter}=load("procurement-input"), {saveProcurement,saveProcurements,getProcurement}=load("procurement-db"), {saveCenter}=load("center-db"), {centerCommand}=load("center-input");
  const centers=["MEJA A","MEJA B"];
  for(const branch of centers) await saveCenter(centerCommand({id:id(),branch,action:"create"},root),root);
  await access(root,coach.id,"MEJA A",["MEJA B"]);
  const submit=async(actor,fields={})=>{const raw={id:id(),action:"submit",branch:"MEJA A",category:"GENERAL",unit:"buah",purpose:"NON_CLASS",label:"Kotak",quantity:2,note:"Kelas uji",neededOn:load("procurement-data").earliestProcurementDate(),...fields};await saveProcurement(parseProcurement(raw,actor),actor);return raw.id;};
  // Tes lain memakai database yang sama, jadi hanya dua center ini yang dihitung.
  const list=async(actor,query="")=>{
    const pages=await Promise.all(centers.map(branch=>getProcurement(procurementFilter(new URLSearchParams("branch="+encodeURIComponent(branch)+"&"+query)),actor)));
    const queues=pages[0].queues&&Object.fromEntries(Object.keys(pages[0].queues).map(k=>[k,pages[0].queues[k]+pages[1].queues[k]]));
    return {rows:pages.flatMap(p=>Array.from(p.rows)),queues,shopping:pages.flatMap(p=>Array.from(p.shopping))};
  };
  const batch=(action,ids,extra={},actor=admin)=>{const raw={action,items:ids.map(requestId=>({id:id(),requestId})),...extra};return {raw,run:()=>saveProcurements(parseProcurementBatch(raw,actor),actor)};};
  const a=await submit(coach), b=await submit(coach,{branch:"MEJA B",label:"kotak ",quantity:3}), c=await submit(admin,{label:"Label harga",unit:"pak"});
  // Admin tetap menunggu; Owner langsung disetujui dan persetujuannya tercatat.
  const direct=await submit(root,{label:"Lakban",unit:"rol",quantity:1});
  const own=(await list(root,"status=APPROVED")).rows;
  assert.deepEqual(Array.from(own,r=>r.id),[direct]);
  assert.deepEqual(Array.from(own[0].history,h=>[h.action,h.note]),[["submit","Kelas uji"],["approve","Diajukan langsung oleh Owner"]]);
  assert.deepEqual({...(await list(admin)).queues},{SUBMITTED:3,APPROVED:1,WAITING:0,HISTORY:0});
  // Satu pengajuan yang statusnya tidak cocok membatalkan semuanya.
  await assert.rejects(batch("approve",[a,b,direct]).run(),/sudah berubah/);
  assert.equal((await list(admin,"status=SUBMITTED")).rows.length,3);
  await assert.rejects(batch("approve",[a,id()]).run(),/tidak ditemukan/);
  assert.equal((await list(admin,"status=SUBMITTED")).rows.length,3);
  assert.throws(()=>batch("approve",[a],{},coach).run(),/Admin Stok atau Owner/);
  assert.throws(()=>batch("reject",[a]).run(),/satu per satu/);
  assert.throws(()=>batch("receive",[a]).run(),/satu per satu/);
  assert.throws(()=>batch("approve",[]).run(),/Pilih 1 sampai 50/);
  assert.throws(()=>batch("approve",[a,a.toUpperCase()]).run(),/terpilih dua kali/);
  const classes=batch("classify",[a,b],{purpose:"WORKSHOP"}); await classes.run();
  const approve=batch("approve",[a,b]); await approve.run(); await approve.run(); // Kirim ulang tidak menggandakan.
  const page=await list(admin,"status=APPROVED");
  assert.deepEqual({...page.queues},{SUBMITTED:1,APPROVED:3,WAITING:0,HISTORY:0});
  assert.deepEqual(Array.from(page.rows.find(r=>r.id===a).history,h=>h.action),["submit","classify","approve"]);
  const shopping=Array.from((await getProcurement(procurementFilter(new URLSearchParams("status=APPROVED")),admin)).shopping).filter(r=>r.centers.some(x=>centers.includes(x.branch)));
  assert.deepEqual(shopping.map(r=>[r.item.trim(),r.quantity,r.unit,Array.from(r.centers,x=>[x.branch,x.quantity])]),
    [["Kotak",5,"buah",[["MEJA A",2],["MEJA B",3]]],["Lakban",1,"rol",[["MEJA A",1]]]]);
  assert.match(load("procurement-data").shoppingText(shopping),/1\. Kotak: 5 buah \(MEJA A 2, MEJA B 3\)\n2\. Lakban: 1 rol \(MEJA A\)$/);
  await batch("ship",[a,b,direct]).run();
  assert.equal((await list(admin,"status=WAITING")).rows.length,3);
  await saveProcurement(parseProcurement({id:id(),action:"receive",requestId:a,quantity:2},coach),coach);
  await saveProcurement(parseProcurement({id:id(),action:"reject",requestId:c,note:"Masih ada"},admin),admin);
  assert.deepEqual({...(await list(admin)).queues},{SUBMITTED:0,APPROVED:0,WAITING:2,HISTORY:2});
  assert.deepEqual(Array.from((await list(admin,"status=HISTORY")).rows,r=>r.status).sort(),["RECEIVED","REJECTED"]);
  // Coach tidak menerima angka antrean, daftar belanja, atau info stok Owner.
  const mine=await list(coach,"status=APPROVED");
  assert.equal(mine.queues,null); assert.equal(mine.shopping.length,0); assert.ok((await list(coach)).rows.every(r=>r.stock===null));
});

test("a request shows the center stock it would add to",()=>{
  const {requestStock}=load("center-data");
  const acc=(label,quantity)=>({kind:"accessory",key:label.toLowerCase(),label,code:"",color:"",quantity,status:""});
  const detail={ready:true,linkedRows:[],stock:[acc("Ring Besi Merah",1),acc("Ring Besi (Pink)",5),acc("NFC",0),{...acc("Training Kit",3),kind:"product"}],
    snapshot:{accessories:[],spools:[["Merah",100],["Merah",50],["Biru",820],["Sky Blue",450]].map(([color,grams])=>({brand:"eSun",color,grams}))},
    needs:[{kind:"accessory",key:"ring besi",label:"Ring Besi",workshop:30,regular:10}]};
  const ask=(category,label,from=detail)=>{const s=requestStock(category,label,from);return s&&{...s};};
  assert.deepEqual(ask("ACCESSORY","Ring besi · Merah"),{state:"FOUND",group:"Ring Besi",quantity:6,need:40,variant:1,unit:"unit"});
  assert.deepEqual(ask("ACCESSORY","ring besi ungu"),{state:"FOUND",group:"Ring Besi",quantity:6,need:40,variant:null,unit:"unit"});
  assert.deepEqual(ask("ACCESSORY","nfc"),{state:"FOUND",group:null,quantity:0,need:null,variant:null,unit:"unit"});
  assert.deepEqual(ask("ACCESSORY","Rin besi Putih"),{state:"UNKNOWN"});
  assert.deepEqual(ask("ACCESSORY","NFC",{...detail,ready:false}),{state:"NOT_READY"});
  assert.equal(ask("FILAMENT","PLA BASIC Red 1 Kg").quantity,150);
  assert.equal(ask("FILAMENT","PLA Sky Blue 1 kg").quantity,450);
  assert.equal(ask("FILAMENT","PLA Basic biru").quantity,820);
  assert.deepEqual(ask("FILAMENT","PLA BASIC Yellow 1 Kg"),{state:"UNKNOWN"});
  assert.equal(ask("PRODUCT","training kit").quantity,3);
  assert.equal(ask("GENERAL","Kotak"),null);
});

test("spool labels open exactly one spool of one center",()=>{
  const {spoolLink,readSpoolCode,spoolProblem,labelSheet}=load("spool-label");
  const read=(text,current)=>{const t=readSpoolCode(text,current);return t&&{...t};};
  for(const target of [{branch:"BSD 2",row:7,code:"A3F9"},{branch:"CENTER A/B #1 & CO?",row:120,code:"0E12"}]) assert.deepEqual(read(spoolLink("https://erp.test",target)),target);
  assert.deepEqual(read("#gulungan/BSD%202/7-A3F9"),{branch:"BSD 2",row:7,code:"A3F9"});
  // Kode label yang diketik hanya berlaku untuk center yang sedang dibuka.
  assert.deepEqual(read(" 12-a3f9 ","BSD 1"),{branch:"BSD 1",row:12,code:"A3F9"}); assert.equal(read("12-A3F9"),null);
  for(const bad of ["","0","12","-1","7a","7-A3G9","#gulungan/BSD%202/7","FLM-0001","#gulungan/BSD%202/0","#gulungan/BSD%202/","#gulungan/%E0%A4%A/3","#gulungan//3","https://erp.test/#stok-center"]) assert.equal(read(bad,"BSD 1"),null,bad);
  const data={linkedRows:[2],codes:["AAAA","BBBB","CCCC","DDDD"],snapshot:{spools:[{brand:"eSun",color:"Merah",grams:100},{brand:"eSun",color:"Biru",grams:100},{brand:"eSun",color:"Hijau",grams:0},{brand:"eSun",color:"Ungu",grams:0,deleted:true}]}};
  assert.equal(spoolProblem(data,1),""); assert.equal(spoolProblem(data,1,"AAAA"),""); assert.match(spoolProblem(data,1,"BBBB"),/tidak cocok/);
  assert.match(spoolProblem(data,2),/TIGOLAB/); assert.match(spoolProblem(data,3),/sudah habis/); assert.match(spoolProblem(data,4),/sudah dihapus/); assert.match(spoolProblem(data,5),/tidak ada/);
  assert.match(spoolProblem({linkedRows:[],codes:[],snapshot:null},1),/tidak ada/);
  const sheet=labelSheet([{row:7,code:"A3F9",color:"<b>Merah</b>",brand:"A&B",center:"BSD 2",qr:{size:9,path:"M4 4h1v1h-1z"}}],"roll");
  assert.ok(sheet.includes("&#60;b&#62;Merah&#60;/b&#62;")&&sheet.includes("A&#38;B")&&sheet.includes("Kode 7-A3F9")&&sheet.includes("size:100mm 50mm"));
});

test("printer care follows each printer's schedule, roles and problem reports", async () => {
  const admin=(await owner()).user, branch="CENTER RAWAT", id=nodeCrypto.randomUUID;
  const {saveCenter,centerDetail}=load("center-db"), {centerCommand}=load("center-input");
  const {readPrinting,writePrinting}=load("printing-db"), {readCare,saveCare,readCarePhoto}=load("care-db"), {careCommand}=load("care-input");
  const coach=await addUser(admin,"rawat@tidigo.test"), outsider=await addUser(admin,"luar@tidigo.test");
  const center=(action,data={},actor=admin)=>saveCenter(centerCommand({id:id(),branch,action,...data},actor),actor);
  const care=(action,data={},actor=coach,key=id())=>saveCare(careCommand({id:key,branch,action,...data},actor),actor);
  const print=async(action,data={},actor=admin)=>{const key=id(), {revision}=await readPrinting(actor,branch); await writePrinting(actor,{id:key,branch,revision,action,...data}); return key;};
  await center("create"); await access(admin,coach.id,branch);
  const one=await print("printer",{name:"A1 Satu",gap:0}), two=await print("printer",{name:"A1 Dua",gap:0});
  const look=async(actor=coach)=>{const data=await readCare(actor,branch); return {data,center:data.centers.find(c=>c.name===branch)};};
  const status=async(printer,key)=>(await look()).center.printers.find(p=>p.id===printer).tasks.find(t=>t.key===key);
  // Coach langsung masuk center-nya; akun lain ditolak.
  assert.equal((await readCare(coach,null)).branch,branch);
  await assert.rejects(readCare(outsider,branch),/tidak tersedia/);
  await assert.rejects(care("done",{printerId:one,task:"weekly"},outsider),/tidak tersedia/);
  assert.equal((await status(one,"weekly")).state,"DUE");
  const key=id(); await care("done",{printerId:one,task:"weekly"},coach,key); await care("done",{printerId:one,task:"weekly"},coach,key);
  assert.equal((await status(one,"weekly")).state,"OK"); assert.equal((await status(two,"weekly")).state,"DUE","jadwal tiap printer terpisah");
  await assert.rejects(care("done",{printerId:one,task:"weekly"}),/sudah dicatat/);
  await assert.rejects(care("done",{printerId:id(),task:"weekly"}),/tidak ditemukan/);
  await assert.rejects(async()=>care("done",{printerId:one,task:"quarterly"}),/Owner atau Admin/);
  await assert.rejects(async()=>care("done",{printerId:one,task:"monthly",day:"2026-01-01"}),/Owner atau Admin/);
  // Admin mengisi tanggal lama, lalu perawatannya terlambat.
  const {addDays}=load("care"), today=load("accessory-data").jakartaDay();
  await care("done",{printerId:one,task:"monthly",day:addDays(today,-34)},admin);
  assert.deepEqual([(await status(one,"monthly")).state,(await status(one,"monthly")).lateDays],["LATE",4]);
  await care("interval",{task:"monthly",every:60},admin); assert.equal((await status(one,"monthly")).state,"OK");
  await assert.rejects(async()=>care("interval",{task:"monthly",every:60},coach),/Owner atau Admin/);
  await db.query("delete from care_intervals");
  // Jadwal per gulungan dihitung dari Pakai filamen sejak perawatan terakhir.
  await center("filamentOpening",{day:"2026-12-09",spools:[{brand:"Elegoo",color:"Hitam",grams:9000}]});
  await care("done",{printerId:one,task:"cutter"});
  const {codes}=await centerDetail(branch,coach), use=(book,grams,printerId)=>center("spool",{row:1,brand:"Elegoo",color:"Hitam",book,grams,purpose:"REGULAR",note:"Sesi 1",code:codes[0],printerId},coach);
  await use(9000,2999,one); await use(6001,1,two); assert.equal((await status(one,"cutter")).state,"OK"); assert.equal((await status(one,"cutter")).grams,2999);
  await use(6000,1,one); assert.equal((await status(one,"cutter")).state,"DUE");
  await assert.rejects(use(5999,1,id()),/CARE_PRINTER/);
  // Laporan masalah menahan printer itu saja sampai Admin menyelesaikannya.
  const jpeg="data:image/jpeg;base64,"+Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3]).toString("base64"), report=id();
  await assert.rejects(async()=>care("problem",{printerId:one,problem:"Filamen macet",photo:"data:image/svg+xml;base64,AAAA"}),/tidak bisa dibaca/);
  await care("problem",{printerId:one,problem:"Filamen macet",note:"Di AMS",photo:jpeg},coach,report);
  await assert.rejects(care("problem",{printerId:one,problem:"Filamen macet"}),/sudah dilaporkan/);
  const stuck=(await look()).center.printers.find(p=>p.id===one).problem;
  assert.deepEqual([stuck.kind,stuck.note,stuck.photo],["Filamen macet","Di AMS",true]);
  assert.equal((await readCarePhoto(coach,report)).length,7); await assert.rejects(readCarePhoto(outsider,report),/tidak ditemukan/);
  await assert.rejects(use(5999,1,one),/PRINTER_BLOCKED/);
  const now=Date.now(), plate={project:"Uji",students:"A",session:"",ready:now-1000,classEnd:now+3600000,minutes:10,afterClass:false,note:""};
  const a=await print("plate",{...plate,printerId:one}), b=await print("plate",{...plate,printerId:two});
  await assert.rejects(print("start",{target:a}),/sedang bermasalah/); await print("start",{target:b});
  assert.equal((await readPrinting(coach,branch)).care[one].blocked,true); assert.equal((await centerDetail(branch,coach)).printers.find(p=>p.id===two).blocked,false);
  await assert.rejects(async()=>care("resolve",{printerId:one,note:"Dibersihkan"},coach),/Owner atau Admin/);
  await care("resolve",{printerId:one,note:"Selang diganti"},admin); await assert.rejects(care("resolve",{printerId:one,note:"Lagi"},admin),/sudah diselesaikan/);
  await print("start",{target:a});
  // Alat yang belum dimiliki center tidak dijadwalkan.
  await care("tool",{item:"purifier",state:"OUT"}); await care("tool",{item:"oil",state:"LOW"}); await assert.rejects(async()=>care("tool",{item:"apar",state:"LOW"}),/keadaan alat/);
  const last=await look(admin); assert.ok(!last.center.place.some(t=>t.key==="purifier")&&last.center.place.some(t=>t.key==="apar"));
  assert.equal(last.data.history.filter(h=>h.kind==="RESOLVED").length,1);
  await care("done",{task:"storage"}); assert.equal((await look()).center.place.find(t=>t.key==="storage").state,"OK");
});

test("care dates count from Jakarta days and daily checks are never late",()=>{
  const {careStatus,careTask,careTasks,careTools,everyLabel,careAttention}=load("care");
  const at=text=>({at:new Date(text).toISOString(),actor:"A"}), weekly=careTask("weekly"), daily=careTask("daily");
  assert.equal(careStatus(weekly,7,at("2026-12-31T23:30:00+07:00"),0,"2027-01-06").state,"OK");
  assert.equal(careStatus(weekly,7,at("2026-12-31T23:30:00+07:00"),0,"2027-01-07").state,"DUE");
  assert.equal(careStatus(weekly,7,at("2026-12-31T23:30:00+07:00"),0,"2027-01-09").lateDays,2);
  assert.equal(careStatus(daily,1,at("2026-12-31T08:00:00+07:00"),0,"2026-12-31").state,"OK");
  assert.deepEqual([careStatus(daily,1,at("2026-12-20T08:00:00+07:00"),0,"2026-12-31").state,careStatus(daily,1,at("2026-12-20T08:00:00+07:00"),0,"2026-12-31").lateDays],["DUE",0]);
  assert.equal(careAttention([careStatus(daily,1,null,0,"2026-12-31"),careStatus(careTask("quarterly"),90,null,0,"2026-12-31")],false).length,0);
  assert.equal(everyLabel(weekly,90),"Setiap 3 bulan");
  assert.equal(new Set(careTasks.map(t=>t.key)).size,careTasks.length); assert.equal(new Set(careTools.map(t=>t.key)).size,careTools.length);
  // Grease tidak pernah muncul sebagai pelumas di perawatan yang dikerjakan coach.
  assert.ok(careTasks.filter(t=>!t.staff).every(t=>t.steps.every(s=>s.lube!=="grease")));
});
