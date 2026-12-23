/**
 * Question text parser for QuizLens.
 * Supports:
 * - True / False (判断题): 正确/错误, 对/错, √/×, T/F, True/False
 * - Single Choice (单选题) & Multiple Choice (多选题): options A-H across lines or inline
 * - Inline answers in stem brackets: （ A ）, (√), （ACD）
 * - Per-question answer & explanation lines: 答案：B / 【解析】...
 * - Tail answer key sections: 参考答案\n 1.A 2.C 3.√ 4.× 5.ABD
 */

const TRUE_TOKENS = new Set(['对', '正确', '是', '√', '✓', '✔', 'T', 'TRUE', 'Y', 'YES', 'A对', '对(√)']);
const FALSE_TOKENS = new Set(['错', '错误', '否', '×', '✕', '✖', '✗', 'F', 'FALSE', 'N', 'NO', '错(×)']);

const SECTION_HEADER_RE = /^(?:[一二三四五六七八九十]+[、.．\s]|第[一二三四五六七八九十0-9]+部分|Part\s*\d+|#{1,4}\s+).+/i;
const TAIL_ANSWER_HEADER_RE = /^(?:参考答案|标准答案|答案汇总|答案与解析|试题答案|正确答案|Answer\s*Key)\s*[:：]?\s*$/i;
const QUESTION_START_RE = /^(?:(?:第\s*(\d+)\s*题)|(?:[（(](\d+)[)）])|(?:Q\s*(\d+))|(\d+))\s*[.、．)）:：\s]\s*(.+)$/i;
const OPTION_LINE_RE = /^([A-H])\s*[.、．)）:：\s]\s*(.*)$/i;
const ANSWER_LINE_RE = /^(?:【?(?:参考答案|正确答案|标准答案|答案|Answer)】?)\s*[:：]?\s*(.+)$/i;
const EXPLANATION_LINE_RE = /^(?:【?(?:答案解析|题目解析|解析|详解|说明|Explanation)】?)\s*[:：]?\s*(.*)$/i;

function normalizeSpaces(str) {
  return str.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\u3000/g, ' ');
}

function makeId(prefix = 'q') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Normalizes a raw answer string into either:
 * - 'T' / 'F' for True/False
 * - sorted uppercase letters array ['A'] or ['A', 'C'] for Choice
 */
export function normalizeAnswerValue(raw, hintType = null) {
  if (raw == null) return null;
  const cleaned = String(raw)
    .trim()
    .replace(/^[（(【\[]\s*|\s*[)）】\]]$/g, '')
    .trim();
  if (!cleaned) return null;

  const upper = cleaned.toUpperCase();
  if (TRUE_TOKENS.has(cleaned) || TRUE_TOKENS.has(upper)) {
    return { kind: 'tf', value: ['T'] };
  }
  if (FALSE_TOKENS.has(cleaned) || FALSE_TOKENS.has(upper)) {
    return { kind: 'tf', value: ['F'] };
  }

  // If explicitly a true/false question, also treat A/B if someone keyed A=正确 B=错误? No, stay strict unless clear.
  if (hintType === 'tf') {
    if (/^(?:正确|对|√|✓|T|TRUE)/i.test(cleaned)) return { kind: 'tf', value: ['T'] };
    if (/^(?:错误|错|×|✕|F|FALSE)/i.test(cleaned)) return { kind: 'tf', value: ['F'] };
  }

  // Match choice letters like "A", "ACD", "A, C, D", "A、B、C"
  const compact = upper.replace(/[\s,，、.;；/]+/g, '');
  if (/^[A-H]{1,8}$/.test(compact)) {
    const unique = Array.from(new Set(compact.split(''))).sort();
    return { kind: 'choice', value: unique };
  }

  return null;
}

/**
 * Detects whether a section header hints a specific question type.
 */
function detectSectionHint(line) {
  if (/判断题|是非题|对错题|True\s*\/?\s*False/i.test(line)) return 'tf';
  if (/多选题|多项选择|不定项/i.test(line)) return 'multiple';
  if (/单选题|单项选择|选择题|Multiple\s*Choice/i.test(line)) return 'single';
  return null;
}

/**
 * Splits a single line containing multiple inline options like:
 * "A. 选项一   B. 选项二   C. 选项三   D. 选项四"
 */
function splitInlineOptions(line) {
  const trimmed = line.trim();
  if (!/^[A-H]\s*[.、．)）:：]/i.test(trimmed)) return null;

  // Find option boundaries: start of line or whitespace before [A-H] followed by punctuation
  const matches = [];
  const re = /(?:^|\s+)([A-H])\s*([.、．)）:：])\s*/gi;
  let m;
  while ((m = re.exec(trimmed)) !== null) {
    const label = m[1].toUpperCase();
    // Guard against matching random letters inside text: require sequential or plausible option letters
    if (matches.length === 0 && label !== 'A' && !/^[A-H][.、．)）]/.test(trimmed)) {
      continue;
    }
    matches.push({
      label,
      start: m.index,
      contentStart: m.index + m[0].length
    });
  }

  if (matches.length === 0) return null;

  // Verify letters are strictly ascending (e.g., A, B, C, D) to avoid false splits inside sentences
  if (matches.length > 1) {
    for (let i = 1; i < matches.length; i++) {
      if (matches[i].label.charCodeAt(0) <= matches[i - 1].label.charCodeAt(0)) {
        // Not cleanly ascending — keep as a single option line
        return [{
          key: matches[0].label,
          text: trimmed.slice(matches[0].contentStart).trim()
        }];
      }
    }
  }

  const result = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].contentStart;
    const end = i + 1 < matches.length ? matches[i + 1].start : trimmed.length;
    result.push({
      key: matches[i].label,
      text: trimmed.slice(start, end).trim()
    });
  }
  return result;
}

/**
 * Extracts inline answer from brackets in the stem, e.g.:
 * "HTTP 协议默认端口是（ B ）。" -> stem: "HTTP 协议默认端口是（  ）。", answer: { kind:'choice', value:['B'] }
 */
function extractInlineAnswerFromStem(stem, hintType) {
  // Check parentheses/brackets that ONLY contain an answer token
  const bracketRe = /([（(])\s*([A-H]{1,8}|[A-H](?:[,，、\s]+[A-H])+|[对错√×✓✕✔✖✗]|正确|错误|True|False|T|F)\s*([)）])/gi;
  let found = null;
  let match;
  let lastMatch = null;

  while ((match = bracketRe.exec(stem)) !== null) {
    const candidate = normalizeAnswerValue(match[2], hintType);
    if (!candidate) continue;
    // Avoid mistaking "(T)" or "(A)" in middle of technical prose unless it's clearly an answer slot:
    // If it's a single letter like (A) in stem, only extract if near end OR followed by punctuation OR hint matches.
    const after = stem.slice(match.index + match[0].length).trim();
    const isNearEnd = after.length <= 8 || /^[。.?？!！；;，,\s]*$/.test(after);
    const hasSpacesAround = match[0].includes(' ');
    const isSymbol = /[√×✓✕✔✖✗对错]|正确|错误/.test(match[2]);
    if (isNearEnd || hasSpacesAround || isSymbol || candidate.value.length >= 2) {
      found = candidate;
      lastMatch = match;
    }
  }

  if (!found || !lastMatch) {
    return { stem, inlineAnswer: null };
  }

  const cleanedStem =
    stem.slice(0, lastMatch.index) +
    `${lastMatch[1]}  ${lastMatch[3]}` +
    stem.slice(lastMatch.index + lastMatch[0].length);

  return { stem: cleanedStem, inlineAnswer: found };
}

/**
 * Parses a standalone answer key block such as:
 * "1.A 2.C 3.√ 4.× 5.ABD"
 * "1-5: A B C D A"
 * "1、正确\n2、错误"
 */
export function parseAnswerKeyText(text) {
  const map = new Map(); // number (1-based) -> { raw, normalized }
  if (!text || !text.trim()) return map;

  const normalized = normalizeSpaces(text);

  // Pattern 1: Range style "1-5: A B C D A" or "1~5：ABCDA"
  const rangeRe = /(\d+)\s*[-~—至]\s*(\d+)\s*[.、:：\s]\s*([A-H对错√×TF\s,，、]+)/gi;
  let rm;
  while ((rm = rangeRe.exec(normalized)) !== null) {
    const start = parseInt(rm[1], 10);
    const end = parseInt(rm[2], 10);
    if (end >= start && end - start <= 50) {
      const tokens = rm[3].trim().includes(' ') || /[,，、]/.test(rm[3])
        ? rm[3].trim().split(/[\s,，、]+/).filter(Boolean)
        : rm[3].trim().split('');
      if (tokens.length === end - start + 1) {
        for (let i = 0; i < tokens.length; i++) {
          const parsed = normalizeAnswerValue(tokens[i]);
          if (parsed) map.set(start + i, parsed);
        }
      }
    }
  }

  // Pattern 2: Numbered items "1. A", "2、对", "3) ACD", "(4) ×", "5: B"
  const itemRe = /(?:^|[\s,，;；])(?:[（(]?(\d+)[)）]?)\s*[.、．)）:：\s]\s*(正确|错误|True|False|[对错√×✓✕✔✖✗]|[A-H](?:[,，、]?[A-H])*)(?=$|[\s,，;；。])/gi;
  let im;
  while ((im = itemRe.exec(normalized)) !== null) {
    const num = parseInt(im[1], 10);
    const parsed = normalizeAnswerValue(im[2]);
    if (parsed && !map.has(num)) {
      map.set(num, parsed);
    }
  }

  return map;
}

/**
 * Checks if a set of options actually represents a True/False question.
 */
function areOptionsTrueFalse(options) {
  if (!options || options.length !== 2) return false;
  const t0 = normalizeAnswerValue(options[0].text, 'tf');
  const t1 = normalizeAnswerValue(options[1].text, 'tf');
  if (t0 && t1 && t0.kind === 'tf' && t1.kind === 'tf' && t0.value[0] !== t1.value[0]) {
    return true;
  }
  return false;
}

/**
 * Finalizes a raw parsed question draft into a clean QuizLens Question object.
 */
function finalizeQuestion(draft, index) {
  let stem = draft.stemLines.join('\n').trim();
  let explicitTypeTag = null;

  // Strip optional leading type tags like [单选], 【判断题】, (多选题)
  const tagMatch = stem.match(/^(?:【|\[|\(|（)\s*(单选题?|多选题?|多项选择题?|单项选择题?|判断题?|是非题?|对错题?)\s*(?:】|\]|\)|）)\s*/);
  if (tagMatch) {
    const t = tagMatch[1];
    if (/判断|是非|对错/.test(t)) explicitTypeTag = 'tf';
    else if (/多选|多项/.test(t)) explicitTypeTag = 'multiple';
    else if (/单选|单项/.test(t)) explicitTypeTag = 'single';
    stem = stem.slice(tagMatch[0].length).trim();
  }

  const hintType = explicitTypeTag || draft.sectionHint || null;

  // Extract inline answer if no explicit answer line was provided
  let answerObj = draft.answerObj;
  const inline = extractInlineAnswerFromStem(stem, hintType);
  stem = inline.stem;
  if (!answerObj && inline.inlineAnswer) {
    answerObj = inline.inlineAnswer;
  }

  // Deduplicate options by key while preserving order
  const optionMap = new Map();
  for (const opt of draft.options) {
    if (!optionMap.has(opt.key)) {
      optionMap.set(opt.key, { key: opt.key, text: opt.text });
    } else if (opt.text) {
      optionMap.get(opt.key).text += ' ' + opt.text;
    }
  }
  let options = Array.from(optionMap.values());

  // Determine final question type: 'tf' | 'single' | 'multiple'
  let type = 'single';
  if (
    explicitTypeTag === 'tf' ||
    areOptionsTrueFalse(options) ||
    (options.length === 0 && (hintType === 'tf' || (answerObj && answerObj.kind === 'tf'))) ||
    options.length === 0
  ) {
    type = 'tf';
  } else if (
    explicitTypeTag === 'multiple' ||
    hintType === 'multiple' ||
    (answerObj && answerObj.kind === 'choice' && answerObj.value.length > 1)
  ) {
    type = 'multiple';
  } else {
    type = 'single';
  }

  // Normalize options & answer for True/False
  let answer = null;
  if (type === 'tf') {
    // If options were A: 正确 / B: 错误 and answer was 'A' or 'B', map to T/F
    if (areOptionsTrueFalse(options) && answerObj && answerObj.kind === 'choice') {
      const pickedOpt = options.find((o) => o.key === answerObj.value[0]);
      if (pickedOpt) {
        const mapped = normalizeAnswerValue(pickedOpt.text, 'tf');
        if (mapped) answer = mapped.value;
      }
    } else if (answerObj && answerObj.kind === 'tf') {
      answer = answerObj.value;
    }
    options = [
      { key: 'T', text: '正确' },
      { key: 'F', text: '错误' }
    ];
  } else {
    if (answerObj && answerObj.kind === 'choice') {
      answer = answerObj.value;
    }
  }

  return {
    id: makeId('q'),
    sourceNumber: draft.sourceNumber || index + 1,
    type, // 'single' | 'multiple' | 'tf'
    stem: stem || `题目 ${index + 1}`,
    options,
    answer, // string[] | null, e.g. ['B'], ['A','C'], ['T'], or null if no reference answer
    explanation: draft.explanationLines.join('\n').trim()
  };
}

/**
 * Main entry: parses raw text (from .docx, .txt, .md, or clipboard paste)
 * into structured questions + parsing metadata.
 */
export function parseQuestionsText(rawText) {
  const text = normalizeSpaces(rawText || '');
  const lines = text.split('\n');

  const drafts = [];
  let current = null;
  let sectionHint = null;
  let inTailAnswerSection = false;
  let tailAnswerLines = [];
  let collectingExplanation = false;

  const pushCurrent = () => {
    if (current && (current.stemLines.length > 0 || current.options.length > 0)) {
      drafts.push(current);
    }
    current = null;
    collectingExplanation = false;
  };

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (!line) {
      if (collectingExplanation) collectingExplanation = false;
      continue;
    }

    // Check if we entered a tail Reference Answer Key block
    if (TAIL_ANSWER_HEADER_RE.test(line)) {
      pushCurrent();
      inTailAnswerSection = true;
      continue;
    }

    if (inTailAnswerSection) {
      tailAnswerLines.push(line);
      continue;
    }

    // Check for section headers like "一、单项选择题" or "二、判断题"
    if (SECTION_HEADER_RE.test(line)) {
      const detected = detectSectionHint(line);
      if (detected) {
        pushCurrent();
        sectionHint = detected;
        continue;
      }
      // If it's a markdown title before any questions, skip as document title
      if (!current && drafts.length === 0) {
        continue;
      }
    }

    // Check for Answer line attached to current question
    const ansMatch = line.match(ANSWER_LINE_RE);
    if (ansMatch && current) {
      collectingExplanation = false;
      // Split if "答案：B  解析：..." is on the same line
      const rest = ansMatch[1].trim();
      const inlineExpIdx = rest.search(/(?:【?(?:答案解析|解析|详解|说明)】?\s*[:：]?)/);
      const ansPart = inlineExpIdx !== -1 ? rest.slice(0, inlineExpIdx).trim() : rest;
      const expPart = inlineExpIdx !== -1 ? rest.slice(inlineExpIdx).replace(/^(?:【?(?:答案解析|解析|详解|说明)】?\s*[:：]?)\s*/, '').trim() : '';

      const parsedAns = normalizeAnswerValue(ansPart, current.sectionHint);
      if (parsedAns) {
        current.answerObj = parsedAns;
      }
      if (expPart) {
        current.explanationLines.push(expPart);
        collectingExplanation = true;
      }
      continue;
    }

    // Check for Explanation line attached to current question
    const expMatch = line.match(EXPLANATION_LINE_RE);
    if (expMatch && current) {
      if (expMatch[1].trim()) {
        current.explanationLines.push(expMatch[1].trim());
      }
      collectingExplanation = true;
      continue;
    }

    // Check for Option line (supports inline multi-options on one line)
    if (current && OPTION_LINE_RE.test(line)) {
      collectingExplanation = false;
      const splitOpts = splitInlineOptions(line);
      if (splitOpts && splitOpts.length > 0) {
        current.options.push(...splitOpts);
        continue;
      }
    }

    // Check for new Question start
    const qMatch = line.match(QUESTION_START_RE);
    if (qMatch) {
      const num = parseInt(qMatch[1] || qMatch[2] || qMatch[3] || qMatch[4], 10);
      const content = (qMatch[5] || '').trim();
      // Guard against year numbers like "2024 年..." inside a stem
      const isPlausibleQuestionNumber =
        num > 0 &&
        num <= 999 &&
        (!current || num === drafts.length + 2 || num === (current.sourceNumber || 0) + 1 || num === 1 || current.options.length > 0 || current.answerObj != null || current.sectionHint === 'tf');

      if (isPlausibleQuestionNumber && content) {
        pushCurrent();
        current = {
          sourceNumber: num,
          sectionHint,
          stemLines: [content],
          options: [],
          answerObj: null,
          explanationLines: []
        };
        continue;
      }
    }

    // Continuation lines
    if (current) {
      if (collectingExplanation) {
        current.explanationLines.push(line);
      } else if (current.options.length > 0) {
        // Continuation of the last option
        current.options[current.options.length - 1].text += ' ' + line;
      } else {
        current.stemLines.push(line);
      }
    } else {
      // No numbered header found yet — if line looks like a standalone question with brackets/question mark, start one
      if (/[？?]|[（(]\s*[)）]/.test(line) && line.length >= 6) {
        current = {
          sourceNumber: drafts.length + 1,
          sectionHint,
          stemLines: [line],
          options: [],
          answerObj: null,
          explanationLines: []
        };
      }
    }
  }

  pushCurrent();

  // Finalize all questions
  const questions = drafts.map((d, idx) => finalizeQuestion(d, idx));

  // Apply tail answer key if found
  let tailAnswersApplied = 0;
  if (tailAnswerLines.length > 0) {
    const keyMap = parseAnswerKeyText(tailAnswerLines.join('\n'));
    questions.forEach((q, idx) => {
      if (q.answer) return;
      const found = keyMap.get(q.sourceNumber) || keyMap.get(idx + 1);
      if (!found) return;
      if (q.type === 'tf' && found.kind === 'tf') {
        q.answer = found.value;
        tailAnswersApplied++;
      } else if (q.type !== 'tf' && found.kind === 'choice') {
        q.answer = found.value;
        if (found.value.length > 1) q.type = 'multiple';
        tailAnswersApplied++;
      }
    });
  }

  const stats = computeBankStats(questions);
  return {
    questions,
    stats,
    tailAnswersApplied
  };
}

export function computeBankStats(questions) {
  let single = 0;
  let multiple = 0;
  let tf = 0;
  let withAnswer = 0;
  for (const q of questions) {
    if (q.type === 'tf') tf++;
    else if (q.type === 'multiple') multiple++;
    else single++;
    if (Array.isArray(q.answer) && q.answer.length > 0) withAnswer++;
  }
  return {
    total: questions.length,
    single,
    multiple,
    tf,
    withAnswer
  };
}

/**
 * Formats an answer array for human-readable display.
 */
export function formatAnswerLabel(answer, type) {
  if (!Array.isArray(answer) || answer.length === 0) return '未作答';
  if (type === 'tf') {
    return answer[0] === 'T' ? '正确' : '错误';
  }
  return answer.join('');
}

/**
 * Checks whether userAnswer matches referenceAnswer (order-independent).
 */
export function isAnswerCorrect(userAnswer, refAnswer) {
  if (!Array.isArray(refAnswer) || refAnswer.length === 0) return null; // ungraded / self-check
  if (!Array.isArray(userAnswer) || userAnswer.length === 0) return false;
  if (userAnswer.length !== refAnswer.length) return false;
  const a = [...userAnswer].sort();
  const b = [...refAnswer].sort();
  return a.every((v, i) => v === b[i]);
}
