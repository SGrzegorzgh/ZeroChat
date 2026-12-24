/* ZeroChat — shared UI primitives, icons, modal stack and small utilities. */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
export const clamp = (n, lo, hi, d) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
};
export const debounce = (fn, ms = 160) => {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
};

/* ---- Icons (monochrome inline SVG, Lucide-style strokes) ----------------- */
const PATHS = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  chats: '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>',
  masks: '<path d="M2 10s3-4 10-4 10 4 10 4-3 10-10 10S2 10 2 10Z"/><circle cx="8" cy="10" r="1.5"/><circle cx="16" cy="10" r="1.5"/><path d="M9 15c1.5 1 4.5 1 6 0"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  rotate: '<path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  command: '<path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  starFill: '<polygon fill="currentColor" points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  scroll: '<path d="M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/>',
  clapper: '<rect width="20" height="20" x="2" y="2" rx="2.18"/><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5"/>',
  env: '<path d="M3 20h18"/><path d="m5 20 5-10 4 7 2-4 3 7"/><circle cx="17" cy="5" r="2"/>',
  send: '<path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 22-8z"/>',
  paperclip: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  menuGrid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.5 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M6.6 6.6C3.8 8.4 2 12 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="M14.12 14.12a3 3 0 0 1-4.24-4.24"/><path d="m2 2 20 20"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z"/>',
  palette: '<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M6 12a6 6 0 0 0 6-5h4"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M1 14h6M9 8h6M17 16h6"/>',
  features: '<path d="M4 7V4h16v3"/><path d="M9 20h6M12 4v16"/>',
  data: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
  cpu: '<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
  panel: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  rotateCcw: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/>',
  imageOff: '<path d="m2 2 20 20"/><path d="M9 3h10a2 2 0 0 1 2 2v10"/><path d="M21 15 15 9"/><path d="M3 7v12a2 2 0 0 0 2 2h12"/><circle cx="8.5" cy="8.5" r="1.5"/>',
};
export function icon(name, cls = '') {
  const body = PATHS[name] || PATHS.info;
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
export const I = new Proxy({}, { get: (_, k) => icon(String(k)) });

export const PROVIDERS = {
  openrouter: { label: 'OpenRouter', desc: '400+ models, one key', baseUrl: 'https://openrouter.ai/api/v1', models: ['anthropic/claude-3.5-sonnet', 'openai/gpt-4o', 'openai/gpt-4o-mini', 'google/gemini-2.0-flash-001', 'meta-llama/llama-3.1-70b-instruct', 'mistralai/mistral-large'] },
  openai: { label: 'OpenAI', desc: 'GPT-4o & friends', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'gpt-4.1-mini'] },
  anthropic: { label: 'Anthropic', desc: 'Claude models', baseUrl: 'https://api.anthropic.com/v1', models: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-opus-latest'] },
  ollama: { label: 'Ollama', desc: 'Local models, no key', baseUrl: 'http://localhost:11434/v1', models: ['llama3.1', 'mistral', 'qwen2.5', 'gemma2', 'phi3'] },
  custom: { label: 'Custom', desc: 'Any OpenAI-compatible API', baseUrl: '', models: [] },
};
export const REASONING = ['default', 'off', 'low', 'medium', 'high'];

/* ---- formatting ---------------------------------------------------------- */
export function fmtDate(ts) {
  if (!ts) return '';
  const d = new Date(ts), n = new Date();
  const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === n.toDateString()) return 'Today ' + hm;
  const y = new Date(n); y.setDate(y.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday ' + hm;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + (d.getFullYear() !== n.getFullYear() ? ', ' + d.getFullYear() : '');
}
export function timeAgo(ts) {
  const diff = Date.now() - Number(ts || 0);
  if (!Number.isFinite(diff) || diff < 45e3) return 'just now';
  const m = Math.round(diff / 60e3);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}
export const trunc = (s, n = 34) => {
  const t = String(s ?? '');
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};

/* ---- toast --------------------------------------------------------------- */
export function toast(message, type = 'info', ms = 3400) {
  const root = $('#toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const ico = type === 'error' ? 'alert' : type === 'success' ? 'check' : type === 'warn' ? 'alert' : 'info';
  el.innerHTML = `<span class="toast-ico">${icon(ico)}</span><span class="toast-message">${esc(message)}</span><button class="toast-x" aria-label="Dismiss">${icon('x')}</button>`;
  const remove = () => { el.classList.add('out'); setTimeout(() => el.remove(), 180); };
  el.querySelector('.toast-x').addEventListener('click', remove);
  root.appendChild(el);
  setTimeout(remove, ms);
}

/* ---- modal stack --------------------------------------------------------- */
const modalStack = [];
let modalSeq = 0;

export function hasOpenModal() { return modalStack.length > 0; }

export function openModal({
  title = '', subtitle = '', body = '', footer = '',
  size = 'md', sheet = false, className = '', ariaLabel = '',
  onMount = null, onClose = null, closeOnBackdrop = true,
} = {}) {
  const root = $('#modal-root');
  const id = 'modal-' + (++modalSeq);
  const backdrop = document.createElement('div');
  backdrop.className = `modal-backdrop${sheet ? ' is-sheet' : ''}`;
  backdrop.dataset.modalId = id;
  backdrop.innerHTML = `
    <div class="modal-card modal-${size}${sheet ? ' modal-sheet' : ''} ${className}" role="dialog" aria-modal="true" ${ariaLabel || title ? `aria-label="${esc(ariaLabel || title)}"` : ''}>
      ${(title || subtitle) ? `<header class="modal-head">
        <div class="modal-head-text">
          ${title ? `<h2>${esc(title)}</h2>` : ''}
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        <button class="icon-btn modal-close" data-modal-close aria-label="Close">${icon('x')}</button>
      </header>` : `<button class="icon-btn modal-close floating" data-modal-close aria-label="Close">${icon('x')}</button>`}
      <div class="modal-body">${body}</div>
      ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}
    </div>`;
  root.appendChild(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('open'));

  const entry = { id, backdrop, onClose, previouslyFocused: document.activeElement, close: null };
  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    const i = modalStack.indexOf(entry);
    if (i !== -1) modalStack.splice(i, 1);
    backdrop.classList.remove('open');
    setTimeout(() => {
      backdrop.remove();
      if (entry.previouslyFocused && typeof entry.previouslyFocused.focus === 'function' && document.contains(entry.previouslyFocused)) {
        try { entry.previouslyFocused.focus({ preventScroll: true }); } catch {}
      }
    }, 180);
    if (typeof onClose === 'function') onClose(result);
  };
  entry.close = close;
  modalStack.push(entry);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && closeOnBackdrop) close();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]')) close();
  });
  backdrop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Tab') trapFocus(e, backdrop);
  });

  const bodyEl = backdrop.querySelector('.modal-body');
  const footEl = backdrop.querySelector('.modal-foot');
  const cardEl = backdrop.querySelector('.modal-card');
  // Focus first field or close button.
  setTimeout(() => {
    const auto = backdrop.querySelector('[autofocus], textarea:not([readonly]), input:not([type=hidden]):not([type=file]), select');
    (auto || backdrop.querySelector('.modal-close') || cardEl)?.focus?.({ preventScroll: true });
  }, 60);

  if (typeof onMount === 'function') onMount({ el: backdrop, card: cardEl, body: bodyEl, foot: footEl, close });
  return entry;
}

function trapFocus(e, root) {
  const focusables = $$('button:not([disabled]), [href], input:not([disabled]):not([type=hidden]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
    .filter((el) => el.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0], last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function bindModalEscape() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (modalStack.length) {
      e.preventDefault();
      modalStack[modalStack.length - 1].close();
    }
  }, true);
}

export function confirmDialog({
  title = 'Are you sure?', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false,
} = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => { if (done) return; done = true; resolve(val); };
    const modal = openModal({
      title, size: 'sm', className: 'confirm-modal',
      body: `<p class="confirm-text">${message}</p>`,
      footer: `<span class="spacer"></span>
        <button class="btn btn-ghost" data-confirm-cancel>${esc(cancelText)}</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm-ok>${esc(confirmText)}</button>`,
      onMount({ el, close }) {
        el.querySelector('[data-confirm-cancel]').addEventListener('click', () => { finish(false); close(); });
        el.querySelector('[data-confirm-ok]').addEventListener('click', () => { finish(true); close(); });
        setTimeout(() => el.querySelector('[data-confirm-ok]')?.focus(), 70);
      },
      onClose() { if (!done) { done = true; resolve(false); } },
    });
    return modal;
  });
}

/* ---- popover menu -------------------------------------------------------- */
let activePopover = null;
export function closePopover() {
  if (!activePopover) return;
  activePopover.el.remove();
  document.removeEventListener('pointerdown', activePopover.onDoc, true);
  window.removeEventListener('resize', activePopover.onDoc);
  window.removeEventListener('scroll', activePopover.onScroll, true);
  activePopover = null;
}
export function openPopover(anchor, items, { align = 'end', width = 220 } = {}) {
  closePopover();
  if (!anchor) return;
  const el = document.createElement('div');
  el.className = 'popover';
  el.style.width = width + 'px';
  el.innerHTML = items.map((it, idx) => {
    if (it.separator) return '<div class="popover-sep"></div>';
    if (it.heading) return `<div class="popover-heading">${esc(it.heading)}</div>`;
    return `<button type="button" class="popover-item${it.danger ? ' danger' : ''}${it.active ? ' active' : ''}" data-pop-idx="${idx}" ${it.disabled ? 'disabled' : ''}>
      ${it.icon ? icon(it.icon) : ''}
      <span class="popover-main"><span class="popover-label">${esc(it.label)}</span>${it.desc ? `<span class="popover-desc">${esc(it.desc)}</span>` : ''}</span>
      ${it.active ? `<span class="popover-check">${icon('check')}</span>` : ''}
    </button>`;
  }).join('');
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  el.style.position = 'fixed';
  const w = Math.min(width, window.innerWidth - 16);
  el.style.width = w + 'px';
  let left = align === 'start' ? r.left : r.right - w;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  el.style.left = left + 'px';
  const h = el.offsetHeight;
  let top = r.bottom + 6;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
  el.style.top = top + 'px';
  const onDoc = (e) => {
    if (el.contains(e.target) || anchor.contains(e.target)) return;
    closePopover();
  };
  const onScroll = (e) => { if (!el.contains(e.target)) closePopover(); };
  setTimeout(() => {
    document.addEventListener('pointerdown', onDoc, true);
    window.addEventListener('resize', onDoc);
    window.addEventListener('scroll', onScroll, true);
  }, 0);
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pop-idx]');
    if (!btn) return;
    const it = items[Number(btn.dataset.popIdx)];
    if (!it || it.disabled) return;
    closePopover();
    if (typeof it.onClick === 'function') it.onClick();
  });
  activePopover = { el, onDoc, onScroll };
  return el;
}

/* ---- image viewer -------------------------------------------------------- */
export function openViewer(src) {
  if (!src) return;
  const existing = $('#image-viewer');
  if (existing) existing.remove();
  const el = document.createElement('div');
  el.id = 'image-viewer';
  el.className = 'image-viewer';
  el.innerHTML = `<img src="${esc(src)}" alt="Image preview"><button class="icon-btn viewer-close" aria-label="Close">${icon('x')}</button>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('open'));
  const close = () => { el.classList.remove('open'); setTimeout(() => el.remove(), 160); };
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.viewer-close')) close(); });
  document.addEventListener('keydown', function onKey(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } });
}

/* ---- global action event delegation -------------------------------------- */
const actions = { click: new Map(), input: new Map(), change: new Map(), submit: new Map() };
export function on(type, name, handler) {
  if (!actions[type]) actions[type] = new Map();
  actions[type].set(name, handler);
}
export function initGlobalEvents(root = document) {
  for (const type of ['click', 'input', 'change', 'submit']) {
    root.addEventListener(type, (e) => {
      const attr = type === 'click' ? 'action' : type === 'input' ? 'inputAction' : type === 'change' ? 'changeAction' : 'submitAction';
      const datasetKey = attr.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
      const el = e.target.closest?.(`[data-${datasetKey}]`);
      if (!el) return;
      const name = el.dataset[attr];
      if (!name) return;
      const fn = actions[type].get(name);
      if (!fn) return;
      if (type === 'submit' || (type === 'click' && el.tagName === 'A')) e.preventDefault();
      try { fn(el, e, el.dataset); } catch (err) { console.error(`[action ${name}]`, err); toast(err.message || 'Action failed', 'error'); }
    });
  }
}

export function autoGrow(ta) {
  if (!ta) return;
  ta.style.height = 'auto';
  const max = Number(ta.dataset.maxHeight || 240);
  ta.style.height = Math.min(ta.scrollHeight, max) + 'px';
}

/* ---- files / images ------------------------------------------------------ */
export function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw new Error('Clipboard unavailable');
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    return ok;
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That image could not be decoded'));
    img.src = src;
  });
}
function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(new Error('Could not read that file'));
    fr.readAsDataURL(file);
  });
}
function encodeCanvas(canvas, preferAlpha) {
  try {
    const webp = canvas.toDataURL('image/webp', 0.88);
    if (webp.startsWith('data:image/webp')) return webp;
  } catch {}
  if (preferAlpha) return canvas.toDataURL('image/png');
  return canvas.toDataURL('image/jpeg', 0.88);
}

/* Decodes an image, scales the full copy to maxDim and creates a square
   center-cropped thumb. No manual crop step — fast and reliable on mobile. */
export async function processImageFile(file, { maxDim = 1280, square = 320 } = {}) {
  if (!file) throw new Error('No file selected');
  if (!/^image\//i.test(file.type || '') && !/\.(png|jpe?g|webp|gif|avif|bmp|heic|heif)$/i.test(file.name || '')) {
    throw new Error('Please choose an image file');
  }
  const dataUrl = await readFileAsDataURL(file);
  const img = await loadImage(dataUrl);
  const sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
  if (!sw || !sh) throw new Error('Empty image');
  const keepAlpha = /^image\/(png|webp|gif|avif)/i.test(file.type || '') || /\.(png|webp|gif|avif)$/i.test(file.name || '');
  const k = Math.min(1, maxDim / Math.max(sw, sh));
  const fw = Math.max(1, Math.round(sw * k)), fh = Math.max(1, Math.round(sh * k));
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = fw; fullCanvas.height = fh;
  const fctx = fullCanvas.getContext('2d');
  fctx.imageSmoothingQuality = 'high';
  fctx.drawImage(img, 0, 0, fw, fh);
  const full = encodeCanvas(fullCanvas, keepAlpha);

  const sk = Math.min(1, square / Math.min(sw, sh));
  const cw = Math.max(1, Math.round(sw * sk)), ch = Math.max(1, Math.round(sh * sk));
  const cropSide = Math.min(cw, ch);
  const sx = Math.max(0, Math.floor((sw - cropSide / sk) / 2));
  const sy = Math.max(0, Math.floor((sh - cropSide / sk) / 2));
  const srcSide = Math.min(sw, sh);
  const sqCanvas = document.createElement('canvas');
  sqCanvas.width = square; sqCanvas.height = square;
  const sctx = sqCanvas.getContext('2d');
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, square, square);
  const thumb = encodeCanvas(sqCanvas, keepAlpha);
  return { full, square: thumb, width: sw, height: sh };
}

export function safeParse(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}
