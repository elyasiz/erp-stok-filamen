import {applySchool, schoolCommand, closeWorks, validateWindows} from "./printing-school-input";
import {defaults} from "./printing-school";
import { isStaff, type Actor } from "./account-types";
import { AccessoryError, amount, field, identifier } from "./accessory-input";
import { MINUTE, schedule, type Action, type Board, type RecordedPlate } from "./printing";

function conflict(message: string): never { throw new AccessoryError(409, message); }
function validTime(value: unknown) {
  return amount(value, Date.UTC(2000, 0), "tanggal dan waktu", Date.UTC(2100, 0));
}

export function printAction(raw: Record<string, unknown>, actor: Actor): Action {
  const action = raw.action;
  if ((action === "printer" || action === "removePrinter") && !isStaff(actor))
    throw new AccessoryError(403, "Hanya Owner atau Admin Stok yang dapat mengatur printer.");
  const target = raw.target === undefined ? undefined : identifier(raw.target);
  switch (action) {
    case "printer":
      return {action, target, name: field(raw.name, "nama printer", 60).replace(/\s+/g, " "),
        gap: amount(raw.gap, 0, "jeda antarplate", 120)};
    case "plate":
      if (typeof raw.afterClass !== "boolean") throw new AccessoryError(400, "Pilih waktu mulai.");
      return {action, target, printerId: identifier(raw.printerId), students: field(raw.students, "nama atau kode murid", 160),
        project: field(raw.project, "proyek", 90), session: field(raw.session, "kelas atau sesi", 70, 0),
        ready: validTime(raw.ready), classEnd: validTime(raw.classEnd), afterClass: raw.afterClass,
        minutes: amount(raw.minutes, 1, "durasi cetak (menit)", 10080), note: field(raw.note, "catatan", 300, 0)};
    case "start": case "prioritize": case "extend": case "cancel": case "complete": case "fail": case "removePrinter":
      return {action, target: identifier(target)};
    default: return schoolCommand(raw,actor);
  }
}

// The caller supplies a fresh board snapshot and the server clock.
export function applyPrintAction(board: Board, cmd: Action, id: string, actor: Actor, now: number): RecordedPlate | null {
  const { printers, jobs } = board;
  if (cmd.action === "printer" || cmd.action === "removePrinter") {
    const printer = printers.find(p => p.id === cmd.target);
    if (cmd.action === "removePrinter") {
      if (!printer) conflict("Printer tidak ditemukan.");
      if (jobs.some(j => j.printerId === printer.id)) conflict("Pindahkan atau selesaikan semua plate sebelum menghapus printer.");
      board.printers = printers.filter(p => p !== printer);
      return null;
    }
    if (printers.some(p => p !== printer && p.name.toLowerCase() === cmd.name.toLowerCase()))
      conflict("Nama printer sudah dipakai di center ini.");
    if (cmd.target && !printer) conflict("Printer tidak ditemukan.");
    if (printer) Object.assign(printer, {name: cmd.name, gap: cmd.gap});
    else printers.push({id, name: cmd.name, gap: cmd.gap, lastEnd: null});
    validateWindows(board,board.school?.hours??defaults);
    return null;
  }
  if(cmd.action==="quick"||cmd.action==="work"||cmd.action==="removeWork"||cmd.action==="lesson"||cmd.action==="removeLesson"||
    cmd.action==="advance"||cmd.action==="hours"||cmd.action==="enqueue"){
    applySchool(board,cmd,id,actor,now);
    return null;
  }
  const job = jobs.find(j => j.id === cmd.target);
  if (cmd.action === "plate") {
    if (!printers.some(p => p.id === cmd.printerId)) conflict("Pilih printer di center ini.");
    if (cmd.target && (!job || job.started !== null)) conflict("Hanya plate dalam antrean yang bisa diubah.");
    const {action, target, ...input} = cmd;
    if (action === "plate" && target && job) {
      if (job.printerId !== input.printerId) {
        jobs.splice(jobs.indexOf(job), 1);
        jobs.push(job);
      }
      if(job.items) {
        Object.assign(job,{printerId:cmd.printerId,minutes:cmd.minutes,ready:cmd.ready,note:cmd.note});
        validateWindows(board,board.school?.hours??defaults);
      } else Object.assign(job, input);
    } else jobs.push({...input, id, coach: actor.name, started: null});
    return null;
  }
  if (!job) conflict("Plate tidak lagi ada dalam antrean.");
  const printer = printers.find(p => p.id === job.printerId);
  if (!printer) conflict("Printer tidak ditemukan.");
  if (cmd.action === "start") {
    const plan = schedule(printer, jobs, now,board.school?.hours);
    if (!plan.canStart || plan.slots[0].job !== job) conflict("Printer belum siap atau ada plate lebih dulu.");
    job.started = now;
    return null;
  }
  if (cmd.action === "prioritize") {
    if (job.started !== null) conflict("Plate sudah berjalan.");
    jobs.splice(jobs.indexOf(job), 1);
    jobs.unshift(job);
    return null;
  }
  if (cmd.action === "extend") {
    if (job.started === null) conflict("Plate belum dimulai.");
    job.minutes = Math.max(job.minutes, Math.ceil((now - job.started) / MINUTE)) + 5;
    return null;
  }
  if (cmd.action === "cancel" ? job.started !== null : job.started === null)
    conflict("Status plate sudah berubah. Periksa antrean terbaru.");
  if (job.started !== null) printer.lastEnd = now;
  jobs.splice(jobs.indexOf(job), 1);
  closeWorks(board,job,cmd.action,actor,now);
  return {...job, printerName: printer.name, outcome: cmd.action, ended: now, closedBy: actor.name};
}
