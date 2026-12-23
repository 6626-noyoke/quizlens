/**
 * Apple Liquid Glass SVG rim refraction & pointer-tracking optical specular sheen.
 * Adapted for ES Modules from xenitV1/liquid-glass-skill (MIT License).
 *
 * Uses a rounded-rectangle Signed Distance Field displacement map inside an
 * SVG <feDisplacementMap> backdrop-filter on Chromium engines so scrolling
 * question text visibly bends and stretches along the glass bezel rim while
 * keeping the center readable. Falls back cleanly to standard blur glass on
 * Safari/Firefox and opaque fill under prefers-reduced-transparency.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
let filterCounter = 0;
let defsNode = null;
const observed = new WeakMap();

function isChromium() {
  const brands = navigator.userAgentData && navigator.userAgentData.brands;
  if (brands && brands.some((b) => /Chromium/.test(b.brand))) return true;
  const ua = navigator.userAgent;
  return /Chrome\/\d+/.test(ua) && !/Firefox|FxiOS|EdgiOS|CriOS/.test(ua);
}

function reducedTransparency() {
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

function backdropRefractionSupported() {
  if (!isChromium()) return false;
  if (!window.CSS || !CSS.supports('backdrop-filter', 'url(#a)')) return false;
  return !reducedTransparency();
}

function ensureDefs() {
  if (defsNode && defsNode.isConnected) return defsNode;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defsNode = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defsNode);
  document.body.appendChild(svg);
  return defsNode;
}

function roundedRectField(x, y, hw, hh, r) {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const qx = ax - (hw - r);
  const qy = ay - (hh - r);
  const sx = x < 0 ? -1 : 1;
  const sy = y < 0 ? -1 : 1;

  if (qx > 0 && qy > 0) {
    const len = Math.sqrt(qx * qx + qy * qy) || 1;
    return { d: len - r, nx: (qx / len) * sx, ny: (qy / len) * sy };
  }
  if (qx > qy) {
    return { d: qx - r, nx: sx, ny: 0 };
  }
  return { d: qy - r, nx: 0, ny: sy };
}

function buildDisplacementMap(w, h, radius, bezel) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const hw = w / 2;
  const hh = h / 2;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = px + 0.5 - hw;
      const y = py + 0.5 - hh;
      const f = roundedRectField(x, y, hw, hh, radius);
      const inside = -f.d;
      let vx = 0;
      let vy = 0;
      if (inside < bezel && inside > -1) {
        const t = 1 - Math.max(0, inside) / bezel;
        let m = t * t * (3 - 2 * t);
        m = Math.pow(m, 1.55);
        vx = -f.nx * m;
        vy = -f.ny * m;
      }
      const i = (py * w + px) * 4;
      data[i] = Math.round(128 + Math.max(-1, Math.min(1, vx)) * 127);
      data[i + 1] = Math.round(128 + Math.max(-1, Math.min(1, vy)) * 127);
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function readNum(el, attr, fallback) {
  const v = parseFloat(el.getAttribute(attr));
  return Number.isFinite(v) ? v : fallback;
}

function applyRefraction(el) {
  const rect = el.getBoundingClientRect();
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (w < 12 || h < 12) return;

  const cs = getComputedStyle(el);
  const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, w / 2, h / 2);
  const strength = Math.max(0, Math.min(2, readNum(el, 'data-refract', 1)));
  const bezel = Math.min(
    readNum(el, 'data-refract-bezel', Math.max(9, Math.min(18, radius * 0.45 || 12))),
    Math.min(w, h) * 0.32
  );
  const blur = readNum(el, 'data-refract-blur', 9);
  const dispersion = Math.max(0, Math.min(0.15, readNum(el, 'data-refract-dispersion', 0.035)));
  const scale = Math.round(bezel * 1.15 * strength);

  const key = `${w}|${h}|${radius}|${bezel}|${scale}|${blur}|${dispersion}`;
  const prev = observed.get(el);
  if (prev && prev.key === key) return;

  const id = prev ? prev.id : `ql-refract-${++filterCounter}`;
  const existing = document.getElementById(id);
  if (existing) existing.remove();

  const filter = document.createElementNS(SVG_NS, 'filter');
  filter.setAttribute('id', id);
  filter.setAttribute('x', '0');
  filter.setAttribute('y', '0');
  filter.setAttribute('width', String(w));
  filter.setAttribute('height', String(h));
  filter.setAttribute('filterUnits', 'userSpaceOnUse');
  filter.setAttribute('color-interpolation-filters', 'sRGB');

  const node = (tag, attrs) => {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      n.setAttribute(k, String(v));
    }
    filter.appendChild(n);
    return n;
  };

  node('feImage', {
    href: buildDisplacementMap(w, h, radius, bezel),
    x: 0,
    y: 0,
    width: w,
    height: h,
    preserveAspectRatio: 'none',
    result: 'raw'
  });

  node('feGaussianBlur', {
    in: 'raw',
    stdDeviation: Math.max(1.4, bezel * 0.24).toFixed(1),
    result: 'map'
  });

  if (dispersion > 0) {
    const channels = [
      { c: 'r', s: scale, m: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0' },
      { c: 'g', s: scale * (1 - dispersion), m: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0' },
      { c: 'b', s: scale * (1 - 2 * dispersion), m: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0' }
    ];
    for (const ch of channels) {
      node('feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'map',
        scale: ch.s.toFixed(2),
        xChannelSelector: 'R',
        yChannelSelector: 'G',
        result: `d${ch.c}`
      });
      node('feColorMatrix', {
        in: `d${ch.c}`,
        type: 'matrix',
        values: ch.m,
        result: ch.c
      });
    }
    node('feComposite', { in: 'r', in2: 'g', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rg' });
    node('feComposite', { in: 'rg', in2: 'b', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0 });
  } else {
    node('feDisplacementMap', {
      in: 'SourceGraphic',
      in2: 'map',
      scale,
      xChannelSelector: 'R',
      yChannelSelector: 'G'
    });
  }

  ensureDefs().appendChild(filter);

  const filterValue = `url(#${id}) blur(${blur}px) saturate(165%)`;
  el.style.setProperty('backdrop-filter', filterValue);
  el.style.setProperty('-webkit-backdrop-filter', filterValue);
  el.classList.add('is-refracting');
  observed.set(el, { key, id });
}

function clearRefraction(el) {
  const prev = observed.get(el);
  if (!prev) return;
  const f = document.getElementById(prev.id);
  if (f) f.remove();
  el.style.removeProperty('backdrop-filter');
  el.style.removeProperty('-webkit-backdrop-filter');
  el.classList.remove('is-refracting');
  observed.delete(el);
}

const resizeObserver = typeof ResizeObserver === 'function'
  ? new ResizeObserver((entries) => {
      if (!backdropRefractionSupported()) return;
      for (const entry of entries) {
        applyRefraction(entry.target);
      }
    })
  : null;

/**
 * Attaches restrained pointer-tracking optical rim highlight to .glass chrome.
 */
function bindLiquidSpecular(el) {
  if (el.dataset.specularBound) return;
  el.dataset.specularBound = '1';

  el.addEventListener('pointermove', (e) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    el.style.setProperty('--mx', `${px.toFixed(1)}%`);
    el.style.setProperty('--my', `${py.toFixed(1)}%`);
  });

  el.addEventListener('pointerleave', () => {
    el.style.removeProperty('--mx');
    el.style.removeProperty('--my');
  });
}

export function refreshLiquidGlass() {
  const supported = backdropRefractionSupported();
  const els = document.querySelectorAll('[data-refract]');
  for (const el of els) {
    bindLiquidSpecular(el);
    if (supported) {
      applyRefraction(el);
      if (resizeObserver) resizeObserver.observe(el);
    } else {
      clearRefraction(el);
      if (resizeObserver) resizeObserver.unobserve(el);
    }
  }
}

export function initLiquidGlass() {
  refreshLiquidGlass();
  const mq = window.matchMedia('(prefers-reduced-transparency: reduce)');
  if (mq.addEventListener) {
    mq.addEventListener('change', refreshLiquidGlass);
  }
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(refreshLiquidGlass);
  }
}

/**
 * Updates the sliding pill thumb position inside any `.segmented` container.
 */
export function syncSegmentedThumbs(root = document) {
  const containers = root.querySelectorAll('.segmented');
  for (const seg of containers) {
    const thumb = seg.querySelector('.segmented-thumb');
    const active = seg.querySelector('button[aria-selected="true"]');
    if (!thumb || !active) continue;
    const segRect = seg.getBoundingClientRect();
    const btnRect = active.getBoundingClientRect();
    if (!btnRect.width) continue;
    const offsetX = btnRect.left - segRect.left - 3;
    thumb.style.width = `${btnRect.width}px`;
    thumb.style.transform = `translateX(${offsetX}px)`;
  }
}
