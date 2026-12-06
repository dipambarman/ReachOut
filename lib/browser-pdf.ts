/**
 * Client-side PDF text extraction using pdfjs-dist.
 * Sorts spans visually into Y-rows and left-to-right X order so right-aligned
 * dates and multi-column headers stay on their proper lines.
 */
export async function extractPdfTextInBrowser(file: File): Promise<string> {
  if (typeof window === "undefined") {
    throw new Error("Browser PDF extraction must run client-side.");
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(arrayBuffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    verbosity: 0,
  });

  const doc = await loadingTask.promise;
  const pageTexts: string[] = [];

  try {
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();

      type PositionedItem = { str: string; x: number; y: number };
      const items: PositionedItem[] = [];

      for (const item of content.items) {
        if (!("str" in item)) continue;
        const text = item.str;
        if (!text) continue;
        const x = Array.isArray(item.transform) ? Number(item.transform[4] ?? 0) : 0;
        const y = Array.isArray(item.transform) ? Number(item.transform[5] ?? 0) : 0;
        items.push({ str: text, x, y });
      }

      // Group into visual rows (PDF y decreases top -> bottom), then sort x left -> right
      items.sort((a, b) => b.y - a.y || a.x - b.x);

      const rows: { y: number; items: PositionedItem[] }[] = [];
      for (const item of items) {
        const existingRow = rows.find((r) => Math.abs(r.y - item.y) <= 4);
        if (existingRow) {
          existingRow.items.push(item);
        } else {
          rows.push({ y: item.y, items: [item] });
        }
      }

      const lines: string[] = [];
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        let line = "";
        for (const item of row.items) {
          const needsSpace =
            line.length > 0 &&
            item.str.length > 0 &&
            !line.endsWith(" ") &&
            !item.str.startsWith(" ");
          line += (needsSpace ? " " : "") + item.str;
        }
        const trimmed = line.trim();
        if (trimmed) lines.push(trimmed);
      }

      pageTexts.push(lines.join("\n"));
    }
  } finally {
    await doc.destroy();
  }

  return pageTexts.join("\n\n");
}
