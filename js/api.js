import { esc } from './core.js';

/* ---- persistent UI preferences ------------------------------------------- */
const UI_KEY = 'zerochat.ui.v2';
const UI_DEFAULTS = {
  theme: 'dark',
  accent: 'ember',
  sidebarCollapsed: false,
  lastView: 'home',
  activeCharacterId: null,
  activeChatIds: {},
  agentWidth: 420,
};
let savedUi = {};
try { savedUi = JSON.parse(localStorage.getItem(UI_KEY) || '{}') || {}; } catch {}
export const ui = { ...UI_DEFAULTS, ...savedUi };
export function saveUi() {
  try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch {}
}

export function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme = ui.theme === 'light' ? 'light' : 'dark';
  root.dataset.accent = ['ember', 'violet', 'teal', 'rose'].includes(ui.accent) ? ui.accent : 'ember';
}

/* ---- global state -------------------------------------------------------- */
export const state = {
  characters: [],
  personalities: [],
  presets: [],
  settings: {},
  scenarios: [],
  soloScenes: [],
  defaultPrompt: '',
};
export const poseCache = new Map();
export const bus = new EventTarget();
export const emit = (name, detail = null) => bus.dispatchEvent(new CustomEvent(name, { detail }));

/* ---- tiny fetch helpers -------------------------------------------------- */
export async function api(path, opts = {}) {
  const init = { ...opts, headers: { ...(opts.headers || {}) } };
  if (init.body !== undefined && typeof init.body !== 'string') {
    init.body = JSON.stringify(init.body);
    init.headers['Content-Type'] = 'application/json';
  } else if (init.body !== undefined && opts.json !== false) {
    init.headers['Content-Type'] = init.headers['Content-Type'] || 'application/json';
  }
  delete init.json;
  const res = await fetch('/api' + path, init);
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => ({})) : await res.text();
  if (!res.ok) throw new Error((data && data.error) || res.statusText || `Request failed (${res.status})`);
  return data;
}

/* Parses an SSE response (data: {...}\n\n) and calls onEvent for each object.
   Resolves with the last `done` or `error` event if one was seen. */
export async function apiSSE(path, body, onEvent, { signal } = {}) {
  const res = await fetch('/api' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const ct = res.headers.get('content-type') || '';
  if (!res.ok || !ct.includes('text/event-stream')) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || res.statusText || `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let doneEvent = null;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data: '));
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line.slice(6)); } catch { continue; }
        if (ev.type === 'done' || ev.type === 'error') doneEvent = ev;
        if (onEvent) onEvent(ev);
        if (ev.type === 'done' || ev.type === 'error') return ev;
      }
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  return doneEvent;
}

export async function fetchExport(type, id = null) {
  const qs = new URLSearchParams({ type });
  if (id) qs.set('id', id);
  return api('/export?' + qs.toString());
}

/* ---- bootstrap & entity helpers ----------------------------------------- */
export async function bootstrap() {
  const [data, prompt] = await Promise.all([
    api('/bootstrap'),
    api('/default-prompt').catch(() => ({ prompt: '' })),
  ]);
  state.characters = data.characters || [];
  state.personalities = data.personalities || [];
  state.presets = data.presets || [];
  state.settings = data.settings || {};
  state.scenarios = data.scenarios || [];
  state.soloScenes = data.soloScenes || [];
  state.defaultPrompt = prompt.prompt || '';
  poseCache.clear();
  applyChatVars();
  return state;
}

export function applyChatVars() {
  const s = state.settings || {};
  const root = document.documentElement;
  const op = Math.min(1, Math.max(0, Number.isFinite(+s.bgOpacity) ? +s.bgOpacity : 0.35));
  const bgDim = Math.min(1, Math.max(0, Number.isFinite(+s.bgDim) ? +s.bgDim : 0.35));
  const blur = Math.min(24, Math.max(0, Number.isFinite(+s.bgBlur) ? +s.bgBlur : 0));
  const panelBlur = Math.min(24, Math.max(0, Number.isFinite(+s.panelBlur) ? +s.panelBlur : 0));
  const panelDim = Math.min(1, Math.max(0, Number.isFinite(+s.panelDim) ? +s.panelDim : 1));
  const dim = Math.min(1, Math.max(0.3, Number.isFinite(+s.actionDim) ? +s.actionDim : 0.72));
  root.style.setProperty('--bg-op', String(op));
  root.style.setProperty('--bg-dim', String(bgDim));
  root.style.setProperty('--bg-blur', blur + 'px');
  root.style.setProperty('--panel-blur', panelBlur + 'px');
  root.style.setProperty('--panel-dim', String(panelDim));
  root.style.setProperty('--act-dim', String(dim));
}

export const regularCharacters = () => (state.characters || []).filter((c) => !c.isEnvironment);
export const environmentCharacter = () => (state.characters || []).find((c) => c.isEnvironment) || null;
export const findCharacter = (id) => (state.characters || []).find((c) => c.id === id) || null;
export const activePersona = () => (
  state.personalities.find((p) => p.id === state.settings.activePersonalityId)
  || state.personalities[0] || null
);
export const activePreset = () => (
  state.presets.find((p) => p.id === state.settings.activePresetId) || null
);

export function effectiveAi() {
  const s = state.settings || {};
  const pr = activePreset();
  const pick = (k, dflt) => {
    const pv = pr ? pr[k] : undefined;
    if (pv !== undefined && pv !== null && pv !== '' && pv !== 'default') return pv;
    const sv = s[k];
    if (sv !== undefined && sv !== null && sv !== '' && sv !== 'default') return sv;
    return dflt;
  };
  return {
    provider: pick('provider', 'openrouter'),
    model: pick('model', ''),
    apiKey: pick('apiKey', ''),
    preset: pr,
  };
}

export function isEnvChat(chat) {
  if (!chat) return false;
  const c = findCharacter(chat.characterId);
  return !!(c && c.isEnvironment);
}
export function isMultiChat(chat) {
  return !!(chat && Array.isArray(chat.characterIds) && chat.characterIds.length > 1);
}
export function chatCharacters(chat) {
  if (!chat) return [];
  const ids = Array.isArray(chat.characterIds) && chat.characterIds.length
    ? chat.characterIds : [chat.characterId];
  return ids.map((id) => findCharacter(id)).filter(Boolean);
}
export function chatOwner(chat) {
  // Group chats live in the chats array of every participant; the primary
  // owner is the chat's characterId.
  return findCharacter(chat?.characterId) || null;
}

export function findChat(chatId) {
  if (!chatId) return null;
  for (const c of state.characters || []) {
    const ch = (c.chats || []).find((x) => x.id === chatId);
    if (ch) return { chat: ch, owner: findCharacter(ch.characterId) || c };
  }
  return null;
}

export function allChats() {
  const seen = new Map();
  for (const c of state.characters || []) {
    for (const ch of c.chats || []) {
      if (seen.has(ch.id)) continue;
      seen.set(ch.id, {
        chat: ch,
        owner: chatOwner(ch) || c,
        isEnv: isEnvChat(ch),
        isMulti: isMultiChat(ch),
      });
    }
  }
  return [...seen.values()];
}

export function chatPathNodes(chat, uptoId = null) {
  const out = [];
  const tree = chat?.tree;
  if (!tree || !tree.nodes || !tree.nodes.root) return out;
  let cur = tree.nodes.root;
  let guard = 0;
  while (cur && cur.children && cur.children.length && guard++ < 2000) {
    const node = tree.nodes[cur.children[Math.min(cur.active || 0, cur.children.length - 1)]];
    if (!node) break;
    out.push(node);
    if (uptoId && node.id === uptoId) break;
    cur = node;
  }
  return out;
}
export function chatTip(chat) {
  const p = chatPathNodes(chat);
  return p.length ? p[p.length - 1] : null;
}
export function chatPreview(chat) {
  const p = chatPathNodes(chat);
  for (let i = p.length - 1; i >= 0; i--) {
    const n = p[i];
    if (n.role === 'root') continue;
    const text = String(n.content || '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
    if (text) return (n.role === 'user' ? 'You: ' : '') + text;
  }
  return 'No messages yet';
}
export function chatMessageCount(chat) {
  return chatPathNodes(chat).filter((n) => n.role !== 'root' && n.role !== 'scenario').length;
}

export function mergeChat(chat, fresh) {
  if (!chat || !fresh) return chat;
  for (const k of ['tree', 'title', 'updatedAt', 'poseId', 'scenarioId', 'scenarioTitle', 'autoTitled']) {
    if (k in fresh) chat[k] = fresh[k];
  }
  if (Array.isArray(fresh.characterIds)) chat.characterIds = fresh.characterIds;
  return chat;
}

export async function createChat(payload) {
  const chat = await api('/chats', { method: 'POST', body: payload });
  const ids = new Set([chat.characterId, ...(chat.characterIds || [])]);
  for (const id of ids) {
    const c = findCharacter(id);
    if (!c) continue;
    if (!Array.isArray(c.chats)) c.chats = [];
    if (!c.chats.some((x) => x.id === chat.id)) c.chats.unshift(chat);
  }
  return chat;
}

export async function deleteChat(chatId) {
  await api('/chats/' + chatId, { method: 'DELETE' });
  for (const c of state.characters || []) {
    if (Array.isArray(c.chats)) c.chats = c.chats.filter((x) => x.id !== chatId);
  }
  for (const [k, id] of Object.entries(ui.activeChatIds || {})) {
    if (id === chatId) { delete ui.activeChatIds[k]; saveUi(); }
  }
}

export async function renameChat(chatId, title) {
  const data = await api(`/chats/${chatId}/rename`, { method: 'POST', body: { title } });
  const found = findChat(chatId);
  if (found && data.chat) mergeChat(found.chat, data.chat);
  return data.chat;
}

export async function updateSettings(patch) {
  const next = await api('/settings', { method: 'PUT', body: patch });
  state.settings = next || state.settings;
  applyChatVars();
  return state.settings;
}

/* ---- poses --------------------------------------------------------------- */
export async function loadPoses(charId, force = false) {
  if (!charId) return [];
  const c = findCharacter(charId);
  if (c?.isEnvironment) return [];
  if (!force && poseCache.has(charId)) return poseCache.get(charId);
  try {
    const data = await api(`/characters/${charId}/poses`);
    const poses = data.poses || [];
    poseCache.set(charId, poses);
    if (c) c.poses = poses.map((p) => ({ ...p, image: null, thumb: null }));
    return poses;
  } catch {
    return c?.poses || [];
  }
}
export function getPoses(charId) {
  if (!charId) return [];
  return poseCache.get(charId) || findCharacter(charId)?.poses || [];
}
export function getPose(charId, poseId) {
  if (!poseId) return null;
  return getPoses(charId).find((p) => p.id === poseId) || null;
}
export function currentPose(chat) {
  const c = findCharacter(chat?.characterId);
  if (!c || !c.posesEnabled) return null;
  const poses = getPoses(c.id);
  if (chat.poseId) return poses.find((p) => p.id === chat.poseId) || null;
  return poses.find((p) => p.isDefault) || poses.find((p) => p.image) || poses[0] || null;
}
export function poseBackdrop(pose) {
  return (pose && pose.image) || null;
}
export function poseThumb(pose) {
  return (pose && (pose.thumb || pose.image)) || null;
}

/* ---- characters / scenarios / personas / presets ------------------------- */
export async function saveCharacter(id, body) {
  const saved = id
    ? await api('/characters/' + id, { method: 'PUT', body })
    : await api('/characters', { method: 'POST', body });
  if (id) {
    const i = state.characters.findIndex((c) => c.id === id);
    if (i !== -1) state.characters[i] = saved; else state.characters.push(saved);
  } else {
    state.characters.push(saved);
    // Server creates a first chat for a new character.
    if (Array.isArray(saved.chats)) for (const ch of saved.chats) emit('chat-created', { chat: ch });
  }
  poseCache.delete(id || saved.id);
  emit('state-changed');
  return saved;
}
export async function removeCharacter(id) {
  await api('/characters/' + id, { method: 'DELETE' });
  state.characters = state.characters.filter((c) => c.id !== id);
  poseCache.delete(id);
  emit('state-changed');
}
export async function saveScenario(id, body) {
  const saved = id
    ? await api('/scenarios/' + id, { method: 'PUT', body })
    : await api('/scenarios', { method: 'POST', body });
  if (id) {
    const i = state.scenarios.findIndex((s) => s.id === id);
    if (i !== -1) state.scenarios[i] = saved; else state.scenarios.push(saved);
  } else state.scenarios.push(saved);
  emit('state-changed');
  return saved;
}
export async function removeScenario(id) {
  await api('/scenarios/' + id, { method: 'DELETE' });
  state.scenarios = state.scenarios.filter((s) => s.id !== id);
  emit('state-changed');
}

export async function saveSoloScene(id, body) {
  const saved = id
    ? await api('/solo-scenes/' + id, { method: 'PUT', body })
    : await api('/solo-scenes', { method: 'POST', body });
  if (id) {
    const i = state.soloScenes.findIndex((s) => s.id === id);
    if (i !== -1) state.soloScenes[i] = saved; else state.soloScenes.unshift(saved);
  } else {
    state.soloScenes.unshift(saved);
  }
  emit('state-changed');
  return saved;
}
export async function removeSoloScene(id) {
  await api('/solo-scenes/' + id, { method: 'DELETE' });
  state.soloScenes = state.soloScenes.filter((s) => s.id !== id);
  emit('state-changed');
}
export async function savePersona(id, body) {
  const data = id
    ? await api('/personalities/' + id, { method: 'PUT', body })
    : await api('/personalities', { method: 'POST', body });
  state.personalities = data.personalities || state.personalities;
  emit('state-changed');
  return data;
}
export async function removePersona(id) {
  const data = await api('/personalities/' + id, { method: 'DELETE' });
  state.personalities = data.personalities || state.personalities;
  emit('state-changed');
  return data;
}
export async function savePreset(id, body) {
  const saved = id
    ? await api('/presets/' + id, { method: 'PUT', body })
    : await api('/presets', { method: 'POST', body });
  if (id) {
    const i = state.presets.findIndex((p) => p.id === id);
    if (i !== -1) state.presets[i] = saved; else state.presets.push(saved);
  } else state.presets.push(saved);
  emit('state-changed');
  return saved;
}
export async function removePreset(id) {
  const data = await api('/presets/' + id, { method: 'DELETE' });
  state.presets = data.presets || state.presets.filter((p) => p.id !== id);
  state.settings = data.settings || state.settings;
  emit('state-changed');
  return data;
}

export function tagFromVars(vars) {
  return Object.entries(vars || {})
    .filter(([k, v]) => k && String(v ?? '').trim())
    .map(([k, v]) => ({ key: k, value: String(v).trim() }));
}
export function scenarioRequiredVars(content) {
  const out = new Set();
  let m;
  const re = /\{\{\s*([\w.-]+)\s*\}\}/g;
  while ((m = re.exec(String(content || ''))) !== null) {
    const t = m[1].trim().toLowerCase();
    if (t !== 'char' && t !== 'user') out.add(t);
  }
  return [...out];
}
export function scenarioMissingVars(scenario, charId) {
  const req = scenarioRequiredVars(scenario?.content || '');
  const vals = scenario?.characterVariables?.[charId] || {};
  return req.filter((v) => !String(vals[v] ?? '').trim());
}

export function providerLabel(id) {
  return ({ openrouter: 'OpenRouter', openai: 'OpenAI', anthropic: 'Anthropic', ollama: 'Ollama', custom: 'Custom' }[id]) || id || 'Custom';
}

export function escAttr(s) { return esc(s).replace(/\n/g, '&#10;'); }
