import {useState,useRef,useEffect} from "react";
import {CalendarDays,CheckCheck,ChevronRight,X} from "lucide-react";
import {clock,wibInput,type Action,type PrintData} from "@/lib/printing";
import {dayOf,dateLabel,dueDate,stages,emptySchool,type Lesson} from "@/lib/printing-school";
import type {Editor} from "./printing-dialog";
import type {Page} from "./printing-school";

type Context={board:PrintData;now:number;busy:boolean};
export function Today({board,now,name,staff,open,go,busy}:Context & {
  name:string;staff:boolean;open:(e:Editor)=>void;go:(page:Page,id?:string)=>void;
}){
  const [all,setAll]=useState(staff);
  const [day,setDay]=useState("");
  const date=day||dayOf(now);
  const {lessons,works,hours}=board.school??emptySchool();
  const rows=lessons.filter(l=>dayOf(l.start)===date||l.delivery===date).sort((a,b)=>a.start-b.start);
  const shown=rows.filter(l=>all||l.coach.trim().toLowerCase()===name.trim().toLowerCase());
  return <>
    <div className="ps-head ps-title"><h2>{date===dayOf(now)?"Kelas Hari Ini":dateLabel(date)}</h2>
      <div className="ps-filter">
        <select aria-label="Tampilkan kelas" value={all?"center":"mine"} onChange={e=>setAll(e.target.value==="center")}>
          <option value="mine">Kelas saya</option><option value="center">Semua kelas center</option>
        </select>
        <input type="date" aria-label="Tanggal kelas" value={date} onChange={e=>setDay(e.target.value)}/>
        {day&&<button className="ph-link" onClick={()=>setDay("")}>Hari ini</button>}
      </div>
    </div>
    {!shown.length&&<div className="ph-empty"><CalendarDays/><h3>Belum ada kelas {all?"di center ini":"atas nama Anda"}</h3>
      <p>{dateLabel(date)} · {all?"Cek jadwal desain dan pembagian di kalender.":"Nama coach mengikuti isian di Kalender Sekolah."}</p>
      {!all&&rows.length?<button className="button primary" onClick={()=>setAll(true)}>Lihat semua kelas center</button>:
      <button className="button secondary" onClick={()=>go("calendar")}>Kalender Sekolah</button>}</div>}
    {shown.map(l=>{
      const list=works.filter(w=>w.lessonId===l.id);
      const delivery=l.delivery===date;
      const pending=list.filter(w=>w.stage==="draft").length;
      const local=list.filter(w=>w.local).length;
      const received=list.filter(w=>w.stage==="delivered").length;
      const titles=[...new Set(list.map(w=>w.title))];
      return <section className="ph-panel" key={l.id}>
        <header className="ps-head"><div><h3>{l.school} · {l.group}</h3>
          <p>{l.coach} · {delivery?"Pembagian produk":wibInput(l.start).slice(11)+"–"+wibInput(l.end).slice(11)+" WIB"} · {l.learners} murid</p></div>
          <span className={"ph-state "+(delivery?"ph-amber":"ph-violet")}>{delivery?"Pembagian":l.replacement?"Kelas pengganti":"Desain & cetak"}</span></header>
        <div className="ps-head"><div><h4>{titles.slice(0,2).join(" · ")||"Daftar proyek belum tersedia"}{titles.length>2?" +"+(titles.length-2):""}</h4>
          {delivery?<p>{received}/{l.learners} diterima murid</p>:<>
            <p>{local}/{l.onsite} tercetak di sekolah · {list.length-local-pending} ke Hub · {pending} menunggu file</p>
            <p>Serah terima {dateLabel(dueDate(l.delivery,hours))}</p>
            {l.submitted&&<p>Rekap terakhir {clock(l.submitted,now)} WIB · {l.submittedBy}</p>}
          </>}
          {list.length<l.learners&&<button className="ph-link" onClick={()=>go("projects",l.id)}>Lengkapi {l.learners-list.length} proyek <ChevronRight size={15}/></button>}
        </div>
        {delivery?<button className="button primary" onClick={()=>go("qc",l.id)}>Cek pembagian</button>:
        list.length?<button disabled={busy} className="button primary" onClick={()=>open({kind:"quick",lesson:l})}>{l.submitted?"Buka rekap":"Buka kelas"}<ChevronRight size={16}/></button>:
        <button disabled={busy} className="button primary" onClick={()=>open({kind:"work",lessonId:l.id})}>Tambah proyek</button>}</div>
      </section>;
    })}
  </>;
}

export function QuickDialog({board,lesson:l,now,error,busy,save,close}:Context & {
  lesson:Lesson;error:string;save:(a:Action)=>void;close:()=>void;
}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!;el.showModal();return ()=>el.close();},[]);
  const rows=board.school!.works.filter(w=>w.lessonId===l.id);
  const [marks,setMarks]=useState(()=>rows.map(()=>0));
  const [times,setTimes]=useState(()=>rows.map(()=>0));
  const [folder,setFolder]=useState(l.folder??"");
  const [review,setReview]=useState(false);
  const drafts=rows.filter(w=>w.stage==="draft").length;
  const hub=marks.filter(m=>m===1).length;
  const local=marks.filter(m=>m===2).length;
  const missing=drafts-hub-local;
  const needsLink=rows.some((w,i)=>marks[i]===1&&!w.link);
  const unlisted=l.learners-rows.length;
  const changed=!!(hub+local)||folder.trim()!==(l.folder??"");
  function update(next:number[]){
    setMarks(next);setTimes(times.map((t,i)=>next[i]?t||now:0));
  }
  return <dialog className="ph-modal quick-class" ref={ref} aria-labelledby="quick-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <form onSubmit={e=>{
      e.preventDefault();
      if(busy||!changed)return;
      if(!review){setReview(true);ref.current?.scrollTo(0,0);return;}
      save({action:"quick",target:l.id,folder,marks:marks.join(""),times});
    }}>
      <header><h2 id="quick-title">{review?"Konfirmasi rekap":l.school+" · "+l.group}</h2>
        <button type="button" className="ph-icon" aria-label="Tutup" disabled={busy} onClick={close}><X size={17}/></button></header>
      <p>{review?l.school+" · "+l.group+" · ":""}{dateLabel(dayOf(l.start))} · {l.coach} · {l.learners} murid</p>
      <div className="quick-count">{[[local,"Sekolah"],[hub,"Kirim ke Hub"],[missing,"Belum siap"]].map(([n,title])=><div key={title}><b>{n}</b>{title}</div>)}</div>
      {(unlisted>0||rows.length>drafts)&&<p>{rows.length-drafts} sudah diproses · {unlisted} belum terdaftar</p>}
      {review?<div className="quick-review">
        {[2,1,0].map(m=><div key={m}><strong>{["Belum siap","Kirim ke Hub","Tercetak di sekolah"][m]}</strong>
          <p>{rows.filter((w,i)=>w.stage==="draft"&&marks[i]===m).map(w=>w.student).join(", ")||"—"}</p></div>)}
        <p>Produk sekolah masuk QC. Operator menyusun plate untuk file Hub. File yang belum siap bisa dikirim menyusul.</p>
        {folder&&<p>Folder kelas · {folder}</p>}
      </div>:<>
        <label>Folder kelas {needsLink?"(wajib)":"(opsional)"}<input type="url" required={needsLink} maxLength={600} pattern="https://.+" value={folder} onChange={e=>setFolder(e.target.value)} placeholder="https://drive.google.com/…"/></label>
        <p>Pastikan operator bisa membuka folder. Tautan file masing-masing murid tetap digunakan jika ada.</p>
        {!!drafts&&<button className="ph-link" type="button" onClick={()=>update(rows.map((w,i)=>w.stage!=="draft"?0:marks[i]===2?2:missing?1:0))}>
          <CheckCheck size={17}/>{missing?"Pilih semua file siap":"Batalkan pilihan file Hub"}</button>}
        <div className="quick-list">
          <div><strong>Murid</strong><strong>File siap</strong><strong>Tercetak di sekolah</strong></div>
          {rows.map((w,i)=><div key={w.id}><span>{w.student}<small>{w.title}</small></span>
            {w.stage!=="draft"?<small className="quick-done">{w.local?"Sekolah · ":""}{stages[w.stage]}</small>:
              [1,2].map(m=><label key={m}><input type="checkbox" aria-label={(m===1?"File siap ":"Tercetak di sekolah ")+w.student}
                checked={marks[i]>=m} onChange={e=>update(marks.map((v,j)=>i===j?(e.target.checked?m:m-1):v))}/></label>)}</div>)}
        </div>
        <p>Centang kolom terakhir hanya jika hasil cetak di sekolah berhasil. File siap lainnya akan dikirim ke Hub.</p>
      </>}
      {error&&<div className="ph-error" role="alert">{error}</div>}
      <footer><button type="button" disabled={busy} className="button secondary" onClick={()=>review?setReview(false):close()}>{review?"Kembali":"Tutup"}</button>
        <button type="submit" className="button primary" disabled={!changed||busy}>{busy?"Menyimpan…":review?hub?"Kirim ke Hub":"Simpan rekap":"Periksa rekap"}</button></footer>
    </form>
  </dialog>;
}
