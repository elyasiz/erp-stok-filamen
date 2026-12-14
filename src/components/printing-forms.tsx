import {useState} from "react";
import {CalendarClock, Plus, X} from "lucide-react";
import {clock, fromWib, insertSchoolPlate, schedule, wibInput, type Plate, type PrintData} from "@/lib/printing";
import {dayNames, dateLabel, dayOf, dueDate, emptySchool, fits, shifted, type Lesson, type Work,
  type SchoolAction, type Hours} from "@/lib/printing-school";

export type SchoolForm = {kind:"hours"} | {kind:"lesson";lesson?:Lesson} |
  {kind:"work";lessonId?:string;work?:Work} | {kind:"enqueue";work:Work};

export const schoolTitles={hours:"Jam produksi sekolah",lesson:"Sesi sekolah",work:"Proyek murid",enqueue:"Susun plate sekolah"};
export function submitSchool(e:SchoolForm,form:FormData):SchoolAction{
  const str=(key:string)=>String(form.get(key)??"").trim();
  switch(e.kind){
    case "hours": return {action:"hours",hours:{open:str("open"),close:str("close"),pause:str("pause"),resume:str("resume"),
      estimate:Number(str("estimate")),weekdays:form.getAll("days").map(Number),holidays:form.getAll("holidays").map(String)}};
    case "lesson": return {action:"lesson",target:e.lesson?.id,school:str("school"),group:str("group"),coach:str("coach"),
      learners:Number(str("learners")),onsite:Number(str("onsite")),replacement:form.has("replacement"),
      start:fromWib(str("date")+"T"+str("start")),end:fromWib(str("date")+"T"+str("end")),delivery:str("delivery")};
    case "work":return {action:"work",target:e.work?.id,lessonId:e.work?.lessonId??str("lessonId"),title:str("title"),
      student:str("student"),link:str("link"),grams:Number(str("grams"))};
    case "enqueue":return {action:"enqueue",items:[e.work.id,...form.getAll("items").map(String)],
      ready:fromWib(str("ready")),minutes:Number(str("minutes")),printerId:str("printerId"),note:str("note")};
  }
}
function TimeFields({h}:{h:Hours}){
  const [rest,setRest]=useState(!!h.pause);
  const [holidays,setHolidays]=useState(h.holidays);
  const [date,setDate]=useState("");
  return <>
    <p>Jam ini mengatur antrean proyek sekolah di center yang dipilih. Cetakan kelas reguler tetap mengikuti waktu kelas.</p>
    <fieldset><legend>Hari kerja Hub</legend><div className="ps-days">{[1,2,3,4,5,6,0].map(i=>
      <label key={i}><input type="checkbox" name="days" value={i} defaultChecked={h.weekdays.includes(i)}/><span>{dayNames[i]}</span></label>)}</div></fieldset>
    <div className="ph-pair">
      <label>Mulai (WIB)<input name="open" type="time" defaultValue={h.open} required/></label>
      <label>Selesai (WIB)<input name="close" type="time" defaultValue={h.close} required/></label>
    </div>
    <label className="ph-check"><input type="checkbox" checked={rest} onChange={e=>setRest(e.target.checked)}/>Jeda istirahat</label>
    {rest && <div className="ph-pair">
      <label>Mulai istirahat<input name="pause" type="time" defaultValue={h.pause||"12:00"} required/></label>
      <label>Kembali produksi<input name="resume" type="time" defaultValue={h.resume||"12:30"} required/></label>
    </div>}
    <label>Durasi acuan per plate (menit)<input name="estimate" type="number" min="1" max="1440" defaultValue={h.estimate} required/></label>
    <p>Estimasi kapasitas juga memperhitungkan jeda antarplate di pengaturan masing-masing printer.</p>
    <div className="ps-flex"><label>Hari libur Hub<input type="date" value={date} onChange={e=>setDate(e.target.value)} min="2000-01-01" max="2099-12-31"/></label>
      <button className="button secondary" type="button" disabled={!date || holidays.includes(date)} onClick={()=>{setHolidays([...holidays,date].sort());setDate("");}}><Plus size={16}/>Tambah libur</button></div>
    {!!holidays.length && <div className="ps-tags">{holidays.map(d=><span key={d}><input type="hidden" name="holidays" value={d}/>{dateLabel(d)}
      <button type="button" aria-label={"Hapus libur "+d} onClick={()=>setHolidays(holidays.filter(t=>t!==d))}><X size={16}/></button></span>)}</div>}
  </>;
}
function LessonFields({l,h,now}:{l?:Lesson;h:Hours;now:number}){
  const [date,setDate]=useState(dayOf(l?.start??now));
  const [delivery,setDelivery]=useState(l?.delivery??shifted(date,7));
  const [manual,setManual]=useState(!!l);
  const due=delivery && /^20\d\d-/.test(delivery) ? dueDate(delivery,h) : "";
  return <>
    <div className="ph-pair">
      <label>Sekolah<input name="school" autoFocus required defaultValue={l?.school} maxLength={40} placeholder="Nama sekolah"/></label>
      <label>Kelas atau sesi<input name="group" required defaultValue={l?.group} maxLength={26} placeholder="Kelas 3A · Sesi 1"/></label>
    </div>
    <div className="ph-pair">
      <label>Coach<input name="coach" required defaultValue={l?.coach} maxLength={60} placeholder="Nama coach"/></label>
      <label>Tanggal desain dan cetak<input name="date" type="date" required min="2000-01-01" max="2099-12-30" value={date}
        onChange={e=>{const d=e.target.value;setDate(d);if(!manual&&d)setDelivery(shifted(d,7));}}/></label>
      <label>Mulai kelas (WIB)<input type="time" name="start" defaultValue={l?wibInput(l.start).slice(11):"13:00"} required/></label>
      <label>Selesai kelas (WIB)<input type="time" name="end" defaultValue={l?wibInput(l.end).slice(11):"14:00"} required/></label>
      <label>Jumlah murid<input name="learners" defaultValue={l?.learners??20} type="number" required min={1} max={999}/></label>
      <label>Target cetak di sekolah<input name="onsite" defaultValue={l?.onsite??3} type="number" required min={0} max={999}/></label>
    </div>
    <label className="ph-check"><input name="replacement" type="checkbox" defaultChecked={l?.replacement}/>Kelas pengganti</label>
    <label>Pembagian di sesi berikutnya<input name="delivery" type="date" required value={delivery} min={date} max="2099-12-31" onChange={e=>{setDelivery(e.target.value);setManual(true);}}/></label>
    {due && <div className={"ph-estimate "+(due<=date?"ph-warn":"")}><CalendarClock size={19}/><div><strong>Serah terima ke coach · {dateLabel(due)}</strong>
      <p>{due<=date?"Waktu produksi terbatas. Periksa jadwal sebelum menyimpan.":"Satu hari kerja sebelum pembagian. Sesuaikan tanggal pembagian jika sekolah libur."}</p></div></div>}
  </>;
}
function EnqueueFields({work,board,now}:{work:Work;board:PrintData;now:number}){
  const {hours,lessons,works}=board.school!;
  const l=lessons.find(x=>x.id===work.lessonId)!;
  const [minutes,setMinutes]=useState(String(hours.estimate));
  const [ready,setReady]=useState(()=>wibInput(now));
  const [choice,setChoice]=useState("");
  const others=works.filter(w=>w.lessonId===l.id && w.stage==="ready" && w!==work && w.id!==work.id);
  const choices=board.printers.map(p=>{
    const job:Plate={id:"new",printerId:p.id,minutes:Number(minutes),ready:fromWib(ready),afterClass:true,
      items:[work.id],started:null,session:l.group,project:work.title,students:work.student,note:"",classEnd:l.end,coach:l.coach};
    const ok=Number.isFinite(job.ready)&&job.minutes>0&&fits(hours,job.minutes+p.gap);
    const jobs=[...board.jobs];
    insertSchoolPlate(jobs,job,l.delivery,board.school!);
    const slot=ok?schedule(p,jobs,now,hours).slots.find(s=>s.job===job):undefined;
    return {p,slot};
  }).sort((a,b)=>(a.slot?.end??Infinity)-(b.slot?.end??Infinity));
  const current=choices.find(x=>x.p.id===choice)??choices[0];
  const slot=current?.slot;
  const due=dueDate(l.delivery,hours);
  return <>
    <div><strong>{l.school} · {l.group}</strong><p>{work.student} · {work.title}</p></div>
    {!!others.length && <fieldset><legend>Gabungkan di plate yang sama</legend>
      <div className="ps-pick">{others.map(w=><label className="ph-check" key={w.id}><input type="checkbox" name="items" value={w.id}/>{w.student} · {w.title}</label>)}</div></fieldset>}
    <div className="ph-pair">
      <label>File siap (WIB)<input name="ready" type="datetime-local" required value={ready} onChange={e=>setReady(e.target.value)}/></label>
      <label>Durasi seluruh plate (menit)<input name="minutes" type="number" min="1" max="1440" required value={minutes} onChange={e=>setMinutes(e.target.value)}/></label>
    </div>
    <label>Printer<select name="printerId" required value={current?.p.id??""} onChange={e=>setChoice(e.target.value)}>
      {choices.map(({p,slot})=><option key={p.id} value={p.id} disabled={!slot}>{p.name} · {slot?"selesai "+clock(slot.end,now):"durasi tidak muat"}</option>)}
    </select></label>
    <div className={"ph-estimate "+(!slot || dayOf(slot.end)>due?"ph-warn":"")}><CalendarClock size={19}/>
      <div>{slot?<><strong>{clock(slot.start,now)} – {clock(slot.end,now)} WIB</strong><p>Setelah kelas · Serah terima {dateLabel(due)}</p>
        {dayOf(slot.end)>due && <p>Estimasi melewati tenggat serah terima.</p>}</>:<p>Periksa jam produksi, durasi plate, dan jeda printer.</p>}</div></div>
    <label>Catatan<input name="note" maxLength={300} placeholder="Warna filamen atau versi file"/></label>
  </>;
}
export function SchoolFields({editor,board,now}:{editor:SchoolForm;board:PrintData;now:number}){
  const {hours,lessons}=board.school??emptySchool();
  if(editor.kind==="hours")return <TimeFields h={hours}/>;
  if(editor.kind==="lesson")return <LessonFields l={editor.lesson} h={hours} now={now}/>;
  if(editor.kind==="enqueue")return <EnqueueFields work={editor.work} board={board} now={now}/>;
  const w=editor.work;
  return <>
    <label>Sesi sekolah<select name="lessonId" required defaultValue={w?.lessonId||editor.lessonId||""} disabled={!!w}>
      <option value="">Pilih sesi</option>{lessons.map(l=><option key={l.id} value={l.id}>{l.school} · {l.group} · {dateLabel(dayOf(l.start))}</option>)}
    </select></label>
    <label>Nama proyek<input name="title" defaultValue={w?.title} placeholder="My 3D Token" maxLength={90} required/></label>
    {w?<label>Nama atau kode murid<input name="student" defaultValue={w.student} required maxLength={60}/></label>:
      <label>Nama atau kode murid · satu per baris<textarea rows={4} name="student" placeholder={"M01\nM02\nM03"} required maxLength={3000}/></label>}
    <label>Tautan desain (opsional)<input type="url" name="link" defaultValue={w?.link} maxLength={600} placeholder="https://…"/></label>
    <label>Filamen per murid (gram)<input type="number" name="grams" defaultValue={w?.grams??0} min="0" max="10000" required/></label>
    <p>{!w && "Setiap murid akan memiliki proyek sendiri. "}Gram untuk laporan, stok ERP tetap terpisah.</p>
  </>;
}
