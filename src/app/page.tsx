"use client";

import { BarChart3, Bell, BookOpen, Boxes, ChevronDown, CircleHelp, ClipboardCheck, ClipboardPenLine, Clock3, GraduationCap, History, LayoutDashboard, Menu, Package, PackagePlus, Plus, Printer, Scale, ScanBarcode, ScanLine, Settings, ShoppingCart, Users, Wrench, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModuleView, type ViewId } from "@/components/modules";
import DashboardView from "@/components/dashboard-view";
import { useReports, type ReportState } from "@/components/report-state";
import { AuthProvider, useAuth } from "@/components/auth-provider";
import LoginView from "@/components/login-view";
import { PasswordChangeScreen } from "@/components/password-form";
import { initials, ProfileView } from "@/components/accounts-view";
import MyUsageView from "@/components/my-usage-view";
import { isStaff, roleLabels, type AppUser } from "@/lib/account-types";
import { guideHash, guideLink, isGuideHash } from "@/lib/guide-data";
import { spoolHash } from "@/lib/spool-label";

const navigation: Array<{ label: string; items: Array<{ label: string; icon: LucideIcon; view: ViewId; count?: string }> }> = [
  {
    label: "Utama",
    items: [
      { label: "Dashboard", icon: LayoutDashboard, view: "dashboard" },
      { label: "Stok Center", icon: Package, view: "center" },
    ],
  },
  {
    label: "Operasional",
    items: [
      { label: "Printing Hub Sekolah", icon: GraduationCap, view: "printing-school" },
      { label: "Printing Hub Center", icon: Printer, view: "printing-center" },
      { label: "Perawatan Printer", icon: Wrench, view: "care" },
      { label: "Pengadaan Barang", icon: ShoppingCart, view: "procurement" },
    ],
  },
  {
    label: "TIGOLAB",
    items: [
      { label: "Stok Filamen TIGOLAB", icon: Boxes, view: "inventory" },
      { label: "Barang masuk", icon: PackagePlus, view: "receipt" },
      { label: "Mulai penggunaan", icon: ScanLine, view: "usage-start" },
      { label: "Penggunaan aktif", icon: Clock3, view: "usage-active" },
      { label: "Selesaikan", icon: ClipboardCheck, view: "usage-complete" },
      { label: "Penggunaan saya", icon: Clock3, view: "my-usage" },
      { label: "Koreksi penggunaan", icon: ClipboardPenLine, view: "corrections" },
      { label: "Verifikasi gram", icon: Scale, view: "weighings" },
    ],
  },
  {
    label: "Pengawasan",
    items: [
      { label: "Laporan", icon: BarChart3, view: "reports" },
      { label: "Riwayat stok", icon: History, view: "history" },
      { label: "Pengguna & hak akses", icon: Users, view: "users" },
      { label: "Aktivitas pengguna", icon: History, view: "activity" },
    ],
  },
  { label: "Bantuan", items: [{ label: "Panduan", icon: BookOpen, view: "guide" }] },
];

const ownerViews: ViewId[] = ["users", "settings"];
// Coach bekerja di Stok Center; Dashboard, TIGOLAB, dan pengawasan khusus Owner/Admin.
const staffViews: ViewId[] = ["dashboard", "inventory", "receipt", "usage-start", "usage-active", "usage-complete", "my-usage", "corrections", "weighings", "reports", "history", "activity"];
function canOpen(user: AppUser, view: ViewId) {
  return ownerViews.includes(view) ? user.role === "OWNER" : staffViews.includes(view) ? isStaff(user) : true;
}

function Logo() {
  return (
    <div className="brand-lockup" aria-label="TIDIGO ERP Stok Filamen">
      <span className="brand-logo-card">
        <Image src="/tidigo-logo.png" alt="TIDIGO — From Ideas to 3D Objects" width={872} height={286} priority />
      </span>
      <small>ERP · STOK FILAMEN</small>
    </div>
  );
}

function Sidebar({ open, activeView, onClose, onSelect, reports }: { reports: ReportState; open: boolean; activeView: ViewId; onClose: () => void; onSelect: (view: ViewId) => void }) {
  const { user } = useAuth();
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 1024px)");
    const panel = panelRef.current;
    if (!open || !mobile.matches || !panel) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.querySelector<HTMLButtonElement>(".sidebar-close")?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose(); }
      if (event.key !== "Tab") return;
      const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>("button:not([disabled])")).filter(button => button.getClientRects().length);
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    const handleResize = () => { if (!mobile.matches) onClose(); };
    document.addEventListener("keydown", handleKey);
    mobile.addEventListener("change", handleResize);
    return () => {
      document.removeEventListener("keydown", handleKey);
      mobile.removeEventListener("change", handleResize);
      if (previousFocus?.getClientRects().length) previousFocus.focus();
    };
  }, [open, onClose]);
  const groups = navigation.map(group => ({ ...group, items: group.items.filter(item => user && canOpen(user, item.view)) })).filter(group => group.items.length);
  return (
    <>
      <div className={`sidebar-backdrop ${open ? "show" : ""}`} onClick={onClose} aria-hidden="true" />
      <aside ref={panelRef} id="tidigo-navigation" className={`sidebar ${open ? "open" : ""}`} role={open ? "dialog" : undefined} aria-modal={open || undefined} aria-label="Menu utama">
        <div className="sidebar-top">
          <Logo />
          <button className="icon-button sidebar-close" onClick={onClose} aria-label="Tutup menu">
            <X size={20} />
          </button>
        </div>

        <nav className="main-nav" aria-label="Navigasi utama">
          {groups.map((group) => (
            <div className="nav-group" key={group.label}>
              <p>{group.label}</p>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <button className={`nav-item ${activeView === item.view ? "active" : ""}`} key={item.label} type="button" onClick={() => onSelect(item.view)}>
                    <Icon size={18} strokeWidth={1.8} />
                    <span>{item.label}</span>
                    {item.count ? <em>{item.count}</em> : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          {user?.role === "OWNER" ? <button className={`nav-item ${activeView === "settings" ? "active" : ""}`} type="button" onClick={() => onSelect("settings")}>
            <Settings size={18} strokeWidth={1.8} />
            <span>Pengaturan</span>
          </button> : null}
          {user && isStaff(user) ? <div className="storage-card">
            <div className="storage-card-head">
              <span>Stok sehat TIGOLAB</span>
              <strong>{reports.loading || !reports.data ? "—" : `${reports.data.summary.healthyPercent}%`}</strong>
            </div>
            <div className="storage-bar"><i style={{ width: `${reports.loading ? 0 : reports.data?.summary.healthyPercent ?? 0}%` }} /></div>
            <small>{reports.error ? "Data stok belum tersedia" : reports.loading || !reports.data ? "Memuat stok..." : `${reports.data.summary.attentionUnits} unit perlu perhatian`}</small>
          </div> : null}
        </div>
      </aside>
    </>
  );
}

const viewHashes: Partial<Record<ViewId, string>> = { center: "#stok-center", "printing-school": "#printing-sekolah", "printing-center": "#printing-center", care: "#perawatan-printer", procurement: "#pengadaan-barang", guide: guideHash };
function viewFromHash(): ViewId {
  if (typeof window === "undefined") return "dashboard";
  if (window.location.hash === "#printing-hub") return "printing-school";
  if (isGuideHash(window.location.hash)) return "guide";
  if (window.location.hash.startsWith(spoolHash)) return "center"; // Label QR gulungan; Stok Center membaca nomornya.
  if (window.location.hash === "#stok-aksesori") return "center"; // Menu lama, kini bagian dari Stok Center.
  return (Object.entries(viewHashes).find(([, hash]) => hash === window.location.hash)?.[0] as ViewId | undefined) ?? "dashboard";
}

function Workspace() {
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const [requestedView, setView] = useState<ViewId>(viewFromHash);
  const view: ViewId = user && !canOpen(user, requestedView) ? "center" : requestedView;
  useEffect(() => {
    const sync = () => { setView(viewFromHash()); setMenuOpen(false); };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const reports = useReports(view, Boolean(user && isStaff(user)));
  const [usageSessionId, setUsageSessionId] = useState<string | null>(null);
  const selectView = (nextView: ViewId, sessionId?: string) => {
    if (!user || !canOpen(user, nextView)) return;
    setView(nextView);
    if (nextView === "guide") window.location.hash = guideHash; // Panduan membaca topiknya dari alamat ini.
    else if (viewHashes[nextView] || isGuideHash(window.location.hash) || Object.values(viewHashes).includes(window.location.hash)) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search + (viewHashes[nextView] ?? ""));
    }
    setUsageSessionId(sessionId ?? null);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!user) return null;
  return (
    <div className="app-shell">
      <Sidebar open={menuOpen} activeView={view} onClose={closeMenu} onSelect={selectView} reports={reports} />

      <div className="content-shell">
        <header className="topbar">
          <div className="topbar-start">
            <button className="icon-button menu-button" onClick={() => setMenuOpen(true)} aria-label="Buka menu" aria-controls="tidigo-navigation" aria-expanded={menuOpen}>
              <Menu size={21} />
            </button>
            <span className="topbar-logo" aria-hidden="true">
              <Image src="/tidigo-logo.png" alt="" width={872} height={286} priority />
            </span>
          </div>
          <div className="topbar-actions">
            {view !== "guide" && <a className="icon-button" href={guideLink(view)} aria-label="Panduan halaman ini" title="Panduan halaman ini"><CircleHelp size={20} /></a>}
            {canOpen(user, "my-usage") ? <><button className="icon-button notification" onClick={() => selectView("my-usage")} aria-label="Lihat penggunaan saya"><Bell size={19} /></button>
            <div className="divider" /></> : null}
            <button className="profile-button" type="button" onClick={() => selectView("profile")}>
              <span className="avatar">{initials(user.name)}</span>
              <span className="profile-copy"><strong>{user.name}</strong><small>{roleLabels[user.role]}</small></span>
              <ChevronDown size={16} />
            </button>
          </div>
        </header>

        <main className="dashboard">
          {view === "profile" ? <ProfileView /> : view === "my-usage" ? <MyUsageView onNavigate={selectView} onChanged={reports.reload} /> : view === "dashboard" ? <DashboardView state={reports} onNavigate={selectView} /> : <ModuleView view={view} onNavigate={selectView} usageSessionId={usageSessionId} reports={reports} />}
        </main>
      </div>

      {!["printing-school", "printing-center", "care", "center", "procurement", "guide"].includes(view) && canOpen(user, "usage-start") && <button className="mobile-scan" onClick={() => selectView("usage-start")} aria-label="Mulai scan barcode"><Plus size={19} /><ScanBarcode size={21} /></button>}
    </div>
  );
}

function AuthenticatedApp() {
  const { user } = useAuth();
  return user ? user.mustChangePassword ? <PasswordChangeScreen /> : <Workspace key={`${user.id}-${user.role}`} /> : <LoginView />;
}
export default function Home() { return <AuthProvider><AuthenticatedApp /></AuthProvider>; }
