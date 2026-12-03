import { useId, useState } from "react";
import { earliestProcurementDate, procurementLeadDays } from "@/lib/procurement-data";
import { formatDate } from "./report-state";

export function ProcurementDateField() {
  const hint = useId();
  const [minimum, setMinimum] = useState(() => earliestProcurementDate());

  return <label>Tanggal barang dibutuhkan
    <input name="neededOn" type="date" required min={minimum} aria-describedby={hint}
      onFocus={() => setMinimum(earliestProcurementDate())} />
    <small id={hint} className="acc-hint">SOP H-{procurementLeadDays}. Tanggal kebutuhan paling awal untuk pengajuan hari ini adalah {formatDate(minimum + "T00:00:00+07:00", false)} (WIB).</small>
  </label>;
}
