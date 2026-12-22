"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Clock3, Trash2, X } from "lucide-react";
import { clock, fromWib, MINUTE, schedule, wibInput, type Action, type Machine, type Plate, type PrintData } from "@/lib/printing";

import {SchoolFields, schoolTitles, submitSchool, type SchoolForm} from "./printing-forms";
import {fits, defaults} from "@/lib/printing-school";

export type Editor =
  | {kind:"quick";lesson:import("@/lib/printing-school").Lesson}
  | SchoolForm
  | { kind: "printer"; printer?: Machine }
  | { kind: "plate"; job?: Plate; copy?: boolean; printerId?: string }
  | { kind: "confirm"; command: Action; title: string; detail: string; label: string };

type Props = {
  editor: Exclude<Editor,{kind:"quick"}>; board: PrintData; now: number; busy: boolean; error: string;
  close: () => void; save: (cmd: Action) => void;
};

function PlateFields({ editor, board, now }: Props & {editor: Extract<Editor,{kind:"plate"}>}) {
  const {job,copy} = editor;
  const [ready,setReady] = useState(() => wibInput(job && !copy ? job.ready : now));
  const [end,setEnd] = useState(() => wibInput(job?.classEnd ?? now+60*MINUTE));
  const [duration,setDuration] = useState(String(job?.minutes ?? ""));
  const [later,setLater] = useState(job?.afterClass ?? false);
  const [selected,setSelected] = useState(editor.printerId ?? job?.printerId ?? "");
  const minutes = Number(duration);
  const readyTime = fromWib(ready), classEnd = fromWib(end);
  const valid = Number.isFinite(readyTime) && Number.isFinite(classEnd) && Number.isInteger(minutes) && minutes > 0 && minutes <= 10080;
  const choices = board.printers.map(printer => {
    const probe: Plate = {id:"probe",printerId:printer.id,ready:readyTime,classEnd,minutes,afterClass:later,
      items:job?.items,started:null,coach:"",session:"",project:"",students:"",note:""};
    const jobs = [...board.jobs];
    const prev = !copy && job ? jobs.findIndex(j=>j.id===job.id) : -1;
    if (prev >= 0 && job?.printerId === printer.id) jobs[prev] = probe;
    else jobs.push(probe);
    const ok=!job?.items || fits(board.school?.hours??defaults,minutes+printer.gap);
    const slot = valid && ok ? schedule(printer,jobs,now,board.school?.hours).slots.find(s=>s.job===probe) : undefined;
    return {printer, slot};
  });
  const fastest = choices.reduce((best,item)=> (item.slot?.end ?? Infinity)<(best.slot?.end ?? Infinity) ? item : best,choices[0]);
  const current = choices.find(c=>c.printer.id===selected) ?? fastest;
  const preview = current?.slot;
  return <>
    <div className="ph-pair">
      <label>Proyek<input name="project" readOnly={!!job?.items} autoFocus required maxLength={90} defaultValue={job?.project} placeholder="My 3D Token"/></label>
      <label>Kelas atau sesi<input name="session" readOnly={!!job?.items} maxLength={70} defaultValue={job?.session} placeholder="Sesi 2 · Senin sore"/></label>
    </div>
    <label>Murid dalam satu plate<input name="students" readOnly={!!job?.items} required maxLength={160} defaultValue={job?.students} placeholder="Nama panggilan atau kode, pisahkan dengan koma"/></label>
    <div className="ph-pair">
      <label>File siap (WIB)<input type="datetime-local" name="ready" required value={ready} onChange={e=>setReady(e.target.value)}/></label>
      <label>Kelas berakhir (WIB)<input type="datetime-local" name="classEnd" readOnly={!!job?.items} required value={end} onChange={e=>setEnd(e.target.value)}/></label>
    </div>
    <label className="ph-check"><input type="checkbox" name="afterClass" disabled={!!job?.items} checked={later} onChange={e=>setLater(e.target.checked)}/>Mulai paling cepat setelah kelas berakhir</label>
    <div className="ph-pair">
      <label>Durasi plate (menit)<input name="minutes" required type="number" step="1" min="1" max="10080" value={duration} onChange={e=>setDuration(e.target.value)} placeholder="Dari Bambu Studio"/></label>
      <label>Printer<select name="printerId" required value={current?.printer.id ?? ""} onChange={e=>setSelected(e.target.value)}>
        {choices.map(({printer,slot})=><option key={printer.id} value={printer.id}>{printer.name}{slot ? " · "+clock(slot.end,now) : ""}</option>)}
      </select></label>
    </div>
    <div className={`ph-estimate ${preview?.late ? "ph-warn" : ""}`} aria-live="polite">
      <Clock3 size={19}/>
      <div>{preview ? <><strong>Estimasi {clock(preview.start,now)} – {clock(preview.end,now)} WIB</strong>
        <p>{job?.items ? "Proyek sekolah mengikuti jam produksi Hub." : preview.late ? `Selesai ${Math.ceil((preview.end-classEnd)/MINUTE)} menit setelah kelas.` : "Diperkirakan selesai saat kelas berlangsung."}</p>
        {fastest?.slot && fastest.slot.end < preview.end && <button type="button" onClick={()=>setSelected(fastest.printer.id)}>Pakai {fastest.printer.name} · selesai {clock(fastest.slot.end,now)}</button>}</> :
        <p>{job?.items?"Sesuaikan durasi dan jeda dengan jam produksi.":"Isi durasi hasil slicing untuk melihat estimasi selesai di setiap printer."}</p>}</div>
    </div>
    <label>Catatan untuk coach<input name="note" defaultValue={job?.note} maxLength={300} placeholder="Opsional, misalnya nama file atau warna filamen"/></label>
  </>;
}

export default function PrintingDialog(props: Props) {
  const {editor, busy, error, close, save, board} = props;
  const ref = useRef<HTMLDialogElement>(null);
  const [removing,setRemoving] = useState(false);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  const editing = editor.kind==="plate" && editor.job && !editor.copy;
  const title = editor.kind==="confirm" ? editor.title : editor.kind==="printer" ?
    removing ? "Hapus printer?" : editor.printer ? "Atur printer" : "Tambah printer" :
    editor.kind==="plate" ? editing ? "Ubah antrean" : editor.copy ? "Cetak ulang" : "Tambah cetakan" :
      schoolTitles[editor.kind];
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const text = (name:string)=>String(form.get(name) ?? "").trim();
    if (editor.kind==="confirm") return save(editor.command);
    if (editor.kind==="printer") {
      if (removing && editor.printer) return save({action:"removePrinter",target:editor.printer.id});
      return save({action:"printer",target:editor.printer?.id,name:text("name"),gap:Number(text("gap"))});
    }
    if(editor.kind!=="plate") return save(submitSchool(editor,form));
    save({action:"plate",target:editing ? editor.job?.id : undefined,
      project:text("project"),students:text("students"),session:text("session"),note:text("note"),
      ready:fromWib(text("ready")),classEnd:fromWib(text("classEnd")),minutes:Number(text("minutes")),
      afterClass:form.has("afterClass"),printerId:text("printerId")});
  }
  return <dialog className="ph-modal" ref={ref} aria-labelledby="ph-title" onCancel={e=>{e.preventDefault();if(!busy)close();}}>
    <form onSubmit={submit}>
      <header><h2 id="ph-title">{title}</h2><button type="button" className="ph-icon" disabled={busy} onClick={close} aria-label="Tutup"><X size={19}/></button></header>
      {editor.kind==="plate" ? <PlateFields {...props} editor={editor}/> : editor.kind==="confirm" ?
        <p>{editor.detail}</p> : editor.kind!=="printer" ? <SchoolFields editor={editor} board={board} now={props.now}/> : removing ? <p>{editor.printer?.name} akan dihapus dari daftar printer. Riwayat cetaknya tetap tersimpan.</p> : <>
          <label>Nama printer<input name="name" required autoFocus maxLength={60} defaultValue={editor.printer?.name} placeholder="Bambu Lab A1 · 01"/></label>
          <label>Jeda antarplate (menit)<input type="number" name="gap" required min="0" max="120" defaultValue={editor.printer?.gap ?? 15}/></label>
          <p>Jeda memberi waktu untuk melepas hasil dan menyiapkan plate berikutnya.</p>
          {editor.printer && !board.jobs.some(j=>j.printerId===editor.printer?.id) &&
            <button className="ph-link ph-risk" type="button" onClick={()=>setRemoving(true)}><Trash2 size={16}/>Hapus printer</button>}
        </>}
      {error && <div role="alert" className="ph-error">{error}</div>}
      <footer><button type="button" className="button secondary" disabled={busy} onClick={close}>Batal</button>
        <button disabled={busy} className="button primary">{busy ? "Menyimpan…" : editor.kind==="confirm" ? editor.label : removing ? "Hapus printer" :
          editor.kind==="printer" ? "Simpan printer" : editing ? "Simpan perubahan" :
          editor.kind==="plate"||editor.kind==="enqueue" ? "Masuk antrean" : "Simpan"}</button></footer>
    </form>
  </dialog>;
}
