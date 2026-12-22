import { AccessoryError, amount, field, identifier } from "./accessory-input";
import { isStaff, type Actor } from "./account-types";
import { insertSchoolPlate, type Board, type Plate } from "./printing";
import { dayOf, emptySchool, fits, stages, transitions, type Hours, type SchoolAction,
  type Stage, type Work, type Lesson } from "./printing-school";

function invalid(message:string):never {throw new AccessoryError(400,message);}
function requireDate(x:unknown) {
  if(typeof x!=="string" || !/^20\d\d-\d\d-\d\d$/.test(x) ||
    !Number.isFinite(Date.parse(x)) || dayOf(Date.parse(x))!==x) invalid("Periksa tanggal.");
  return x;
}
function time(x:unknown,optional=false) {
  if(optional && x==="") return "";
  if(typeof x!=="string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(x)) invalid("Gunakan jam dan menit dalam WIB.");
  return x;
}
function instant(x:unknown){return amount(x,Date.UTC(2000,0),"waktu",Date.UTC(2100,0));}
function parseHours(input:unknown):Hours {
  if(!input || typeof input!=="object") invalid("Periksa jam produksi.");
  const h=input as Record<string,unknown>;
  const open=time(h.open),close=time(h.close),pause=time(h.pause,true),resume=time(h.resume,true);
  if(open>=close || ((pause||resume) && !(open<pause && pause<resume && resume<close)))
    invalid("Periksa urutan jam produksi dan jeda istirahat.");
  if(!Array.isArray(h.weekdays)||!h.weekdays.length || h.weekdays.length>7) invalid("Pilih hari kerja.");
  if(!Array.isArray(h.holidays)||h.holidays.length>100) invalid("Maksimal 100 tanggal libur.");
  const weekdays=[...new Set(h.weekdays.map(x=>amount(x,0,"hari",6)))];
  const holidays=[...new Set(h.holidays.map(requireDate))].sort();
  return {open,close,pause,resume,weekdays,holidays,estimate:amount(h.estimate,1,"durasi standar",1440)};
}
export function schoolCommand(raw:Record<string,unknown>,actor:Actor):SchoolAction{
  const action=raw.action;
  const target=raw.target===undefined?undefined:identifier(raw.target);
  switch(action){
    case "quick":{
      const marks=field(raw.marks,"daftar murid",999);
      if(!/^[012]+$/.test(marks)||!Array.isArray(raw.times)||raw.times.length!==marks.length)
        invalid("Periksa daftar murid.");
      const folder=field(raw.folder,"tautan folder",600,0);
      if(folder){
        try{
          const u=new URL(folder);
          if(u.protocol!=="https:"||u.username||u.password)throw Error();
        }catch{invalid("Gunakan tautan folder HTTPS yang valid.");}
      }
      const times=raw.times.map(t=>amount(t,0,"waktu siap",Date.UTC(2100,0)));
      return {action,target:identifier(target),marks,folder,times};
    }
    case "hours":
      if(!isStaff(actor)) throw new AccessoryError(403,"Hanya Owner atau Admin Stok yang dapat mengubah jam produksi.");
      return {action,hours:parseHours(raw.hours)};
    case "lesson":{
      const start=instant(raw.start), end=instant(raw.end), delivery=requireDate(raw.delivery);
      if(start>=end || dayOf(start)!==dayOf(end)) invalid("Jam selesai harus setelah jam mulai pada hari yang sama.");
      if(delivery<=dayOf(start)) invalid("Tanggal pembagian harus setelah sesi desain.");
      const learners=amount(raw.learners,1,"jumlah murid",999);
      return {action,target,start,end,delivery,learners,onsite:amount(raw.onsite,0,"target cetak di sekolah",learners),
        school:field(raw.school,"sekolah",40),group:field(raw.group,"kelas atau sesi",26),
        coach:field(raw.coach,"coach",60),replacement:raw.replacement===true};
    }
    case "work":{
      const link=field(raw.link,"tautan file",600,0);
      if(link){
        try{const url=new URL(link); if(url.protocol!=="https:" || url.username || url.password) throw Error();}
        catch{invalid("Masukkan tautan HTTPS untuk file desain.");}
      }
      const student=field(raw.student,"nama atau kode murid",target ? 60 : 3000);
      if(student.split(/\r?\n/).some(s=>s.trim().length>60)) invalid("Maksimal 60 karakter per murid.");
      return {action,target,lessonId:identifier(raw.lessonId),student,title:field(raw.title,"nama proyek",90),
        link,grams:amount(raw.grams,0,"filamen (gram)",10000)};
    }
    case "advance":
      if(typeof raw.to!=="string" || !Object.hasOwn(stages,raw.to)) invalid("Pilih status produk.");
      return {action,target:identifier(target),to:raw.to as Stage};
    case "removeLesson":case "removeWork": return {action,target:identifier(target)};
    case "enqueue":{
      if(!Array.isArray(raw.items)||!raw.items.length||raw.items.length>40) invalid("Pilih 1 sampai 40 proyek.");
      return {action,items:[...new Set(raw.items.map(identifier))],printerId:identifier(raw.printerId),
        minutes:amount(raw.minutes,1,"durasi cetak",1440),ready:instant(raw.ready),note:field(raw.note,"catatan",300,0)};
    }
    default:invalid("Tindakan cetak tidak dikenal.");
  }
}
export function validateWindows(board:Board,h:Hours){
  for(const job of board.jobs){
    if(!job.items || job.started!==null) continue;
    const printer=board.printers.find(p=>p.id===job.printerId)!;
    if(!fits(h,job.minutes+printer.gap)) invalid("Durasi "+job.project+" termasuk jeda tidak muat dalam jam produksi. Ubah durasi, jeda, atau jam produksi.");
  }
}
function describe(lesson:Lesson,works:Work[]){
  const students=works.map(w=>w.student).join(", ");
  if(students.length>160) invalid("Nama murid melebihi 160 karakter. Gunakan kode atau pisahkan plate.");
  return {students,project:works.some(w=>w.title!==works[0].title)?works[0].title.slice(0,80)+" + lainnya":works[0].title,
    classEnd:lesson.end,session:lesson.school+" · "+lesson.group,coach:lesson.coach};
}
export function applySchool(board:Board,cmd:SchoolAction,id:string,actor:Actor,now:number){
  const school=board.school??=emptySchool();
  const {works,lessons}=school;
  const stamp={changed:now,by:actor.name};
  if(cmd.action==="quick"){
    const l=lessons.find(x=>x.id===cmd.target);
    if(!l)invalid("Sesi tidak ditemukan.");
    const roster=works.filter(w=>w.lessonId===l.id);
    if(cmd.marks.length!==roster.length)invalid("Daftar murid berubah. Buka ulang sesi.");
    roster.forEach((w,i)=>{
      const mark=cmd.marks[i];
      if(mark==="0")return;
      if(w.stage!=="draft")invalid("Proyek sudah diproses. Periksa daftar terbaru.");
      if(mark==="1"&&!cmd.folder&&!w.link)invalid("Lengkapi tautan folder untuk file yang dikirim ke Hub.");
    });
    if(!/[12]/.test(cmd.marks)&&cmd.folder===(l.folder??""))invalid("Pilih file siap atau perbarui folder.");
    if(!cmd.folder && l.folder && roster.some(w=>!w.link && ["ready","queued"].includes(w.stage)))
      invalid("Folder masih dibutuhkan oleh proyek Hub.");
    roster.forEach((w,i)=>{
      const mark=cmd.marks[i];
      if(mark==="0")return;
      w.local=mark==="2";
      w.stage=w.local?"qc":"ready";
      w.readyAt=Math.min(now,Math.max(now-86400000,cmd.times[i]||now));
      Object.assign(w,stamp);
    });
    Object.assign(l,{folder:cmd.folder,submitted:now,submittedBy:actor.name});
    return;
  }
  if(cmd.action==="hours"){
    validateWindows(board,cmd.hours);
    school.hours=cmd.hours;
    return;
  }
  if(cmd.action==="lesson" || cmd.action==="removeLesson"){
    const lesson=lessons.find(l=>l.id===cmd.target);
    if(cmd.target && !lesson) invalid("Sesi tidak ditemukan.");
    const roster=works.filter(w=>w.lessonId===cmd.target);
    if(cmd.action==="removeLesson"){
      if(roster.length) invalid("Sesi berisi proyek murid dan tidak dapat dihapus.");
      school.lessons=lessons.filter(l=>l!==lesson);
      return;
    }
    if(cmd.learners<roster.length) invalid("Jumlah murid lebih kecil dari jumlah proyek yang sudah ada.");
    const {target, ...fields}=cmd;
    const data={id:target??id, school:fields.school,group:fields.group,coach:fields.coach,
      start:fields.start,end:fields.end,delivery:fields.delivery,learners:fields.learners,
      onsite:fields.onsite,replacement:fields.replacement};
    if(lesson){
      Object.assign(lesson,data);
      for(const job of board.jobs){
        if(job.items && roster.some(w=>job.items!.includes(w.id))){
          Object.assign(job,describe(lesson,job.items.map(i=>roster.find(w=>w.id===i)!)));
        }
      }
    }else lessons.push(data);
    return;
  }
  if(cmd.action==="enqueue"){
    if(!board.printers.some(p=>p.id===cmd.printerId)) invalid("Pilih printer di center ini.");
    const selected=cmd.items.map(i=>works.find(w=>w.id===i)??invalid("Proyek tidak ditemukan."));
    const lesson=lessons.find(l=>l.id===selected[0].lessonId);
    if(!lesson||selected.some(w=>w.lessonId!==lesson.id||w.stage!=="ready"))
      invalid("Pilih proyek siap cetak dari satu sesi yang sama.");
    const job:Plate={...describe(lesson,selected),id,items:cmd.items,started:null,ready:cmd.ready,afterClass:true,
      minutes:cmd.minutes,note:cmd.note,printerId:cmd.printerId};
    insertSchoolPlate(board.jobs,job,lesson.delivery,school);
    validateWindows(board,school.hours);
    for(const w of selected) Object.assign(w,stamp,{stage:"queued"});
    return;
  }
  const work=works.find(w=>w.id===cmd.target);
  if(cmd.action==="work"){
    const lesson=lessons.find(l=>l.id===cmd.lessonId);
    if(!lesson || (cmd.target && (!work || work.lessonId!==lesson.id))) invalid("Periksa sesi dan proyek murid.");
    const names=cmd.student.split(/\r?\n/).map(n=>n.trim()).filter(Boolean);
    if(!names.length || (cmd.target && names.length!==1)) invalid("Periksa daftar murid.");
    const roster=works.filter(w=>w.lessonId===cmd.lessonId && w!==work);
    if(roster.length+names.length>lesson.learners) invalid("Daftar melebihi jumlah murid. Ubah jumlah murid di Kalender Sekolah.");
    const unique=new Set([...roster.map(w=>w.student),...names].map(n=>n.toLowerCase()));
    if(unique.size!==roster.length+names.length) invalid("Nama murid sama dalam satu sesi. Gunakan kode yang berbeda.");
    const input={lessonId:cmd.lessonId,title:cmd.title,link:cmd.link,grams:cmd.grams,...stamp};
    if(work){
      if(work.stage==="queued") invalid("Batalkan plate terlebih dahulu untuk mengubah proyek ini.");
      Object.assign(work,input,{student:names[0]});
    }else names.forEach((student,i)=>works.push({...input,student,id:i?crypto.randomUUID():id,stage:"draft",local:false,failures:0}));
    return;
  }
  if(!work) invalid("Proyek tidak ditemukan.");
  if(cmd.action==="removeWork"){
    if(work.stage!=="draft" || work.failures) invalid("Hanya draf tanpa riwayat gagal yang dapat dihapus.");
    school.works=works.filter(w=>w!==work);
    return;
  }
  if(cmd.action!=="advance" || !transitions[work.stage].includes(cmd.to)) invalid("Periksa tahap proyek.");
  if(cmd.to==="qc" && work.stage!=="approved") work.local=true;
  if(work.stage==="qc" && cmd.to==="ready"){work.failures++;work.local=false;}
  if(cmd.to==="draft"){
    if(work.stage==="qc" && !work.local) invalid("Hasil Hub perlu melalui QC.");
    work.local=false;
  }
  if(cmd.to==="handed" && work.stage==="approved") work.handedAt=now;
  if(cmd.to==="approved") delete work.handedAt;
  if(cmd.to==="delivered") work.deliveredAt=now;
  else delete work.deliveredAt;
  if(cmd.to==="draft")delete work.readyAt;
  if(work.stage==="draft"&&cmd.to==="ready")work.readyAt=now;
  Object.assign(work,stamp,{stage:cmd.to});
}

export function closeWorks(board:Board,job:Plate,result:"complete"|"fail"|"cancel",actor:Actor,now:number){
  if(!job.items) return;
  for(const w of board.school!.works){
    if(!job.items.includes(w.id)) continue;
    w.stage=result==="complete"?"qc":"ready";
    w.local=false;
    if(result==="fail") w.failures++;
    w.changed=now;
    w.by=actor.name;
  }
}
