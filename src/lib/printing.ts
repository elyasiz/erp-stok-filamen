export const MINUTE = 60_000;
export type Machine = { id: string; name: string; gap: number; lastEnd: number | null };
export type PlateInput = {
  printerId: string; project: string; students: string; session: string;
  ready: number; classEnd: number; minutes: number; afterClass: boolean; note: string;
};
export type Plate = PlateInput & { id: string; coach: string; started: number | null };
export type Board = { printers: Machine[]; jobs: Plate[] };
export type Outcome = "complete" | "cancel" | "fail";
export type RecordedPlate = Plate & { printerName: string; outcome: Outcome; ended: number; closedBy: string };
export type PrintData = Board & {
  revision: number; branch: string; now: number;
  centers: {name: string; displayName: string | null}[]; history: RecordedPlate[];
};
export type Slot = { job: Plate; start: number; end: number; late: boolean };
export type Action = (
  | { action: "printer"; name: string; gap: number; target?: string }
  | { action: "removePrinter"; target: string }
  | { action: "start" | "prioritize" | "extend" | Outcome; target: string }
  | { action: "plate"; target?: string } & PlateInput
);

export const release = (job: PlateInput) => job.afterClass ? Math.max(job.ready, job.classEnd) : job.ready;

// Never hide work when the class ends. FIFO applies among plates that are ready
// at the next free time, so a future reservation cannot block today's class.
export function schedule(printer: Machine, jobs: Plate[], now: number) {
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
    let next = 0;
    for (let i = 1; i < waiting.length && release(waiting[next]) > free; i++) {
      if (release(waiting[i]) < release(waiting[next])) next = i;
    }
    const [job] = waiting.splice(next, 1);
    const start = Math.max(free, release(job));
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
