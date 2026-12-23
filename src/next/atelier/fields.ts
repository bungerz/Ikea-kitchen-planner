/* Figures typed by people: "1 299,90 €", "69,5", "1.299,00". Empty or unreadable is null. */

export function parseNumber(text: string) {
  let s = text.replace(/[\s\u00a0\u202f]|€|eur|cm/gi, '');
  // With both marks, the last one is the decimal mark.
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

export function parsePrice(text: string) {
  const bare = text.replace(/[\s\u00a0\u202f]|€|eur/gi, '');
  // Prices have no third decimal: "1.299" is one thousand two hundred and ninety-nine.
  const v = parseNumber(/^\d{1,3}(\.\d{3})+$/.test(bare) ? bare.replace(/\./g, '') : text);
  return v !== null && v > 0 && v <= 100_000 ? Math.round(v * 100) / 100 : null;
}

/** Centimetres, from 1 to 400. */
export function parseCm(text: string) {
  const v = parseNumber(text);
  return v !== null && v >= 1 && v <= 400 ? v : null;
}
