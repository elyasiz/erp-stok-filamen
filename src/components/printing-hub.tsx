"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleAlert, Clock3, GraduationCap, History, Layers3, ListOrdered, Lock, MapPin, Pencil, Play, Plus, Printer, RefreshCw, RotateCcw, Settings2, Timer, Wrench, X } from "lucide-react";
import { useAuth } from "./auth-provider";
import { isStaff } from "@/lib/account-types";
import { centerLabel } from "@/lib/center-data";
import { centerTone } from "./center-tag";
import { clock, MINUTE, release, schedule, sideOf, type Action, type PrintData, type Side, type Slot } from "@/lib/printing";
import PrintingDialog, {type Editor} from "./printing-dialog";
import {dateLabel, dayOf, dueDate} from "@/lib/printing-school";
import {Today,QuickDialog} from "./printing-today";
import SchoolPage,{SchoolNav,type Page} from "./printing-school";
import "./printing.css";
import "./printing-school.css";

const sides = {
  school:{title:"Printing Hub Sekolah",name:"sekolah",hash:"#printing-sekolah"},
  center:{title:"Printing Hub Center",name:"center",hash:"#printing-center"},
};
// Center terakhir dibawa saat berpindah antara kedua Printing Hub, hanya untuk akun yang sama.
let last = {user:"",branch:""}, toQueue = false;
const endpoint = "/api/v1/printing";
const labels = { complete:"Selesai", cancel:"Dibatalkan", fail:"Gagal" };
const notices: Record<Action["action"],string> = {
  quick:"Rekap tersimpan. Status proyek sudah diperbarui.", lesson:"Sesi sekolah tersimpan.", hours:"Jam produksi diperbarui.", work:"Proyek murid tersimpan.",
  advance:"Status proyek diperbarui.", removeLesson:"Sesi dihapus.", removeWork:"Draf proyek dihapus.",
  enqueue:"Plate sekolah masuk antrean.", printer:"Printer tersimpan.", removePrinter:"Printer dihapus.", plate:"Antrean tersimpan.", prioritize:"Urutan diperbarui.",
  complete:"Hasil cetak dicatat di riwayat.", cancel:"Cetakan dibatalkan.", fail:"Cetakan gagal dicatat di riwayat.",
  start:"Waktu cetak mulai dihitung.", extend:"Estimasi diperpanjang 5 menit.",
};
type Controls = {side: Side; open: (editor: Editor) => void; send: (cmd: Action) => void; now: number; busy: boolean};
function duration(ms: number) {
  const seconds = Math.max(0,Math.ceil(ms/1000));
  return Math.floor(seconds/60) + ":" + String(seconds%60).padStart(2,"0");
}
function SlotRow({side, slot, position, now, open, send, busy, canStart, canPrioritize, machine, due}: Controls & {
  slot: Slot; position: number; canStart: boolean; canPrioritize: boolean; machine: string; due?:string;
}) {
  const { job, start, end, late } = slot;
  const running = job.started !== null;
  const overdue = running && end<=now;
  const target = job.id;
  const confirm = (action:"start"|"complete"|"fail"|"cancel",title:string, detail:string, label:string) =>
    open({kind:"confirm",command:{action,target},title,detail:job.project+" · "+job.students+" · "+machine+". "+detail,label});
  return <div className={`ph-row ${running ? "ph-running" : ""}`}>
    <div className="ph-order">{running ? <Layers3 size={18}/> : String(position+1).padStart(2,"0")}</div>
    <div className="ph-job">
      <h4>{job.project}</h4>
      <strong>{job.students}</strong>
      <p>{[job.session,job.coach].filter(Boolean).join(" · ")}</p>
      {job.note && <p className="ph-note">{job.note}</p>}
    </div>
    <div className="ph-time">
      <strong>{clock(start,now)} – {clock(end,now)}</strong>
      <p>{job.minutes} menit{side==="center" && ", kelas sampai "+clock(job.classEnd,now)}</p>
      {due && <p className={dayOf(Math.max(end,now))>due?"ph-risk":"ph-note"}>Serah terima {dateLabel(due)}{dayOf(Math.max(end,now))>due?" · Lewat tenggat":""}</p>}
      {side==="center" && late && <span className="ph-late"><Clock3 size={13}/>{start>=job.classEnd ? "Mulai setelah kelas" : "Selesai setelah kelas"}</span>}
    </div>
    <div className="ph-controls">
      {running ? <>
        <button className="button primary" disabled={busy} onClick={()=>confirm("complete","Cetakan selesai?","Pastikan hasil cetak sudah diperiksa.","Ya, selesai")}><Check size={16}/>Selesai</button>
        <button className="button secondary" disabled={busy} onClick={()=>send({action:"extend",target})}>+5 mnt</button>
        <button className="ph-link ph-risk" disabled={busy} onClick={()=>confirm("fail","Catat cetak gagal?",job.items?"Proyek kembali ke daftar siap cetak.":"Plate bisa dijadwalkan ulang melalui Riwayat.","Catat gagal")}>Gagal</button>
      </> : <>
        {canStart ? <button className="button primary" disabled={busy} onClick={()=>confirm("start","Mulai hitung waktu?","Konfirmasi saat printer sudah mulai mencetak. Timer ini hanya mencatat waktu di ERP.","Mulai timer")}><Play size={15}/>Mulai</button> :
          canPrioritize ? <button className="ph-link" disabled={busy} title="Dahulukan saat file siap" onClick={()=>send({action:"prioritize",target})}>Dahulukan</button> : <span className="ph-small">Terjadwal</span>}
        <button className="ph-icon" disabled={busy} title="Ubah atau pindah printer" aria-label={`Ubah ${job.project}`} onClick={()=>open({kind:"plate",job})}><Pencil size={16}/></button>
        <button className="ph-icon ph-risk" disabled={busy} title="Batalkan cetakan" aria-label={`Batalkan ${job.project}`} onClick={()=>confirm("cancel","Batalkan cetakan?","Plate akan dipindahkan ke riwayat.","Batalkan cetakan")}><X size={17}/></button>
      </>}
    </div>
    {running && <div className={`ph-progress ${overdue ? "ph-over" : ""}`}>
      <progress max={job.minutes*MINUTE} value={Math.max(0,now-start)} aria-label="Estimasi progres cetak"/>
      <b>{overdue ? "Cek printer · lewat " + duration(now-end) : "Sisa " + duration(end-now)}</b>
    </div>}
  </div>;
}

/** Waktu yang dipakai Printing Hub lain di printer yang sama; hanya bisa diubah di sana. */
function OtherRow({slot,now}:{slot:Slot;now:number}) {
  const {job,start,end}=slot, other=sides[sideOf(job)];
  return <div className="ph-row ph-other"><div className="ph-order"><Lock size={15}/></div>
    <div className="ph-job"><h4>{job.started===null?"Dipesan":"Sedang dipakai"} untuk {other.name}</h4><p>{job.project}, {job.students}</p></div>
    <div className="ph-time"><strong>{clock(start,now)} – {clock(end,now)}</strong>{job.started!==null && end<=now && <p className="ph-risk">Estimasi terlewat</p>}</div>
    <div className="ph-controls"><a className="ph-link" href={other.hash} onClick={()=>{toQueue=true;}}>Buka {other.title}</a></div>
  </div>;
}

function PrinterPanel({plan, care, later, staff, deadlines, go, ...controls}: Controls & { care: PrintData["care"][string] | undefined; plan: ReturnType<typeof schedule>; later: boolean; staff: boolean; deadlines:Map<string,string>; go:(page:Page)=>void }) {
  const {printer,slots,active,free,canStart} = plan;
  const {open, now, busy, side} = controls;
  const own = slots.filter(s=>sideOf(s.job)===side), waiting = own.filter(s=>s.job.started===null).length, others = slots.length-own.length;
  const cooling = !active && (printer.lastEnd ?? 0) + printer.gap*MINUTE > now;
  const over = active && slots[0].end<=now;
  const blocked = !!care?.blocked;
  const state = blocked ? "Jangan dipakai" : over ? "Cek printer" : active ? "Mencetak" : cooling ? "Jeda" : "Siap";
  return <section className="ph-panel">
    <header className="ph-head">
      <span className="ph-machine"><Printer size={23}/></span>
      <div className="ph-name">
        <div><h3>{printer.name}</h3><span className={`ph-state ${blocked ? "ph-blocked" : over || cooling ? "ph-amber" : active ? "ph-violet" : ""}`}>{state}</span></div>
        {(blocked || !!care?.due) && <a className="ph-link" href="#perawatan-printer"><Wrench size={14}/>{blocked ? "Lihat masalahnya" : "Waktunya dirawat"}</a>}
        <p>{waiting} menunggu{others>0 && ", "+others+" cetakan "+sides[side==="school"?"center":"school"].name}. Jeda {printer.gap} menit</p>
      </div>
      <div className="ph-free">
        <p>{over ? "Estimasi terlewat" : free>now ? "Siap setelah jeda" : "Tersedia"}</p>
        <strong>{over ? "Perlu konfirmasi" : free>now ? clock(free,now)+" WIB" : "Sekarang"}</strong>
      </div>
      <div className="ph-controls">
        {staff && <button className="ph-icon" disabled={busy} aria-label={"Atur "+printer.name} onClick={()=>open({kind:"printer",printer})}><Settings2 size={18}/></button>}
        {side==="center" && <button className="ph-icon" disabled={busy} aria-label={"Tambah cetakan ke "+printer.name} onClick={()=>open({kind:"plate",printerId:printer.id})}><Plus size={19}/></button>}
      </div>
    </header>
    {slots.map((slot,i)=>later && (!slot.late || sideOf(slot.job)!==side) ? null : sideOf(slot.job)!==side ? <OtherRow key={slot.job.id} slot={slot} now={now}/> : <SlotRow {...controls} machine={printer.name} due={deadlines.get(slot.job.items?.[0]??"")} slot={slot} key={slot.job.id} position={i} canStart={canStart && i===0 && !blocked}
      canPrioritize={i>0 && slots[i-1].job.started===null && release(slot.job)<=slots[i-1].start}/>)}
    {!slots.length && <div className="ph-idle"><span>Belum ada cetakan.</span>{side==="center"?<button className="ph-link" disabled={busy} onClick={()=>open({kind:"plate",printerId:printer.id})}>Tambah cetakan</button>:<button className="ph-link" onClick={()=>go("projects")}>Pilih proyek siap cetak</button>}</div>}
  </section>;
}

function HubContent({board,staff,tab,changeTab,go,...controls}: Controls & {
  board:PrintData;staff:boolean;tab:number;changeTab:(i:number)=>void;go:(page:Page)=>void;
}) {
  const {open,now,busy,side}=controls, school=side==="school";
  const plans=board.printers.map(p=>schedule(p,board.jobs,now,board.school?.hours));
  const deadlines=new Map<string,string>();
  if(board.school){
    const {hours,lessons,works}=board.school;
    const dates=new Map(lessons.map(l=>[l.id,dueDate(l.delivery,hours)]));
    for(const w of works) if(w.stage==="queued") deadlines.set(w.id,dates.get(w.lessonId)!);
  }
  const own=plans.flatMap(p=>p.slots).filter(s=>sideOf(s.job)===side);
  const running=own.filter(s=>s.job.started!==null).length;
  const late=school?own.filter(s=>dayOf(Math.max(s.end,now))>(deadlines.get(s.job.items?.[0]??"")??"9999")).length:own.filter(s=>s.late).length;
  const history=board.history.filter(j=>sideOf(j)===side);
  const count=plans.length;
  const stats=[
    school?{label:"Siap cetak",value:board.school?.works.filter(w=>w.stage==="ready").length??0,icon:GraduationCap,tone:"slate"}:{label:"Printer",value:count,icon:Printer,tone:"slate"},
    {label:"Mencetak",value:running,icon:Layers3,tone:"blue"},
    {label:"Menunggu",value:own.length-running,icon:ListOrdered,tone:"green"},
    {label:school?"Lewat tenggat":"Setelah kelas",value:late,icon:Clock3,tone:"orange"},
  ];
  if (!board.branch) return <div className="ph-empty"><MapPin/><h2>Belum ada center</h2><p>{staff ? "Tambahkan center terlebih dahulu di Stok Center." : "Minta admin menugaskan akun Anda ke center di Stok Center."}</p></div>;
  return <>
    <div className="ph-stats">{stats.map(({label,value,icon:Icon,tone})=><div key={label}>
      <span className={"ph-badge "+tone}><Icon size={21}/></span><div><p>{label}</p><b>{value}</b></div>
    </div>)}</div>
    <div className="ph-bar"><div className="ph-tabs">{["Antrean", "Setelah kelas", "Riwayat"].map((text,i)=>school&&i===1?null:
      <button type="button" key={text} onClick={()=>changeTab(i)} aria-pressed={tab===i}>{i===2 && <History size={16}/>}{text}{i===1 && late>0 && <span>{late}</span>}</button>)}</div>
      {count>0 && <div className="ph-controls">
        {staff && <button className="button secondary" onClick={()=>open({kind:"printer"})} disabled={busy}><Printer size={17}/>Tambah printer</button>}
        {school?<button className="button primary" onClick={()=>go("projects")}><GraduationCap size={18}/>Pilih proyek</button>:
          <button className="button primary" onClick={()=>open({kind:"plate"})} disabled={busy}><Plus size={18}/>Tambah cetakan</button>}
      </div>}</div>
    {tab===2 ? <>
      <p className="ph-small">100 cetakan {sides[side].name} terakhir, termasuk yang gagal dan dibatalkan.</p>
      {history.length ? <div className="ph-panel">{history.map(j=><div className="ph-row ph-history" key={j.id}>
        <div className="ph-job"><h4>{j.project}</h4><strong>{j.students}</strong><p>{[j.printerName,j.session,j.coach].filter(Boolean).join(" · ")}</p></div>
        <div><span className={"ph-state "+(j.outcome==="complete"?"":"ph-amber")}>{labels[j.outcome]}</span><p>{clock(j.ended,now)} WIB · {j.closedBy}</p>
          {j.started!==null && <p>Aktual {Math.ceil((j.ended-j.started)/MINUTE)} menit</p>}</div>
        {!school && count>0 && <button className="ph-link" disabled={busy} onClick={()=>open({kind:"plate",job:j,copy:true})}><RotateCcw size={15}/>Cetak ulang</button>}
      </div>)}</div> : <div className="ph-empty"><History/><h2>Belum ada riwayat cetak</h2></div>}
    </> : !count ? <div className="ph-empty"><Printer size={34}/><h2>Daftarkan printer pertama</h2>
      <p>{staff?"Beri nama sesuai label mesin di center dan atur jeda antarplate.":"Minta admin menambahkan printer di center ini."}</p>
      {staff && <button className="button primary" disabled={busy} onClick={()=>open({kind:"printer"})}><Plus size={18}/>Tambah printer</button>}</div> :
      tab===1 && late===0 ? <div className="ph-empty"><Check/><h2>Tidak ada cetakan setelah kelas</h2></div> : <>
        {tab===1 && <p className="ph-small">Termasuk plate yang masih berjalan saat kelas berakhir. Urutan tetap mengikuti antrean lengkap tiap printer.</p>}
        {plans.filter(p=>!tab || p.slots.some(s=>s.late && sideOf(s.job)===side)).map(plan=>
          <PrinterPanel {...controls} care={board.care[plan.printer.id]} go={go} deadlines={deadlines} key={plan.printer.id} staff={staff} plan={plan} later={tab===1}/>)}
      </>}
    <p className="ph-help"><Timer size={16}/>Waktu dalam WIB. Coach memulai dan menutup timer secara manual. ERP tidak mengendalikan mesin.</p>
  </>;
}

export default function PrintingHub({side}:{side:Side}) {
  const {user}=useAuth();
  const staff=!!user && isStaff(user);
  const [board,setBoard]=useState<PrintData|null>(null);
  const [now,setNow]=useState(0);
  const [tab,setTab]=useState(0);
  const [page,setPage]=useState<Page>(side==="center"||toQueue?"queue":staff?"home":"today");
  const [filter,setFilter]=useState("");
  function go(next:Page,lesson=""){
    setPage(next);setFilter(lesson);setTab(0);
  }
  const [editor,setEditor]=useState<Editor|null>(null);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const offset=useRef(0);
  const request=useRef<AbortController|null>(null);
  const pending=useRef({key:"",id:""});
  const writing=useRef(false);
  const [selected,setSelected]=useState("");
  const account=user?.id??"";
  const load=useCallback(async(branch:string)=>{
    request.current?.abort();
    const req=new AbortController();
    request.current=req;
    setLoading(true);
    try {
      const r=await fetch(endpoint+(branch?"?"+new URLSearchParams({branch}):""),{cache:"no-store",signal:req.signal});
      const data=await r.json();
      if(req.signal.aborted) return;
      if(!r.ok) {
        if(r.status===403 || r.status===401) { setBoard(null); setSelected(""); last={user:"",branch:""}; }
        throw new Error(data.message);
      }
      offset.current=data.now-Date.now();
      setNow(data.now); setBoard(data); setSelected(data.branch); setError(""); last={user:account,branch:data.branch};
    } catch(e) {
      if(!req.signal.aborted) setError(e instanceof Error ? e.message : "Antrean belum berhasil dimuat.");
    } finally {
      if(!req.signal.aborted) setLoading(false);
    }
  },[account]);
  useEffect(()=>{
    toQueue=false;
    const start=window.setTimeout(()=>void load(last.user===account?last.branch:""),0);
    const tick=window.setInterval(()=>setNow(Date.now()+offset.current),1000);
    return ()=>{ clearTimeout(start); clearInterval(tick); request.current?.abort(); };
  },[load,account]);
  useEffect(()=>{
    if(editor || busy || !board) return;
    const refresh=()=>{if(document.visibilityState==="visible" && !writing.current) void load(selected);};
    const timer=window.setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[load,selected,editor,busy,board]);
  useEffect(()=>{
    if(!notice) return;
    const reset=window.setTimeout(()=>setNotice(""),4000);
    return ()=>clearTimeout(reset);
  },[notice]);
  const open=(form:Editor)=>{
    request.current?.abort(); setLoading(false); setError("");setNotice("");setEditor(form);
  };
  const close=()=>{setEditor(null);setError("");void load(selected);};
  async function send(cmd:Action) {
    if(!board || writing.current) return;
    request.current?.abort(); setLoading(false);
    writing.current=true; setBusy(true); setError(""); setNotice("");
    const body={...cmd,branch:board.branch,revision:board.revision};
    const key=JSON.stringify(body);
    try {
      if(pending.current.key!==key) pending.current={key,id:crypto.randomUUID()};
      const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...body,id:pending.current.id})});
      const result=await r.json();
      if(!r.ok) {
        if(r.status===403 || r.status===401 || r.status===409) {
          setEditor(null); await load(selected);
        }
        throw new Error(result.message);
      }
      pending.current={key:"",id:""};
      setEditor(null); setNotice(notices[cmd.action]);
      if(cmd.action==="plate" || cmd.action==="printer" && page!=="home" || cmd.action==="enqueue") go("queue");
      if(cmd.action==="lesson" && page!=="calendar") go("calendar");
      if(cmd.action==="work" && page!=="projects") go("projects",cmd.lessonId);
      if(cmd.action==="advance" && cmd.to==="ready" && page==="qc") go("projects",filter);
      await load(selected);
    } catch(e) {
      setError(e instanceof Error ? e.message : "Periksa koneksi, lalu muat ulang antrean.");
    } finally {
      writing.current=false;setBusy(false);
    }
  }
  return <div className="ph" data-side={side}>
    <div className="module-heading">
      <div><h1>{sides[side].title}</h1>{now>0 && <p>{new Date(now).toLocaleDateString("id-ID",{timeZone:"Asia/Jakarta",weekday:"long",day:"numeric",month:"short"})}, {clock(now,now)} WIB</p>}</div>
    {board?.branch && <div className="ph-toolbar">
      <label className={"center-pick"+centerTone(board.centers.find(c=>c.name===board.branch)?.color)}><MapPin size={17}/><select aria-label="Center" value={board.branch} disabled={busy || loading} onChange={e=>{
        setTab(0);setFilter("");setNotice("");setBoard(null);setSelected(e.target.value);void load(e.target.value);
      }}>{board.centers.map(c=><option key={c.name} value={c.name}>{c.displayName || centerLabel(c.name)}</option>)}</select></label>
      <button className="ph-icon" disabled={loading || busy} onClick={()=>void load(selected)} aria-label="Muat ulang antrean"><RefreshCw className={loading ? "spin" : ""} size={16}/></button>
    </div>}
    </div>
    {side==="school" && board?.branch && <SchoolNav page={page} go={go}/>}
    {error && !editor && <div role="alert" className="ph-error"><CircleAlert size={18}/>{error}<button className="ph-link" onClick={()=>void load(selected)}>Muat ulang</button></div>}
    {notice && <div role="status" className="ph-toast"><Check size={16}/>{notice}</div>}
    {board?.branch && page==="today" ?
      <Today board={board} now={now} name={user?.name??""} staff={staff} open={open} go={go} busy={busy}/> :
      board && board.branch && page!=="queue" ?
      <SchoolPage key={board.branch+":"+page} board={board} now={now} page={page} open={open} send={send}
        go={go} staff={staff} busy={busy} filter={filter} select={setFilter}/> :
      board ? <HubContent side={side} go={go} board={board} now={now} staff={staff} open={open} send={send} busy={busy} tab={tab} changeTab={setTab}/> :
      loading ? <div className="ph-empty" role="status">Memuat antrean cetak…</div> : null}
    {editor?.kind==="quick" && board ? <QuickDialog board={board} now={now} lesson={editor.lesson} busy={busy} error={error} close={close} save={send}/> : editor && editor.kind!=="quick" && board && <PrintingDialog board={board} now={now} editor={editor} busy={busy} error={error} close={close} save={send}/>}
  </div>;
}
