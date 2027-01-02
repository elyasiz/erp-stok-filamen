"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, GraduationCap, Package, Play, Printer, ShoppingCart, Wrench, type LucideIcon } from "lucide-react";
import { isStaff } from "@/lib/account-types";
import { guideFromHash, guideHash, guides, guideSteps, routines, type Guide, type GuideView as MenuView } from "@/lib/guide-data";
import { useAuth } from "./auth-provider";
import "./guide.css";

const icons: Record<MenuView, LucideIcon> = { center: Package, "printing-school": GraduationCap, "printing-center": Printer, care: Wrench, procurement: ShoppingCart };
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const link = (slug: string) => `${guideHash}/${slug}`;

function subscribe(changed: () => void) {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
}

function Topic({ guide, staff, onOpen }: { guide: Guide; staff: boolean; onOpen: (view: MenuView) => void }) {
  const player = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const all = guideSteps(guide, staff);
  const steps = all.filter(step => !step.staff), staffSteps = all.filter(step => step.staff);
  const { video } = guide;
  function watch(seconds: number) {
    const element = player.current;
    if (!element) return;
    element.currentTime = seconds;
    // Pemutar tetap punya tombol sendiri jika browser menahan pemutaran otomatis.
    void element.play().catch(() => {});
    const box = element.getBoundingClientRect();
    if (box.top < 80 || box.bottom > window.innerHeight) {
      element.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  }
  const List = guide.ordered ? "ol" : "ul";
  return <>
    <div className="module-heading guide-heading"><div><h1>{guide.title}</h1><p>{guide.summary}</p></div>
      <button className="button primary" type="button" onClick={() => onOpen(guide.view)}>Buka menu<ArrowRight size={17} /></button></div>
    <div className={video ? "guide-topic has-video" : "guide-topic"}>
      {video && <div className="guide-video">
        {failed ? <p role="alert">Video belum bisa dimuat. Ikuti langkah tertulisnya, atau muat ulang halaman.</p> :
          <video ref={player} src={`${video.src}#t=${video.start}`} poster={video.poster} controls playsInline preload="metadata" onError={() => setFailed(true)} aria-label={`Video cara pakai ${guide.title}, tanpa suara`} />}
        <small>Video tanpa suara. Nama dan datanya hanya contoh.</small>
      </div>}
      <div className="guide-text">
        <section className="guide-panel"><h2>{guide.ordered ? "Langkahnya" : "Pilih sesuai kegiatan"}</h2>
          <List className={guide.ordered ? "guide-steps numbered" : "guide-steps"}>{steps.map(step => <li key={step.title}>
            <div>{step.when && <small>{step.when}</small>}<h3>{step.title}</h3><p>{step.text}</p></div>
            {video && !failed && step.at !== undefined && <button className="guide-watch" type="button" onClick={() => watch(step.at!)} aria-label={`Lihat ${step.title} di video`}><Play size={14} />{clock(step.at)}</button>}
          </li>)}</List></section>
        {staffSteps.length > 0 && <section className="guide-panel"><h2>Khusus Owner dan Admin</h2>
          <ul className="guide-steps">{staffSteps.map(step => <li key={step.title}><div>{step.when && <small>{step.when}</small>}<h3>{step.title}</h3><p>{step.text}</p></div></li>)}</ul></section>}
        <section className="guide-panel"><h2>Sering ditanyakan</h2>
          {guide.questions.map(item => <details key={item.ask}><summary>{item.ask}</summary><p>{item.answer}</p></details>)}</section>
      </div>
    </div>
  </>;
}

export default function GuideView({ onNavigate }: { onNavigate: (view: MenuView) => void }) {
  const { user } = useAuth();
  const manager = Boolean(user && isStaff(user));
  const [asCoach, setAsCoach] = useState(false);
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "");
  const guide = guideFromHash(hash), staff = manager && !asCoach;
  useEffect(() => { window.scrollTo({ top: 0 }); }, [guide]);

  const role = manager && <div className="guide-role" role="group" aria-label="Lihat panduan untuk">
    <button type="button" aria-pressed={!asCoach} onClick={() => setAsCoach(false)}>Owner dan Admin</button>
    <button type="button" aria-pressed={asCoach} onClick={() => setAsCoach(true)}>Coach</button></div>;

  return <div className="guide">
    {guide ? <><div className="guide-top"><a className="guide-back" href={guideHash}><ArrowLeft size={17} />Semua panduan</a>{role}</div><Topic key={guide.slug} guide={guide} staff={staff} onOpen={onNavigate} /></> : <>
      <div className="module-heading guide-heading"><div><h1>Panduan</h1><p>Pilih menu yang ingin dipelajari. Di halaman mana pun, tekan tanda tanya di kanan atas untuk membuka panduannya.</p></div>{role}</div>
      <section className="guide-routine"><h2>{staff ? "Tugas Owner dan Admin" : "Tugas rutin coach"}</h2>
        <ul>{routines(staff).map(item => <li key={item.when}><a href={link(item.slug)}><span>{item.when}</span><strong>{item.task}</strong><ArrowRight size={17} /></a></li>)}</ul></section>
      <h2 className="guide-title">Panduan per menu</h2>
      <ul className="guide-list">{guides.map(item => { const Icon = icons[item.view]; return <li key={item.slug}><a className="guide-panel" href={link(item.slug)}>
        <Icon size={24} /><strong>{item.title}</strong><p>{item.summary}</p>
        <small>{guideSteps(item, staff).length} {item.ordered ? "langkah" : "kegiatan"}{item.video && <b><Play size={12} />Ada video</b>}</small></a></li>; })}</ul>
    </>}
  </div>;
}
