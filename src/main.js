/**
 * QuizLens Main Application Bootstrap.
 */

import { store } from './state/store.js';
import { icons } from './ui/icons.js';
import { ImportController } from './ui/importView.js';
import { QuizController } from './ui/quizView.js';
import { ReviewController } from './ui/reviewView.js';
import { initLiquidGlass, refreshLiquidGlass, syncSegmentedThumbs } from './ui/refraction.js';

const rootEl = document.getElementById('app-main');
const navSegEl = document.getElementById('nav-segmented');
const themeBtn = document.getElementById('theme-toggle');
const toastEl = document.getElementById('toast');
const brandBtn = document.getElementById('brand-home');

let toastTimer = null;

function notify(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, 2600);
}

const importCtrl = new ImportController(store, notify);
const quizCtrl = new QuizController(store, notify);
const reviewCtrl = new ReviewController(store, notify);

function applyTheme(theme) {
  const doc = document.documentElement;
  if (theme === 'light' || theme === 'dark') {
    doc.setAttribute('data-theme', theme);
  } else {
    doc.removeAttribute('data-theme');
  }
  const isDark =
    theme === 'dark' ||
    (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  if (themeBtn) {
    themeBtn.innerHTML = isDark ? icons.sun : icons.moon;
    themeBtn.setAttribute('aria-label', isDark ? '切换为浅色主题' : '切换为深色主题');
    themeBtn.setAttribute('title', isDark ? '切换为浅色主题' : '切换为深色主题');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]:not([media])') ||
    document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', isDark ? '#151715' : '#EAE6DC');
  }
}

function updateTopNav() {
  const { view } = store.state;
  const hasBank = !!store.getActiveBank();
  if (!navSegEl) return;

  navSegEl.querySelectorAll('button[data-nav]').forEach((btn) => {
    const target = btn.getAttribute('data-nav');
    btn.setAttribute('aria-selected', String(view === target));
    btn.disabled = target !== 'import' && !hasBank;
  });

  requestAnimationFrame(() => syncSegmentedThumbs(document));
}

function renderApp() {
  applyTheme(store.state.theme);
  updateTopNav();

  const view = store.state.view;
  if (view === 'import') {
    rootEl.innerHTML = importCtrl.render();
    importCtrl.bind(rootEl, renderApp);
  } else if (view === 'quiz') {
    rootEl.innerHTML = quizCtrl.render();
    quizCtrl.bind(rootEl, renderApp);
  } else {
    rootEl.innerHTML = reviewCtrl.render();
    reviewCtrl.bind(rootEl, renderApp);
  }

  requestAnimationFrame(() => {
    syncSegmentedThumbs(document);
    refreshLiquidGlass();
  });
}

// Top navigation segmented control
if (navSegEl) {
  navSegEl.querySelectorAll('button[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav');
      if (target === 'review' && !store.state.finishedAt) {
        store.submitQuiz();
      } else {
        store.setView(target);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

if (brandBtn) {
  brandBtn.addEventListener('click', () => {
    store.setView('import');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

if (themeBtn) {
  themeBtn.addEventListener('click', () => {
    const cur = store.state.theme;
    const isDarkNow =
      cur === 'dark' ||
      (cur === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    store.setTheme(isDarkNow ? 'light' : 'dark');
  });
}

// Keyboard shortcuts in Focus Quiz Mode
document.addEventListener('keydown', (e) => {
  if (store.state.view !== 'quiz' || store.state.quizMode !== 'focus') return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  const filtered = store.getFilteredQuizQuestions();
  if (!filtered.length) return;
  const idx = Math.max(0, Math.min(store.state.currentIndex, filtered.length - 1));
  const q = filtered[idx];
  if (!q) return;

  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    store.setCurrentIndex(idx - 1);
    return;
  }
  if (e.key === 'ArrowRight') {
    e.preventDefault();
    store.setCurrentIndex(idx + 1);
    return;
  }
  const upper = e.key.toUpperCase();
  if (upper === 'F' && q.type !== 'tf') {
    e.preventDefault();
    store.toggleFlag(q.id);
    return;
  }

  if (q.type === 'tf') {
    if (e.key === '1' || upper === 'T') {
      e.preventDefault();
      store.selectOption(q.id, 'T', 'tf');
    } else if (e.key === '2' || upper === 'F') {
      e.preventDefault();
      store.selectOption(q.id, 'F', 'tf');
    }
    return;
  }

  // Choice shortcuts: 1-8 or A-H
  if (/^[1-8]$/.test(e.key)) {
    const opt = q.options[parseInt(e.key, 10) - 1];
    if (opt) {
      e.preventDefault();
      store.selectOption(q.id, opt.key, q.type);
    }
  } else if (/^[A-H]$/.test(upper)) {
    const opt = q.options.find((o) => o.key === upper);
    if (opt) {
      e.preventDefault();
      store.selectOption(q.id, opt.key, q.type);
    }
  }
});

window.addEventListener('resize', () => {
  syncSegmentedThumbs(document);
  refreshLiquidGlass();
});

store.subscribe(renderApp);
renderApp();
initLiquidGlass();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
