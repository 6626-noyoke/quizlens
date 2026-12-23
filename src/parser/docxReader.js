/**
 * Pure-browser .docx (OOXML) reader with zero external dependencies.
 * Reads ZIP Central Directory / Local File Headers and inflates `word/document.xml`
 * using the standard Web Streams `DecompressionStream('deflate-raw')` API.
 */

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LFH_SIGNATURE = 0x04034b50;

function readUint16(view, offset) {
  return view.getUint16(offset, true);
}

function readUint32(view, offset) {
  return view.getUint32(offset, true);
}

function findEndOfCentralDirectory(view) {
  const minOffset = Math.max(0, view.byteLength - 65557);
  for (let i = view.byteLength - 22; i >= minOffset; i--) {
    if (readUint32(view, i) === EOCD_SIGNATURE) {
      return i;
    }
  }
  return -1;
}

async function inflateRaw(compressedBytes) {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('当前浏览器不支持原生 DecompressionStream，请升级 Chrome / Edge / Safari / Firefox，或将文档另存为 .txt 后导入。');
  }
  const stream = new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Extracts a named entry from a ZIP ArrayBuffer as UTF-8 text.
 */
async function extractZipEntryText(arrayBuffer, targetPath) {
  const view = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);
  const decoder = new TextDecoder('utf-8');

  const eocdOffset = findEndOfCentralDirectory(view);
  if (eocdOffset === -1) {
    throw new Error('无法识别的 .docx 文件（ZIP 目录损坏或不是标准的 Word 2007+ .docx 格式；如果是旧版 .doc，请先在 Word/WPS 中另存为 .docx）。');
  }

  const totalEntries = readUint16(view, eocdOffset + 10);
  const cdOffset = readUint32(view, eocdOffset + 16);

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > view.byteLength || readUint32(view, cursor) !== CD_SIGNATURE) {
      break;
    }
    const method = readUint16(view, cursor + 10);
    const compressedSize = readUint32(view, cursor + 20);
    const nameLen = readUint16(view, cursor + 28);
    const extraLen = readUint16(view, cursor + 30);
    const commentLen = readUint16(view, cursor + 32);
    const localHeaderOffset = readUint32(view, cursor + 42);

    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name === targetPath) {
      if (readUint32(view, localHeaderOffset) !== LFH_SIGNATURE) {
        throw new Error('损坏的 .docx 文件头。');
      }
      const lfhNameLen = readUint16(view, localHeaderOffset + 26);
      const lfhExtraLen = readUint16(view, localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const compressedData = bytes.subarray(dataStart, dataStart + compressedSize);

      let rawBytes;
      if (method === 0) {
        rawBytes = compressedData;
      } else if (method === 8) {
        rawBytes = await inflateRaw(compressedData);
      } else {
        throw new Error(`不支持的 ZIP 压缩方式 (${method})。`);
      }
      return decoder.decode(rawBytes);
    }
  }

  return null;
}

/**
 * Walks a WordprocessingML paragraph element and returns clean text
 * preserving line breaks and tabs.
 */
function extractParagraphText(pNode) {
  const parts = [];
  const walk = (node) => {
    if (!node) return;
    const localName = node.localName;
    if (localName === 't') {
      parts.push(node.textContent || '');
      return;
    }
    if (localName === 'tab') {
      parts.push(' ');
      return;
    }
    if (localName === 'br' || localName === 'cr') {
      parts.push('\n');
      return;
    }
    // Skip deleted track-changes text (<w:delText>)
    if (localName === 'del') {
      return;
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) {
        walk(child);
      }
    }
  };
  walk(pNode);
  return parts.join('').replace(/\u00A0/g, ' ');
}

/**
 * Extracts plain structured lines from a .docx File or ArrayBuffer.
 * Handles both body paragraphs and table rows (e.g., exam sheets formatted in tables).
 */
export async function readDocxText(fileOrBuffer) {
  const buffer = fileOrBuffer instanceof ArrayBuffer
    ? fileOrBuffer
    : await fileOrBuffer.arrayBuffer();

  const xmlText = await extractZipEntryText(buffer, 'word/document.xml');
  if (!xmlText) {
    throw new Error('文档中未找到正文内容 (word/document.xml)。');
  }

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'application/xml');
  if (xmlDoc.querySelector('parsererror')) {
    throw new Error('Word XML 解析失败，文档可能已损坏。');
  }

  const body = xmlDoc.getElementsByTagNameNS('*', 'body')[0];
  if (!body) {
    throw new Error('未找到 Word 正文节点。');
  }

  const lines = [];

  for (let node = body.firstChild; node; node = node.nextSibling) {
    if (node.nodeType !== 1) continue;
    const tag = node.localName;

    if (tag === 'p') {
      const text = extractParagraphText(node);
      if (text.trim()) {
        lines.push(text.trimEnd());
      }
    } else if (tag === 'tbl') {
      // Extract table rows; cells on one row are joined or emitted per paragraph
      const rows = node.getElementsByTagNameNS('*', 'tr');
      for (let r = 0; r < rows.length; r++) {
        const cells = rows[r].getElementsByTagNameNS('*', 'tc');
        const cellTexts = [];
        for (let c = 0; c < cells.length; c++) {
          const cellPs = cells[c].getElementsByTagNameNS('*', 'p');
          const pLines = [];
          for (let p = 0; p < cellPs.length; p++) {
            const t = extractParagraphText(cellPs[p]).trim();
            if (t) pLines.push(t);
          }
          if (pLines.length) {
            cellTexts.push(pLines.join('\n'));
          }
        }
        if (cellTexts.length) {
          lines.push(cellTexts.join('  '));
        }
      }
    }
  }

  return lines.join('\n');
}

/**
 * Reads any supported imported file (.docx, .doc, .pdf, .txt, .md, .json) into text + kind.
 */
export async function readImportedFile(file) {
  const name = file.name || '未命名题库';
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';

  if (ext === 'doc') {
    const { readDocText } = await import('./docReader.js');
    const text = await readDocText(file);
    return { kind: 'text', name: name.replace(/\.doc$/i, ''), text };
  }

  if (ext === 'pdf') {
    const { readPdfText } = await import('./pdfReader.js');
    const text = await readPdfText(file);
    return { kind: 'text', name: name.replace(/\.pdf$/i, ''), text };
  }

  if (ext === 'docx') {
    const text = await readDocxText(file);
    return { kind: 'text', name: name.replace(/\.docx$/i, ''), text };
  }

  if (ext === 'json') {
    const text = await file.text();
    return { kind: 'json', name: name.replace(/\.json$/i, ''), text };
  }

  if (ext === 'txt' || ext === 'md' || ext === 'markdown' || file.type.startsWith('text/')) {
    const text = await file.text();
    return { kind: 'text', name: name.replace(/\.(txt|md|markdown)$/i, ''), text };
  }

  throw new Error(`不支持的文件格式 (.${ext || 'unknown'})，请上传 .doc、.docx、.pdf、.txt、.md 或 .json 文件。`);
}
