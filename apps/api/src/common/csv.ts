type Cell = string | number | null | undefined;

/** `;`-separated with a BOM, as French Excel opens it. */
export function toCsv(rows: Cell[][]) {
  const cell = (v: Cell) => {
    let s = v == null ? '' : String(v);
    // A spreadsheet runs a cell starting with = + - @ as a formula, and a name or a reference is
    // free text: the quote makes it plain text. Amounts and phone numbers stay as they are.
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s.,()-]+$/.test(s)) s = `'${s}`;
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return (
    '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n'
  );
}
