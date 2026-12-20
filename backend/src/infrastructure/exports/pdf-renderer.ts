import PDFDocument from "pdfkit";

function formatPrintableValue(raw: unknown): string {
  if (raw === null || raw === undefined) {
    return "";
  }
  if (typeof raw === "string") {
    return raw;
  }
  if (typeof raw === "number" || typeof raw === "boolean") {
    return String(raw);
  }
  return JSON.stringify(raw);
}

/** Renders a branded A4 PDF document buffer for receipts and event production briefs. */
export async function renderPrintablePdfBuffer(params: {
  title: string;
  subtitle: string;
  rows: Array<{ label: string; value: unknown }>;
  sectionTitle?: string;
  items?: Array<{ col1: string; col2: string; col3: string }>;
}): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 48 });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    doc.on("end", () => {
      resolve(new Uint8Array(Buffer.concat(chunks)));
    });
    doc.on("error", (err: Error) => {
      reject(err);
    });

    doc
      .fontSize(9)
      .fillColor("#8C6239")
      .text("ÉLÉGANS EVENTS STUDIO", { characterSpacing: 1.5 });
    doc.moveDown(0.35);

    doc.fontSize(18).fillColor("#181211").text(params.title);
    doc.moveDown(0.2);

    doc.fontSize(10.5).fillColor("#6F6562").text(params.subtitle);
    doc.moveDown(0.8);

    const startX = doc.page.margins.left;
    const endX = doc.page.width - doc.page.margins.right;
    doc
      .moveTo(startX, doc.y)
      .lineTo(endX, doc.y)
      .strokeColor("#EDE6DF")
      .lineWidth(1)
      .stroke();
    doc.moveDown(0.8);

    const labelWidth = 170;
    const valueWidth = endX - startX - labelWidth - 12;

    for (const row of params.rows) {
      const y = doc.y;
      const labelText = formatPrintableValue(row.label);
      const valueText = formatPrintableValue(row.value) || "—";

      doc
        .fontSize(10)
        .fillColor("#6F6562")
        .text(labelText, startX, y, { width: labelWidth });
      const labelBottom = doc.y;

      doc
        .fontSize(10)
        .fillColor("#181211")
        .text(valueText, startX + labelWidth + 12, y, { width: valueWidth });
      const valueBottom = doc.y;

      doc.y = Math.max(labelBottom, valueBottom) + 6;
    }

    if (params.items && params.items.length > 0) {
      doc.moveDown(0.8);
      doc
        .fontSize(12.5)
        .fillColor("#181211")
        .text(params.sectionTitle ?? "Details", startX);
      doc.moveDown(0.4);

      const col1Width = 90;
      const col3Width = 90;
      const col2Width = endX - startX - col1Width - col3Width - 16;

      for (const item of params.items) {
        const y = doc.y;
        doc
          .fontSize(9.5)
          .fillColor("#6F6562")
          .text(item.col1, startX, y, { width: col1Width });
        const b1 = doc.y;

        doc
          .fontSize(9.5)
          .fillColor("#181211")
          .text(item.col2, startX + col1Width + 8, y, { width: col2Width });
        const b2 = doc.y;

        doc
          .fontSize(9.5)
          .fillColor("#6F6562")
          .text(item.col3, startX + col1Width + col2Width + 16, y, {
            width: col3Width,
            align: "right",
          });
        const b3 = doc.y;

        doc.y = Math.max(b1, b2, b3) + 5;
      }
    }

    doc.end();
  });
}
