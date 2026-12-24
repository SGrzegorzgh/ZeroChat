import {
  $, $$, icon, esc, toast, confirmDialog, processImageFile, copyText, trunc, on, autoGrow, openViewer,
} from './core.js';
import { state, api, apiSSE, bootstrap, emit, ui, saveUi, effectiveAi, providerLabel, activePreset } from './api.js';
import { md } from './markdown.js';

let messages = [];
let liveAttachments = [];
let busy = false;
let agentLoaded = false;
let stickToBottom = true;
let currentStatus = '';
let activeGenRecovery = false;

const TOOL_LABELS = {
  read_chat: 'Read chat',
  site_overview: 'Read site overview',
  list_characters: 'List characters',
  get_character: 'Read character',
  create_character: 'Create character',
  update_character: 'Update character',
  set_character_variables: 'Set character variables',
  delete_character: 'Delete character',
  list_scenarios: 'List scenarios',
  get_scenario: 'Read scenario',
  create_scenario: 'Create scenario',
  update_scenario: 'Update scenario',
  set_scenario_character_variables: 'Set scenario character variables',
  set_scenario_persona_variables: 'Set scenario persona variables',
  delete_scenario: 'Delete scenario',
  list_solo_scenes: 'List saved solo scenes',
  get_solo_scene: 'Read saved solo scene',
  create_solo_scene: 'Create saved solo scene',
  update_solo_scene: 'Update saved solo scene',
  set_solo_scene_persona_variables: 'Set solo scene persona variables',
  delete_solo_scene: 'Delete saved solo scene',
  start_solo_chat: 'Start solo chat',
  list_chats: 'List conversations',
  create_chat: 'Create chat',
  rename_chat: 'Rename chat',
  delete_chat: 'Delete chat',
  list_personas: 'List personas',
  get_persona: 'Read persona',
  create_persona: 'Create persona',
  update_persona: 'Update persona',
  set_persona_variables: 'Set persona variables',
  set_active_persona: 'Switch active persona',
  generate_image: 'Generate image',
  edit_image: 'Edit image',
  apply_image: 'Apply image',
  list_presets: 'List presets',
  get_preset: 'Read preset',
  create_preset: 'Create preset',
  update_preset: 'Update preset',
  delete_preset: 'Delete preset',
  set_active_preset: 'Activate preset',
  list_poses: 'List poses',
  create_pose: 'Create pose',
  update_pose: 'Update pose',
  set_default_pose: 'Set default pose',
  delete_pose: 'Delete pose',
};

const SUGGESTIONS = [
  'Help me create a full character set with a scenario and poses.',
  'Create a saved solo scene for an abandoned lighthouse in a storm.',
  'Start a chat with my character and rename it.',
  'What solo scenes, chats and characters do I have?',
];

function el(sel) { return document.querySelector(sel); }
function activeChatId() {
  const m = location.hash.match(/^#\/chat\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
}
function agentModelLabel() {
  const s = state.settings || {};
  const p = activePreset();
  if (s.agentOverride) {
    return `Own connection · ${providerLabel(s.agentProvider || 'openrouter')}${s.agentModel ? ' · ' + s.agentModel : ''}`;
  }
  const ai = effectiveAi();
  const live = !!(ai.apiKey || ai.provider === 'ollama');
  if (!live) return `Simulated · ${p ? p.name : providerLabel(ai.provider)}`;
  return `${ai.model || 'Active preset'}${p ? ' · ' + p.name : ''}`;
}

/* ---- rendering ----------------------------------------------------------- */
function roleOf(m) {
  if (m.kind === 'tool') return 'tool';
  if (m.kind === 'error') return 'error';
  return m.role;
}

const ATTACH_RE = /\[attached image:\s*(att-[\w-]+)\s*(?:—\s*([^\]]*))?\]/g;
function userMessageHtml(content) {
  const atts = [];
  const text = String(content || '').replace(ATTACH_RE, (_m, id, name) => {
    atts.push({ id, name: (name || 'image').trim() });
    return '';
  }).trim();
  const chips = atts.map((a) => `<button type="button" class="agent-attach-thumb" data-action="agent-view-attachment" data-att="${esc(a.id)}" title="${esc(a.name)}"><img src="/api/agent/${esc(a.id)}/file" alt="${esc(a.name)}" loading="lazy"></button>`).join('');
  return `${text ? `<div class="rich-text">${md(text)}</div>` : ''}${chips ? `<div class="agent-thumbs">${chips}</div>` : ''}`;
}

function toolImages(m) {
  const r = m.result;
  if (!r || typeof r !== 'object') return [];
  if (r.imageUrl) return [r.imageUrl];
  if (r.imageId) return [`/api/agent/${r.imageId}/file`];
  if (typeof r.image === 'string' && (r.image.startsWith('data:image') || /^https?:\/\//.test(r.image))) return [r.image];
  return [];
}

function toolCardHtml(m) {
  const name = m.name || m.toolName || 'tool';
  const label = TOOL_LABELS[name] || name.replace(/_/g, ' ');
  const args = m.args ?? m.toolArgs;
  const result = m.result ?? m.toolResult;
  const ok = m.ok ?? !m.toolError;
  const pending = !!m.pending;
  const images = toolImages(m);
  const summary = pending
    ? `<span class="spinner"></span> Running ${esc(label)}…`
    : `${ok ? icon('check') : icon('alert')} ${esc(label)}`;
  return `<details class="agent-tool-card${pending ? ' pending' : ''}${ok ? '' : ' failed'}"${pending ? '' : ''}>
    <summary><span class="agent-tool-summary">${summary}</span>${args && Object.keys(args).length ? `<code class="agent-tool-arg">${esc(trunc(JSON.stringify(args), 48))}</code>` : ''}${icon('chevronDown', 'tool-chev')}</summary>
    <div class="agent-tool-body">
      ${args && Object.keys(args).length ? `<div class="agent-pre-label">Arguments</div><pre>${esc(JSON.stringify(args, null, 2))}</pre>` : ''}
      ${!pending && result !== undefined ? `<div class="agent-pre-label">${ok ? 'Result' : 'Error'}</div><pre>${esc(limitJson(result))}</pre>` : ''}
      ${images.length ? `<div class="agent-tool-images">${images.map((src) => `<button type="button" class="agent-image-btn" data-action="agent-view-src" data-src="${esc(src)}"><img src="${esc(src)}" alt="Generated image" loading="lazy"></button>`).join('')}</div>` : ''}
    </div>
  </details>`;
}
function limitJson(v) {
  let t;
  try { t = typeof v === 'string' ? v : JSON.stringify(v, null, 2); } catch { t = String(v); }
  t = String(t ?? '');
  return t.length > 4000 ? t.slice(0, 3990) + '\n… (truncated)' : t;
}

function renderMessages() {
  const feed = el('#agent-feed');
  if (!feed) return;
  const sc = el('#agent-scroll');
  const prev = sc?.scrollTop || 0;
  if (!messages.length) {
    feed.innerHTML = `<div class="agent-empty">
      <div class="agent-empty-icon">${icon('sparkles')}</div>
      <h3>Your creative co-pilot</h3>
      <p>I can design characters, draft scenarios, split them into variables, generate portraits and poses, or edit anything in your library — with your approval along the way.</p>
      <div class="agent-suggestions">${SUGGESTIONS.map((s) => `<button type="button" class="agent-suggestion" data-action="agent-suggest" data-text="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    </div>`;
  } else {
    let html = '';
    for (const m of messages) {
      const role = roleOf(m);
      if (role === 'tool') { html += toolCardHtml(m); continue; }
      if (role === 'error') {
        html += `<div class="agent-bubble agent-error-bubble">${icon('alert')} ${esc(m.text || 'Something went wrong.')}</div>`;
        continue;
      }
      if (role === 'user') {
        const actions = m.id ? `<div class="agent-msg-actions"><button type="button" data-action="agent-msg-copy" data-id="${esc(m.id)}" title="Copy">${icon('copy')}</button><button type="button" data-action="agent-msg-delete" data-id="${esc(m.id)}" title="Delete turn" class="danger">${icon('trash')}</button></div>` : '';
        html += `<article class="agent-msg user" data-id="${m.id || ''}"><div class="agent-bubble user-bubble">${userMessageHtml(m.content)}</div>${actions}</article>`;
        continue;
      }
      if (role === 'assistant') {
        const text = String(m.content || '');
        if (!text.trim() && !m.streaming) continue;
        const actions = m.id && !m.streaming ? `<div class="agent-msg-actions"><button type="button" data-action="agent-msg-copy" data-id="${esc(m.id)}" title="Copy">${icon('copy')}</button><button type="button" data-action="agent-msg-regen" data-id="${esc(m.id)}" title="Regenerate reply">${icon('rotate')}</button><button type="button" data-action="agent-msg-delete" data-id="${esc(m.id)}" title="Delete reply" class="danger">${icon('trash')}</button></div>` : '';
        html += `<article class="agent-msg assistant" data-id="${m.id || ''}"><div class="agent-bubble agent-rich${m.streaming ? ' is-streaming' : ''}">${text.trim() ? md(text) : `<span class="typing-dots"><i></i><i></i><i></i></span>`}</div>${actions}</article>`;
      }
    }
    feed.innerHTML = html;
  }
  if (sc) {
    if (stickToBottom) sc.scrollTop = sc.scrollHeight;
    else sc.scrollTop = prev;
  }
  const send = el('#agent-send-btn');
  if (send) send.disabled = busy || !(el('#agent-input')?.value || '').trim() && !liveAttachments.length;
  renderAttachments();
}

function renderAttachments() {
  const row = el('#agent-attachments');
  if (!row) return;
  if (!liveAttachments.length) { row.hidden = true; row.innerHTML = ''; return; }
  row.hidden = false;
  row.innerHTML = liveAttachments.map((a) => `<span class="agent-live-chip"><img src="${esc(a.dataUrl)}" alt="${esc(a.name)}"><span>${esc(trunc(a.name, 22))}</span><button type="button" data-action="agent-remove-attachment" data-id="${esc(a.id)}" aria-label="Remove attachment">${icon('x')}</button></span>`).join('');
}

function renderStatus() {
  const bar = el('#agent-status');
  const txt = el('#agent-status-text');
  if (!bar || !txt) return;
  if (!busy || !currentStatus) { bar.hidden = true; return; }
  bar.hidden = false;
  if (currentStatus === 'thinking') txt.textContent = 'Thinking…';
  else if (currentStatus.startsWith('tool:')) txt.textContent = `Running ${TOOL_LABELS[currentStatus.slice(5)] || currentStatus.slice(5).replace(/_/g, ' ')}…`;
  else txt.textContent = currentStatus;
}

function renderAgent() { renderMessages(); renderStatus(); renderToolbar(); }

function renderToolbar() {
  const label = el('#agent-model-label');
  if (label) label.textContent = agentModelLabel();
  const clearBtn = el('#agent-clear-btn');
  if (clearBtn && !clearBtn.innerHTML.trim()) clearBtn.innerHTML = icon('trash');
}

function closeStreamingAssistant() {
  const last = messages[messages.length - 1];
  if (last && last.role === 'assistant' && last.streaming) {
    last.streaming = false;
    if (!String(last.content || '').trim()) messages.pop();
  }
}

function setStatus(st) {
  currentStatus = st || '';
  renderStatus();
}

async function refreshChanges() {
  const btn = el('#agent-revert-btn');
  if (!btn) return;
  try {
    const r = await api('/agent/changes');
    const n = (r.changes || []).length;
    btn.textContent = `Revert (${n})`;
    btn.hidden = n === 0;
  } catch { btn.hidden = true; }
}

async function refreshData() {
  try {
    await bootstrap();
    emit('state-changed');
    emit('refresh-view');
  } catch {}
  await refreshChanges();
}

async function loadMessages() {
  try {
    const r = await api('/agent/messages');
    messages = r.messages || [];
    agentLoaded = true;
  } catch (e) {
    messages = [{ kind: 'error', text: e.message || 'Could not load agent conversation.' }];
  }
  await refreshChanges();
  renderAgent();
}

/* ---- streaming ----------------------------------------------------------- */
async function streamAgent(path, body) {
  const term = await apiSSE(path, { ...body, activeChatId: activeChatId() }, (ev) => {
    if (ev.type === 'status') {
      setStatus('thinking');
    } else if (ev.type === 'delta') {
      let cur = messages[messages.length - 1];
      if (!cur || cur.role !== 'assistant' || !cur.streaming) {
        cur = { role: 'assistant', content: '', streaming: true };
        messages.push(cur);
      }
      cur.content += ev.text || '';
      renderMessages();
    } else if (ev.type === 'tool_call') {
      setStatus('tool:' + ev.name);
      closeStreamingAssistant();
      messages.push({ kind: 'tool', pending: true, id: ev.id, name: ev.name, args: ev.args || {} });
      stickToBottom = true;
      renderMessages();
    } else if (ev.type === 'tool_result') {
      setStatus('thinking');
      const t = messages.find((m) => m.kind === 'tool' && m.pending && m.id === ev.id);
      if (t) { t.pending = false; t.ok = ev.ok; t.error = ev.error; t.result = ev.result; }
      renderMessages();
    } else if (ev.type === 'done') {
      const cur = messages[messages.length - 1];
      if (cur && cur.role === 'assistant' && cur.streaming) {
        cur.content = ev.text || '';
        cur.streaming = false;
      } else if (String(ev.text || '').trim()) {
        messages.push({ role: 'assistant', content: ev.text || '' });
      }
      renderMessages();
    } else if (ev.type === 'error') {
      closeStreamingAssistant();
      messages.push({ kind: 'error', text: ev.error || 'Agent failed' });
      toast(ev.error || 'Agent failed', 'error');
      renderMessages();
    }
  });
  if (term?.type === 'error') {
    toast(term.error || 'Agent failed', 'error');
  }
}

async function recoverAgentGeneration() {
  if (activeGenRecovery) return;
  activeGenRecovery = true;
  try {
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const g = await api('/agent/generation');
        if (g.active) continue;
        if (g.done) {
          if (g.error) messages.push({ kind: 'error', text: g.error });
          else if (g.text) messages.push({ role: 'assistant', content: g.text });
          return;
        }
      } catch {}
      break;
    }
  } finally { activeGenRecovery = false; }
}

async function runAgentTurn(path, body) {
  if (busy) return;
  busy = true;
  stickToBottom = true;
  setStatus('thinking');
  renderAgent();
  let fetchFailed = null;
  try {
    await streamAgent(path, body);
  } catch (e) {
    fetchFailed = e;
  }
  if (fetchFailed) {
    await recoverAgentGeneration();
    if (!messages.some((m) => m.kind === 'error')) {
      messages.push({ kind: 'error', text: fetchFailed.message || 'Agent request failed' });
      toast(fetchFailed.message || 'Agent request failed', 'error');
    }
  }
  busy = false;
  setStatus('');
  closeStreamingAssistant();
  renderAgent();
  await loadMessages();
  await refreshData();
}

/* ---- actions ------------------------------------------------------------- */
export function openAgent() {
  const drawer = el('#agent-drawer');
  if (!drawer) return;
  document.body.classList.add('agent-open');
  drawer.setAttribute('aria-hidden', 'false');
  renderAgent();
  if (!agentLoaded) loadMessages();
  else refreshChanges();
  setTimeout(() => el('#agent-input')?.focus(), 180);
}
export function closeAgent() {
  const drawer = el('#agent-drawer');
  if (!drawer) return;
  document.body.classList.remove('agent-open');
  drawer.setAttribute('aria-hidden', 'true');
}
export function isAgentOpen() { return document.body.classList.contains('agent-open'); }

async function sendAgent() {
  if (busy) return;
  const ta = el('#agent-input');
  let text = (ta?.value || '').trim();
  const atts = liveAttachments.slice();
  if (!text && !atts.length) return;
  if (!text && atts.length) text = 'Please take a look at the attached image(s).';
  if (ta) { ta.value = ''; autoGrow(ta); }
  const markers = atts.map((a) => `[attached image: ${a.id} — ${a.name}]`).join('\n');
  messages.push({ role: 'user', content: text + (markers ? '\n\n' + markers : '') });
  liveAttachments = [];
  renderAttachments();
  await runAgentTurn('/agent/chat', { message: text, attachments: atts.map((a) => a.id) });
}

async function agentAttachmentFiles(files) {
  const arr = Array.from(files || []);
  for (const f of arr) {
    if (liveAttachments.length >= 6) { toast('Maximum 6 attachments per message', 'warn'); break; }
    if (!/^image\//i.test(f.type || '') && !/\.(png|jpe?g|webp|gif|avif|bmp|heic|heif)$/i.test(f.name || '')) { toast(`"${f.name}" is not an image`, 'warn'); continue; }
    try {
      toast('Preparing image…', 'info', 1200);
      const r = await processImageFile(f, { maxDim: 1024, square: 256 });
      const res = await api('/agent/attach', { method: 'POST', body: { name: f.name, dataUrl: r.full } });
      liveAttachments.push({ id: res.id, name: res.name || f.name, dataUrl: r.full });
    } catch (e) { toast(e.message || 'Attachment failed', 'error'); }
  }
  renderAttachments();
  const send = el('#agent-send-btn');
  if (send) send.disabled = busy || !((el('#agent-input')?.value || '').trim() || liveAttachments.length);
}

function initDrawer() {
  const headIcon = el('#agent-head-icon'); if (headIcon) headIcon.innerHTML = icon('sparkles');
  const clear = el('#agent-clear-btn'); if (clear && !clear.innerHTML.trim()) clear.innerHTML = icon('trash');
  const close = document.querySelector('[data-action="close-agent"]'); if (close) close.innerHTML = icon('x');
  const attach = el('#agent-attach-btn'); if (attach) attach.innerHTML = icon('paperclip');
  const send = el('#agent-send-btn'); if (send) send.innerHTML = icon('send');
  const drawer = el('#agent-drawer');
  const input = el('#agent-input');
  if (drawer) {
    const saved = Number(ui.agentWidth);
    if (saved) drawer.style.width = Math.min(Math.max(saved, 340), window.innerWidth - 24) + 'px';
    const handle = el('#agent-resize');
    if (handle) {
      let dragging = false, startX = 0, startW = 0;
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        dragging = true; startX = e.clientX; startW = drawer.getBoundingClientRect().width;
        try { handle.setPointerCapture(e.pointerId); } catch {}
        document.body.classList.add('is-resizing');
        e.preventDefault();
      });
      handle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const w = Math.min(Math.max(startW + (startX - e.clientX), 340), window.innerWidth - 24);
        drawer.style.width = w + 'px';
      });
      const end = () => {
        if (!dragging) return;
        dragging = false; document.body.classList.remove('is-resizing');
        ui.agentWidth = Math.round(drawer.getBoundingClientRect().width);
        saveUi();
      };
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
      handle.addEventListener('dblclick', () => { ui.agentWidth = 420; saveUi(); drawer.style.width = ''; });
    }
  }
  if (input) {
    input.dataset.maxHeight = '180';
    input.addEventListener('input', () => {
      autoGrow(input);
      const send = el('#agent-send-btn');
      if (send) send.disabled = busy || !(input.value.trim() || liveAttachments.length);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!busy) sendAgent();
      }
    });
  }
  const sc = el('#agent-scroll');
  sc?.addEventListener('scroll', () => {
    stickToBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight <= 60;
  }, { passive: true });
  const file = el('#agent-file');
  file?.addEventListener('change', (e) => {
    agentAttachmentFiles(e.target.files);
    e.target.value = '';
  });
  drawer?.addEventListener('dragover', (e) => { e.preventDefault(); });
  drawer?.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files?.length) agentAttachmentFiles(e.dataTransfer.files);
  });
}

on('click', 'close-agent', () => closeAgent());
on('click', 'agent-attach', () => el('#agent-file')?.click());
on('click', 'agent-send', () => sendAgent());
on('click', 'agent-suggest', (btn) => {
  const input = el('#agent-input');
  if (!input) return;
  input.value = btn.dataset.text || '';
  input.focus();
  autoGrow(input);
  const send = el('#agent-send-btn'); if (send) send.disabled = busy || !input.value.trim();
});
on('click', 'agent-remove-attachment', (btn) => {
  liveAttachments = liveAttachments.filter((a) => a.id !== btn.dataset.id);
  renderAttachments();
  const send = el('#agent-send-btn'); if (send) send.disabled = busy || !((el('#agent-input')?.value || '').trim() || liveAttachments.length);
});
on('click', 'agent-clear', async () => {
  if (busy) return;
  const ok = await confirmDialog({ title: 'Clear agent conversation?', message: 'This clears the chat history and any generated agent attachments. A database snapshot is saved first.', confirmText: 'Clear conversation', danger: true });
  if (!ok) return;
  try { await api('/agent/clear', { method: 'POST' }); messages = []; renderAgent(); await refreshChanges(); toast('Agent conversation cleared', 'success'); }
  catch (e) { toast(e.message, 'error'); }
});
on('click', 'agent-revert', async () => {
  if (busy) return;
  const r = await api('/agent/changes').catch(() => ({ changes: [] }));
  const n = (r.changes || []).length;
  if (!n) return;
  const ok = await confirmDialog({ title: `Revert ${n} agent change${n === 1 ? '' : 's'}?`, message: 'This restores the database tables to how they were before the agent started changing the site this session.', confirmText: 'Revert changes', danger: true });
  if (!ok) return;
  try { await api('/agent/revert', { method: 'POST' }); toast('Changes reverted', 'success'); await loadMessages(); await refreshData(); }
  catch (e) { toast(e.message, 'error'); }
});
on('click', 'agent-msg-copy', async (btn) => {
  const m = messages.find((x) => String(x.id) === String(btn.dataset.id));
  if (!m) return;
  const ok = await copyText(m.content || '');
  toast(ok ? 'Copied' : 'Could not copy', ok ? 'success' : 'error', 1600);
});
on('click', 'agent-msg-delete', async (btn) => {
  if (busy) return;
  const id = btn.dataset.id;
  const ok = await confirmDialog({ title: 'Delete this agent turn?', message: 'The message and everything after it will be removed. Any site changes made in those turns are rolled back automatically.', confirmText: 'Delete turn', danger: true });
  if (!ok) return;
  try { await api('/agent/messages/' + id, { method: 'DELETE' }); await loadMessages(); await refreshData(); toast('Agent message deleted', 'success'); }
  catch (e) { toast(e.message, 'error'); }
});
on('click', 'agent-msg-regen', async (btn) => {
  if (busy) return;
  const id = btn.dataset.id;
  const ch = await api('/agent/changes').catch(() => ({ changes: [] }));
  if ((ch.changes || []).length) {
    const ok = await confirmDialog({ title: 'Regenerate this reply?', message: 'Regenerating rolls back changes made in this turn and writes a new response.', confirmText: 'Regenerate reply' });
    if (!ok) return;
  }
  await runAgentTurn('/agent/messages/' + id + '/regenerate', {});
});
on('click', 'agent-view-attachment', (btn) => openViewer(`/api/agent/${btn.dataset.att}/file`));
on('click', 'agent-view-src', (btn) => openViewer(btn.dataset.src));

initDrawer();
