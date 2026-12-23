/**
 * Pure-browser legacy Word (.doc) reader with zero external dependencies.
 *
 * Handles all common real-world `.doc` variants:
 * 1. Binary Word 97–2003 OLE2 Compound File Binary Format (CFBF):
 *    Parses FAT / MiniFAT / Directory -> WordDocument + 0Table/1Table -> FIB -> CLX -> PlcfPcd
 *    to accurately extract both UTF-16LE (CJK/Chinese) and compressed ANSI text pieces.
 * 2. RTF files saved with `.doc` extension (very common from WPS / exam systems),
 *    including `\uNNNN?` Unicode escapes and `\'xx` GB18030/GBK Chinese byte sequences.
 * 3. Word 2003 XML (`<w:wordDocument>`) and HTML/MHTML `.doc` exports.
 * 4. Renamed `.docx` ZIP files (`PK\x03\x04`).
 */

import { readDocxText } from './docxReader.js';

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

function hasPrefix(bytes, seq) {
  if (bytes.length < seq.length) return false;
  for (let i = 0; i < seq.length; i++) {
    if (bytes[i] !== seq[i]) return false;
  }
  return true;
}

function decodeCp1252Byte(b) {
  // Windows-1252 printable overrides for 0x80..0x9F
  const map = {
    0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
    0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
    0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
    0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
    0x9e: 0x017e, 0x9f: 0x0178
  };
  return String.fromCharCode(map[b] ?? b);
}

/**
 * Cleans Word binary text stream characters:
 * - Resolves Word fields (\x13 code \x14 display \x15 -> keeps display text)
 * - Converts \r (0x0D) and \x0B to \n, table cell marker \x07 to space/newline
 * - Strips non-printable control markers
 */
function cleanWordBinaryText(raw) {
  let out = '';
  let fieldDepth = 0;
  let inFieldDisplay = [];
  let inTableCell = false;

  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);

    if (code === 0x13) {
      fieldDepth++;
      inFieldDisplay.push(false);
      continue;
    }
    if (code === 0x14 && fieldDepth > 0) {
      inFieldDisplay[inFieldDisplay.length - 1] = true;
      continue;
    }
    if (code === 0x15 && fieldDepth > 0) {
      fieldDepth--;
      inFieldDisplay.pop();
      continue;
    }

    // Inside a field instruction (between 0x13 and 0x14), suppress instruction text
    if (fieldDepth > 0 && !inFieldDisplay[inFieldDisplay.length - 1]) {
      continue;
    }

    if (code === 0x0d || code === 0x0b || code === 0x0c) {
      out += '\n';
      inTableCell = false;
    } else if (code === 0x07) {
      // Table cell or row end: first 0x07 separates cells, consecutive 0x07 ends row
      out += inTableCell ? '\n' : '  ';
      inTableCell = !inTableCell;
    } else if (code === 0x09) {
      out += ' ';
      inTableCell = false;
    } else if (code === 0x00a0) {
      out += ' ';
      inTableCell = false;
    } else if (code >= 0x20 && code !== 0x7f && code !== 0xfeff) {
      out += raw[i];
      inTableCell = false;
    }
  }

  return out
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line, idx, arr) => line.trim().length > 0 || (idx > 0 && arr[idx - 1].trim().length > 0))
    .join('\n')
    .trim();
}

/* ============================================================================
   1. OLE2 Compound File Binary Format (CFBF) Parser
   ========================================================================== */

function parseOle2Container(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  const sectorShift = view.getUint16(30, true);
  const miniSectorShift = view.getUint16(32, true);
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;

  const firstDirSector = view.getUint32(48, true);
  const miniStreamCutoff = view.getUint32(56, true);
  const firstMiniFatSector = view.getUint32(60, true);
  const firstDifatSector = view.getUint32(68, true);
  const numDifatSectors = view.getUint32(72, true);

  const sectorOffset = (secId) => (secId + 1) * sectorSize;

  // 1) Collect DIFAT entries (first 109 in header, plus chained DIFAT sectors if any)
  const fatSectorIds = [];
  for (let i = 0; i < 109; i++) {
    const id = view.getUint32(76 + i * 4, true);
    if (id !== FREESECT && id !== ENDOFCHAIN) fatSectorIds.push(id);
  }
  let difatSec = firstDifatSector;
  let difatGuard = 0;
  while (difatSec !== ENDOFCHAIN && difatSec !== FREESECT && difatGuard < numDifatSectors + 2) {
    const off = sectorOffset(difatSec);
    if (off + sectorSize > buffer.byteLength) break;
    const entriesPerSec = sectorSize / 4 - 1;
    for (let i = 0; i < entriesPerSec; i++) {
      const id = view.getUint32(off + i * 4, true);
      if (id !== FREESECT && id !== ENDOFCHAIN) fatSectorIds.push(id);
    }
    difatSec = view.getUint32(off + entriesPerSec * 4, true);
    difatGuard++;
  }

  // 2) Build FAT table
  const fat = [];
  for (const fatSecId of fatSectorIds) {
    const off = sectorOffset(fatSecId);
    if (off + sectorSize > buffer.byteLength) continue;
    const count = sectorSize / 4;
    for (let i = 0; i < count; i++) {
      fat.push(view.getUint32(off + i * 4, true));
    }
  }

  function readRegularStream(startSector, expectedSize) {
    const chunks = [];
    let sec = startSector;
    let total = 0;
    const seen = new Set();
    while (sec !== ENDOFCHAIN && sec !== FREESECT && !seen.has(sec)) {
      seen.add(sec);
      const off = sectorOffset(sec);
      if (off < 0 || off >= buffer.byteLength) break;
      const len = Math.min(sectorSize, buffer.byteLength - off);
      chunks.push(bytes.subarray(off, off + len));
      total += len;
      if (expectedSize != null && total >= expectedSize) break;
      sec = fat[sec] ?? ENDOFCHAIN;
    }
    const finalLen = expectedSize != null ? Math.min(expectedSize, total) : total;
    const out = new Uint8Array(finalLen);
    let pos = 0;
    for (const c of chunks) {
      const copyLen = Math.min(c.length, finalLen - pos);
      if (copyLen <= 0) break;
      out.set(c.subarray(0, copyLen), pos);
      pos += copyLen;
    }
    return out;
  }

  // 3) Read Directory stream
  const dirBytes = readRegularStream(firstDirSector, null);
  const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const entries = [];
  const utf16 = new TextDecoder('utf-16le');

  for (let off = 0; off + 128 <= dirBytes.byteLength; off += 128) {
    const nameByteLen = dirView.getUint16(off + 64, true);
    const objType = dirBytes[off + 66]; // 1=storage, 2=stream, 5=root
    if (objType === 0 || nameByteLen < 2 || nameByteLen > 64) continue;
    const name = utf16.decode(dirBytes.subarray(off, off + nameByteLen - 2));
    const startSector = dirView.getUint32(off + 116, true);
    const size = dirView.getUint32(off + 120, true);
    entries.push({ name, objType, startSector, size });
  }

  // 4) Build MiniFAT & Root MiniStream (for streams smaller than miniStreamCutoff)
  const rootEntry = entries.find((e) => e.objType === 5);
  let miniStream = null;
  let miniFat = null;

  function ensureMini() {
    if (miniStream && miniFat) return;
    if (!rootEntry || rootEntry.startSector === ENDOFCHAIN) return;
    miniStream = readRegularStream(rootEntry.startSector, rootEntry.size);
    const miniFatBytes = readRegularStream(firstMiniFatSector, null);
    const mfView = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
    miniFat = [];
    for (let i = 0; i + 4 <= miniFatBytes.byteLength; i += 4) {
      miniFat.push(mfView.getUint32(i, true));
    }
  }

  function getStream(streamName) {
    const entry = entries.find((e) => e.objType === 2 && e.name === streamName);
    if (!entry) return null;
    if (entry.size < miniStreamCutoff && entry.size > 0) {
      ensureMini();
      if (!miniStream || !miniFat) return readRegularStream(entry.startSector, entry.size);
      const out = new Uint8Array(entry.size);
      let pos = 0;
      let sec = entry.startSector;
      const seen = new Set();
      while (sec !== ENDOFCHAIN && sec !== FREESECT && pos < entry.size && !seen.has(sec)) {
        seen.add(sec);
        const off = sec * miniSectorSize;
        if (off >= miniStream.length) break;
        const copyLen = Math.min(miniSectorSize, entry.size - pos, miniStream.length - off);
        out.set(miniStream.subarray(off, off + copyLen), pos);
        pos += copyLen;
        sec = miniFat[sec] ?? ENDOFCHAIN;
      }
      return out;
    }
    return readRegularStream(entry.startSector, entry.size);
  }

  return { getStream, entries };
}

/**
 * Extracts text from WordDocument + Table stream using FIB -> CLX -> PlcfPcd.
 */
function extractWordBinaryDocText(buffer) {
  const ole = parseOle2Container(buffer);
  const wordDoc = ole.getStream('WordDocument');
  if (!wordDoc || wordDoc.length < 0x0200) {
    throw new Error('该 .doc 文件中未找到有效的 WordDocument 正文流。');
  }

  const wdView = new DataView(wordDoc.buffer, wordDoc.byteOffset, wordDoc.byteLength);
  const wIdent = wdView.getUint16(0x0000, true);
  if (wIdent !== 0xa5ec && wIdent !== 0xa5dc) {
    // Unusual magic; fall through to best-effort scanner if needed
  }

  const flagsA = wdView.getUint16(0x000a, true);
  const isEncrypted = (flagsA & 0x0100) !== 0;
  if (isEncrypted) {
    throw new Error('该 .doc 文档已设置打开密码或加密，无法直接解析。请先解除密码或另存为 .docx 后导入。');
  }

  const use1Table = (flagsA & 0x0200) !== 0;
  const tableStream = ole.getStream(use1Table ? '1Table' : '0Table') || ole.getStream(use1Table ? '0Table' : '1Table');

  // FibRgLw97.ccpText (offset 0x004C): total character count of main document body
  const ccpText = wdView.getUint32(0x004c, true);
  // FibRgFcLcb97.fcClx (0x01A2) and lcbClx (0x01A6)
  const fcClx = wdView.getUint32(0x01a2, true);
  const lcbClx = wdView.getUint32(0x01a6, true);

  if (tableStream && lcbClx > 0 && fcClx + lcbClx <= tableStream.length) {
    const tblView = new DataView(tableStream.buffer, tableStream.byteOffset, tableStream.byteLength);
    let pos = fcClx;
    const end = fcClx + lcbClx;

    // Skip optional Prc (0x01) records in CLX
    while (pos < end && tableStream[pos] === 0x01) {
      if (pos + 3 > end) break;
      const cbGrpprl = tblView.getUint16(pos + 1, true);
      pos += 3 + cbGrpprl;
    }

    // Expect Pcdt (0x02)
    if (pos + 5 <= end && tableStream[pos] === 0x02) {
      const lcbPcd = tblView.getUint32(pos + 1, true);
      const plcStart = pos + 5;
      const nPieces = Math.floor((lcbPcd - 4) / 12);

      if (nPieces > 0 && plcStart + (nPieces + 1) * 4 + nPieces * 8 <= tableStream.length) {
        const utf16 = new TextDecoder('utf-16le');
        const parts = [];
        let collectedChars = 0;

        for (let i = 0; i < nPieces; i++) {
          const cpStart = tblView.getUint32(plcStart + i * 4, true);
          const cpEnd = tblView.getUint32(plcStart + (i + 1) * 4, true);
          let charCount = cpEnd - cpStart;
          if (charCount <= 0) continue;

          // Stop at end of main body text (ccpText) to avoid headers/comments noise
          if (ccpText > 0 && cpStart >= ccpText) break;
          if (ccpText > 0 && cpEnd > ccpText) {
            charCount = ccpText - cpStart;
          }

          const pcdOff = plcStart + (nPieces + 1) * 4 + i * 8;
          const fcRaw = tblView.getUint32(pcdOff + 2, true);
          const isCompressed = (fcRaw & 0x40000000) !== 0;

          if (isCompressed) {
            const byteOff = (fcRaw & 0x3fffffff) >>> 1;
            const byteEnd = Math.min(wordDoc.length, byteOff + charCount);
            let pieceStr = '';
            for (let b = byteOff; b < byteEnd; b++) {
              pieceStr += decodeCp1252Byte(wordDoc[b]);
            }
            parts.push(pieceStr);
          } else {
            const byteOff = fcRaw & 0x3fffffff;
            const byteEnd = Math.min(wordDoc.length, byteOff + charCount * 2);
            if (byteEnd > byteOff) {
              parts.push(utf16.decode(wordDoc.subarray(byteOff, byteEnd)));
            }
          }
          collectedChars += charCount;
        }

        const cleaned = cleanWordBinaryText(parts.join(''));
        if (cleaned.length > 0) {
          return cleaned;
        }
      }
    }
  }

  // Fallback for Word 6/95 or non-standard FIB: read fcMin..fcMac directly
  const fcMin = wdView.getUint32(0x0018, true);
  const fcMac = wdView.getUint32(0x001c, true);
  if (fcMac > fcMin && fcMac <= wordDoc.length) {
    const slice = wordDoc.subarray(fcMin, fcMac);
    // Heuristic: check if UTF-16LE (many zero high bytes or valid CJK pairs) vs GB18030
    let zeroHigh = 0;
    const samplePairs = Math.min(200, Math.floor(slice.length / 2));
    for (let i = 0; i < samplePairs; i++) {
      if (slice[i * 2 + 1] === 0 && slice[i * 2] >= 0x20 && slice[i * 2] < 0x7f) zeroHigh++;
    }
    const decoded = zeroHigh > samplePairs * 0.25
      ? new TextDecoder('utf-16le').decode(slice)
      : new TextDecoder('gb18030', { fatal: false }).decode(slice);
    const cleaned = cleanWordBinaryText(decoded);
    if (cleaned.length > 0) return cleaned;
  }

  throw new Error('未能从该 .doc 文件提取出有效文字，建议在 Word/WPS 中另存为 .docx 或复制题目粘贴。');
}

/* ============================================================================
   2. RTF (.doc saved as Rich Text Format) Parser
   ========================================================================== */

function parseRtfText(bytes) {
  const ascii = new TextDecoder('latin1').decode(bytes);
  const gbkDecoder = new TextDecoder('gb18030', { fatal: false });
  const skipDestinations = new Set([
    'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header',
    'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf',
    'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'mmathPr', 'themedata',
    'colorschememapping', 'datastore', 'latentstyles', 'xmlnstbl'
  ]);

  const stack = [{ uc: 1, skip: false }];
  let out = '';
  let hexBuf = [];

  const flushHex = () => {
    if (hexBuf.length === 0) return;
    out += gbkDecoder.decode(new Uint8Array(hexBuf));
    hexBuf = [];
  };

  let i = 0;
  const len = ascii.length;
  while (i < len) {
    const ch = ascii[i];
    const top = stack[stack.length - 1];

    if (ch === '{') {
      flushHex();
      stack.push({ uc: top.uc, skip: top.skip });
      i++;
      continue;
    }
    if (ch === '}') {
      flushHex();
      if (stack.length > 1) stack.pop();
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    if (ch === '\\') {
      i++;
      if (i >= len) break;
      const next = ascii[i];

      // Ignorable destination \*
      if (next === '*') {
        flushHex();
        top.skip = true;
        i++;
        continue;
      }
      // Hex byte escape \'xx
      if (next === "'") {
        const hex = ascii.slice(i + 1, i + 3);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          if (!top.skip) hexBuf.push(parseInt(hex, 16));
          i += 3;
          continue;
        }
      }
      // Escaped literals
      if (next === '\\' || next === '{' || next === '}') {
        flushHex();
        if (!top.skip) out += next;
        i++;
        continue;
      }
      if (next === '~') {
        flushHex();
        if (!top.skip) out += ' ';
        i++;
        continue;
      }
      if (next === '\r' || next === '\n') {
        flushHex();
        if (!top.skip) out += '\n';
        i++;
        continue;
      }

      // Control word
      const wordMatch = ascii.slice(i).match(/^([a-zA-Z]+)(-?\d+)? ?/);
      if (wordMatch) {
        const word = wordMatch[1];
        const param = wordMatch[2] !== undefined ? parseInt(wordMatch[2], 10) : null;
        i += wordMatch[0].length;

        if (skipDestinations.has(word)) {
          flushHex();
          top.skip = true;
          continue;
        }
        if (top.skip) continue;

        if (word === 'uc' && param !== null) {
          top.uc = Math.max(0, param);
        } else if (word === 'u' && param !== null) {
          flushHex();
          const code = param < 0 ? param + 65536 : param;
          out += String.fromCharCode(code);
          // Skip `uc` fallback characters after \uN
          let skipCount = top.uc;
          while (skipCount > 0 && i < len) {
            if (ascii[i] === '\\' && ascii[i + 1] === "'") {
              i += 4;
            } else {
              i++;
            }
            skipCount--;
          }
        } else if (word === 'par' || word === 'line' || word === 'row') {
          flushHex();
          out += '\n';
        } else if (word === 'tab' || word === 'cell') {
          flushHex();
          out += ' ';
        }
        continue;
      }

      i++;
      continue;
    }

    // Normal literal character
    flushHex();
    if (!top.skip) out += ch;
    i++;
  }
  flushHex();

  return out
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0)
    .join('\n')
    .trim();
}

/* ============================================================================
   3. Word 2003 XML / HTML (.doc masquerade) Parser
   ========================================================================== */

function parseMarkupDocText(bytes) {
  let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // If UTF-8 produced replacement chars, retry with GB18030
  if ((text.match(/\uFFFD/g) || []).length > 5) {
    text = new TextDecoder('gb18030', { fatal: false }).decode(bytes);
  }

  const trimmed = text.trimStart();
  const parser = new DOMParser();

  // WordprocessingML 2003 XML (<w:wordDocument>)
  if (trimmed.startsWith('<?xml') || trimmed.includes('<w:wordDocument')) {
    const xmlDoc = parser.parseFromString(text, 'application/xml');
    if (!xmlDoc.querySelector('parsererror')) {
      const ps = xmlDoc.getElementsByTagNameNS('*', 'p');
      const lines = [];
      for (let i = 0; i < ps.length; i++) {
        const ts = ps[i].getElementsByTagNameNS('*', 't');
        let line = '';
        for (let j = 0; j < ts.length; j++) line += ts[j].textContent || '';
        if (line.trim()) lines.push(line.trimEnd());
      }
      if (lines.length > 0) return lines.join('\n');
    }
  }

  // HTML exported as .doc
  const htmlDoc = parser.parseFromString(text, 'text/html');
  htmlDoc.querySelectorAll('script, style, head').forEach((el) => el.remove());
  const blockTags = htmlDoc.body ? htmlDoc.body.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6') : [];
  if (blockTags.length > 0) {
    const lines = [];
    blockTags.forEach((el) => {
      // Avoid duplicating parent container text if it contains nested block children
      if (el.querySelector('p, div, li, tr')) return;
      const t = (el.textContent || '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
      if (t) lines.push(t);
    });
    if (lines.length > 0) return lines.join('\n');
  }

  return (htmlDoc.body ? htmlDoc.body.textContent : text).trim();
}

/**
 * Main entry: reads a legacy `.doc` File or ArrayBuffer into plain text.
 */
export async function readDocText(fileOrBuffer) {
  const buffer = fileOrBuffer instanceof ArrayBuffer
    ? fileOrBuffer
    : await fileOrBuffer.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // 1) Actually a renamed .docx (ZIP)
  if (hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    return readDocxText(buffer);
  }

  // 2) Standard Word 97-2003 OLE2 CFBF binary
  if (hasPrefix(bytes, OLE2_MAGIC)) {
    return extractWordBinaryDocText(buffer);
  }

  // 3) Peek ASCII prefix for RTF / HTML / XML
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 512)).trimStart();
  if (head.startsWith('{\\rtf')) {
    return parseRtfText(bytes);
  }
  if (/^(?:<\?xml|<html|<!doctype|<meta|<head|<body|<w:wordDocument)/i.test(head)) {
    return parseMarkupDocText(bytes);
  }

  // 4) Fallback plain text saved with .doc extension
  let plain = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if ((plain.match(/\uFFFD/g) || []).length > 5) {
    plain = new TextDecoder('gb18030', { fatal: false }).decode(bytes);
  }
  const trimmed = plain.trim();
  if (trimmed) return trimmed;

  throw new Error('无法识别该 .doc 文件的编码格式，请尝试在 Word/WPS 中另存为 .docx 或直接复制文字粘贴。');
}
