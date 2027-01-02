import { defaults, nextOpening, type Hours, type School, type SchoolAction } from "./printing-school";

export const MINUTE = 60_000;
export type Machine = { id: string; name: string; gap: number; lastEnd: number | null };
export type PlateInput = {
  printerId: string; project: string; students: string; session: string;
  ready: number; classEnd: number; minutes: number; afterClass: boolean; note: string;
};
export type Plate = PlateInput & { id: string; coach: string; started: number | null; items?:string[] };
export type Board = { printers: Machine[]; jobs: Plate[]; school?:School };
export type Outcome = "complete" | "cancel" | "fail";
export type RecordedPlate = Plate & { printerName: string; outcome: Outcome; ended: number; closedBy: string };
export type PrintData = Board & {
  revision: number; branch: string; now: number;
  /** Keadaan perawatan per printer; kosong bila printernya siap dipakai. */
  care: Record<string,{blocked: boolean; due: number}>;
  centers: {name: string; color: number; displayName: string | null}[]; history: RecordedPlate[];
};
/** Plate sekolah selalu berisi proyek murid (items); sisanya cetakan kelas di center. */
export type Side = "school" | "center";
export const sideOf = (job: Plate): Side => job.items ? "school" : "center";
export type Slot = { job: Plate; start: number; end: number; late: boolean };
export type Action = SchoolAction | (
  | { action: "printer"; name: string; gap: number; target?: string }
  | { action: "removePrinter"; target: string }
  | { action: "start" | "prioritize" | "extend" | Outcome; target: string }
  | { action: "plate"; target?: string } & PlateInput
);

export const release = (job: PlateInput) => job.afterClass ? Math.max(job.ready, job.classEnd) : job.ready;

// Never hide work when the class ends. FIFO applies among plates that are ready
// at the next free time, so a future reservation cannot block today's class.
export function schedule(printer: Machine, jobs: Plate[], now: number, hours:Hours=defaults) {
  const gap = printer.gap * MINUTE;
  const queue = jobs.filter(j => j.printerId === printer.id);
  const active = queue.find(j => j.started !== null);
  const waiting = queue.filter(j => j.started === null);
  const slots: Slot[] = [];
  let free = Math.max(now, (printer.lastEnd ?? 0) + gap);
  if (active && active.started !== null) {
    const end = active.started + active.minutes * MINUTE;
    slots.push({job: active, start: active.started, end, late: Math.max(now, end) > active.classEnd});
    // An expired estimate never completes a job or frees the machine.
    free = Math.max(end, now) + gap;
  }
  while (waiting.length) {
    const earliest=(job:Plate)=>{
      const ready=Math.max(release(job),free);
      return job.items ? nextOpening(ready,job.minutes+printer.gap,hours) : ready;
    };
    let next = 0, start=earliest(waiting[0]);
    for (let i = 1; i < waiting.length && start > free; i++) {
      const candidate=earliest(waiting[i]);
      if (candidate<start) {next=i; start=candidate;}
    }
    const [job] = waiting.splice(next, 1);
    if(!Number.isFinite(start)) throw new Error("Durasi plate melebihi jam produksi.");
    const end = start + job.minutes * MINUTE;
    slots.push({job, start, end, late: end > job.classEnd});
    free = end + gap;
  }
  return { printer, slots, free, active, canStart: !active && !!slots.length && slots[0].start <= now };
}

export const wibInput = (ms: number) => new Date(ms + 7 * 60 * MINUTE).toISOString().slice(0, 16);
export const fromWib = (value: string) => Date.parse(value + ":00+07:00");
export function clock(ms: number, reference: number) {
  const iso = wibInput(ms);
  const day = iso.slice(0, 10) === wibInput(reference).slice(0, 10) ? "" :
    new Date(ms).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" }) + " ";
  return day + iso.slice(11);
}

// Insert at the first later school deadline. Do not reorder existing plates or
// erase manual priorities when a new project enters the queue.
export function insertSchoolPlate(jobs:Plate[],job:Plate,delivery:string,school:School){
  const before=jobs.findIndex(j=>{
    if(j.printerId!==job.printerId || !j.items || j.started!==null) return false;
    const first=school.works.find(w=>w.id===j.items![0]);
    const group=school.lessons.find(l=>l.id===first?.lessonId);
    return group && group.delivery>delivery;
  });
  jobs.splice(before===-1?jobs.length:before,0,job);
}
