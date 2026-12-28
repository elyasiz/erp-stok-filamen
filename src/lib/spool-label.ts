import type { CenterDetail } from "./center-data";

/** Alamat di label QR gulungan center: #gulungan/<center>/<nomor>-<kode>. Nomor tidak pernah dipakai ulang, kodenya hanya ada di label. */
export const spoolHash = "#gulungan/";
export type SpoolTarget = { branch: string; row: number; code: string };

export const spoolLink = (origin: string, { branch, row, code }: SpoolTarget) => `${origin}/${spoolHash}${encodeURIComponent(branch)}/${row}-${code}`;

/** Membaca hasil scan. Kode label yang diketik (7-A3F9) berarti gulungan di center yang sedang dibuka. */
export function readSpoolCode(text: string, current = ""): SpoolTarget | null {
  const value = text.trim();
  const typed = /^([1-9]\d{0,3})\s*[- ]\s*([0-9A-F]{4})$/i.exec(value);
  if (typed) return current ? { branch: current, row: Number(typed[1]), code: typed[2].toUpperCase() } : null;
  const match = /#gulungan\/([^/#?]{1,200})\/([1-9]\d{0,3})-([0-9A-F]{4})$/.exec(value);
  if (!match) return null;
  try { return { branch: decodeURIComponent(match[1]), row: Number(match[2]), code: match[3] }; }
  catch { return null; }
}

/** Alasan gulungan yang di-scan tidak bisa dipakai; kosong berarti siap dipakai. */
export function spoolProblem(data: Pick<CenterDetail, "snapshot" | "linkedRows" | "codes">, row: number, code = "") {
  const spool = data.snapshot?.spools[row - 1];
  if (!spool) return `Gulungan ${row} tidak ada di center ini.`;
  if (code && data.codes[row - 1] !== code) return `Kode label tidak cocok dengan gulungan ${row}. Scan ulang labelnya, atau minta Admin mencetak label baru.`;
  if (spool.deleted) return `Gulungan ${row} sudah dihapus dari stok center ini.`;
  if (data.linkedRows.includes(row)) return `Gulungan ${row} terhubung ke TIGOLAB. Minta Admin mencatat pemakaiannya.`;
  if (spool.grams <= 0) return `Gulungan ${row} (${spool.color}) sudah habis menurut ERP. Kalau masih ada isinya, minta Admin memeriksa stoknya.`;
  return "";
}

export type Qr = { size: number; path: string };
/** Kode QR sebagai jalur SVG, sudah termasuk tepi kosong 4 kotak yang dibutuhkan kamera. */
export async function qrCode(text: string): Promise<Qr> {
  const { QRCodeEncoder, QRCodeDecoderErrorCorrectionLevel } = await import("@zxing/library");
  const matrix = QRCodeEncoder.encode(text, QRCodeDecoderErrorCorrectionLevel.M).getMatrix();
  let path = "";
  for (let y = 0; y < matrix.getHeight(); y++) for (let x = 0; x < matrix.getWidth(); x++) if (matrix.get(x, y) === 1) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  return { size: matrix.getWidth() + 8, path };
}

export type Label = { row: number; code: string; color: string; brand: string; center: string; qr: Qr };
export const labelSizes = { a4: "Kertas A4 (21 label per lembar)", roll: "Label 100 × 50 mm" } as const;
export type LabelSize = keyof typeof labelSizes;
const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

/** Halaman cetak berdiri sendiri, supaya tidak terkena aturan cetak label TIGOLAB. */
export function labelSheet(labels: Label[], size: LabelSize) {
  const page = size === "a4"
    ? "@page{size:A4;margin:10mm}main{display:grid;grid-template-columns:repeat(3,62mm);gap:2mm}article{height:37mm;padding:2mm;border:.2mm dashed #888}svg{width:30mm;height:30mm}b{font-size:27pt}strong{font-size:10pt}small{font-size:7.5pt}"
    : "@page{size:100mm 50mm;margin:0}article{width:100mm;height:50mm;padding:3mm;break-after:page}article:last-child{break-after:auto}svg{width:43mm;height:43mm}b{font-size:44pt}strong{font-size:15pt}small{font-size:10pt}";
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Label gulungan</title><style>*{box-sizing:border-box;margin:0}body{font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff}article{display:flex;align-items:center;gap:2mm;overflow:hidden;break-inside:avoid}svg{flex:none}div{min-width:0}b,strong,small{display:block;line-height:1.15;overflow-wrap:anywhere}small{margin-top:.6mm}${page}</style></head><body><main>${labels.map(({ row, code, color, brand, center, qr }) =>
    `<article><svg viewBox="0 0 ${qr.size} ${qr.size}" shape-rendering="crispEdges"><path d="${qr.path}"/></svg><div><b>${row}</b><strong>${escape(color)}</strong><small>${escape(brand)}</small><small>${escape(center)}</small><small>Kode ${row}-${escape(code)}</small></div></article>`).join("")}</main></body></html>`;
}
