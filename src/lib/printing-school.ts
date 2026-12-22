export type Hours = {
  open: string; close: string; pause: string; resume: string;
  weekdays: number[]; holidays: string[]; estimate: number;
};
export const defaults: Hours = {open:"09:00", close:"13:00", pause:"", resume:"",
  weekdays:[1,2,3,4,5], holidays:[], estimate:45};
export const dayNames = ["Min","Sen","Sel","Rab","Kam","Jum","Sab"];
export type LessonInput = {
  school:string; group:string; coach:string; start:number; end:number;
  delivery:string; learners:number; onsite:number; replacement:boolean;
};
export type Lesson = LessonInput & {id:string; folder?:string; submitted?:number; submittedBy?:string};
export type WorkInput = {lessonId:string; student:string; title:string; link:string; grams:number};
export const stages = {
  draft:"Menunggu file", ready:"Siap cetak", queued:"Di antrean", qc:"Perlu QC",
  approved:"Lolos QC", handed:"Diterima coach", delivered:"Diterima murid",
};
export type Stage = keyof typeof stages;
export type Work = WorkInput & {
  id:string; stage:Stage; local:boolean; failures:number; changed:number; by:string;
  readyAt?:number; handedAt?:number; deliveredAt?:number;
};
export type School = {lessons:Lesson[]; works:Work[]; hours:Hours};
export const emptySchool = ():School => ({lessons:[],works:[],hours:defaults});
// Marks follow the session roster in the revision-checked board snapshot.
export type SchoolAction = (
  | {action:"quick";target:string;marks:string;folder:string;times:number[]}
  | {action:"hours"; hours:Hours}
  | ({action:"lesson";target?:string} & LessonInput)
  | ({action:"work";target?:string} & WorkInput)
  | {action:"removeLesson";target:string} | {action:"removeWork";target:string}
  | {action:"advance";target:string;to:Stage}
  | {action:"enqueue";items:string[];printerId:string;minutes:number;ready:number;note:string}
);
export const transitions:Record<Stage,Stage[]> = {
  draft:["ready","qc"], ready:["draft","qc"], queued:[], qc:["approved","ready","draft"],
  approved:["handed","qc"], handed:["delivered","approved"], delivered:["handed"],
};
export const DAY=86400000;
export const dayOf=(ms:number)=>new Date(ms+7*3600000).toISOString().slice(0,10);
export const atTime=(day:string,time:string)=>Date.parse(day+"T"+time+":00+07:00");
export const shifted=(day:string,n:number)=>dayOf(atTime(day,"00:00")+n*DAY);
export function working(day:string,h:Hours){
  return h.weekdays.includes(new Date(day).getUTCDay()) && !h.holidays.includes(day);
}
export function dueDate(delivery:string,h:Hours){
  let d=shifted(delivery,-1);
  while(!working(d,h)) d=shifted(d,-1);
  return d;
}
export function periods(h:Hours) {
  return h.pause ? [[h.open,h.pause],[h.resume,h.close]] : [[h.open,h.close]];
}
export const windowMinutes=(h:Hours)=>periods(h).map(([a,b])=>
  (atTime("2026-01-01",b)-atTime("2026-01-01",a))/60000);
export const fits=(h:Hours,minutes:number)=>windowMinutes(h).some(n=>n>=minutes);

// Only linked school jobs use production windows. Existing center queues run as before.
export function nextOpening(ms:number,minutes:number,h:Hours){
  if(!Number.isFinite(ms) || !h.weekdays.length || !fits(h,minutes)) return Infinity;
  const windows=periods(h);
  for(let d=dayOf(ms); ; d=shifted(d,1)){
    if(!working(d,h)) continue;
    for(const [a,b] of windows){
      const start=Math.max(ms,atTime(d,a));
      if(Math.floor(start/60000)+minutes<=atTime(d,b)/60000) return start;
    }
  }
}
export const dateLabel=(day:string)=>new Date(day).toLocaleDateString("id-ID",
  {weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
export function totals(works:Work[]) {
  const count=(...states:Stage[])=>works.filter(w=>states.includes(w.stage)).length;
  const printed=count("qc","approved","handed","delivered");
  const failed=works.filter(w=>w.failures>0).length;
  const attempts=works.reduce((n,w)=>n+w.failures,0);
  const received=count("delivered");
  const passed=count("approved","handed","delivered");
  const firstPass=works.filter(w=>!w.failures && ["approved","handed","delivered"].includes(w.stage)).length;
  return {printed,received,passed,attempts,failed,firstPass,local:works.filter(w=>w.local).length,
    grams:works.reduce((n,w)=>n+w.grams,0),handed:count("handed","delivered"),
    pending:count("qc","approved","handed"),ready:count("ready"),draft:count("draft")};
}
