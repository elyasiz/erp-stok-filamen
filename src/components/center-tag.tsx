import type { ReactNode } from "react";
import "./center-tag.css";

const tones = 10;
/** Kelas warna satu center; nomornya tetap dan ditentukan server (tidigo_center_colors). */
export const centerTone = (color: number | null | undefined) => color == null ? "" : " center-tone-" + color % tones;

export default function CenterTag({color, children}: {color: number | null | undefined; children: ReactNode}) {
  return <span className={"center-tag" + centerTone(color)}>{children}</span>;
}
