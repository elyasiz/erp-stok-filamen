import {useEffect, useRef, useState, type ReactNode} from "react";
import {ArrowRight, CalendarDays, ChevronRight, ClipboardCheck, ClipboardList, Clock3, ExternalLink,
  FileChartColumn, GraduationCap, LayoutDashboard, Pencil, Plus, Printer, Settings2, Trash2} from "lucide-react";
import {clock, schedule, sideOf, wibInput, type Action, type PrintData} from "@/lib/printing";
import {dateLabel, dayNames, dayOf, dueDate, emptySchool, periods, stages, totals,
  windowMinutes, type Stage, type Work, type Lesson} from "@/lib/printing-school";
import type {Editor} from "./printing-dialog";

const pages=[
  ["today","Hari Ini",ClipboardList],
  ["home","Ringkasan",LayoutDashboard],["calendar","Kalender",CalendarDays],
  ["projects","Proyek Murid",GraduationCap],["queue","Antrean Cetak",Printer],
  ["qc","QC & Serah Terima",ClipboardCheck],["reports","Laporan",FileChartColumn],
] as const;
export type Page=typeof pages[number][0];
export function SchoolNav({page,go}:{page:Page;go:(p:Page)=>void}){
  const nav=useRef<HTMLElement>(null);
  useEffect(()=>{
    const bar=nav.current,item=bar?.querySelector("[aria-pressed=true]");
    if(bar&&item)bar.scrollLeft+=item.getBoundingClientRect().left-bar.getBoundingClientRect().left-(bar.clientWidth-item.clientWidth)/2;
  },[page]);
  return <nav ref={nav} className="ps-nav" aria-label="Menu Printing Hub Sekolah">{pages.map(([key,label,Icon])=>
    <button key={key} aria-pressed={page===key} onClick={()=>go(key)}><Icon size={17}/>{label}</button>)}</nav>;
}
type Props={board:PrintData;now:number;open:(e:Editor)=>void;send:(a:Action)=>void;busy:boolean;staff:boolean;
  page:Page;go:(page:Page,lesson?:string)=>void;filter:string;select:(id:string)=>void};
const stamp=(ms:number)=>wibInput(ms).slice(11);
const lessonName=(l:Lesson)=>l.school+" · "+l.group;
const activeQC=(w:Work)=>["qc","approved","handed","delivered"].includes(w.stage);
function Stats({rows}:{rows:[string,ReactNode][]}){
  return <div className="ph-stats">{rows.map(([label,n])=><div key={label}><div><p>{label}</p><b>{n}</b></div></div>)}</div>;
}
function LessonSummary({l,board,now,go}:{l:Lesson}&Pick<Props,"board"|"now"|"go">){
  const {hours,works}=board.school!;
  const sums=totals(works.filter(w=>w.lessonId===l.id));
  const due=dueDate(l.delivery,hours);
  const pending=l.learners-sums.handed;
  const late=due<dayOf(now);
  return <button className="ps-summary" onClick={()=>go("projects",l.id)}>
    <span><strong>{lessonName(l)}</strong><small>{pending ? "Serah terima "+dateLabel(due) : "Pembagian "+dateLabel(l.delivery)}</small></span>
    <span className={"ph-state "+(pending?(late?"ph-amber":"ph-violet"):"")}>{pending && late?"Lewat tenggat":sums.handed+"/"+l.learners+" ke coach"}</span>
    <ChevronRight size={17}/></button>;
}
function Overview({board,now,staff,go,open,busy}:Props){
  const {hours:h,lessons,works}=board.school??emptySchool();
  const plans=board.printers.map(p=>schedule(p,board.jobs,now,h));
  const capacity=board.printers.reduce((sum,p)=>sum+windowMinutes(h).reduce((n,m)=>n+Math.floor(m/(h.estimate+p.gap)),0),0);
  const sums=totals(works);
  const upcoming=lessons.filter(l=>works.filter(w=>w.lessonId===l.id&&w.stage==="delivered").length<l.learners)
    .sort((a,b)=>a.delivery.localeCompare(b.delivery));
  const actions=[
    ["Proyek murid",works.length,GraduationCap,"slate","projects"],["Siap cetak",sums.ready,Clock3,"orange","projects"],
    ["Dalam antrean",board.jobs.filter(j=>sideOf(j)==="school").length,Printer,"blue","queue"],["QC & distribusi",sums.pending,ClipboardCheck,"green","qc"],
  ] as const;
  return <>
    <div className="ph-stats ps-stats">{actions.map(([label,n,Icon,tone,page])=><button key={label} onClick={()=>go(page)}>
      <span className={"ph-badge "+tone}><Icon size={21}/></span><span><small>{label}</small><b>{n}</b></span></button>)}</div>
    <div className="ps-split">
      <section className="ph-panel">
        <header className="ps-head"><h3>Agenda sekolah</h3><button className="ph-link" onClick={()=>go("calendar")}>Kalender<ArrowRight size={15}/></button></header>
        {upcoming.length?upcoming.slice(0,5).map(l=><LessonSummary key={l.id} l={l} board={board} now={now} go={go}/>):<div className="ps-intro">
          <span className="ph-badge blue"><CalendarDays size={23}/></span>
          <h3>{lessons.length?"Semua produk sudah dibagikan":"Jadwalkan kelas pertama"}</h3>
          <p>Masukkan sesi desain dan tanggal pembagian untuk menghitung tenggat serah terima.</p>
          <button disabled={busy} className="button primary" onClick={()=>open({kind:"lesson"})}><Plus size={17}/>Tambah sesi</button></div>}
      </section>
      <section className="ph-panel ps-cap">
        <header className="ps-head"><h3>Produksi sekolah</h3>{staff && <button className="ph-link" disabled={busy} onClick={()=>open({kind:"hours"})}><Settings2 size={16}/>Atur jam</button>}</header>
        <div><strong>{periods(h).map(p=>p.join("–")).join(" / ")} WIB</strong>
          <p>{[1,2,3,4,5,6,0].filter(i=>h.weekdays.includes(i)).map(i=>dayNames[i]).join(" · ")}</p></div>
        <div className="ps-capacity"><b>{capacity}</b><span>plate / hari kerja</span></div>
        <p>{plans.length?plans.length+" printer · "+h.estimate+" menit cetak per plate ditambah jeda tiap printer.":"Daftarkan printer untuk menghitung kapasitas harian."}</p>
        {!!h.holidays.length && <p>Libur Hub · {h.holidays.filter(d=>d>=dayOf(now)).map(dateLabel).slice(0,3).join(", ")||"Tidak ada libur mendatang"}</p>}
      </section>
    </div>
    <section className="ph-panel"><header className="ps-head"><h3>Aktivitas printer</h3>
      <button className="ph-link" onClick={()=>go("queue")}>Buka antrean<ArrowRight size={15}/></button></header>
      {plans.length?<div className="ps-machines">{plans.map(({printer:p,active,slots,free})=>
        <button key={p.id} onClick={()=>go("queue")}><span className="ph-machine"><Printer size={19}/></span>
          <span><strong>{p.name}</strong><small>{active?"Mencetak "+active.project+(sideOf(active)==="center"?" (center)":""):slots.length?"Mulai "+clock(slots[0].start,now):free>now?"Jeda hingga "+clock(free,now):"Siap digunakan"}</small></span></button>)}</div>:
        <div className="ph-idle"><p>Belum ada printer di center ini.</p>{staff&&<button disabled={busy} className="ph-link" onClick={()=>open({kind:"printer"})}><Plus size={16}/>Tambah printer</button>}</div>}
    </section>
  </>;
}
function WorkButtons({w,open,send,busy,board,go}:{w:Work}&Props){
  function move(to:Stage,label:string,primary=false,ask=false){
    const command:Action={action:"advance",target:w.id,to};
    return <button disabled={busy} className={primary?"button primary":"ph-link"} onClick={()=>ask?
      open({kind:"confirm",command,title:label+"?",label,detail:w.student+" · "+w.title+". "+(to==="ready"?"Hasil dicatat gagal dan proyek kembali ke daftar siap cetak.":"Status akan menjadi "+stages[to]+".")}):send(command)}>{label}</button>;
  }
  const edit=<button className="ph-icon" disabled={busy} aria-label={"Ubah proyek "+w.student} onClick={()=>open({kind:"work",work:w})}><Pencil size={15}/></button>;
  const queue=board.printers.length>0?<button className="button primary" disabled={busy} onClick={()=>open({kind:"enqueue",work:w})}>Susun plate</button>:
    <button className="ph-link" onClick={()=>go("queue")}>Lihat printer</button>;
  return <div className="ph-controls">
    {w.stage==="draft"&&<>{move("ready","File siap",true)}{move("qc","Tercetak di sekolah",false,true)}</>}
    {w.stage==="ready"&&<>{queue}{move("draft","Revisi file")}{move("qc","Tercetak di sekolah",false,true)}</>}
    {w.stage==="queued"&&<button className="ph-link" onClick={()=>go("queue")}>Buka antrean<ChevronRight size={15}/></button>}
    {w.stage==="qc"&&<>{move("approved","Lolos QC",true)}{move("ready","Cetak ulang",false,true)}{w.local && move("draft","Koreksi",false,true)}</>}
    {w.stage==="approved"&&<>{move("handed","Serahkan ke coach",true,true)}{move("qc","Koreksi QC",false,true)}</>}
    {w.stage==="handed"&&<>{move("delivered","Diterima murid",true,true)}{move("approved","Koreksi",false,true)}</>}
    {w.stage==="delivered"&&move("handed","Koreksi penerimaan",false,true)}
    {w.stage!=="queued"&&edit}
    {w.stage==="draft"&&!w.failures&&<button className="ph-icon ph-risk" disabled={busy} aria-label={"Hapus proyek "+w.student} onClick={()=>open({kind:"confirm",command:{action:"removeWork",target:w.id},title:"Hapus draf proyek?",label:"Hapus",detail:w.student+" · "+w.title})}><Trash2 size={15}/></button>}
  </div>;
}
function Report({list,works}:{list:Lesson[];works:Work[]}){
  const s=totals(works);
  const reviewed=s.firstPass+s.failed;
  return <>
    <Stats rows={[["Proyek",works.length],["Lolos QC pertama",reviewed?Math.round(100*s.firstPass/reviewed)+"%":"—"],["Gagal cetak / QC",s.attempts],["Filamen tercatat",s.grams+" g"]]}/>
    <section className="ph-panel"><div className="ps-scroll"><table><thead><tr>{["Sekolah dan sesi","Murid","Di sekolah","Di Hub","Lolos QC","Ke coach","Dibagikan","Filamen"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{list.map(l=>{
        const t=totals(works.filter(w=>w.lessonId===l.id));
        return <tr key={l.id}><td><strong>{lessonName(l)}</strong><small>{dateLabel(dayOf(l.start))}</small></td>
          <td>{l.learners}</td><td>{t.local}</td><td>{t.printed-t.local}</td><td>{t.passed}</td><td>{t.handed}</td><td>{t.received}</td><td>{t.grams} g</td></tr>;
      })}</tbody></table></div></section>
    <p>Persentase dihitung dari proyek yang sudah lolos QC atau pernah gagal. Gram berasal dari isian proyek murid dan tidak mengurangi stok otomatis.</p>
  </>;
}

export default function SchoolPage(props:Props){
  const {board,now,busy,open,go,page,filter,select}=props;
  const {hours,lessons,works}=board.school??emptySchool();
  const [query,setQuery]=useState("");
  const [status,setStatus]=useState("");
  const [month,setMonth]=useState("");
  if(page==="home")return <Overview {...props}/>;
  const calendar=page==="calendar", reports=page==="reports",qc=page==="qc";
  const active=lessons.find(l=>l.id===filter);
  const ordered=[...lessons].sort((a,b)=>calendar?a.start-b.start:a.delivery.localeCompare(b.delivery));
  const list=ordered.filter(l=>calendar?(!month||dayOf(l.start).startsWith(month)||l.delivery.startsWith(month)):!active||active.id===l.id);
  const scope=works.filter(w=>!active || w.lessonId===active.id);
  const rows=scope.filter(w=>(!qc||activeQC(w))&&(!status||w.stage===status)&&
    (w.student+" "+w.title).toLowerCase().includes(query.trim().toLowerCase()));
  const title=calendar?"Kalender sekolah":qc?"QC & Serah Terima":reports?"Laporan produksi":"Proyek Murid";
  const addLesson=<button className="button primary" disabled={busy} onClick={()=>open({kind:"lesson"})}><Plus size={16}/>Tambah sesi</button>;
  const addWork=<button className="button primary" disabled={busy} onClick={()=>open({kind:"work",lessonId:active?.id})}><Plus size={16}/>Tambah proyek</button>;
  if(!lessons.length)return <section className="ph-empty"><CalendarDays size={32}/><h2>{title}</h2>
    <p>Tambahkan sesi sekolah untuk mulai mencatat proyek murid dan jadwal pembagian.</p>{addLesson}</section>;
  return <>
    <div className="ps-head ps-title"><h2>{title}</h2>{calendar?addLesson:!qc&&!reports?addWork:null}</div>
    <div className="ps-filter">{calendar ? <>
      <label>Bulan agenda <input type="month" aria-label="Bulan agenda" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      {month?<button className="ph-link" onClick={()=>setMonth("")}>Semua bulan</button>:<p>Semua sesi · Urut berdasarkan tanggal desain</p>}</>:
      <select aria-label="Filter sesi" value={active?.id??""} onChange={e=>select(e.target.value)}>
        <option value="">Semua sesi sekolah</option>{ordered.map(l=><option key={l.id} value={l.id}>{lessonName(l)} · {dateLabel(dayOf(l.start))}</option>)}</select>}
      {!reports&&!calendar&&<>
        <select aria-label="Filter status" value={status} onChange={e=>setStatus(e.target.value)}>
          <option value="">Semua status</option>{Object.entries(stages).filter(([key])=>!qc||["qc","approved","handed","delivered"].includes(key))
            .map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>
        <input type="search" placeholder="Cari murid atau proyek" aria-label="Cari murid atau proyek" value={query} onChange={e=>setQuery(e.target.value)}/></>}
    </div>
    {reports?<Report works={scope} list={list}/>:calendar?<>
      {!list.length && <div className="ph-empty"><h3>Tidak ada sesi pada bulan ini</h3></div>}
      {list.map(l=>{
        const roster=works.filter(w=>w.lessonId===l.id);
        const t=totals(roster);
        const due=dueDate(l.delivery,hours);
        const hubTarget=l.learners-(l.end<=now?t.local:Math.max(l.onsite,t.local));
        const warn=t.handed<l.learners && (due<dayOf(now)||due<=dayOf(l.end));
        return <section className="ph-panel" key={l.id}>
          <header className="ps-head"><div><h3>{lessonName(l)}</h3><p>Coach {l.coach} · {roster.length}/{l.learners} proyek terdaftar</p></div>
            <div className="ph-controls"><button className="ph-link" disabled={busy} onClick={()=>open({kind:"lesson",lesson:l})}><Pencil size={15}/>Edit sesi</button>
              {!roster.length && <button className="ph-icon ph-risk" aria-label={"Hapus sesi "+l.group} disabled={busy} onClick={()=>open({kind:"confirm",title:"Hapus sesi kosong?",label:"Hapus",detail:lessonName(l),command:{action:"removeLesson",target:l.id}})}><Trash2 size={15}/></button>}</div></header>
          <div className="ps-agenda">
            <div><span className={"ph-state "+(l.replacement?"":"ph-violet")}>{l.replacement?"Kelas pengganti":"Desain & cetak"}</span>
              <strong>{dateLabel(dayOf(l.start))}</strong><p>{stamp(l.start)}–{stamp(l.end)} WIB</p></div>
            <div><span className={"ph-state "+(warn?"ph-amber":"")}>Serah terima{warn?" · Periksa tenggat":""}</span>
              <strong>{dateLabel(due)}</strong><p>{t.handed}/{l.learners} diterima coach</p></div>
            <div><span className="ph-state ph-amber">Pembagian</span><strong>{dateLabel(l.delivery)}</strong><p>{t.received}/{l.learners} diterima murid</p></div>
          </div><footer className="ps-head"><p title="Setelah kelas, kebutuhan Hub mengikuti jumlah cetakan yang berhasil di sekolah.">Cetak di sekolah {t.local}/{l.onsite} · Tercetak di Hub {t.printed-t.local}/{hubTarget}</p>
            <button className="ph-link" onClick={()=>go("projects",l.id)}>Proyek murid<ArrowRight size={16}/></button></footer>
        </section>;
      })}
    </>:<>
      {qc && <p>Periksa tiap produk, lalu catat penerimaan oleh coach dan murid. Jika satu produk gagal QC, pilih Cetak ulang pada barisnya.</p>}
      {!rows.length?<section className="ph-empty"><ClipboardList/><h3>{status||query?"Tidak ada hasil yang sesuai":qc?"Belum ada produk untuk diperiksa":"Belum ada proyek murid"}</h3>
        {!status&&!query&&<p>{qc?"Hasil cetak sekolah dan plate Hub yang selesai akan muncul di sini.":"Tambahkan daftar murid sekaligus dengan satu nama atau kode per baris."}</p>}</section>:
        list.map(l=>{
          const items=rows.filter(w=>w.lessonId===l.id);
          if(!items.length) return null;
          return <section className="ph-panel" key={l.id}><header className="ps-head"><div><h3>{lessonName(l)}</h3>
            <p>{l.coach} · Serah terima {dateLabel(dueDate(l.delivery,hours))} · Pembagian {dateLabel(l.delivery)}</p></div>
            <button className="ph-link" onClick={()=>go(qc?"projects":"qc",l.id)}>{qc?"Lihat proyek":"Buka QC"}<ChevronRight size={15}/></button></header>
            {items.map(w=><div className="ps-work" key={w.id}>
              <div><h4>{w.student}</h4><p>{w.title}{w.grams?" · "+w.grams+" g":""}</p>
                {(w.link||l.folder) && <a className="ph-link" target="_blank" rel="noreferrer" href={w.link||l.folder}>{w.link?"File desain":"Folder kelas"}<ExternalLink size={13}/></a>}</div>
              <div><span className={"ph-state "+(w.stage==="draft"||w.stage==="qc"?"ph-amber":w.stage==="queued"?"ph-violet":"")}>{stages[w.stage]}</span>
                <small>{w.readyAt?"Siap "+clock(w.readyAt,now)+" · ":""}{w.local?"Sekolah · ":activeQC(w)?"Hub · ":""}{w.failures?w.failures+" gagal · ":""}{w.by} · {clock(w.changed,now)}</small></div>
              <WorkButtons {...props} w={w}/>
            </div>)}</section>;
        })}
    </>}
  </>;
}
