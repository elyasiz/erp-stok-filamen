import { careVideo } from "./care";

// Isi menu Panduan. Nama tombol harus sama persis dengan yang tampil di menunya.
export type GuideView = "center" | "printing-school" | "printing-center" | "care" | "procurement";
/** at = detik mulai di video; staff = hanya untuk Owner dan Admin. */
export type GuideStep = { title: string; text: string; when?: string; at?: number; staff?: true };
export type Guide = {
  slug: string; view: GuideView; title: string; summary: string;
  /** Langkah bernomor harus dikerjakan berurutan; selain itu dipilih sesuai kegiatan. */
  ordered: boolean; steps: GuideStep[]; questions: { ask: string; answer: string }[];
  video?: { src: string; poster: string; start: number };
};

const video = { src: "/panduan/printing-hub.mp4", poster: "/panduan/printing-hub.jpg" };
const careGuideVideo = { ...careVideo, start: 0 };
const startQuestion = "Kenapa tombol Mulai belum ada?";

export const guides: Guide[] = [
  { slug: "stok-center", view: "center", title: "Stok Center", ordered: false,
    summary: "Mencatat filamen, perlengkapan, dan produk di center Anda.",
    steps: [
      { when: "Sebelum mencetak", title: "Pakai filamen", text: "Scan dulu label QR di gulungan. Form baru terbuka setelah gulungannya terdeteksi. Isi gram dari Bambu Studio, lalu pilih Workshop, Reguler, atau Nonkelas." },
      { when: "Sekali seminggu", title: "Rekap mingguan", text: "Hitung sisa barang di rak dan isi angkanya. Pemakaian dihitung otomatis. Rekap dibuka setiap Sabtu dan bisa diisi sampai Jumat berikutnya." },
      { when: "Barang rusak, hilang, atau terjual", title: "Catat pemakaian", text: "Pilih barang, jumlah, dan alasannya. Pemakaian kelas tidak perlu dicatat di sini karena sudah masuk rekap mingguan." },
      { when: "Kiriman sudah sampai", title: "Terima kiriman", text: "Buka pengajuannya, tekan Catat penerimaan, lalu isi jumlah yang benar-benar tiba." },
      { when: "Stok mulai sedikit", title: "Kebutuhan Kelas", text: "Tekan Lapor menipis supaya Admin tahu, atau Ajukan kalau barangnya kurang." },
      { when: "Jumlah di rak tidak cocok", title: "Stok Opname", text: "Pilih barang, isi jumlah fisiknya, lalu Kirim hasil hitung. Saldo berubah setelah disetujui Admin." },
      { when: "Ada gulungan baru", title: "Cetak label QR", text: "Di Stok Filamen, tekan Cetak label QR, pilih gulungannya, lalu tempel sesuai nomornya. Coach tidak bisa mencatat pemakaian sebelum gulungannya berlabel.", staff: true },
      { when: "Ada coach baru atau pindah", title: "Coach per center", text: "Tentukan center utama setiap coach dan center lain yang boleh dia buka. Letaknya di halaman Semua center.", staff: true },
      { when: "Jumlah minimal barang berubah", title: "Atur kebutuhan", text: "Di Kebutuhan Kelas, tekan Atur dan isi angka untuk Workshop, Reguler, atau keduanya.", staff: true },
      { when: "Ada hasil hitung masuk", title: "Periksa opname", text: "Di Stok Opname, pilih Setujui saldo atau Tolak hitungan.", staff: true },
    ],
    questions: [
      { ask: "Label QR rusak atau kamera tidak terbuka?", answer: "Tekan Scan label gulungan, lalu ketik kode yang tertulis di label, contoh 7-A3F9. Kalau labelnya hilang, minta Admin mencetaknya lagi." },
      { ask: "Lupa mengisi rekap minggu lalu?", answer: "Masih bisa diisi sampai Jumat. Kalau sudah terlewat, isi rekap berikutnya. Pemakaiannya ikut terhitung di sana." },
      { ask: "Rekap mingguan belum bisa diisi?", answer: "Stok awal perlengkapan center itu belum diisi. Minta Admin mengisinya dahulu." },
    ] },
  { slug: "printing-sekolah", view: "printing-school", title: "Printing Hub Sekolah", ordered: true,
    summary: "Mencetak karya murid dari kelas di sekolah, sampai barangnya diterima murid.",
    video: { ...video, start: 5 },
    steps: [
      { title: "Daftarkan murid", text: "Buka Kalender dan tekan Tambah sesi. Setelah itu buka Proyek Murid, tekan Tambah proyek, dan tulis satu nama per baris.", at: 7.7 },
      { title: "Tandai file yang siap", text: "Selesai kelas, buka Hari Ini lalu Buka kelas. Centang File siap, atau Tercetak di sekolah kalau barangnya sudah jadi. Akhiri dengan Kirim ke Hub.", at: 29.8 },
      { title: "Masukkan ke antrean", text: "Di Proyek Murid, tekan Susun plate. Gabungkan murid lain bila perlu, isi durasi dari Bambu Studio, lalu Masuk antrean.", at: 48.5 },
      { title: "Cetak", text: "Jalankan printer, lalu tekan Mulai di Antrean Cetak. Setelah hasilnya jadi, tekan Selesai.", at: 60.4 },
      { title: "Periksa hasilnya", text: "Di QC & Serah Terima, tekan Lolos QC kalau bagus atau Cetak ulang kalau jelek. Setelah lolos, tekan Serahkan ke coach.", at: 73.8 },
      { title: "Bagikan ke murid", text: "Saat barang dibagikan, tekan Diterima murid.", at: 85.5 },
      { title: "Atur jam produksi", text: "Di Ringkasan, tekan Atur jam untuk mengubah hari kerja, jam cetak, dan hari libur.", staff: true },
    ],
    questions: [
      { ask: startQuestion, answer: "Tunggu sampai jam jadwalnya tiba. Cetakan sekolah hanya dijadwalkan di dalam jam produksi, dan printernya harus kosong." },
      { ask: "Bolehkah menekan Selesai sebelum waktunya habis?", answer: "Boleh. Waktu di layar hanya perkiraan. Tekan Selesai setelah printer berhenti dan hasilnya sudah dilihat." },
      { ask: "Siapa yang melakukan QC?", answer: "Coach, Admin, atau Owner yang punya akses ke center itu. ERP mencatat nama orang yang terakhir mengubah statusnya." },
      { ask: "Bagaimana kalau cetakan gagal?", answer: "Tekan Gagal di antrean. Proyeknya kembali ke Siap cetak di Proyek Murid, lalu susun plate lagi." },
    ] },
  { slug: "printing-center", view: "printing-center", title: "Printing Hub Center", ordered: true,
    summary: "Mengatur antrean cetak untuk kelas di center.",
    video: { ...video, start: 91.6 },
    steps: [
      { title: "Tambah cetakan", text: "Isi proyek, nama murid, durasi dari Bambu Studio, dan printer. Setelah itu tekan Masuk antrean.", at: 94.6 },
      { title: "Cetak", text: "Jalankan printer, lalu tekan Mulai. Setelah hasilnya dilihat dan bagus, tekan Selesai.", at: 104 },
      { title: "Lihat hasilnya di Riwayat", text: "Cetakan yang selesai masuk Riwayat secara otomatis.", at: 116.2 },
      { title: "Tambah printer", text: "Beri nama sesuai label mesin dan isi jeda antarplate. Printer ini juga dipakai Printing Hub Sekolah.", staff: true },
    ],
    questions: [
      { ask: "Bagaimana kalau cetakan gagal?", answer: "Tekan Gagal di antrean. Setelah itu buka Riwayat dan tekan Cetak ulang." },
      { ask: startQuestion, answer: "Printer masih dipakai, masih dalam jeda, atau filenya belum sampai jam siap. Kalau dicentang mulai setelah kelas, tunggu kelasnya berakhir." },
      { ask: "Kenapa ada cetakan yang terkunci?", answer: "Printer yang sama sedang dipesan oleh Printing Hub Sekolah. Ubah cetakannya dari menu itu." },
      { ask: "Apakah stok filamen ikut berkurang?", answer: "Tidak. Catat pemakaiannya di Stok Center, bagian Pakai filamen." },
    ] },
  { slug: "perawatan-printer", view: "care", title: "Perawatan Printer", ordered: false,
    summary: "Jadwal merawat Bambu Lab A1 Combo, langkahnya, dan alat yang dibutuhkan.",
    video: careGuideVideo,
    steps: [
      { when: "Setiap hari sebelum mencetak", title: "Cek harian", text: "Buka printernya, centang empat langkahnya, lalu tekan Selesai. Waktunya sekitar 2 menit.", at: 13.8 },
      { when: "Setiap minggu", title: "Perawatan mingguan", text: "Cuci plate dengan sabun cuci piring, bersihkan kedua kipas, dan ambil sisa filamen di purge wiper.", at: 27.6 },
      { when: "Setiap bulan", title: "Perawatan bulanan", text: "Beri oli di rel X dan kedua rel Y, lalu bersihkan hotend. Jangan pernah memakai grease di rel X. Dikerjakan coach yang sudah dilatih.", at: 51.8 },
      { when: "Setiap 3 gulungan", title: "Cek pisau pemotong", text: "Jadwalnya dihitung dari catatan Pakai filamen, jadi pilih printer yang benar saat mencatat.", at: 88.6 },
      { when: "Printer bermasalah", title: "Laporkan masalah", text: "Tekan Ada masalah, pilih masalahnya, dan tambahkan foto. Printer ditandai Jangan dipakai sampai Admin menyelesaikannya.", at: 98.6 },
      { when: "Bahan hampir habis", title: "Alat dan bahan", text: "Ubah keadaannya menjadi Sedikit atau Habis, lalu tekan Ajukan barang.", at: 112.6 },
      { when: "Setiap 3 bulan", title: "Perawatan 3 bulanan", text: "Beri grease di dua ulir Z dan oli di puli X dan Y. Penutup mesin perlu dibuka.", staff: true },
      { when: "Setiap 6 gulungan", title: "Ganti selang PTFE", text: "Ganti selang di printer dan cek selang di AMS Lite.", staff: true },
      { when: "Ada laporan masalah", title: "Selesaikan masalah", text: "Buka printernya, lihat foto, perbaiki, lalu tulis yang diperbaiki. Setelah itu printer bisa dipakai lagi.", staff: true },
      { when: "Jadwal terlalu sering atau jarang", title: "Atur jadwal", text: "Di halaman Semua center, buka Atur jadwal. Perubahannya berlaku untuk semua center.", staff: true },
      { when: "Perawatan sudah pernah dilakukan", title: "Isi tanggal lama", text: "Ubah Tanggal dikerjakan sebelum menekan Selesai, supaya jadwal berikutnya dihitung dari tanggal itu.", staff: true },
    ],
    questions: [
      { ask: "Apa bedanya oli dan grease?", answer: "Oli itu cair, untuk rel X, rel Y, serta puli X dan Y. Grease itu kental, hanya untuk dua ulir Z." },
      { ask: "Terlambat merawat, apakah printernya terkunci?", answer: "Tidak. Hanya muncul peringatan. Printer baru ditandai Jangan dipakai kalau ada laporan masalah." },
      { ask: "Kenapa perawatan 3 bulanan tidak bisa saya selesaikan?", answer: "Perawatan itu membuka penutup mesin, jadi dikerjakan Owner, Admin, atau teknisi." },
      { ask: "Bolehkah plate dibersihkan dengan alkohol?", answer: "Sebaiknya tidak. Cuci dengan air hangat dan sabun cuci piring, karena alkohol bisa menyebarkan minyak." },
    ] },
  { slug: "pengadaan-barang", view: "procurement", title: "Pengadaan Barang", ordered: true,
    summary: "Meminta barang baru untuk center dan mencatat saat barangnya tiba.",
    steps: [
      { title: "Tekan Ajukan barang", text: "Ajukan paling lambat 14 hari sebelum barangnya dibutuhkan." },
      { title: "Isi kebutuhannya", text: "Pilih untuk Workshop, Reguler, atau Nonkelas. Setelah itu isi center, jenis dan nama barang, jumlah, tanggal, dan alasannya. Akhiri dengan Kirim pengajuan." },
      { title: "Pantau statusnya", text: "Statusnya berubah dari Diajukan, Disetujui, sampai Dikirim. Tekan pengajuannya untuk melihat riwayat." },
      { title: "Catat penerimaan", text: "Setelah barang tiba, isi jumlah yang benar-benar datang. Filamen, perlengkapan, dan produk langsung menambah stok center." },
      { title: "Setujui atau tolak", text: "Buka Perlu disetujui, centang barangnya, lalu tekan Setujui. Untuk menolak, buka pengajuannya dan isi alasannya.", staff: true },
      { title: "Beli dan kirim", text: "Di Perlu dikirim, tekan Salin daftar belanja untuk pembelian. Setelah barang dikirim ke center, centang barangnya dan catat dikirim supaya coach bisa mencatat penerimaan.", staff: true },
      { title: "Tentukan kelas", text: "Untuk pengajuan lama yang bertanda Belum ditentukan, centang barangnya lalu pilih kelasnya sekaligus. Kalau salah pilih, buka pengajuannya dan tekan Ubah kelas.", staff: true },
    ],
    questions: [
      { ask: "Barangnya untuk Workshop dan Reguler sekaligus?", answer: "Buat dua pengajuan supaya jumlah tiap kelas jelas. Setelah tiba, stoknya tetap satu rak dan boleh dipakai kelas mana pun." },
      { ask: "Apa itu Nonkelas?", answer: "Kebutuhan center yang tidak dipakai di kelas, misalnya kotak penyimpanan atau alat kebersihan." },
      { ask: "Kenapa tanggal yang lebih cepat tidak bisa dipilih?", answer: "Pengajuan mengikuti aturan H-14, jadi tanggal paling awal adalah 14 hari dari hari ini." },
      { ask: "Barangnya datang sebagian?", answer: "Isi jumlah yang datang dahulu. Sisanya bisa dicatat lagi saat kiriman berikutnya tiba." },
      { ask: "Tombol Catat penerimaan belum ada?", answer: "Barangnya belum dicatat dikirim, atau stok awal perlengkapan center belum diisi Admin." },
    ] },
];

export type Routine = { when: string; task: string; slug: string };
const coachRoutine: Routine[] = [
  { when: "Sebelum mencetak", task: "Catat filamen yang akan dipakai", slug: "stok-center" },
  { when: "Setiap hari", task: "Cek printer sebelum dipakai", slug: "perawatan-printer" },
  { when: "Setiap Sabtu", task: "Isi rekap mingguan perlengkapan", slug: "stok-center" },
  { when: "Selesai kelas di sekolah", task: "Tandai file murid yang siap dicetak", slug: "printing-sekolah" },
  { when: "Kiriman tiba", task: "Catat penerimaan barang", slug: "pengadaan-barang" },
];
const staffRoutine: Routine[] = [
  { when: "Ada pengajuan barang", task: "Setujui atau tolak, lalu catat pengirimannya", slug: "pengadaan-barang" },
  { when: "Ada hasil hitung stok", task: "Setujui atau tolak hasil opname", slug: "stok-center" },
  { when: "Setiap 3 bulan", task: "Beri grease di ulir Z setiap printer", slug: "perawatan-printer" },
  { when: "Ada coach baru", task: "Tentukan center dan aksesnya", slug: "stok-center" },
  { when: "Ada printer baru", task: "Daftarkan di center tempat mesinnya berada", slug: "printing-center" },
];
export const routines = (staff: boolean) => staff ? staffRoutine : coachRoutine;
export const guideSteps = (guide: Guide, staff: boolean) => guide.steps.filter(step => staff || !step.staff);

export const guideHash = "#panduan";
export const isGuideHash = (hash: string) => hash === guideHash || hash.startsWith(guideHash + "/");
export const guideFromHash = (hash: string) => guides.find(guide => hash === `${guideHash}/${guide.slug}`) ?? null;
/** Alamat panduan untuk menu yang sedang dibuka; menu tanpa panduan menuju daftar panduan. */
export function guideLink(view: string) {
  const guide = guides.find(item => item.view === view);
  return guide ? `${guideHash}/${guide.slug}` : guideHash;
}
