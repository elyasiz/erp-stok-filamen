"use client";
/* eslint-disable @next/next/no-img-element -- foto laporan berasal dari HP atau API yang perlu login. */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { AlertTriangle, ArrowRight, Camera, Check, ChevronDown, Droplet, ExternalLink, MapPin, PackagePlus, Play, Wrench, X } from "lucide-react";
import { isStaff } from "@/lib/account-types";
import { careAttention, careTask, careTasks, careVideo, everyLabel, problemKinds, toolGroups, type CareCenter, type CareData, type CareEvent, type CarePrinter, type CareStatus, type CareTask, type ToolState } from "@/lib/care";
import { centerLabel } from "@/lib/center-data";
import { useAuth } from "./auth-provider";
import CenterTag, { centerTone } from "./center-tag";
import ProcurementView from "./procurement-view";
import { formatDate } from "./report-state";
import "./accessories.css";
import "./care.css";

type Save = (values: Record<string, unknown>, notice: string) => Promise<boolean>;
type Tools = { staff: boolean; busy: boolean; today: string; save: Save };
const nf = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
const day = (value: string) => new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(value + "T00:00:00Z"));
const rank = { LATE: 0, DUE: 1, OK: 2 };
const toolStates: Record<ToolState, string> = { OK: "Ada", LOW: "Sedikit", OUT: "Habis" };
const eventLabels: Record<CareEvent["kind"], string> = { DONE: "", PROBLEM: "Masalah: ", RESOLVED: "Masalah selesai" };
const sorted = (tasks: CareStatus[]) => [...tasks].sort((a, b) => rank[a.state] - rank[b.state] || b.lateDays - a.lateDays);

function when(status: CareStatus, task: CareTask) {
  if (!status.last) return "Belum pernah dicatat";
  if (task.unit === "roll") return status.state === "OK" ? `${nf.format(status.grams / 1000)} dari ${status.every} gulungan` : `Sudah ${nf.format(status.grams / 1000)} gulungan`;
  return status.state === "LATE" ? `Terlambat ${status.lateDays} hari` : status.state === "DUE" ? "Hari ini" : day(status.dueOn!);
}

/** Foto dikecilkan di HP dulu supaya cepat terkirim dengan kuota kecil. */
async function shrink(file: File) {
  const picture = await createImageBitmap(file);
  for (const [side, quality] of [[1280, .75], [1024, .65], [800, .55]]) {
    const scale = Math.min(1, side / Math.max(picture.width, picture.height)), canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale); canvas.height = Math.round(picture.height * scale);
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.length < 500_000) return data;
  }
  throw new Error("Foto terlalu besar. Pilih foto lain.");
}

function TaskVideo({ part: [start, end], title }: { part: [number, number]; title: string }) {
  const [open, setOpen] = useState(false), [failed, setFailed] = useState(false);
  if (!open) return <button type="button" className="care-watch" onClick={() => setOpen(true)}><Play size={15} />Lihat videonya ({Math.round(end - start)} detik)</button>;
  return failed ? <p className="care-last" role="alert">Video belum bisa dimuat. Ikuti langkah tertulis di bawah.</p>
    : <video className="care-video" src={`${careVideo.src}#t=${start},${end}`} controls autoPlay muted playsInline onError={() => setFailed(true)} aria-label={`Video ${title}, tanpa suara`} />;
}

function Checklist({ task, staff, busy, today, onDone }: { task: CareTask; staff: boolean; busy: boolean; today: string; onDone: (extra: Record<string, unknown>) => void }) {
  const [checked, setChecked] = useState<number[]>([]), [date, setDate] = useState(today);
  const past = staff && date !== today, left = past ? 0 : task.steps.length - checked.length;
  return <form className="care-check" onSubmit={e => { e.preventDefault(); if (!left) onDone(past ? { day: date } : {}); }}>
    {task.video && <TaskVideo part={task.video} title={task.title} />}
    {task.tools.length > 0 && <p className="care-need"><b>Siapkan</b>{task.tools.map(tool => <span key={tool}>{tool}</span>)}</p>}
    <ol>{task.steps.map((step, i) => <li key={step.text}><label>
      <input type="checkbox" checked={checked.includes(i)} onChange={e => setChecked(list => e.target.checked ? [...list, i] : list.filter(n => n !== i))} />
      <span>{step.lube && <b className={"care-lube " + step.lube}><Droplet size={13} />{step.lube === "oil" ? "Oli" : "Grease"}</b>}{step.text}{step.warn && <em>{step.warn}</em>}</span></label></li>)}</ol>
    {task.link && <a className="care-link" href={task.link} target="_blank" rel="noreferrer">Panduan resmi Bambu Lab (bahasa Inggris)<ExternalLink size={14} /></a>}
    {staff && <label className="care-date">Tanggal dikerjakan<input type="date" required max={today} value={date} onChange={e => setDate(e.target.value)} /></label>}
    <button className="button primary" disabled={busy || left > 0}>{left ? `Centang ${left} langkah lagi` : "Selesai"}</button>
  </form>;
}

function TaskList({ tasks, printerId, staff, busy, today, save }: Tools & { tasks: CareStatus[]; printerId?: string }) {
  const [open, setOpen] = useState("");
  const row = (status: CareStatus) => {
    const task = careTask(status.key)!, mine = staff || !task.staff, shown = open === status.key;
    return <li key={status.key} className={"care-task " + status.state.toLowerCase()}>
      <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? "" : status.key)}>
        <span><strong>{task.title}</strong><small>{everyLabel(task, status.every)}, sekitar {task.minutes} menit{task.staff && ". Dikerjakan Admin"}</small></span>
        <em>{when(status, task)}</em><ChevronDown size={18} aria-hidden="true" /></button>
      {shown && <div>{status.last && <p className="care-last">Terakhir {formatDate(status.last.at, false)} oleh {status.last.actor}</p>}
        {mine ? <Checklist key={status.last?.at ?? "new"} task={task} staff={staff} busy={busy} today={today} onDone={async extra => {
          if (await save({ action: "done", task: task.key, ...(printerId ? { printerId } : {}), ...extra }, `${task.title} tercatat.`)) setOpen("");
        }} /> : <><p className="care-last">Perawatan ini membuka penutup mesin atau memerlukan petugas, jadi dicatat oleh Owner atau Admin.</p>{task.video && <TaskVideo part={task.video} title={task.title} />}</>}</div>}
    </li>;
  };
  // Tugas Admin tidak memenuhi daftar coach, tetapi tetap bisa dilihat di Jadwal lain.
  const mine = (status: CareStatus) => status.state !== "OK" && (staff || !careTask(status.key)?.staff);
  const due = sorted(tasks).filter(mine), next = sorted(tasks).filter(status => !mine(status));
  return <>
    {due.length > 0 ? <ul className="care-tasks">{due.map(row)}</ul> : <p className="care-clear"><Check size={17} />Tidak ada yang perlu dikerjakan hari ini.</p>}
    {next.length > 0 && <details className="care-next"><summary>Jadwal lain ({next.length})</summary><ul className="care-tasks">{next.map(row)}</ul></details>}
  </>;
}

function ProblemForm({ printer, busy, save, onClose }: { printer: CarePrinter; busy: boolean; save: Save; onClose: () => void }) {
  const [kind, setKind] = useState(""), [photo, setPhoto] = useState(""), [error, setError] = useState("");
  return <form className="acc-form care-problem-form" onSubmit={async e => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get("note"));
    if (await save({ action: "problem", printerId: printer.id, problem: kind, note, ...(photo ? { photo } : {}) }, `${printer.name} ditandai jangan dipakai. Admin akan melihat laporannya.`)) onClose();
  }}>
    <fieldset><legend>Apa masalahnya?</legend><div className="care-kinds">{problemKinds.map(name => <label key={name}><input type="radio" name="kind" required checked={kind === name} onChange={() => setKind(name)} />{name}</label>)}</div></fieldset>
    <label>Penjelasan{kind === "Lainnya" ? "" : " (boleh kosong)"}<textarea name="note" rows={2} maxLength={300} required={kind === "Lainnya"} minLength={kind === "Lainnya" ? 3 : undefined} /></label>
    {photo ? <div className="care-shot"><img src={photo} alt="Foto yang akan dikirim" /><button type="button" className="acc-text" onClick={() => setPhoto("")}>Hapus foto</button></div>
      : <label className="care-photo"><Camera size={18} />Tambah foto<input type="file" accept="image/*" onChange={async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        setError("");
        try { setPhoto(await shrink(file)); } catch { setError("Foto tidak bisa dibaca. Pilih foto lain."); }
      }} /></label>}
    {error && <p role="alert" className="care-error">{error}</p>}
    <div className="acc-tools"><button className="button primary care-stop" disabled={busy}>Laporkan, jangan dipakai</button><button type="button" className="button secondary" onClick={onClose}>Batal</button></div>
  </form>;
}

function PrinterCard({ printer, ...tools }: Tools & { printer: CarePrinter }) {
  const { staff, busy, save } = tools, [report, setReport] = useState(false), { problem } = printer;
  const due = careAttention(printer.tasks, staff).length, late = printer.tasks.some(status => status.state === "LATE");
  return <article className={"acc-panel care-printer" + (problem ? " stop" : "")}>
    <header><Image src="/perawatan/printer-a1.webp" alt="" width={84} height={84} unoptimized />
      <div><h3>{printer.name}</h3><span className={"care-state " + (problem ? "stop" : late ? "late" : due ? "due" : "ok")}>{problem ? "Jangan dipakai" : due ? "Waktunya dirawat" : "Siap dipakai"}</span></div>
      {!problem && !report && <button type="button" className="button secondary" onClick={() => setReport(true)}><AlertTriangle size={16} />Ada masalah</button>}</header>
    {problem && <div className="care-problem"><strong>{problem.kind}</strong>{problem.note && <p>{problem.note}</p>}<small>Dilaporkan {problem.actor}, {formatDate(problem.at)}</small>
      {problem.photo && <a href={"/api/v1/care/photo?id=" + problem.id} target="_blank" rel="noreferrer"><img src={"/api/v1/care/photo?id=" + problem.id} alt={"Foto masalah " + printer.name} loading="lazy" /></a>}
      {staff ? <form className="acc-form" onSubmit={e => { e.preventDefault(); void save({ action: "resolve", printerId: printer.id, note: new FormData(e.currentTarget).get("note") }, `${printer.name} boleh dipakai lagi.`); }}>
        <label>Apa yang diperbaiki?<input name="note" required minLength={3} maxLength={300} placeholder="Contoh: hotend diganti, tes cetak bagus" /></label>
        <button className="button primary" disabled={busy}>Selesai, boleh dipakai lagi</button></form> : <p>Menunggu Admin. Jangan menyalakan printer ini dahulu.</p>}</div>}
    {report && !problem && <ProblemForm printer={printer} busy={busy} save={save} onClose={() => setReport(false)} />}
    <TaskList {...tools} tasks={printer.tasks} printerId={printer.id} />
  </article>;
}

function ToolShelf({ center, busy, save, onRequest }: { center: CareCenter; busy: boolean; save: Save; onRequest: (label: string) => void }) {
  return <section className="acc-panel care-shelf"><div className="acc-section-head"><div><h2>Alat dan bahan</h2><p>Ubah keadaannya setiap kali ada yang hampir habis.</p></div></div>
    <div className="care-rule"><p><b className="care-lube oil"><Droplet size={13} />Oli</b>Cair. Untuk rel X, rel Y, serta puli X dan Y.</p><p><b className="care-lube grease"><Droplet size={13} />Grease</b>Kental. Hanya untuk dua ulir Z, tidak boleh di rel X.</p></div>
    {toolGroups.map(group => <div key={group.title}><h3>{group.title}</h3><ul className="care-tools">{group.items.map(item => {
      const state = center.tools.find(row => row.key === item.key)?.state;
      return <li key={item.key} className={state?.toLowerCase()}>
        {item.image && <Image src={item.image} alt="" width={52} height={52} unoptimized />}
        <div><strong>{item.label}</strong><small>{item.use}</small></div>
        <select aria-label={"Keadaan " + item.label} value={state ?? ""} disabled={busy} onChange={e => void save({ action: "tool", item: item.key, state: e.target.value }, `${item.label} diperbarui.`)}>
          {!state && <option value="">Belum dicek</option>}{(item.gear ? ["OK", "OUT"] as const : ["OK", "LOW", "OUT"] as const).map(key => <option key={key} value={key}>{item.gear && key === "OUT" ? "Belum punya" : toolStates[key]}</option>)}</select>
        {(state === "LOW" || state === "OUT") && <button type="button" className="acc-text" onClick={() => onRequest(item.label)}><PackagePlus size={15} />Ajukan barang</button>}
      </li>; })}</ul></div>)}
  </section>;
}

function History({ rows }: { rows: CareEvent[] }) {
  return <details className="acc-panel care-history"><summary>Riwayat perawatan</summary>{rows.length ? <ul>{rows.map(row => <li key={row.id}>
    <strong>{eventLabels[row.kind]}{row.kind === "DONE" ? careTask(row.task)?.title ?? row.task : row.task}</strong><span>{[row.printer, row.note].filter(Boolean).join(". ")}</span>
    <small>{row.actor}, {formatDate(row.at)}{row.photo && <> <a href={"/api/v1/care/photo?id=" + row.id} target="_blank" rel="noreferrer">Lihat foto</a></>}</small></li>)}</ul> : <p className="acc-empty">Belum ada perawatan yang dicatat.</p>}</details>;
}

function Schedule({ data, busy, save }: { data: CareData; busy: boolean; save: Save }) {
  return <details className="acc-panel care-schedule"><summary>Atur jadwal</summary><p>Berlaku untuk semua center. Angka awalnya mengikuti panduan Bambu Lab atau usulan TIDIGO.</p>
    <ul>{careTasks.filter(task => task.key !== "daily").map(task => <li key={task.key}><form onSubmit={e => { e.preventDefault(); void save({ action: "interval", task: task.key, every: Number(new FormData(e.currentTarget).get("every")) }, `Jadwal ${task.title.toLowerCase()} diperbarui.`); }}>
      <label htmlFor={"every-" + task.key}>{task.title}<small>{task.official ? "Anjuran resmi" : "Usulan TIDIGO"}: {everyLabel(task, task.every).toLowerCase()}</small></label>
      <input id={"every-" + task.key} key={data.intervals[task.key] ?? task.every} name="every" type="number" inputMode="numeric" required min="1" max={task.unit === "roll" ? 50 : 730} defaultValue={data.intervals[task.key] ?? task.every} /><span>{task.unit === "roll" ? "gulungan" : "hari"}</span>
      <button className="button secondary" disabled={busy}>Simpan</button></form></li>)}</ul></details>;
}

function Overview({ data, label, onOpen }: { data: CareData; label: (center: CareCenter) => string; onOpen: (name: string) => void }) {
  const late = (tasks: CareStatus[]) => tasks.filter(status => status.state === "LATE");
  const counts = data.centers.map(center => ({ center, problems: center.printers.filter(printer => printer.problem),
    late: [...center.printers.flatMap(printer => late(printer.tasks).map(status => ({ status, name: printer.name }))), ...late(center.place).map(status => ({ status, name: "" }))],
    due: [...center.printers.map(printer => printer.tasks), center.place].flatMap(tasks => careAttention(tasks, true)).filter(status => status.state === "DUE").length,
    out: center.tools.filter(tool => tool.state === "OUT").length }));
  const rows: { key: string; level: number; center: CareCenter; title: string; detail: ReactNode }[] = counts.flatMap(({ center, ...row }) => [
    ...row.problems.map(printer => ({ key: printer.id, level: 0, center, title: `${printer.name}: ${printer.problem!.kind}`, detail: `Dilaporkan ${printer.problem!.actor}, ${formatDate(printer.problem!.at)}` })),
    ...row.late.map(({ status, name }) => ({ key: center.name + name + status.key, level: 1, center, title: [name, careTask(status.key)!.title].filter(Boolean).join(": "), detail: `Terlambat ${status.lateDays} hari` })),
  ]).sort((a, b) => a.level - b.level);
  const sum = (pick: (row: typeof counts[number]) => number) => nf.format(counts.reduce((total, row) => total + pick(row), 0));
  return <>
    <div className="acc-metrics"><div><span>Masalah</span><strong>{sum(row => row.problems.length)}</strong><small>printer jangan dipakai</small></div><div><span>Terlambat</span><strong>{sum(row => row.late.length)}</strong><small>perawatan lewat jadwal</small></div><div><span>Alat habis</span><strong>{sum(row => row.out)}</strong><small>atau belum punya</small></div></div>
    <section className="acc-panel"><h2>Perlu ditangani</h2>{rows.length ? <ul className="care-alerts">{rows.map(row => <li key={row.key} className={row.level ? "late" : "stop"}><AlertTriangle size={18} /><div><strong>{row.title}</strong><small>{row.detail}</small></div><CenterTag color={row.center.color}>{label(row.center)}</CenterTag><button className="button secondary" onClick={() => onOpen(row.center.name)}>Buka</button></li>)}</ul>
      : <p className="care-clear"><Check size={17} />Tidak ada masalah atau perawatan yang terlambat.</p>}</section>
    <ul className="care-centers">{counts.map(({ center, due, problems, late: overdue }) => <li key={center.name}><button type="button" className={"acc-panel" + centerTone(center.color)} onClick={() => onOpen(center.name)}>
      <CenterTag color={center.color}>{label(center)}</CenterTag><span>{center.printers.length ? `${center.printers.length} printer` : "Belum ada printer"}</span>
      <small>{!center.printers.length ? "Tambahkan di Printing Hub Center" : problems.length || overdue.length || due ? [problems.length && `${problems.length} bermasalah`, overdue.length && `${overdue.length} terlambat`, due && `${due} perlu dikerjakan`].filter(Boolean).join(", ") : "Semua sudah dirawat"}</small><ArrowRight size={18} /></button></li>)}</ul>
  </>;
}

export default function CareView() {
  const { user } = useAuth(), staff = !!user && isStaff(user);
  const [branch, setBranch] = useState<string | null>(null), [data, setData] = useState<CareData | null>(null), [rev, setRev] = useState(0);
  const [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false), [ask, setAsk] = useState("");
  const pending = useRef({ key: "", id: "" }), flight = useRef(false), request = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const control = new AbortController();
    const query = branch === null ? "" : "?" + new URLSearchParams({ branch });
    fetch("/api/v1/care" + (branch ? query : ""), { cache: "no-store", signal: control.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      if (!control.signal.aborted) setData(result);
    }).catch(reason => { if (!control.signal.aborted) setError(reason instanceof Error ? reason.message : "Data belum dapat dimuat."); });
    return () => control.abort();
  }, [branch, rev]);
  useEffect(() => { if (ask) request.current?.scrollIntoView({ block: "start" }); }, [ask]);
  const choose = useCallback((name: string) => { setBranch(name); setData(null); setError(""); setNotice(""); setAsk(""); window.scrollTo({ top: 0 }); }, []);
  const save: Save = async (values, message) => {
    if (flight.current) return false;
    flight.current = true; setBusy(true); setError(""); setNotice("");
    const body = { ...(data?.branch ? { branch: data.branch } : {}), ...values }, key = JSON.stringify(body);
    if (pending.current.key !== key) pending.current = { key, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/v1/care", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, id: pending.current.id }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      pending.current = { key: "", id: "" }; setNotice(message); setRev(value => value + 1);
      return true;
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Catatan belum tersimpan. Coba lagi."); return false; }
    finally { flight.current = false; setBusy(false); }
  };
  const label = (center: CareCenter) => center.displayName || centerLabel(center.name);
  const center = data?.centers.find(item => item.name === data.branch), tools = { staff, busy, save, today: data?.today ?? "" };
  return <div className="acc-workspace care">
    <div className="module-heading"><div><h1>Perawatan Printer</h1><p>Bambu Lab A1 Combo dan AMS Lite</p></div>
      {data && data.centers.length > 1 ? <label className={"acc-branch center-pick" + centerTone(center?.color)}><MapPin size={17} />Center<select aria-label="Pilih center" disabled={busy} value={data.branch} onChange={e => choose(e.target.value)}>{staff && <option value="">Semua center</option>}{data.centers.map(item => <option key={item.name} value={item.name}>{label(item)}</option>)}</select></label>
        : center && <CenterTag color={center.color}>{label(center)}</CenterTag>}</div>
    {error && <p className="acc-message acc-error" role="alert">{error} <button className="acc-text" onClick={() => { setError(""); setRev(value => value + 1); }}>Muat ulang</button></p>}
    {notice && <p className="acc-message" role="status">{notice}</p>}
    {!data && !error && <p role="status">Memuat jadwal perawatan…</p>}
    {data && !data.centers.length && <p className="acc-panel">{staff ? "Tambahkan center terlebih dahulu di Stok Center." : "Akun Anda belum terhubung ke center. Minta Admin mengaturnya di Stok Center."}</p>}
    {data && !data.branch && data.centers.length > 0 && <Overview data={data} label={label} onOpen={choose} />}
    {center && data && <>
      {center.printers.length ? <div className="care-printers">{center.printers.map(printer => <PrinterCard key={printer.id} printer={printer} {...tools} />)}</div>
        : <div className="acc-panel care-none"><Wrench size={26} /><strong>Belum ada printer di center ini</strong><p>{staff ? "Daftarkan printernya di Printing Hub Center. Setelah itu jadwalnya muncul di sini." : "Minta Admin mendaftarkan printernya di Printing Hub Center."}</p>{staff && <a className="button primary" href="#printing-center">Buka Printing Hub Center</a>}</div>}
      <section className="acc-panel"><h2>Ruang dan penyimpanan</h2><TaskList {...tools} tasks={center.place} /></section>
      {ask && <div className="care-request" ref={request}><button type="button" className="button secondary" onClick={() => setAsk("")}><X size={16} />Tutup pengajuan</button><ProcurementView key={ask} fixedCenter={center.name} initialAction="submit" initialItem={{ category: "GENERAL", label: ask, purpose: "NON_CLASS" }} /></div>}
      <ToolShelf center={center} busy={busy} save={save} onRequest={setAsk} />
      <History rows={data.history} />
    </>}
    {data && staff && data.centers.length > 0 && (!data.branch || data.centers.length === 1) && <Schedule data={data} busy={busy} save={save} />}
  </div>;
}
