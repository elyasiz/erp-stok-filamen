import { jakartaDay } from "./accessory-data";

/** Jadwal dan langkah perawatan Bambu Lab A1 Combo. Selang dengan official mengikuti panduan resmi Bambu Lab, sisanya aturan TIDIGO. */
export type CareKey = "daily" | "weekly" | "monthly" | "quarterly" | "cutter" | "ptfe" | "storage" | "apar" | "aparCheck" | "purifier";
export type CareStep = { text: string; warn?: string; lube?: "oil" | "grease" };
export type CareTask = {
  key: CareKey; title: string; unit: "day" | "roll"; every: number; minutes: number;
  /** staff = harus membuka penutup mesin atau memanggil teknisi, jadi khusus Owner dan Admin. */
  staff?: true; place?: true; needs?: ToolKey; official?: true;
  tools: string[]; steps: CareStep[]; link?: string;
  /** Detik mulai dan selesai bagian ini di video perawatan. */
  video?: [number, number];
};
export type ToolKey = "oil" | "grease" | "alcohol" | "soap" | "microfiber" | "lintfree" | "tweezers" | "hexkey" | "gloves" | "box" | "silica" | "purifier" | "apar" | "ptfe" | "cutter" | "sock" | "wiper";
export type ToolState = "OK" | "LOW" | "OUT";

const wiki = "https://wiki.bambulab.com/en/a1/maintenance/";
export const careVideo = { src: "/panduan/perawatan-printer.mp4", poster: "/panduan/perawatan-printer.jpg" };
const cold = { text: "Matikan printer, lalu tunggu sampai dingin.", warn: "Hotend bisa sangat panas setelah mencetak." };

export const careTasks: CareTask[] = [
  { key: "daily", video: [13.8, 27.6], title: "Cek harian", unit: "day", every: 1, minutes: 2, tools: ["Lap microfiber"], steps: [
    { text: "Plate bersih dan hasil cetak sudah dilepas.", warn: "Pegang sisi plate. Minyak dari jari membuat cetakan sulit menempel." },
    { text: "Buang sisa filamen di meja dan di belakang printer." },
    { text: "Filamen di AMS Lite terpasang rapi dan tidak kusut." },
    { text: "Tidak ada barang yang menghalangi plate bergerak maju mundur." },
  ] },
  { key: "weekly", video: [27.6, 51.8], title: "Perawatan mingguan", unit: "day", every: 7, minutes: 10, official: true, link: wiki + "basic-maintenance",
    tools: ["Sabun cuci piring", "Lap microfiber", "Pinset"], steps: [
      cold,
      { text: "Cuci plate dengan air hangat dan sabun cuci piring. Keringkan dengan tisu dapur.", warn: "Jangan memakai alkohol untuk plate. Minyaknya bisa malah menyebar." },
      { text: "Bersihkan debu dan serpihan di saluran kipas pendingin cetakan." },
      { text: "Lepas hotend, bersihkan saluran kipas hotend, lalu pasang lagi." },
      { text: "Ambil sisa filamen di purge wiper dengan pinset. Pastikan bentuknya masih lurus." },
    ] },
  { key: "monthly", video: [51.8, 88.6], title: "Perawatan bulanan", unit: "day", every: 30, minutes: 30, official: true, link: wiki + "lubricate-y-axis",
    tools: ["Oli", "Lap bebas serat", "Lap microfiber", "Alkohol murni", "Pinset"], steps: [
      cold,
      { text: "Lepas plate supaya tidak terkena oli." },
      { text: "Lap rel X dan kedua rel Y. Ambil serpihan dengan pinset." },
      { text: "Oleskan oli tipis di rel X, lalu geser kepala cetak pelan bolak-balik.", lube: "oil", warn: "Jangan pernah memakai grease di rel X." },
      { text: "Oleskan oli tipis di kedua rel Y, lalu geser meja cetak pelan bolak-balik.", lube: "oil", warn: "Kalau masih ada grease lama, lap dulu sampai bersih." },
      { text: "Lepas karet silikon dan hotend. Lap pemanasnya dengan lap bebas serat dan alkohol murni." },
      { text: "Cek karet silikon. Ganti kalau sobek atau longgar, lalu pasang semuanya lagi." },
      { text: "Lap oli yang menetes, lalu pasang plate." },
    ] },
  { key: "quarterly", video: [127.4, 144], title: "Perawatan 3 bulanan", unit: "day", every: 90, minutes: 45, staff: true, official: true, link: wiki + "basic-maintenance",
    tools: ["Grease", "Oli", "Kunci L", "Lap microfiber", "Pinset"], steps: [
      { text: "Pindahkan kepala cetak ke posisi purge wiper, lalu matikan printer dan tunggu dingin." },
      { text: "Lap grease lama dan debu di dua ulir Z." },
      { text: "Oleskan grease di dua ulir Z. Naik turunkan sumbu X sampai grease rata.", lube: "grease", warn: "Grease hanya untuk ulir Z." },
      { text: "Lepas purge wiper dan penutup kiri sumbu X. Beri satu tetes oli di puli X.", lube: "oil" },
      { text: "Buka penutup atas sumbu Y. Beri sedikit oli di antara sabuk dan puli Y.", lube: "oil" },
      { text: "Pasang semua penutup, nyalakan printer, lalu jalankan kalibrasi." },
    ] },
  { key: "cutter", video: [88.6, 93.6], title: "Cek pisau pemotong", unit: "roll", every: 3, minutes: 5, official: true, link: wiki + "basic-maintenance", tools: ["Kunci L", "Pisau cadangan"], steps: [
    cold,
    { text: "Lihat pisau pemotong filamen. Ganti kalau gompal, tumpul, atau tidak ada." },
    { text: "Pasang penutupnya, lalu coba muat dan lepas filamen sekali." },
  ] },
  { key: "ptfe", video: [144, 149.4], title: "Ganti selang PTFE", unit: "roll", every: 6, minutes: 20, staff: true, official: true, link: wiki + "basic-maintenance", tools: ["Selang PTFE 4 × 2,5 mm", "Pinset"], steps: [
    { text: "Lepas filamen dari semua jalur, lalu matikan printer." },
    { text: "Tekan pengunci di filament hub, lalu tarik selang ke atas." },
    { text: "Pasang selang baru dengan panjang yang sama sampai mentok." },
    { text: "Cek juga selang di AMS Lite. Ganti kalau tergores atau aus." },
    { text: "Muat filamen dari keempat jalur dan pastikan lancar." },
  ] },
  { key: "storage", video: [117.4, 122.4], title: "Cek penyimpanan filamen", unit: "day", every: 7, minutes: 5, place: true, needs: "box", tools: ["Silica gel"], steps: [
    { text: "Filamen yang tidak dipakai sudah masuk boks." },
    { text: "Silica gel masih kering. Ganti kalau lembap atau kemasannya rusak.", warn: "Jauhkan dari anak-anak. Silica gel tidak boleh dimakan." },
    { text: "Tutup boks terkunci rapat." },
  ] },
  { key: "apar", video: [122.4, 127.4], title: "Lihat kondisi APAR", unit: "day", every: 30, minutes: 2, place: true, needs: "apar", tools: [], steps: [
    { text: "APAR mudah dilihat dan tidak terhalang barang." },
    { text: "Jarum tekanan berada di area hijau." },
    { text: "Segel dan pin masih terpasang. Selang tidak retak." },
  ] },
  { key: "aparCheck", title: "Pemeriksaan resmi APAR", unit: "day", every: 180, minutes: 30, place: true, staff: true, official: true, needs: "apar", tools: [], steps: [
    { text: "Minta petugas atau vendor APAR memeriksa isi, tekanan, selang, dan labelnya." },
    { text: "Isi ulang atau ganti kalau hasilnya tidak baik." },
    { text: "Pastikan tanggal pemeriksaan tertulis di kartu APAR." },
  ] },
  { key: "purifier", video: [122.4, 127.4], title: "Cek filter air purifier", unit: "day", every: 180, minutes: 10, place: true, staff: true, official: true, needs: "purifier", tools: ["Filter cadangan"], steps: [
    { text: "Lihat sisa umur filter di aplikasi. Filter diganti setiap 6 sampai 12 bulan." },
    { text: "Kalau diganti, matikan dan cabut listriknya dulu. Putar filter dari bawah, lalu tarik." },
    { text: "Pasang filter baru dan pastikan terkunci." },
  ] },
];
export const careTask = (key: string) => careTasks.find(task => task.key === key);

export type ToolGroup = { title: string; items: { key: ToolKey; label: string; use: string; image?: string; gear?: true }[] };
/** gear = alat tetap (ada atau belum ada), selain itu bahan yang bisa habis. */
export const toolGroups: ToolGroup[] = [
  { title: "Pelumas dan pembersih", items: [
    { key: "oil", label: "Oli pelumas", use: "Rel X, rel Y, puli X dan Y" },
    { key: "grease", label: "Grease", use: "Hanya dua ulir Z" },
    { key: "alcohol", label: "Alkohol murni", use: "Pemanas hotend, bukan plate" },
    { key: "soap", label: "Sabun cuci piring", use: "Mencuci plate" },
    { key: "lintfree", label: "Lap bebas serat", use: "Pemanas hotend dan rel" },
    { key: "microfiber", label: "Lap microfiber", use: "Lap bodi, meja, dan rel", image: "/perawatan/lap-microfiber.webp" },
  ] },
  { title: "Penyimpanan dan keselamatan", items: [
    { key: "box", label: "Boks filamen", use: "Menyimpan gulungan", image: "/perawatan/boks-filamen.webp", gear: true },
    { key: "silica", label: "Silica gel", use: "Menjaga filamen kering", image: "/perawatan/silica-gel.webp" },
    { key: "purifier", label: "Air purifier", use: "Membersihkan udara", image: "/perawatan/air-purifier.webp", gear: true },
    { key: "apar", label: "APAR", use: "Pemadam api", image: "/perawatan/apar.webp", gear: true },
  ] },
  { title: "Alat bantu dan suku cadang", items: [
    { key: "tweezers", label: "Pinset", use: "Mengambil serpihan", gear: true },
    { key: "hexkey", label: "Kunci L", use: "Membuka penutup", gear: true },
    { key: "gloves", label: "Sarung tangan tahan panas", use: "Memegang hotend", gear: true },
    { key: "ptfe", label: "Selang PTFE 4 × 2,5 mm", use: "Jalur filamen" },
    { key: "cutter", label: "Pisau pemotong", use: "Pemotong filamen" },
    { key: "sock", label: "Karet silikon hotend", use: "Pelindung hotend" },
    { key: "wiper", label: "Purge wiper", use: "Pembersih nozzle" },
  ] },
];
export const careTools = toolGroups.flatMap(group => group.items);
export const problemKinds = ["Filamen macet", "Hasil cetak jelek", "Cetakan tidak menempel", "Bunyi tidak biasa", "AMS Lite bermasalah", "Ada bagian rusak", "Lainnya"] as const;

export type CareState = "OK" | "DUE" | "LATE";
export type CareStatus = { key: CareKey; state: CareState; every: number; last: { at: string; actor: string } | null;
  /** Tanggal jatuh tempo untuk jadwal harian; gram terpakai untuk jadwal per gulungan. */
  dueOn: string | null; lateDays: number; grams: number };
export type CareProblem = { id: string; kind: string; note: string; actor: string; at: string; photo: boolean };
export type CarePrinter = { id: string; name: string; problem: CareProblem | null; tasks: CareStatus[] };
export type CareToolRow = { key: ToolKey; state: ToolState; actor: string; at: string };
export type CareCenter = { name: string; displayName: string | null; color: number; printers: CarePrinter[]; place: CareStatus[]; tools: CareToolRow[] };
export type CareEvent = { id: string; kind: "DONE" | "PROBLEM" | "RESOLVED"; printer: string; task: string; note: string; actor: string; at: string; photo: boolean };
export type CareData = { centers: CareCenter[]; home: string | null; branch: string; history: CareEvent[]; intervals: Partial<Record<CareKey, number>>; today: string };

const dayMs = 86_400_000;
export const addDays = (day: string, days: number) => new Date(Date.parse(day + "T00:00:00Z") + days * dayMs).toISOString().slice(0, 10);

export function careStatus(task: CareTask, every: number, last: { at: string; actor: string } | null, grams: number, today: string): CareStatus {
  const base = { key: task.key, every, last, grams };
  if (!last) return { ...base, state: "DUE", dueOn: null, lateDays: 0 }; // Belum pernah dicatat, jadi dimulai dari sekarang.
  if (task.unit === "roll") return { ...base, state: grams >= every * 1000 ? "DUE" : "OK", dueOn: null, lateDays: 0 };
  const dueOn = addDays(jakartaDay(new Date(last.at)), every);
  const over = Math.round((Date.parse(today) - Date.parse(dueOn)) / dayMs);
  // Center bisa libur, jadi cek harian tidak pernah dihitung terlambat.
  return { ...base, dueOn, lateDays: every === 1 ? 0 : Math.max(0, over), state: over < 0 ? "OK" : over === 0 || every === 1 ? "DUE" : "LATE" };
}

/** Tugas yang perlu dikerjakan akun ini; cek harian tidak ikut supaya pengingat di menu lain tidak muncul setiap pagi. */
export const careAttention = (tasks: CareStatus[], staff: boolean) =>
  tasks.filter(status => status.state !== "OK" && status.key !== "daily" && (staff || !careTask(status.key)?.staff));
export const everyLabel = (task: Pick<CareTask, "unit">, every: number) => task.unit === "roll" ? `Setiap ${every} gulungan` : every === 1 ? "Setiap hari" : every === 7 ? "Setiap minggu" : every % 30 === 0 ? every === 30 ? "Setiap bulan" : `Setiap ${every / 30} bulan` : `Setiap ${every} hari`;
