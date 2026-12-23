/**
 * Interactive Quiz Practice View.
 * Supports:
 * - Full Sheet mode (scrolls smoothly beneath top/bottom Apple Liquid Glass chrome)
 * - Focus mode (one question at a time with keyboard shortcuts)
 * - True / False, Single Choice, and Multiple Choice questions
 * - Floating Liquid Glass bottom dock & Answer Sheet popover
 */

import { computeBankStats } from '../parser/questionParser.js';
import { escapeHtml, typeLabel } from './importView.js';
import { icons } from './icons.js';

export class QuizController {
  constructor(store, notify) {
    this.store = store;
    this.notify = notify;
    this.sheetOpen = false;
  }

  render() {
    const bank = this.store.getActiveBank();
    if (!bank) {
      return `
        <div class="sheet">
          <div class="sheet-section">
            <h1 class="page-title">还没有可作答的题库</h1>
            <p class="page-desc">请先导入 Word 文档或粘贴题目文本。</p>
            <div style="margin-top:16px">
              <button type="button" class="btn btn-primary" data-go-import>前往导入</button>
            </div>
          </div>
        </div>
      `;
    }

    const { quizMode, quizFilter, answers, flags, currentIndex } = this.store.state;
    const allQuestions = bank.questions;
    const filtered = this.store.getFilteredQuizQuestions();
    const stats = computeBankStats(allQuestions);
    const answeredCount = allQuestions.filter((q) => (answers[q.id] || []).length > 0).length;
    const pct = allQuestions.length ? Math.round((answeredCount / allQuestions.length) * 100) : 0;
    const safeIdx = Math.max(0, Math.min(currentIndex, Math.max(0, filtered.length - 1)));

    const choiceCount = stats.single + stats.multiple;

    return `
      <header class="page-header">
        <div>
          <h1 class="page-title">${escapeHtml(bank.title)}</h1>
          <p class="page-desc tnum">共 ${stats.total} 题（选择题 ${choiceCount} · 判断题 ${stats.tf}），点击选项作答，完成后点击底部「交卷对照」查看自己的答案。</p>
        </div>
        <div class="header-actions">
          <div class="segmented" role="tablist" aria-label="答题布局">
            <span class="segmented-thumb" aria-hidden="true"></span>
            <button type="button" role="tab" aria-selected="${quizMode === 'sheet'}" data-quiz-mode="sheet">整卷模式</button>
            <button type="button" role="tab" aria-selected="${quizMode === 'focus'}" data-quiz-mode="focus">逐题模式</button>
          </div>
        </div>
      </header>

      <div class="quiz-subbar">
        <div class="filter-tabs" role="group" aria-label="题型筛选">
          <button type="button" class="filter-tab tnum" aria-pressed="${quizFilter === 'all'}" data-quiz-filter="all">全部 (${stats.total})</button>
          <button type="button" class="filter-tab tnum" aria-pressed="${quizFilter === 'choice'}" data-quiz-filter="choice">选择题 (${choiceCount})</button>
          <button type="button" class="filter-tab tnum" aria-pressed="${quizFilter === 'tf'}" data-quiz-filter="tf">判断题 (${stats.tf})</button>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" data-quiz-reset>清空已选</button>
      </div>

      ${filtered.length === 0
        ? `<div class="sheet"><div class="sheet-section"><p class="page-desc">当前筛选分类下没有题目。</p></div></div>`
        : quizMode === 'focus'
          ? this._renderFocusQuestion(filtered[safeIdx], safeIdx, filtered.length, allQuestions)
          : this._renderSheetQuestions(filtered, allQuestions)
      }

      ${this.sheetOpen ? this._renderAnswerSheetPopover(allQuestions, answers, flags) : ''}

      <div class="lg-dock-wrap">
        <div class="lg-dock glass glass-text" data-refract="1.05" data-refract-bezel="14" data-refract-blur="8" role="region" aria-label="答题控制栏">
          <div class="dock-progress tnum">
            <span>已答 ${answeredCount} / ${allQuestions.length}</span>
            <span class="dock-track" aria-hidden="true"><span class="dock-fill" style="width:${pct}%"></span></span>
          </div>
          <span class="dock-sep" aria-hidden="true"></span>
          <button type="button" class="btn btn-ghost btn-sm btn-pill" data-toggle-sheet aria-expanded="${this.sheetOpen}">
            ${icons.grid}<span>答题卡</span>
          </button>
          <button type="button" class="btn btn-primary btn-sm btn-pill" data-submit-quiz>
            交卷对照
          </button>
        </div>
      </div>
    `;
  }

  _renderSheetQuestions(questions, allQuestions) {
    const blocks = questions.map((q) => {
      const globalNum = allQuestions.indexOf(q) + 1;
      return this._renderQuestionBlock(q, globalNum);
    });
    return `<div class="question-list">${blocks.join('')}</div>`;
  }

  _renderFocusQuestion(q, idx, total, allQuestions) {
    const globalNum = allQuestions.indexOf(q) + 1;
    return `
      <div class="question-list" id="focus-swipe-area">
        ${this._renderQuestionBlock(q, globalNum)}
        <div class="focus-nav">
          <button type="button" class="btn btn-sm" data-focus-prev ${idx === 0 ? 'disabled' : ''}>${icons.chevronLeft}<span>上一题</span></button>
          <span class="kbd-hint tnum">第 ${idx + 1} / ${total} 题 · 快捷键：A-D 或 1-4 选择，← / → 切题，F 标记</span>
          <span class="kbd-hint-mobile tnum">${idx + 1} / ${total} · 左右滑切题</span>
          <button type="button" class="btn btn-sm" data-focus-next ${idx >= total - 1 ? 'disabled' : ''}><span>下一题</span>${icons.chevronRight}</button>
        </div>
      </div>
    `;
  }

  _renderQuestionBlock(q, displayNum) {
    const selected = this.store.state.answers[q.id] || [];
    const flagged = !!this.store.state.flags[q.id];
    const isMulti = q.type === 'multiple';
    const isTf = q.type === 'tf';

    const optsHtml = q.options
      .map((opt) => {
        const checked = selected.includes(opt.key);
        const badgeText = isTf ? (opt.key === 'T' ? '对' : '错') : opt.key;
        return `
          <button
            type="button"
            class="option-btn"
            role="${isMulti ? 'checkbox' : 'radio'}"
            aria-checked="${checked}"
            data-q-id="${q.id}"
            data-q-type="${q.type}"
            data-opt-key="${opt.key}"
          >
            <span class="opt-key">${escapeHtml(badgeText)}</span>
            <span class="opt-text">${escapeHtml(opt.text)}</span>
          </button>
        `;
      })
      .join('');

    return `
      <article class="q-block" id="q-card-${q.id}">
        <div class="q-head">
          <div class="q-meta">
            <span class="q-index tnum">第 ${displayNum} 题</span>
            <span class="tag">${typeLabel(q.type)}</span>
            ${isMulti ? '<span class="tag">可多选</span>' : ''}
          </div>
          <button
            type="button"
            class="flag-btn"
            aria-pressed="${flagged}"
            data-flag-id="${q.id}"
            title="标记不确定的题目"
          >
            ${icons.flag}<span>${flagged ? '已标记' : '标记'}</span>
          </button>
        </div>
        <p class="q-stem">${escapeHtml(q.stem)}</p>
        <div class="option-group ${isTf ? 'is-tf' : ''}" role="${isMulti ? 'group' : 'radiogroup'}" aria-label="第 ${displayNum} 题选项">
          ${optsHtml}
        </div>
      </article>
    `;
  }

  _renderAnswerSheetPopover(allQuestions, answers, flags) {
    const cells = allQuestions
      .map((q, idx) => {
        const isAnswered = (answers[q.id] || []).length > 0;
        const isFlagged = !!flags[q.id];
        const isCurrent = this.store.state.quizMode === 'focus' && idx === this.store.state.currentIndex;
        const cls = [
          'sheet-cell',
          'tnum',
          isAnswered ? 'is-answered' : '',
          isFlagged ? 'is-flagged' : '',
          isCurrent ? 'is-current' : ''
        ]
          .filter(Boolean)
          .join(' ');
        return `<button type="button" class="${cls}" data-jump-idx="${idx}" data-jump-id="${q.id}" aria-label="跳转到第 ${idx + 1} 题">${idx + 1}</button>`;
      })
      .join('');

    return `
      <div class="sheet-popover glass glass-text" data-refract="0.9" data-refract-bezel="14" data-refract-blur="10" role="dialog" aria-label="答题卡">
        <div class="sheet-popover-head">
          <span class="sheet-popover-title">答题卡（点题号跳转，黄点为已标记）</span>
          <button type="button" class="btn btn-ghost btn-sm" data-close-sheet>关闭</button>
        </div>
        <div class="sheet-grid">${cells}</div>
      </div>
    `;
  }

  bind(container, rerender) {
    const goImport = container.querySelector('[data-go-import]');
    if (goImport) {
      goImport.addEventListener('click', () => this.store.setView('import'));
    }

    container.querySelectorAll('[data-quiz-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sheetOpen = false;
        this.store.setQuizMode(btn.getAttribute('data-quiz-mode'));
      });
    });

    container.querySelectorAll('[data-quiz-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.store.setQuizFilter(btn.getAttribute('data-quiz-filter'));
      });
    });

    const resetBtn = container.querySelector('[data-quiz-reset]');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        this.store.resetAttempt();
        this.notify('已清空当前作答记录');
      });
    }

    container.querySelectorAll('[data-opt-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qId = btn.getAttribute('data-q-id');
        const qType = btn.getAttribute('data-q-type');
        const key = btn.getAttribute('data-opt-key');
        this.store.selectOption(qId, key, qType);
      });
    });

    container.querySelectorAll('[data-flag-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.store.toggleFlag(btn.getAttribute('data-flag-id'));
      });
    });

    const prevBtn = container.querySelector('[data-focus-prev]');
    const nextBtn = container.querySelector('[data-focus-next]');
    if (prevBtn) prevBtn.addEventListener('click', () => this.store.setCurrentIndex(this.store.state.currentIndex - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => this.store.setCurrentIndex(this.store.state.currentIndex + 1));

    // Touch swipe left/right in Focus Mode for mobile navigation
    const swipeArea = container.querySelector('#focus-swipe-area');
    if (swipeArea) {
      let startX = 0;
      let startY = 0;
      swipeArea.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
      }, { passive: true });
      swipeArea.addEventListener('touchend', (e) => {
        if (!e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          const total = this.store.getFilteredQuizQuestions().length;
          const cur = this.store.state.currentIndex;
          if (dx < 0 && cur < total - 1) this.store.setCurrentIndex(cur + 1);
          else if (dx > 0 && cur > 0) this.store.setCurrentIndex(cur - 1);
        }
      }, { passive: true });
    }

    const toggleSheet = container.querySelector('[data-toggle-sheet]');
    if (toggleSheet) {
      toggleSheet.addEventListener('click', () => {
        this.sheetOpen = !this.sheetOpen;
        rerender();
      });
    }

    const closeSheet = container.querySelector('[data-close-sheet]');
    if (closeSheet) {
      closeSheet.addEventListener('click', () => {
        this.sheetOpen = false;
        rerender();
      });
    }

    container.querySelectorAll('[data-jump-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-jump-idx'), 10);
        const qId = btn.getAttribute('data-jump-id');
        this.sheetOpen = false;
        if (this.store.state.quizFilter !== 'all') {
          this.store.state.quizFilter = 'all';
        }
        if (this.store.state.quizMode === 'focus') {
          this.store.setCurrentIndex(idx);
        } else {
          rerender();
          requestAnimationFrame(() => {
            const target = document.getElementById(`q-card-${qId}`);
            if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
      });
    });

    const submitBtn = container.querySelector('[data-submit-quiz]');
    if (submitBtn) {
      submitBtn.addEventListener('click', () => {
        this.sheetOpen = false;
        this.store.submitQuiz();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
  }
}
