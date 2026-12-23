/**
 * Offline PDF text extractor powered by vendored Mozilla pdf.js (Apache-2.0)
 * with bundled Simplified & Traditional Chinese CMaps (`vendor/pdfjs/cmaps/`).
 *
 * Reconstructs visual reading lines using (x, y) coordinates so questions,
 * inline choices, and multi-line stems preserve their exact order.
 */

let pdfjsLibPromise = null;

async function loadPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('../../vendor/pdfjs/pdf.min.mjs').then((lib) => {
      const workerUrl = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      lib.GlobalWorkerOptions.workerSrc = workerUrl;
      return lib;
    });
  }
  return pdfjsLibPromise;
}

const PAGE_FOOTER_RE = /^(?:[-—–·\s]*\d+[-—–·\s]*|第\s*\d+\s*页(?:\s*[/／共]\s*共?\s*\d+\s*页?)?|Page\s*\d+(?:\s*of\s*\d+)?)$/i;

/**
 * Reconstructs ordered text lines from a single PDF page's TextContent items.
 */
function reconstructPageLines(items) {
  const positioned = [];
  for (const item of items) {
    if (!item || typeof item.str !== 'string') continue;
    const str = item.str.replace(/\u00A0/g, ' ');
    if (!str && !item.hasEOL) continue;
    const tr = item.transform || [1, 0, 0, 1, 0, 0];
    const x = tr[4];
    const y = tr[5];
    const fontHeight = Math.abs(tr[3]) || Math.abs(tr[0]) || item.height || 12;
    const width = item.width || 0;
    positioned.push({ str, x, y, width, fontHeight, hasEOL: !!item.hasEOL });
  }

  if (positioned.length === 0) return [];

  // Group items into visual lines by Y coordinate (within ~42% of font height)
  positioned.sort((a, b) => {
    const tol = Math.max(3, Math.min(a.fontHeight, b.fontHeight) * 0.42);
    if (Math.abs(a.y - b.y) > tol) {
      return b.y - a.y; // Top-to-bottom (PDF Y grows upward)
    }
    return a.x - b.x; // Left-to-right
  });

  const rows = [];
  for (const item of positioned) {
    const lastRow = rows[rows.length - 1];
    const tol = Math.max(3, item.fontHeight * 0.42);
    if (!lastRow || Math.abs(lastRow.y - item.y) > tol) {
      rows.push({ y: item.y, items: [item] });
    } else {
      lastRow.items.push(item);
    }
  }

  const lines = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let line = '';
    let prevEndX = null;
    for (const it of row.items) {
      if (!it.str) continue;
      if (prevEndX !== null) {
        const gap = it.x - prevEndX;
        const spaceThreshold = Math.max(2.2, it.fontHeight * 0.28);
        if (gap > spaceThreshold && !line.endsWith(' ') && !it.str.startsWith(' ')) {
          // Larger horizontal gap (e.g., inline A. ... B. ... columns) -> double space
          line += gap > it.fontHeight * 1.4 ? '  ' : ' ';
        }
      }
      line += it.str;
      prevEndX = it.x + it.width;
    }
    const trimmed = line.trim();
    if (trimmed && !PAGE_FOOTER_RE.test(trimmed)) {
      lines.push(trimmed);
    }
  }

  return lines;
}

/**
 * Extracts structured text from a PDF File or ArrayBuffer locally in the browser.
 */
export async function readPdfText(fileOrBuffer) {
  const buffer = fileOrBuffer instanceof ArrayBuffer
    ? fileOrBuffer
    : await fileOrBuffer.arrayBuffer();

  const pdfjsLib = await loadPdfJs();
  const cMapUrl = new URL('../../vendor/pdfjs/cmaps/', import.meta.url).href;

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl,
    cMapPacked: true,
    useSystemFonts: true,
    isEvalSupported: false
  });

  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    if (err && err.name === 'PasswordException') {
      throw new Error('该 PDF 文档已加密，请先解除密码后再导入。');
    }
    throw new Error(`PDF 解析失败：${(err && err.message) || '文件可能已损坏'}`);
  }

  const allLines = [];
  try {
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent({ includeMarkedContent: false });
      const pageLines = reconstructPageLines(textContent.items);
      if (pageLines.length > 0) {
        allLines.push(...pageLines);
      }
    }
  } finally {
    await pdf.destroy();
  }

  const joined = allLines.join('\n').trim();
  if (!joined) {
    throw new Error('该 PDF 未检测到可选中的文字内容，可能是纯图片扫描件。建议先使用 OCR 工具转为文字或 Word 后再导入。');
  }

  return joined;
}
