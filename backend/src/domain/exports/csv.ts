/** Escapes a cell for CSV output and neutralizes spreadsheet formula injection. */
export function neutralizeCsvCell(raw: unknown): string {
  const str =
    raw === null || raw === undefined
      ? ""
      : typeof raw === "string"
        ? raw
        : typeof raw === "number" || typeof raw === "boolean"
          ? String(raw)
          : JSON.stringify(raw);

  // Neutralize CSV formula injection vectors for spreadsheet readers.
  const firstChar = str.charAt(0);
  const safe =
    firstChar === "=" ||
    firstChar === "+" ||
    firstChar === "-" ||
    firstChar === "@" ||
    firstChar === "\t" ||
    firstChar === "\r"
      ? `'${str}`
      : str;

  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

/** Builds CRLF-delimited CSV content with formula-injection neutralization. */
export function buildCsvContent(
  headers: string[],
  rows: Array<Array<unknown>>,
): string {
  const lines = [
    headers.map(neutralizeCsvCell).join(","),
    ...rows.map((r) => r.map(neutralizeCsvCell).join(",")),
  ];
  return `${lines.join("\r\n")}\r\n`;
}
