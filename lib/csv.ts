/**
 * csv.ts
 * Downloads rows as a CSV file that opens cleanly in Excel.
 */

/** Text a visitor typed that Excel would run as a formula ("=…", "@…") is
 *  kept as text with a leading apostrophe. Phone numbers ("+1 713…") are fine. */
function cell(value: string): string {
  const v = /^[=@\t\r]/.test(value) || (/^[+-]/.test(value) && !/^[+-][\d\s().-]*$/.test(value)) ? `'${value}` : value;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function downloadCsv(fileName: string, rows: string[][]) {
  const csv = rows.map(r => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
