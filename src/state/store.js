/**
 * Application state store with localStorage persistence.
 * Keeps imported question banks, active quiz answers, flags, manual self-checks,
 * timer, and theme preferences locally in the user's browser.
 */

import { computeBankStats, isAnswerCorrect, parseAnswerKeyText } from '../parser/questionParser.js';

const STORAGE_KEY = 'quizlens_state_v1';

function createInitialState() {
  return {
    view: 'import', // 'import' | 'quiz' | 'review'
    theme: 'auto', // 'auto' | 'light' | 'dark'
    quizMode: 'sheet', // 'sheet' | 'focus'
    currentIndex: 0,
    banks: [],
    activeBankId: null,
    // Current attempt state keyed by questionId
    answers: {}, // { [qId]: string[] }
    flags: {}, // { [qId]: boolean }
    manualMarks: {}, // { [qId]: 'correct' | 'wrong' } for questions without reference answers
    startedAt: null,
    finishedAt: null,
    reviewFilter: 'all', // 'all' | 'wrong' | 'unanswered' | 'flagged'
    quizFilter: 'all' // 'all' | 'choice' | 'tf'
  };
}

class QuizStore {
  constructor() {
    this.state = this._load();
    this.listeners = new Set();
  }

  _load() {
    const base = createInitialState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const saved = JSON.parse(raw);
      return {
        ...base,
        ...saved,
        // Ensure valid view if no bank exists
        view: saved.activeBankId && Array.isArray(saved.banks) && saved.banks.some((b) => b.id === saved.activeBankId)
          ? (saved.view || 'import')
          : 'import'
      };
    } catch {
      return base;
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota errors silently
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    this._save();
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  getActiveBank() {
    return this.state.banks.find((b) => b.id === this.state.activeBankId) || null;
  }

  setView(view) {
    if (view !== 'import' && !this.getActiveBank()) return;
    this.state.view = view;
    if (view === 'quiz' && !this.state.startedAt) {
      this.state.startedAt = Date.now();
    }
    this.emit();
  }

  setTheme(theme) {
    this.state.theme = theme;
    this.emit();
  }

  setQuizMode(mode) {
    this.state.quizMode = mode;
    this.emit();
  }

  setQuizFilter(filter) {
    this.state.quizFilter = filter;
    this.state.currentIndex = 0;
    this.emit();
  }

  setReviewFilter(filter) {
    this.state.reviewFilter = filter;
    this.emit();
  }

  setCurrentIndex(idx) {
    const bank = this.getActiveBank();
    if (!bank) return;
    const max = Math.max(0, bank.questions.length - 1);
    this.state.currentIndex = Math.max(0, Math.min(idx, max));
    this.emit();
  }

  addBank({ title, questions, sourceName = '' }) {
    const bank = {
      id: `bank_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: (title || sourceName || '未命名题库').trim(),
      createdAt: Date.now(),
      questions
    };
    this.state.banks.unshift(bank);
    this.selectBank(bank.id, { resetAttempt: true, goToQuiz: true });
    return bank;
  }

  selectBank(bankId, { resetAttempt = true, goToQuiz = false } = {}) {
    const exists = this.state.banks.some((b) => b.id === bankId);
    if (!exists) return;
    this.state.activeBankId = bankId;
    if (resetAttempt) {
      this.state.answers = {};
      this.state.flags = {};
      this.state.manualMarks = {};
      this.state.currentIndex = 0;
      this.state.startedAt = Date.now();
      this.state.finishedAt = null;
      this.state.reviewFilter = 'all';
      this.state.quizFilter = 'all';
    }
    if (goToQuiz) {
      this.state.view = 'quiz';
    }
    this.emit();
  }

  deleteBank(bankId) {
    this.state.banks = this.state.banks.filter((b) => b.id !== bankId);
    if (this.state.activeBankId === bankId) {
      const next = this.state.banks[0];
      if (next) {
        this.selectBank(next.id, { resetAttempt: true, goToQuiz: false });
      } else {
        this.state.activeBankId = null;
        this.state.answers = {};
        this.state.flags = {};
        this.state.manualMarks = {};
        this.state.view = 'import';
        this.emit();
      }
    } else {
      this.emit();
    }
  }

  selectOption(questionId, optionKey, questionType) {
    const prev = this.state.answers[questionId] || [];
    if (questionType === 'multiple') {
      const set = new Set(prev);
      if (set.has(optionKey)) set.delete(optionKey);
      else set.add(optionKey);
      const next = Array.from(set).sort();
      if (next.length === 0) {
        delete this.state.answers[questionId];
      } else {
        this.state.answers[questionId] = next;
      }
    } else {
      // Single choice or True/False
      this.state.answers[questionId] = [optionKey];
    }
    this.emit();
  }

  toggleFlag(questionId) {
    if (this.state.flags[questionId]) {
      delete this.state.flags[questionId];
    } else {
      this.state.flags[questionId] = true;
    }
    this.emit();
  }

  setManualMark(questionId, mark) {
    if (this.state.manualMarks[questionId] === mark) {
      delete this.state.manualMarks[questionId];
    } else {
      this.state.manualMarks[questionId] = mark;
    }
    this.emit();
  }

  setQuestionReferenceAnswer(questionId, answerArr) {
    const bank = this.getActiveBank();
    if (!bank) return;
    const q = bank.questions.find((item) => item.id === questionId);
    if (!q) return;
    q.answer = answerArr && answerArr.length > 0 ? answerArr : null;
    if (q.type !== 'tf' && q.answer && q.answer.length > 1) {
      q.type = 'multiple';
    }
    this.emit();
  }

  applyBatchAnswerKey(rawKeyText) {
    const bank = this.getActiveBank();
    if (!bank) return 0;
    const keyMap = parseAnswerKeyText(rawKeyText);
    let updated = 0;
    bank.questions.forEach((q, idx) => {
      const parsed = keyMap.get(q.sourceNumber) || keyMap.get(idx + 1);
      if (!parsed) return;
      if (q.type === 'tf' && parsed.kind === 'tf') {
        q.answer = parsed.value;
        updated++;
      } else if (q.type !== 'tf' && parsed.kind === 'choice') {
        q.answer = parsed.value;
        if (parsed.value.length > 1) q.type = 'multiple';
        updated++;
      }
    });
    if (updated > 0) this.emit();
    return updated;
  }

  submitQuiz() {
    this.state.finishedAt = Date.now();
    this.state.view = 'review';
    this.state.reviewFilter = 'all';
    this.emit();
  }

  resetAttempt() {
    this.state.answers = {};
    this.state.flags = {};
    this.state.manualMarks = {};
    this.state.currentIndex = 0;
    this.state.startedAt = Date.now();
    this.state.finishedAt = null;
    this.state.view = 'quiz';
    this.emit();
  }

  retryWrongOrFlagged() {
    const bank = this.getActiveBank();
    if (!bank) return false;
    const summary = this.getReviewSummary();
    const targets = bank.questions.filter((q) => {
      const status = summary.statusById[q.id];
      return status === 'wrong' || this.state.flags[q.id];
    });
    if (targets.length === 0) return false;

    const cloned = targets.map((q, idx) => ({
      ...q,
      id: `q_retry_${idx}_${Math.random().toString(36).slice(2, 7)}`,
      options: q.options.map((o) => ({ ...o })),
      answer: q.answer ? [...q.answer] : null
    }));

    this.addBank({
      title: `${bank.title}（错题/标记重练）`,
      questions: cloned
    });
    return true;
  }

  getFilteredQuizQuestions() {
    const bank = this.getActiveBank();
    if (!bank) return [];
    const f = this.state.quizFilter;
    if (f === 'choice') return bank.questions.filter((q) => q.type !== 'tf');
    if (f === 'tf') return bank.questions.filter((q) => q.type === 'tf');
    return bank.questions;
  }

  getReviewSummary() {
    const bank = this.getActiveBank();
    if (!bank) {
      return {
        total: 0,
        answered: 0,
        correct: 0,
        wrong: 0,
        ungraded: 0,
        flagged: 0,
        accuracy: null,
        durationSec: 0,
        statusById: {},
        bankStats: computeBankStats([])
      };
    }

    let answered = 0;
    let correct = 0;
    let wrong = 0;
    let ungraded = 0;
    let flagged = 0;
    const statusById = {};

    for (const q of bank.questions) {
      const userAns = this.state.answers[q.id];
      const hasAns = Array.isArray(userAns) && userAns.length > 0;
      if (hasAns) answered++;
      if (this.state.flags[q.id]) flagged++;

      const autoResult = isAnswerCorrect(userAns, q.answer);
      if (autoResult === true) {
        correct++;
        statusById[q.id] = 'correct';
      } else if (autoResult === false) {
        if (hasAns) {
          wrong++;
          statusById[q.id] = 'wrong';
        } else {
          statusById[q.id] = 'unanswered';
        }
      } else {
        // No reference answer: check manual self-mark
        const manual = this.state.manualMarks[q.id];
        if (manual === 'correct') {
          correct++;
          statusById[q.id] = 'correct';
        } else if (manual === 'wrong') {
          wrong++;
          statusById[q.id] = 'wrong';
        } else {
          ungraded++;
          statusById[q.id] = hasAns ? 'selfcheck' : 'unanswered';
        }
      }
    }

    const gradedTotal = correct + wrong;
    const accuracy = gradedTotal > 0 ? Math.round((correct / gradedTotal) * 100) : null;
    const end = this.state.finishedAt || Date.now();
    const durationSec = this.state.startedAt ? Math.max(1, Math.round((end - this.state.startedAt) / 1000)) : 0;

    return {
      total: bank.questions.length,
      answered,
      correct,
      wrong,
      ungraded,
      flagged,
      accuracy,
      durationSec,
      statusById,
      bankStats: computeBankStats(bank.questions)
    };
  }
}

export const store = new QuizStore();
