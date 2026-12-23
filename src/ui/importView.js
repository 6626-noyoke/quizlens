/**
 * Import & Bank Management View.
 * Handles .docx / .txt / .md / .json file drop/selection, raw text paste,
 * live parsing preview with inline type/answer adjustment, and local bank list.
 */

import { readImportedFile } from '../parser/docxReader.js';
import {
  computeBankStats,
  formatAnswerLabel,
  normalizeAnswerValue,
  parseQuestionsText
} from '../parser/questionParser.js';
import { SAMPLE_RAW_TEXT, SAMPLE_TEMPLATE_NO_ANSWER } from '../state/sampleBank.js';
import { icons } from './icons.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function typeLabel(type) {
  if (type === 'tf') return '判断题';
  if (type === 'multiple') return '多选题';
  return '单选题';
}

export class ImportController {
  constructor(store, notify) {
    this.store = store;
    this.notify = notify;
    this.draftTitle = '';
    this.draftText = '';
    this.draftQuestions = [];
    this.tailAnswersApplied = 0;
    this.errorMsg = '';
    this.infoMsg = '';
    this.loadingMsg = '';
  }

  render() {
    const banks = this.store.state.banks;
    const stats = computeBankStats(this.draftQuestions);

    return `
      <header class="page-header">
        <div>
          <h1 class="page-title">导入文字题目</h1>
          <p class="page-desc">上传 Word（.doc / .docx）、PDF（.pdf）、纯文本（.txt / .md）或直接粘贴题干，自动拆分为可点击的选择题与判断题。所有解析均在本地浏览器完成，不上传服务器。</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-sm" data-action="load-sample">加载含答案示例</button>
          <button type="button" class="btn btn-sm" data-action="load-sample-no-ans">加载无答案示例</button>
          <button type="button" class="btn btn-sm" data-action="download-template">${icons.download}<span>下载文本模板</span></button>
        </div>
      </header>

      <div class="import-grid">
        <section class="sheet" aria-label="导入题库">
          <div class="sheet-section">
            <div class="dropzone" id="file-dropzone" role="button" tabindex="0" aria-label="选择或拖拽题目文件">
              <div class="dropzone-info">
                <span class="dropzone-icon">${icons.upload}</span>
                <div>
                  <div class="dropzone-title">拖拽文件到此处，或点击选择本地文件</div>
                  <div class="dropzone-sub">支持旧版 Word (.doc)、新版 Word (.docx)、PDF (.pdf)、文本 (.txt / .md) 及题库 (.json)</div>
                </div>
              </div>
              <span class="btn btn-sm">选择文件</span>
              <input type="file" id="file-input" class="sr-only" accept=".doc,.docx,.pdf,.txt,.md,.markdown,.json" />
            </div>

            ${this.loadingMsg ? `<div class="notice-bar" role="status">${escapeHtml(this.loadingMsg)}</div>` : ''}
            ${this.errorMsg ? `<div class="notice-bar is-error" role="alert">${escapeHtml(this.errorMsg)}</div>` : ''}
            ${this.infoMsg ? `<div class="notice-bar is-ok" role="status">${escapeHtml(this.infoMsg)}</div>` : ''}
          </div>

          <div class="sheet-section">
            <div class="input-row">
              <label class="field-label" for="bank-title-input">题库名称</label>
              <input
                type="text"
                id="bank-title-input"
                class="text-input"
                placeholder="例如：计算机网络期末复习卷"
                value="${escapeHtml(this.draftTitle)}"
              />
            </div>

            <label class="sr-only" for="raw-text-input">粘贴题目正文</label>
            <textarea
              id="raw-text-input"
              class="raw-textarea"
              placeholder="也可以直接从 Word / WPS 复制题目粘贴到这里，例如：&#10;&#10;1. HTTP 表示资源未找到的状态码是（  ）。&#10;A. 200&#10;B. 404&#10;C. 500&#10;答案：B&#10;&#10;2. Word 的 .docx 本质上是包含 XML 的 ZIP 文件。（  ）&#10;答案：正确"
            >${escapeHtml(this.draftText)}</textarea>

            <div class="import-footer">
              <div class="format-hints">支持：题干括号内答案、文末统一「参考答案」、单行多选项、无答案纯题目导入。</div>
              <div class="header-actions">
                ${this.draftText ? `<button type="button" class="btn btn-ghost btn-sm" data-action="clear-draft">清空</button>` : ''}
                <button type="button" class="btn" data-action="parse-preview">识别并预览</button>
                <button type="button" class="btn btn-primary" data-action="start-direct">直接开始作答</button>
              </div>
            </div>
          </div>

          ${this.draftQuestions.length > 0 ? this._renderPreviewSection(stats) : ''}
        </section>

        ${banks.length > 0 ? this._renderSavedBanks(banks) : ''}
      </div>
    `;
  }

  _renderPreviewSection(stats) {
    const itemsHtml = this.draftQuestions
      .map((q, idx) => {
        const refText = q.answer ? formatAnswerLabel(q.answer, q.type) : '无';
        const optsHtml = q.options
          .map((o) => `<span><strong>${escapeHtml(o.key === 'T' ? '对' : o.key === 'F' ? '错' : o.key)}.</strong> ${escapeHtml(o.text)}</span>`)
          .join('');

        return `
          <div class="preview-item" data-preview-idx="${idx}">
            <div class="preview-num tnum">${idx + 1}.</div>
            <div>
              <div class="preview-stem">${escapeHtml(q.stem)}</div>
              <div class="preview-opts">${optsHtml}</div>
            </div>
            <div class="preview-controls">
              <select class="type-select" data-preview-type="${idx}" aria-label="第 ${idx + 1} 题题型">
                <option value="single" ${q.type === 'single' ? 'selected' : ''}>单选题</option>
                <option value="multiple" ${q.type === 'multiple' ? 'selected' : ''}>多选题</option>
                <option value="tf" ${q.type === 'tf' ? 'selected' : ''}>判断题</option>
              </select>
              <span class="tag tnum" title="参考答案">答：${escapeHtml(refText)}</span>
              <button type="button" class="icon-btn" data-preview-remove="${idx}" aria-label="移除第 ${idx + 1} 题" title="移除此题">${icons.trash}</button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="sheet-section">
        <div class="section-heading">
          <h2>识别结果预览</h2>
          <div class="header-actions">
            <span class="meta tnum">共 ${stats.total} 题 · 单选 ${stats.single} · 多选 ${stats.multiple} · 判断 ${stats.tf} · 含答案 ${stats.withAnswer} 题</span>
            <button type="button" class="btn btn-primary btn-sm" data-action="confirm-import">保存并开始作答</button>
          </div>
        </div>
        <div class="preview-list">${itemsHtml}</div>
      </div>
    `;
  }

  _renderSavedBanks(banks) {
    const activeId = this.store.state.activeBankId;
    const rows = banks
      .map((bank) => {
        const s = computeBankStats(bank.questions);
        const dateStr = new Date(bank.createdAt).toLocaleDateString('zh-CN');
        const isCurrent = bank.id === activeId;
        return `
          <div class="bank-row">
            <div>
              <div class="bank-name">${escapeHtml(bank.title)} ${isCurrent ? '<span class="tag">当前</span>' : ''}</div>
              <div class="bank-meta tnum">共 ${s.total} 题（选择 ${s.single + s.multiple} · 判断 ${s.tf} · 含参考答案 ${s.withAnswer} 题）· ${dateStr}</div>
            </div>
            <div class="bank-actions">
              <button type="button" class="btn btn-sm ${isCurrent ? 'btn-primary' : ''}" data-bank-open="${bank.id}">${isCurrent ? '继续作答' : '开始刷题'}</button>
              <button type="button" class="btn btn-sm" data-bank-export="${bank.id}" title="导出为 JSON 题库">${icons.download}</button>
              <button type="button" class="btn btn-sm btn-danger" data-bank-delete="${bank.id}" aria-label="删除题库 ${escapeHtml(bank.title)}">${icons.trash}</button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <section class="sheet" aria-label="本地已保存题库">
        <div class="sheet-section">
          <div class="section-heading">
            <h2>本地题库（${banks.length}）</h2>
            <span class="meta">自动保存于当前浏览器</span>
          </div>
          ${rows}
        </div>
      </section>
    `;
  }

  bind(container, rerender) {
    const dropzone = container.querySelector('#file-dropzone');
    const fileInput = container.querySelector('#file-input');
    const titleInput = container.querySelector('#bank-title-input');
    const rawInput = container.querySelector('#raw-text-input');

    const handleFile = async (file) => {
      if (!file) return;
      this.errorMsg = '';
      this.infoMsg = '';
      this.loadingMsg = `正在本地解析「${file.name}」...`;
      rerender();
      try {
        const res = await readImportedFile(file);
        this.loadingMsg = '';
        if (res.kind === 'json') {
          const parsed = JSON.parse(res.text);
          const list = Array.isArray(parsed.questions) ? parsed.questions : Array.isArray(parsed) ? parsed : null;
          if (!list || list.length === 0) {
            throw new Error('JSON 文件中未找到有效的题目列表。');
          }
          this.store.addBank({
            title: parsed.title || res.name,
            questions: list
          });
          this.notify(`已导入题库「${parsed.title || res.name}」，共 ${list.length} 题`);
          return;
        }
        this.draftTitle = res.name;
        this.draftText = res.text;
        this._parseCurrentDraft();
        if (this.draftQuestions.length > 0) {
          this.infoMsg = `已读取「${file.name}」，识别到 ${this.draftQuestions.length} 道题目${this.tailAnswersApplied ? `（已自动匹配文末 ${this.tailAnswersApplied} 条参考答案）` : ''}。确认无误后点击「保存并开始作答」。`;
        } else {
          this.errorMsg = `已读取「${file.name}」，但未识别到标准题号与选项结构，请检查下方提取出的文本并调整格式。`;
        }
      } catch (err) {
        this.loadingMsg = '';
        this.errorMsg = err && err.message ? err.message : '读取文件失败，请确认文件未加密且格式正确。';
      }
      rerender();
    };

    if (dropzone && fileInput) {
      dropzone.addEventListener('click', () => fileInput.click());
      dropzone.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fileInput.click();
        }
      });
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        handleFile(file);
      });
      fileInput.addEventListener('change', () => {
        const file = fileInput.files && fileInput.files[0];
        handleFile(file);
        fileInput.value = '';
      });
    }

    if (titleInput) {
      titleInput.addEventListener('input', () => {
        this.draftTitle = titleInput.value;
      });
    }

    if (rawInput) {
      rawInput.addEventListener('input', () => {
        this.draftText = rawInput.value;
      });
    }

    container.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-action');
        if (act === 'load-sample') {
          this.draftTitle = '计算机基础示例卷（含参考答案）';
          this.draftText = SAMPLE_RAW_TEXT;
          this.errorMsg = '';
          this._parseCurrentDraft();
          this.infoMsg = `已加载示例题库，共 ${this.draftQuestions.length} 题（单选、多选与判断）。`;
          rerender();
        } else if (act === 'load-sample-no-ans') {
          this.draftTitle = '无答案自测示例卷';
          this.draftText = SAMPLE_TEMPLATE_NO_ANSWER;
          this.errorMsg = '';
          this._parseCurrentDraft();
          this.infoMsg = `已加载无答案示例，共 ${this.draftQuestions.length} 题，做完后可在结果页手动核对或粘贴答案。`;
          rerender();
        } else if (act === 'download-template') {
          this._downloadTextFile('QuizLens-题目导入模板.txt', SAMPLE_RAW_TEXT);
          this.notify('已下载文本导入模板');
        } else if (act === 'clear-draft') {
          this.draftTitle = '';
          this.draftText = '';
          this.draftQuestions = [];
          this.errorMsg = '';
          this.infoMsg = '';
          rerender();
        } else if (act === 'parse-preview') {
          this.errorMsg = '';
          this.infoMsg = '';
          this._parseCurrentDraft();
          if (this.draftQuestions.length === 0) {
            this.errorMsg = '未能识别到题目。请确认每道题以题号（如 1. 或 1、）开头，选择题选项以 A. B. C. D. 标注。';
          } else {
            this.infoMsg = `识别完成：共 ${this.draftQuestions.length} 题。可在下方调整题型，或点击「保存并开始作答」。`;
          }
          rerender();
        } else if (act === 'start-direct') {
          this.errorMsg = '';
          if (this.draftQuestions.length === 0 || this._draftDirty()) {
            this._parseCurrentDraft();
          }
          if (this.draftQuestions.length === 0) {
            this.errorMsg = '请先上传文件、粘贴题目，或点击右上角加载示例题库。';
            rerender();
            return;
          }
          this._commitImport();
        } else if (act === 'confirm-import') {
          if (this.draftQuestions.length === 0) return;
          this._commitImport();
        }
      });
    });

    // Preview inline type switcher
    container.querySelectorAll('[data-preview-type]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const idx = parseInt(sel.getAttribute('data-preview-type'), 10);
        const q = this.draftQuestions[idx];
        if (!q) return;
        const nextType = sel.value;
        q.type = nextType;
        if (nextType === 'tf') {
          q.options = [
            { key: 'T', text: '正确' },
            { key: 'F', text: '错误' }
          ];
          if (q.answer) {
            const norm = normalizeAnswerValue(q.answer[0], 'tf');
            q.answer = norm && norm.kind === 'tf' ? norm.value : null;
          }
        } else if (q.options.length === 2 && q.options[0].key === 'T') {
          q.options = [
            { key: 'A', text: '正确' },
            { key: 'B', text: '错误' }
          ];
          q.answer = null;
        }
        rerender();
      });
    });

    // Preview remove item
    container.querySelectorAll('[data-preview-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-preview-remove'), 10);
        this.draftQuestions.splice(idx, 1);
        rerender();
      });
    });

    // Saved bank actions
    container.querySelectorAll('[data-bank-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-bank-open');
        const isCurrent = id === this.store.state.activeBankId;
        this.store.selectBank(id, { resetAttempt: !isCurrent, goToQuiz: true });
      });
    });

    container.querySelectorAll('[data-bank-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-bank-export');
        const bank = this.store.state.banks.find((b) => b.id === id);
        if (!bank) return;
        this._downloadTextFile(`${bank.title}.json`, JSON.stringify(bank, null, 2));
        this.notify(`已导出「${bank.title}.json」`);
      });
    });

    container.querySelectorAll('[data-bank-delete]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-bank-delete');
        this.store.deleteBank(id);
        this.notify('已删除题库');
      });
    });
  }

  _draftDirty() {
    return this._lastParsedText !== this.draftText;
  }

  _parseCurrentDraft() {
    this._lastParsedText = this.draftText;
    const res = parseQuestionsText(this.draftText);
    this.draftQuestions = res.questions;
    this.tailAnswersApplied = res.tailAnswersApplied;
  }

  _commitImport() {
    const title = this.draftTitle.trim() || `导入题库 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
    const count = this.draftQuestions.length;
    this.store.addBank({
      title,
      questions: this.draftQuestions
    });
    this.draftTitle = '';
    this.draftText = '';
    this.draftQuestions = [];
    this.errorMsg = '';
    this.infoMsg = '';
    this.notify(`已导入「${title}」，共 ${count} 题`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  _downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}

export { typeLabel };
