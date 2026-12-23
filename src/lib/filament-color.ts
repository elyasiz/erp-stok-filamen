// Warna bantu untuk mengenali gulungan. Yang lebih khusus ditulis lebih dulu.
const swatches: [RegExp, string][] = [
  [/sky blue|biru muda/, "#6fb7e8"], [/navy|biru tua/, "#1f3a7a"], [/sea green|toska|teal/, "#2f9a84"], [/neon green|lime|hijau muda/, "#8ee03a"],
  [/oak/, "#8b8f52"], [/pink tua|magenta/, "#c92f74"], [/space gr[ae]y/, "#5b6068"], [/hitam|black/, "#20242a"], [/putih|white/, "#ffffff"], [/abu|gr[ae]y|silver|perak/, "#9aa1a9"],
  [/merah|red/, "#d33a2f"], [/oranye|orange|jingga/, "#f0862a"], [/kuning|yellow/, "#f4cb2c"], [/emas|gold/, "#c79a3b"], [/hijau|green/, "#3f9a4a"],
  [/cyan/, "#27b3cf"], [/biru|blue/, "#2f6fd6"], [/ungu|purple|violet/, "#7d4fc4"], [/pink|merah muda/, "#f08ab4"], [/co?[ck]+elat|coklat|brown/, "#7b4a2c"], [/krem|beige|cream/, "#ead9b8"],
];
export const filamentColor = (name: string) => swatches.find(([pattern]) => pattern.test(name.toLowerCase()))?.[1] ?? null;
