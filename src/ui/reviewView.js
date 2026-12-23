/**
 * Answer Review & Self-Comparison View.
 * Designed for BOTH:
 * 1) Automatic grading when the imported document contained reference answers
 * 2) Manual self-checking (compact "My Answers" matrix + per-question Mark Right/Wrong
 *    + one-click batch answer key paste box).
 */

import { formatAnswerLabel } from '../parser/questionParser.js';
import { escapeHtml, typeLabel } from './importView.js';
import { icons } from './icons.js';

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export class ReviewController {
  constructor(store, notify) {
    this.store = store;
    this.notify = notify;
    this.keyInputOpen = false;
    this.keyDraft = '';
  }

  render() {
    const bank = this.store.getActiveBank();
    if (!bank) {
      return `
        <div class="sheet"><div class="sheet-section">
          <h1 class="page-title">暂无答题结果</h1>
          <p class="page-desc">请先导入题库并完成作答。</p>
          <div style="margin-top:16px"><button type="button" class="btn btn-primary" data-go-import>前往导入</button></div>
        </div></div>
      `;
    }

    const { answers, flags, manualMarks, reviewFilter } = this.store.state;
    const summary = this.store.getReviewSummary();
    const questions = bank.questions;

    const filtered = questions.filter((q) => {
      const st = summary.statusById[q.id];
      if (reviewFilter === 'wrong') return st === 'wrong';
      if (reviewFilter === 'unanswered') return st === 'unanswered';
      if (reviewFilter === 'flagged') return !!flags[q.id];
      return true;
    });

    const wrongCount = questions.filter((q) => summary.statusById[q.id] === 'wrong').length;
    const unansweredCount = questions.filter((q) => summary.statusById[q.id] === 'unanswered').length;
    const retryCount = questions.filter((q) => summary.statusById[q.id] === 'wrong' || !!flags[q.id]).length;
    const canRetryWrong = retryCount > 0;

    return `
      <header class="page-header">
        <div>
          <h1 class="page-title">答题结果与答案对照</h1>
          <p class="page-desc">${escapeHtml(bank.title)} · 可直接核对下方「我的答题汇总」，或粘贴参考答案一键批改。</p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn-sm" data-copy-answers>${icons.copy}<span>复制我的答案</span></button>
          <button type="button" class="btn btn-sm" data-export-wrong>${icons.download}<span>导出错题/对照</span></button>
          <button type="button" class="btn btn-sm" data-reset-quiz>重新作答</button>
        </div>
      </header>

      <section class="metrics-strip" aria-label="作答统计">
        <div class="metric-cell">
          <div class="metric-label">已作答</div>
          <div class="metric-value tnum">${summary.answered} / ${summary.total}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">答对</div>
          <div class="metric-value is-ok tnum">${summary.correct}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">答错</div>
          <div class="metric-value is-err tnum">${summary.wrong}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">${summary.accuracy !== null ? '正确率' : '待自查'}</div>
          <div class="metric-value tnum">${summary.accuracy !== null ? `${summary.accuracy}%` : summary.ungraded}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-label">用时</div>
          <div class="metric-value tnum">${formatDuration(summary.durationSec)}</div>
        </div>
      </section>

      <section class="sheet my-answers-card" aria-label="我的答题汇总表">
        <div class="sheet-section">
          <div class="section-heading">
            <h2>我的答题汇总（点击题号定位逐题对照）</h2>
            <button type="button" class="btn btn-sm" data-toggle-key-box>
              ${this.keyInputOpen ? '收起答案录入' : '粘贴标准答案一键核对'}
            </button>
          </div>
          <div class="answer-matrix">
            ${questions
              .map((q, idx) => {
                const userAns = formatAnswerLabel(answers[q.id], q.type);
                const st = summary.statusById[q.id];
                const cls = st === 'correct' ? 'is-correct' : st === 'wrong' ? 'is-wrong' : '';
                return `
                  <a class="matrix-item ${cls}" href="#review-q-${q.id}">
                    <span class="matrix-num tnum">${idx + 1}.</span>
                    <span class="matrix-ans">${escapeHtml(userAns)}</span>
                  </a>
                `;
              })
              .join('')}
          </div>

          ${this.keyInputOpen ? `
            <div class="key-import-box">
              <div class="field-label">粘贴标准答案（例如：<code>1.C 2.B 3.对 4.错 5.ABC</code> 或 <code>1-5: CBADC</code>）</div>
              <div class="key-import-row">
                <input
                  type="text"
                  id="batch-key-input"
                  class="text-input"
                  placeholder="1.A 2.C 3.正确 4.错误 ..."
                  value="${escapeHtml(this.keyDraft)}"
                />
                <button type="button" class="btn btn-primary btn-sm" data-apply-key>匹配并核对</button>
              </div>
            </div>
          ` : ''}
        </div>
      </section>

      <div class="quiz-subbar">
        <div class="filter-tabs" role="group" aria-label="结果筛选">
          <button type="button" class="filter-tab tnum" aria-pressed="${reviewFilter === 'all'}" data-review-filter="all">全部 (${questions.length})</button>
          <button type="button" class="filter-tab tnum" aria-pressed="${reviewFilter === 'wrong'}" data-review-filter="wrong">仅看错题 (${wrongCount})</button>
          <button type="button" class="filter-tab tnum" aria-pressed="${reviewFilter === 'unanswered'}" data-review-filter="unanswered">未作答 (${unansweredCount})</button>
          <button type="button" class="filter-tab tnum" aria-pressed="${reviewFilter === 'flagged'}" data-review-filter="flagged">已标记 (${summary.flagged})</button>
        </div>
        ${canRetryWrong ? `<button type="button" class="btn btn-sm" data-retry-wrong>重练错题与标记</button>` : ''}
      </div>

      ${filtered.length === 0
        ? `<div class="sheet"><div class="sheet-section"><p class="page-desc">当前筛选条件下没有题目。</p></div></div>`
        : `<div class="question-list">${filtered
            .map((q) => this._renderReviewItem(q, questions.indexOf(q) + 1, answers[q.id], summary.statusById[q.id], !!flags[q.id], manualMarks[q.id]))
            .join('')}</div>`
      }

      <div class="lg-dock-wrap">
        <div class="lg-dock glass glass-text" data-refract="1.05" data-refract-bezel="14" data-refract-blur="8" role="region" aria-label="复盘操作栏">
          <button type="button" class="btn btn-ghost btn-sm btn-pill" data-back-quiz>返回继续修改</button>
          <span class="dock-sep" aria-hidden="true"></span>
          ${canRetryWrong
            ? `<button type="button" class="btn btn-primary btn-sm btn-pill" data-retry-wrong>重练错题 (${retryCount})</button>`
            : `<button type="button" class="btn btn-primary btn-sm btn-pill" data-reset-quiz>再刷一遍</button>`
          }
        </div>
      </div>
    `;
  }

  _renderReviewItem(q, num, userAns, status, flagged, manualMark) {
    const userLabel = formatAnswerLabel(userAns, q.type);
    const hasRef = Array.isArray(q.answer) && q.answer.length > 0;
    const refLabel = hasRef ? formatAnswerLabel(q.answer, q.type) : '题库未附答案';

    let statusTag = '<span class="tag">待对照</span>';
    if (status === 'correct') statusTag = '<span class="tag tag-ok">正确</span>';
    else if (status === 'wrong') statusTag = '<span class="tag tag-err">错误</span>';
    else if (status === 'unanswered') statusTag = '<span class="tag tag-warn">未作答</span>';

    const userValCls = status === 'correct' ? 'is-ok' : status === 'wrong' ? 'is-err' : '';

    const optionsHtml = q.options
      .map((opt) => {
        const picked = Array.isArray(userAns) && userAns.includes(opt.key);
        const isRef = hasRef && q.answer.includes(opt.key);
        let rowCls = '';
        let badge = '';

        if (hasRef) {
          if (isRef && picked) {
            rowCls = 'is-ref-correct';
            badge = '<span class="review-badge is-ok">你的选择 · 正确</span>';
          } else if (isRef) {
            rowCls = 'is-ref-correct';
            badge = '<span class="review-badge is-ok">参考答案</span>';
          } else if (picked) {
            rowCls = 'is-user-wrong';
            badge = '<span class="review-badge is-err">你的选择</span>';
          }
        } else if (picked) {
          rowCls = 'is-user-neutral';
          badge = '<span class="review-badge is-neutral">你的选择</span>';
        }

        const keyText = q.type === 'tf' ? (opt.key === 'T' ? '对' : '错') : opt.key;
        return `
          <div class="review-option ${rowCls}">
            <span class="opt-key">${escapeHtml(keyText)}</span>
            <span class="opt-text">${escapeHtml(opt.text)}</span>
            ${badge}
          </div>
        `;
      })
      .join('');

    return `
      <article class="q-block" id="review-q-${q.id}">
        <div class="q-head">
          <div class="q-meta">
            <span class="q-index tnum">第 ${num} 题</span>
            <span class="tag">${typeLabel(q.type)}</span>
            ${statusTag}
            ${flagged ? '<span class="tag tag-warn">已标记</span>' : ''}
          </div>
        </div>

        <p class="q-stem">${escapeHtml(q.stem)}</p>

        <div class="compare-strip">
          <span class="compare-pair">
            <span class="compare-label">你的答案：</span>
            <span class="compare-val ${userValCls}">${escapeHtml(userLabel)}</span>
          </span>
          <span class="compare-pair">
            <span class="compare-label">参考答案：</span>
            <span class="compare-val ${hasRef ? 'is-ok' : ''}">${escapeHtml(refLabel)}</span>
          </span>

          ${!hasRef ? `
            <div class="selfcheck-controls" role="group" aria-label="手动核对第 ${num} 题">
              <button type="button" class="btn btn-sm ${manualMark === 'correct' ? 'btn-primary' : ''}" data-manual-ok="${q.id}">
                ${icons.check}<span>对</span>
              </button>
              <button type="button" class="btn btn-sm ${manualMark === 'wrong' ? 'btn-danger' : ''}" data-manual-err="${q.id}">
                ${icons.cross}<span>错</span>
              </button>
            </div>
          ` : ''}
        </div>

        <div class="option-group ${q.type === 'tf' ? 'is-tf' : ''}">
          ${optionsHtml}
        </div>

        ${q.explanation ? `<div class="explanation-box"><strong>解析：</strong>${escapeHtml(q.explanation)}</div>` : ''}
      </article>
    `;
  }

  bind(container, rerender) {
    const goImport = container.querySelector('[data-go-import]');
    if (goImport) goImport.addEventListener('click', () => this.store.setView('import'));

    container.querySelectorAll('[data-review-filter]').forEach((btn) => {
      btn.addEventListener('click', () => this.store.setReviewFilter(btn.getAttribute('data-review-filter')));
    });

    container.querySelectorAll('[data-manual-ok]').forEach((btn) => {
      btn.addEventListener('click', () => this.store.setManualMark(btn.getAttribute('data-manual-ok'), 'correct'));
    });

    container.querySelectorAll('[data-manual-err]').forEach((btn) => {
      btn.addEventListener('click', () => this.store.setManualMark(btn.getAttribute('data-manual-err'), 'wrong'));
    });

    const toggleKeyBtn = container.querySelector('[data-toggle-key-box]');
    if (toggleKeyBtn) {
      toggleKeyBtn.addEventListener('click', () => {
        this.keyInputOpen = !this.keyInputOpen;
        rerender();
      });
    }

    const keyInput = container.querySelector('#batch-key-input');
    if (keyInput) {
      keyInput.addEventListener('input', () => {
        this.keyDraft = keyInput.value;
      });
    }

    const applyKeyBtn = container.querySelector('[data-apply-key]');
    if (applyKeyBtn) {
      applyKeyBtn.addEventListener('click', () => {
        const draft = this.keyDraft;
        const count = this.store.applyBatchAnswerKey(draft);
        if (count > 0) {
          this.keyDraft = '';
          this.keyInputOpen = false;
          rerender();
          this.notify(`已匹配 ${count} 道题的参考答案并完成核对`);
        } else {
          this.notify('未识别到匹配的题号与答案，请检查格式如 1.A 2.B 3.对');
        }
      });
    }

    const copyBtn = container.querySelector('[data-copy-answers]');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const bank = this.store.getActiveBank();
        if (!bank) return;
        const lines = bank.questions.map((q, idx) => {
          const mine = formatAnswerLabel(this.store.state.answers[q.id], q.type);
          const ref = q.answer ? `（参考：${formatAnswerLabel(q.answer, q.type)}）` : '';
          return `${idx + 1}. ${mine}${ref}`;
        });
        try {
          await navigator.clipboard.writeText(lines.join('\n'));
          this.notify('已复制我的答题汇总到剪贴板');
        } catch {
          this.notify('复制失败，请手动选中复制');
        }
      });
    }

    const exportBtn = container.querySelector('[data-export-wrong]');
    if (exportBtn) {
      exportBtn.addEventListener('click', () => this._exportReviewMarkdown());
    }

    container.querySelectorAll('[data-reset-quiz]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.store.resetAttempt();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    container.querySelectorAll('[data-retry-wrong]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ok = this.store.retryWrongOrFlagged();
        if (ok) {
          this.notify('已生成错题与标记专项重练卷');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });

    const backQuiz = container.querySelector('[data-back-quiz]');
    if (backQuiz) {
      backQuiz.addEventListener('click', () => this.store.setView('quiz'));
    }
  }

  _exportReviewMarkdown() {
    const bank = this.store.getActiveBank();
    if (!bank) return;
    const summary = this.store.getReviewSummary();
    const lines = [
      `# ${bank.title} — 答题对照记录`,
      '',
      `- 总题数：${summary.total}，已作答：${summary.answered}，答对：${summary.correct}，答错：${summary.wrong}`,
      ''
    ];

    bank.questions.forEach((q, idx) => {
      const st = summary.statusById[q.id];
      const mine = formatAnswerLabel(this.store.state.answers[q.id], q.type);
      const ref = q.answer ? formatAnswerLabel(q.answer, q.type) : '无';
      lines.push(`## ${idx + 1}. [${typeLabel(q.type)}] ${q.stem}`);
      q.options.forEach((o) => {
        const k = q.type === 'tf' ? (o.key === 'T' ? '对' : '错') : o.key;
        lines.push(`- ${k}. ${o.text}`);
      });
      lines.push(`- 你的答案：${mine} | 参考答案：${ref} | 状态：${st}`);
      if (q.explanation) lines.push(`- 解析：${q.explanation}`);
      lines.push('');
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bank.title}-答题对照.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.notify('已导出 Markdown 对照记录');
  }
}
