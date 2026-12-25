import {
  $, $$, icon, esc, toast, confirmDialog, openModal, openPopover, closePopover, openViewer,
  copyText, autoGrow, trunc, timeAgo, on,
} from './core.js';
import {
  state, ui, saveUi, findChat, findCharacter, chatOwner, isEnvChat, isMultiChat, chatCharacters,
  chatPathNodes, chatTip, mergeChat, api, apiSSE, loadPoses, getPoses, getPose, currentPose,
  poseBackdrop, poseThumb, activePersona, activePreset, effectiveAi, providerLabel, updateSettings,
  renameChat, deleteChat, emit,
} from './api.js';
import { avatarHtml, personaAvatar } from './render.js';
import { md, expandTags } from './markdown.js';
import { openLauncher } from './launcher.js';
import { openCharacterEditor } from './editors.js';

const sessions = new Map();
let currentViewChatId = null;

const ICON_EDIT = icon('pencil');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getSession(found) {
  let s = sessions.get(found.chat.id);
  if (!s) {
    s = {
      chatId: found.chat.id,
      chat: found.chat,
      owner: found.owner,
      typing: false,
      typingAt: null,
      streaming: null,
      steer: false,
      steerAttached: [],
      input: '',
      editingId: null,
      aiEditId: null,
      stickToBottom: true,
      unrecovered: false,
      bgPins: [],
    };
    sessions.set(found.chat.id, s);
  } else {
    s.chat = found.chat;
    s.owner = found.owner;
  }
  return s;
}
function currentSession() {
  if (!currentViewChatId) return null;
  return sessions.get(currentViewChatId) || null;
}
function isCurrentChatView(chatId) {
  return currentViewChatId === chatId && !!document.getElementById('chat-feed');
}

/* ---- background --------------------------------------------------------- */
const bgState = { key: null, el: null, layer: 0, seq: 0 };
const bgMetricCache = new Map();

function loadBgMetrics(src) {
  if (!src) return Promise.resolve({ w: 1, h: 1, aspect: 1 });
  if (bgMetricCache.has(src)) return bgMetricCache.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      resolve({ w, h, aspect: w / h });
    };
    img.onerror = () => resolve({ w: 1, h: 1, aspect: 1 });
    img.src = src;
  });
  bgMetricCache.set(src, p);
  return p;
}

function shuffled(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function bgImageFor(c, chat, pathNodes) {
  if (!c) return null;
  if (c.isEnvironment) return null;
  if (!c.posesEnabled) return c.image || c.avatar || null;
  if (isMultiChat(chat)) {
    for (let i = pathNodes.length - 1; i >= 0; i--) {
      const n = pathNodes[i];
      if (n.characterId === c.id && n.poseId) {
        const p = getPose(c.id, n.poseId);
        if (p && poseBackdrop(p)) return poseBackdrop(p);
      }
    }
    const poses = getPoses(c.id);
    const def = poses.find((p) => p.isDefault) || poses.find((p) => p.image) || poses[0];
    return poseBackdrop(def) || c.image || c.avatar || null;
  }
  const p = currentPose(chat);
  return poseBackdrop(p) || c.image || c.avatar || null;
}

/* Characters who spoke in the current exchange: trailing char nodes after the
   latest user message, plus any deck of speakers currently streaming in. */
function turnSpeakerIds(s, chat, path) {
  const ids = [];
  for (let i = path.length - 1; i >= 0; i--) {
    const n = path[i];
    if (n.role === 'char') {
      const id = n.characterId || chat.characterId;
      if (id) ids.unshift(id);
    } else if (n.role === 'user' || n.role === 'scenario' || n.role === 'summary' || n.role === 'root') {
      break;
    }
  }
  const st = s.streaming;
  if (st && st.role === 'char') {
    if (Array.isArray(st.speakers)) {
      for (const id of st.speakers) if (id && !ids.includes(id)) ids.push(id);
    }
    if (st.characterId && !ids.includes(st.characterId)) ids.push(st.characterId);
  }
  return ids;
}

function clearChatBg(bg, rail) {
  bgState.key = null;
  bgState.seq++;
  bg.innerHTML = '';
  bg.classList.add('is-empty');
  bg.classList.remove('split-tb', 'split-lr');
  if (rail) { rail.classList.add('hidden'); rail.innerHTML = ''; }
}

function setSingleLayer(layer, src, fit) {
  layer.style.backgroundImage = src ? `url("${src.replace(/"/g, '\\"')}")` : '';
  layer.style.backgroundSize = fit;
  layer.style.backgroundPosition = 'center';
  layer.style.backgroundRepeat = 'no-repeat';
}

async function applyChatBg() {
  const s = currentSession();
  const bg = document.getElementById('chat-bg');
  if (!s || !bg) return;
  const seq = ++bgState.seq;
  if (bgState.el !== bg) {
    // A chat view remounts fresh empty background DOM; drop cached image keys.
    bgState.el = bg;
    bgState.key = null;
    bgState.layer = 0;
  }
  const rail = document.getElementById('chat-bg-rail');
  const st = state.settings || {};
  const op = Math.min(1, Math.max(0, Number.isFinite(+st.bgOpacity) ? +st.bgOpacity : 0.35));
  const chat = s.chat;
  const env = isEnvChat(chat);
  const multi = isMultiChat(chat);
  const path = chatPathNodes(chat, s.typing && s.typingAt ? s.typingAt : null);

  if (env || op <= 0) {
    clearChatBg(bg, rail);
    return;
  }

  if (multi) {
    const chars = chatCharacters(chat).filter((c) => !c.isEnvironment);
    const items = chars.map((c) => ({ c, src: bgImageFor(c, chat, path) })).filter((it) => it.src);
    if (!items.length) {
      clearChatBg(bg, rail);
      return;
    }
    const metrics = await Promise.all(items.map((it) => loadBgMetrics(it.src)));
    if (seq !== bgState.seq || !isCurrentChatView(s.chatId) || document.getElementById('chat-bg') !== bg) return;
    items.forEach((it, i) => { it.m = metrics[i]; });

    // How many full-height, uncropped images fit side by side in the viewport?
    const W = bg.clientWidth || window.innerWidth || 1200;
    const H = bg.clientHeight || window.innerHeight || 800;
    const budget = W / H;
    const aspects = items.map((it) => it.m.aspect).sort((a, b) => a - b);
    let capacity = 0;
    let totalAspect = 0;
    for (const a of aspects) {
      if (totalAspect + a <= budget + 0.001) { totalAspect += a; capacity++; }
      else break;
    }
    capacity = Math.max(1, Math.min(items.length, capacity));

    const byId = new Map(items.map((it) => [it.c.id, it]));
    const selected = [];
    const selectedIds = new Set();
    const addItem = (it) => {
      if (!it || selectedIds.has(it.c.id) || selected.length >= capacity) return false;
      selected.push(it);
      selectedIds.add(it.c.id);
      return true;
    };

    // Manual bring-backs (newest first) win; then current speakers; then random fill.
    const pins = Array.isArray(s.bgPins) ? s.bgPins : [];
    for (const id of pins) {
      if (selected.length >= capacity) break;
      addItem(byId.get(id));
    }
    const speakerItemsAll = turnSpeakerIds(s, chat, path)
      .map((id) => byId.get(id))
      .filter((it) => it && !selectedIds.has(it.c.id));
    const room = capacity - selected.length;
    let speakerItems = speakerItemsAll;
    if (speakerItems.length > room) speakerItems = shuffled(speakerItems);
    for (const it of speakerItems) {
      if (selected.length >= capacity) break;
      addItem(it);
    }
    const rest = shuffled(items.filter((it) => !selectedIds.has(it.c.id)));
    for (const it of rest) {
      if (selected.length >= capacity) break;
      addItem(it);
    }
    const hidden = items.filter((it) => !selectedIds.has(it.c.id));

    const key = ['group', W, H, op, ...selected.map((it) => `${it.c.id}:${it.src}`), '#', ...hidden.map((it) => `${it.c.id}:${it.src}`)].join('|');
    if (bgState.key === key) return;
    bgState.key = key;

    bg.classList.remove('is-empty', 'split-tb', 'split-lr');
    const strip = document.createElement('div');
    strip.className = 'group-bg';
    for (const it of selected) {
      const slot = document.createElement('div');
      slot.className = 'group-bg-slot';
      slot.dataset.charId = it.c.id;
      slot.dataset.charName = it.c.name;
      slot.style.aspectRatio = `${it.m.w} / ${it.m.h}`;
      slot.style.backgroundImage = `url("${it.src.replace(/"/g, '\\"')}")`;
      strip.appendChild(slot);
    }
    bg.innerHTML = '';
    bg.appendChild(strip);
    requestAnimationFrame(() => { if (bgState.key === key) strip.classList.add('active'); });

    if (rail) {
      if (!hidden.length) {
        rail.classList.add('hidden');
        rail.innerHTML = '';
      } else {
        rail.classList.remove('hidden');
        rail.innerHTML = `${pins.length ? `<button type="button" class="chat-bg-rail-reset" data-action="chat-bg-reset" title="Reset manual image picks" aria-label="Reset manual image picks">${icon('rotate')}</button>` : ''}${hidden.map((it) => `<button type="button" class="chat-bg-rail-btn" data-action="chat-bg-bring" data-id="${esc(it.c.id)}" title="Bring ${esc(it.c.name)} back" aria-label="Bring ${esc(it.c.name)} back">${avatarHtml(it.c, { size: 'md', src: it.src })}</button>`).join('')}`;
      }
    }
    return;
  }

  if (rail) { rail.classList.add('hidden'); rail.innerHTML = ''; }
  const fit = st.bgFit === 'cover' ? 'cover' : 'contain';
  const picked = st.bgSingleCharId ? findCharacter(st.bgSingleCharId) : null;
  const owner = picked || s.owner;
  const src = bgImageFor(owner, chat, path);
  if (!src) {
    clearChatBg(bg, rail);
    return;
  }
  let layers = bg.querySelectorAll('.bg-layer');
  if (!layers.length || bg.querySelector('.group-bg')) {
    bg.innerHTML = '<div class="bg-layer a"></div><div class="bg-layer b"></div>';
    layers = bg.querySelectorAll('.bg-layer');
    bgState.key = null;
    bgState.layer = 0;
  }
  bg.classList.remove('is-empty', 'split-tb', 'split-lr');
  const key = ['single', fit, op, src].join('|');
  if (bgState.key === key) return;
  bgState.key = key;
  const nextIdx = (bgState.layer + 1) % layers.length;
  const cur = layers[nextIdx === 0 ? 1 : 0];
  const next = layers[nextIdx];
  const activate = () => {
    if (bgState.key !== key) return;
    setSingleLayer(next, src, fit);
    void next.offsetWidth;
    next.classList.add('active');
    if (cur) cur.classList.remove('active');
    bgState.layer = nextIdx;
  };
  const img = new Image();
  img.onload = activate;
  img.onerror = activate;
  img.src = src;
  if (img.complete) activate();
}

/* ---- node rendering ------------------------------------------------------ */
function speakerInfo(n, chat) {
  const owner = chatOwner(chat);
  if (isEnvChat(chat)) return { ...(owner || {}), isEnvironment: true, name: 'Environment' };
  const id = n.characterId || chat.characterId;
  const c = findCharacter(id) || owner;
  return c || { name: 'Character', emoji: '🎭' };
}

function variantNav(n, chat) {
  const parent = chat.tree.nodes[n.parent];
  const siblings = parent?.children || [];
  if (siblings.length <= 1) return '';
  const idx = siblings.indexOf(n.id);
  return `<span class="variant-nav">
    <button type="button" class="icon-btn tiny" data-action="chat-variant" data-dir="-1" data-id="${esc(n.id)}" ${idx <= 0 ? 'disabled' : ''} title="Previous version" aria-label="Previous version">${icon('chevronLeft')}</button>
    <span class="variant-count">${idx + 1}/${siblings.length}</span>
    <button type="button" class="icon-btn tiny" data-action="chat-variant" data-dir="1" data-id="${esc(n.id)}" ${idx >= siblings.length - 1 ? 'disabled' : ''} title="Next version" aria-label="Next version">${icon('chevronRight')}</button>
  </span>`;
}

function nodeActions(n, chat) {
  const env = isEnvChat(chat);
  const aiEditOn = state.settings.aiEditEnabled !== false;
  const actions = [];
  actions.push(`<button type="button" class="msg-act" data-action="chat-copy" data-id="${esc(n.id)}" title="Copy text" aria-label="Copy text">${icon('copy')}</button>`);
  if (n.role !== 'scenario' && n.role !== 'summary') {
    actions.push(`<button type="button" class="msg-act" data-action="chat-edit" data-id="${esc(n.id)}" title="Edit message" aria-label="Edit message">${icon('pencil')}</button>`);
    actions.push(`<button type="button" class="msg-act danger" data-action="chat-delete" data-id="${esc(n.id)}" title="Delete message" aria-label="Delete message">${icon('trash')}</button>`);
  } else if (n.role === 'scenario') {
    actions.push(`<button type="button" class="msg-act" data-action="chat-edit" data-id="${esc(n.id)}" title="Edit opening scene" aria-label="Edit opening scene">${icon('pencil')}</button>`);
  }
  if (n.role === 'char' && aiEditOn) {
    actions.push(`<button type="button" class="msg-act" data-action="chat-ai-edit" data-id="${esc(n.id)}" title="Rewrite with AI" aria-label="Rewrite with AI">${icon('sparkles')}</button>`);
  }
  if (n.role === 'char' || n.role === 'scenario') {
    actions.push(`<button type="button" class="msg-act" data-action="chat-insert-ooc" data-id="${esc(n.id)}" title="Insert directive after this" aria-label="Insert directive after this">${icon('zap')}</button>`);
  }
  if (n.role === 'char') {
    actions.push(`<button type="button" class="msg-act" data-action="chat-regen" data-id="${esc(n.id)}" title="Regenerate this reply" aria-label="Regenerate this reply">${icon('rotate')}</button>`);
  }
  return `<span class="msg-actions">${actions.join('')}</span>`;
}

function editBoxHtml(n, extraMeta = '') {
  return `<div class="edit-box">
    <textarea id="inline-edit-ta" data-edit-id="${esc(n.id)}" rows="3" aria-label="Edit message">${esc(n.content)}</textarea>
    <div class="edit-box-actions">
      <span class="edit-hint">Editing creates a new branch — earlier versions stay available.</span>
      <button type="button" class="btn btn-ghost btn-sm" data-action="chat-edit-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="chat-edit-save" data-id="${esc(n.id)}">${icon('check')} Save</button>
    </div>
    ${extraMeta}
  </div>`;
}
function aiEditBoxHtml(n) {
  return `<div class="ai-edit-box">
    <div class="ai-edit-head">${icon('sparkles')} <span>Rewrite this reply with AI</span></div>
    <textarea id="inline-ai-ta" rows="2" placeholder="Tell the AI what to change — e.g. make them more hesitant, add the storm outside…" aria-label="AI rewrite instruction"></textarea>
    <div class="edit-box-actions">
      <span class="edit-hint">The rewrite becomes a new branch.</span>
      <button type="button" class="btn btn-ghost btn-sm" data-action="chat-ai-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="chat-ai-submit" data-id="${esc(n.id)}">${icon('sparkles')} Rewrite</button>
    </div>
  </div>`;
}

function injectionChipsHtml(n) {
  const ids = Array.isArray(n.characterIds) ? n.characterIds : [];
  if (!ids.length) return '';
  const chips = ids.map((id) => {
    const c = findCharacter(id);
    if (!c) return '';
    return `<span class="inj-char-chip">${avatarHtml(c, { size: 'xs' })} ${esc(c.name)}</span>`;
  }).filter(Boolean).join('');
  return chips ? `<div class="inj-char-row"><span class="inj-char-label">${icon('link')} Attached saved character${ids.length > 1 ? 's' : ''}</span>${chips}</div>` : '';
}

function nodeHtml(n, chat, p) {
  const env = isEnvChat(chat);
  const multi = isMultiChat(chat);
  const nav = variantNav(n, chat);
  const actions = nodeActions(n, chat);
  const editing = currentSession()?.editingId === n.id;
  const aiEditing = currentSession()?.aiEditId === n.id;

  if (n.role === 'summary') {
    return `<article class="node summary-node" data-id="${esc(n.id)}">
      <div class="summary-card"><div class="summary-head">${icon('scroll')} <span>Earlier conversation summarized</span></div><div class="rich-text">${md(expandTags(n.content, chat.characterId, chat.scenarioId || chat))}</div></div>
    </article>`;
  }

  if (n.role === 'scenario') {
    const body = editing ? editBoxHtml(n) : `<div class="rich-text">${md(expandTags(n.content, chat.characterId, chat.scenarioId || chat))}</div>`;
    return `<article class="node scenario-node${env ? ' is-env' : ''}" data-id="${esc(n.id)}">
      <div class="scenario-card">
        <div class="scenario-head"><span class="scenario-label">${env ? icon('env') : icon('clapper')} <span>${env ? 'Environment' : 'Opening scene'}</span></span><span class="scenario-head-actions">${nav}${actions}</span></div>
        ${body}
      </div>
    </article>`;
  }

  if (n.role === 'injection') {
    const dot = n.state === 'pending' ? `<span class="inj-pending-dot" title="Queued for the next reply"></span>` : '';
    const body = editing ? editBoxHtml(n) : `<div class="rich-text">${md(expandTags(n.content, chat.characterId, chat.scenarioId || chat))}${injectionChipsHtml(n)}</div>`;
    return `<article class="node directive-node${n.pending ? ' is-pending' : ''}" data-id="${esc(n.id)}">
      <div class="directive-card">
        <div class="directive-head"><span class="directive-label">${icon('zap')} <span>Directive</span>${dot}</span><span class="directive-actions">${nav}${actions}</span></div>
        ${body}
      </div>
    </article>`;
  }

  if (n.role === 'user') {
    const p2 = activePersona();
    const meta = `<div class="node-meta">${nav}${actions}</div>`;
    const body = editing
      ? editBoxHtml(n, meta)
      : `<div class="bubble user-bubble">${md(expandTags(n.content, chat.characterId, chat.scenarioId || chat))}${meta}</div>`;
    return `<article class="node user-node${n.pending ? ' is-pending' : ''}" data-id="${esc(n.id)}">
      <div class="node-body user-body">
        <div class="node-main">
          ${body}
          ${aiEditing ? aiEditBoxHtml(n) : ''}
        </div>
        <div class="node-avatar">${personaAvatar(p2, { size: 'sm', zoom: true })}</div>
      </div>
    </article>`;
  }

  // char / environment / group speaker
  const speaker = speakerInfo(n, chat);
  const isEnvSpeaker = !!speaker.isEnvironment;
  const pose = (!isEnvSpeaker && speaker.posesEnabled && n.poseId) ? getPose(speaker.id, n.poseId) : null;
  const avatarSrc = poseThumb(pose) || null;
  const speakerBadge = multi && !isEnvSpeaker ? `<div class="speaker-badge">${esc(speaker.name)}</div>` : '';
  const content = expandTags(n.content, isEnvSpeaker ? chat.characterId : speaker.id, chat.scenarioId || chat, null, { charName: speaker.name });
  const poseChip = pose ? `<span class="pose-chip" title="Pose on screen">${icon('image')} ${esc(pose.name)}</span>` : '';
  const meta = `<div class="node-meta">${nav}${poseChip}${actions}</div>`;
  const body = editing
    ? editBoxHtml(n, meta)
    : `<div class="bubble char-bubble">${speakerBadge}<div class="rich-text">${md(content)}</div>${meta}</div>`;
  const envLabel = isEnvSpeaker ? `<span class="speaker-label env-label">${icon('env')} Environment</span>` : '';
  return `<article class="node char-node${isEnvSpeaker ? ' is-env' : ''}${n.pending ? ' is-pending' : ''}" data-id="${esc(n.id)}">
    <div class="node-body">
      <div class="node-avatar">${avatarHtml(speaker, { size: 'sm', src: avatarSrc, zoom: !isEnvSpeaker })}</div>
      <div class="node-main">
        ${envLabel}
        ${body}
        ${aiEditing ? aiEditBoxHtml(n) : ''}
      </div>
    </div>
  </article>`;
}

function typingRowHtml(s) {
  const chat = s.chat;
  const env = isEnvChat(chat);
  const st = s.streaming || {};
  if (st.role === 'user') {
    const persona = activePersona();
    const live = s.streaming && s.streaming.text
      ? expandTags(s.streaming.text, chat.characterId, chat.scenarioId || chat)
      : '';
    return `<article class="node user-node is-streaming">
      <div class="node-body user-body">
        <div class="node-main"><div class="bubble user-bubble streaming-bubble">${live ? md(live) : `<span class="typing-dots"><i></i><i></i><i></i></span>`}</div></div>
        <div class="node-avatar">${personaAvatar(persona, { size: 'sm' })}</div>
      </div>
    </article>`;
  }
  if (st.directing && !env) {
    return `<article class="node char-node is-streaming">
      <div class="node-body"><div class="node-main"><div class="scene-continues"><span class="typing-dots"><i></i><i></i><i></i></span> The scene continues — deciding who speaks next</div></div></div>
    </article>`;
  }
  const speaker = st.characterId ? findCharacter(st.characterId) : (env ? { isEnvironment: true, name: 'Environment' } : s.owner);
  const isEnvSpeaker = speaker?.isEnvironment;
  const live = s.streaming && s.streaming.text
    ? expandTags(s.streaming.text, isEnvSpeaker ? chat.characterId : (speaker?.id || chat.characterId), chat.scenarioId || chat, null, { charName: speaker?.name })
    : '';
  const badge = isMultiChat(chat) && speaker && !isEnvSpeaker ? `<div class="speaker-badge">${esc(speaker.name)}</div>` : '';
  return `<article class="node char-node is-streaming${isEnvSpeaker ? ' is-env' : ''}">
    <div class="node-body">
      <div class="node-avatar">${avatarHtml(speaker, { size: 'sm' })}</div>
      <div class="node-main">
        ${isEnvSpeaker ? `<span class="speaker-label env-label">${icon('env')} Environment</span>` : ''}
        <div class="bubble char-bubble streaming-bubble">${badge}${live ? `<div class="rich-text">${md(live)}</div>` : `<span class="typing-dots"><i></i><i></i><i></i></span>`}</div>
      </div>
    </div>
  </article>`;
}

function renderFeed(opts = {}) {
  const s = currentSession();
  if (!s || !isCurrentChatView(s.chatId)) return;
  const feed = document.getElementById('chat-feed');
  const sc = document.getElementById('chat-scroll');
  if (!feed || !sc) return;
  const prevTop = sc.scrollTop;
  const persona = activePersona();
  const path = chatPathNodes(s.chat, s.typing && s.typingAt ? s.typingAt : null);
  let html = path.map((n) => nodeHtml(n, s.chat, persona)).join('');
  if (s.typing) html += typingRowHtml(s);
  if (!path.length && !s.typing) {
    html = `<div class="feed-empty"><div class="feed-empty-icon">${icon('chat')}</div><p>No messages yet. Write the first line below.</p></div>`;
  }
  feed.innerHTML = html;
  // Auto-size inline editors.
  const editTa = feed.querySelector('#inline-edit-ta');
  if (editTa) { editTa.dataset.maxHeight = '300'; autoGrow(editTa); }
  const aiTa = feed.querySelector('#inline-ai-ta');
  if (aiTa) { aiTa.dataset.maxHeight = '200'; autoGrow(aiTa); }
  if (opts.keepScroll || !s.stickToBottom) {
    sc.scrollTop = prevTop;
  } else {
    sc.scrollTop = sc.scrollHeight;
  }
  updateJumpButton();
  updateStreamingBubble();
}

function updateStreamingBubble() {
  const s = currentSession();
  if (!s || !s.streaming || !s.streaming.text) return;
  const bubble = document.querySelector('#chat-feed .is-streaming .streaming-bubble');
  if (!bubble) { renderFeed({ keepScroll: true }); return; }
  if (s.streaming.role === 'user') {
    bubble.innerHTML = md(s.streaming.text);
  } else {
    const badge = bubble.querySelector('.speaker-badge')?.outerHTML || '';
    bubble.innerHTML = `${badge}<div class="rich-text">${md(s.streaming.text)}</div>`;
  }
}

function updateJumpButton() {
  const sc = document.getElementById('chat-scroll');
  const btn = document.getElementById('jump-bottom');
  if (!sc || !btn) return;
  const atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight <= 80;
  btn.classList.toggle('hidden', atBottom);
}

/* ---- header -------------------------------------------------------------- */
function headerTitleData(s) {
  const chat = s.chat;
  const env = isEnvChat(chat);
  const multi = isMultiChat(chat);
  const owner = s.owner;
  let titleName = 'Environment';
  let subtitle = 'Solo environment · no character';
  let avatars = avatarHtml({ isEnvironment: true }, { size: 'md' });
  if (multi) {
    const chars = chatCharacters(chat);
    titleName = chars.map((c) => c.name).join(' & ');
    subtitle = `${chars.length} characters in a shared scene`;
    avatars = `<span class="stack-avatars">${chars.slice(0, 3).map((c) => avatarHtml(c, { size: 'sm' })).join('')}</span>`;
  } else if (!env && owner) {
    titleName = owner.name;
    avatars = avatarHtml(owner, { size: 'md' });
    const scen = chat.scenarioTitle || (chat.scenarioId === 'signature' ? 'Signature scene' : null);
    subtitle = scen || (owner.note || owner.description || 'Character chat');
  }
  const scenBadge = !env && !multi && chat.scenarioTitle
    ? `<span class="tag tag-accent">${icon('clapper')} ${esc(chat.scenarioTitle)}</span>` : '';
  return { env, multi, owner, titleName, subtitle, avatars, scenBadge };
}

function renderHeader() {
  const s = currentSession();
  const bar = document.getElementById('chat-topbar');
  if (!s || !bar || !isCurrentChatView(s.chatId)) return;
  const h = headerTitleData(s);
  const live = effectiveAi();
  bar.innerHTML = `<div class="chat-head-left">
      <button type="button" class="icon-btn mobile-only" data-action="open-sidebar" aria-label="Open navigation">${icon('menu')}</button>
      <a class="icon-btn" href="#/home" title="All conversations" aria-label="Back to conversations">${icon('arrowLeft')}</a>
      <button type="button" class="chat-owner-avatar" data-action="chat-owner-info" title="${h.env ? 'Solo environment' : 'Edit character'}" aria-label="Owner details">${h.avatars}</button>
      <div class="chat-head-text">
        <div class="chat-head-line">
          <button type="button" class="chat-owner-name" data-action="chat-owner-info">${esc(h.titleName)}</button>
          <span class="chat-head-dot">·</span>
          <button type="button" class="chat-title-btn" data-action="chat-rename" title="Rename conversation">${esc(s.chat.title || 'Untitled chat')} ${icon('pencil')}</button>
        </div>
        <div class="chat-sub-line">
          <span class="chat-sub-text">${esc(trunc(h.subtitle, 76))}</span>
          ${h.scenBadge}
          ${h.env ? `<span class="tag tag-env">${icon('env')} Solo scene</span>` : ''}
          ${h.multi ? `<span class="tag tag-soft">${icon('users')} Group</span>` : ''}
        </div>
      </div>
    </div>
    <div class="chat-head-right">
      <span class="head-ai-pill ${live.apiKey || live.provider === 'ollama' ? 'live' : 'sim'}" title="Active AI preset"><span class="status-dot"></span>${esc(live.apiKey || live.provider === 'ollama' ? (activePreset()?.name || providerLabel(live.provider)) : 'Simulated')}</span>
      <button type="button" class="icon-btn" data-action="chat-history" title="Conversation history" aria-label="Conversation history">${icon('clock')}</button>
      ${state.settings.agentSidebarEnabled !== false ? `<button type="button" class="icon-btn" data-action="open-agent" title="Build Agent" aria-label="Open Build Agent">${icon('sparkles')}</button>` : ''}
      <button type="button" class="icon-btn" data-action="chat-more" title="More actions" aria-label="More actions">${icon('more')}</button>
    </div>`;
}

/* ---- composer ------------------------------------------------------------ */
function composerStatusHtml() {
  const ai = effectiveAi();
  const live = !!(ai.apiKey || ai.provider === 'ollama');
  const label = activePreset()?.name || providerLabel(ai.provider);
  if (live) {
    return `<span class="composer-status live"><span class="status-dot"></span>Live · ${esc(label)}${ai.model ? ' · ' + esc(trunc(ai.model, 30)) : ''}</span>`;
  }
  return `<span class="composer-status sim"><span class="status-dot"></span>Simulated replies · <button type="button" class="link-btn" data-action="chat-go-settings">connect an AI key</button></span>`;
}

function renderComposer() {
  const s = currentSession();
  const wrap = document.getElementById('chat-composer');
  if (!s || !wrap || !isCurrentChatView(s.chatId)) return;
  const env = isEnvChat(s.chat);
  const multi = isMultiChat(s.chat);
  const tip = chatTip(s.chat);
  const bannerUser = tip && tip.role === 'user' && !s.typing;
  const bannerInj = tip && tip.role === 'injection' && !s.typing;
  const attached = env ? s.steerAttached.map((id) => findCharacter(id)).filter(Boolean) : [];

  let banner = '';
  if (bannerUser || bannerInj) {
    banner = `<div class="composer-banner ${bannerInj ? 'is-directive' : ''}">
      <span class="composer-banner-icon">${icon(bannerInj ? 'zap' : 'chat')}</span>
      <span class="composer-banner-text">${bannerInj ? 'Directive queued — ready to shape the next reply.' : 'Your message is waiting for a reply.'}</span>
      <span class="spacer"></span>
      ${bannerUser ? `<button type="button" class="btn btn-ghost btn-sm" data-action="chat-rewrite-user" title="Regenerate your last message">${icon('rotate')} Rewrite</button>` : ''}
      <button type="button" class="btn btn-primary btn-sm" data-action="chat-generate-tip" ${s.typing ? 'disabled' : ''}>${icon('play')} Generate reply</button>
    </div>`;
  }

  const steerBar = s.steer ? `<div class="composer-steer-bar">
      <span class="steer-pill">${icon('zap')} Directing the scene</span>
      <span class="steer-hint">${env ? 'Describe what happens or who you meet — attach a saved character so the AI can bring them in.' : 'Tell the AI what should happen next. This does not send a message as your persona.'}</span>
      <span class="spacer"></span>
      ${env ? `<button type="button" class="btn btn-soft btn-xs" data-action="chat-attach-char">${icon('link')} ${attached.length ? 'Edit attached' : 'Attach character'}</button>` : ''}
      <button type="button" class="icon-btn tiny" data-action="chat-cancel-steer" title="Cancel directive mode" aria-label="Cancel directive mode">${icon('x')}</button>
    </div>` : '';

  const chips = s.steer && env && attached.length ? `<div class="composer-attach-chips">
      <span class="attach-label">${icon('link')} In this directive</span>
      ${attached.map((c) => `<span class="attach-chip">${avatarHtml(c, { size: 'xs' })} <span>${esc(c.name)}</span><button type="button" data-action="chat-detach-char" data-id="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">${icon('x')}</button></span>`).join('')}
    </div>` : '';

  const placeholder = s.steer
    ? (env ? 'Direct the scene — e.g. “I meet a stranger here” and attach a saved character…' : 'Direct the scene — what should happen next?')
    : (env ? 'What do you do in this place?' : 'Write your reply…');

  wrap.innerHTML = `<div class="composer-card${s.steer ? ' is-steering' : ''}">
    ${banner}${steerBar}${chips}
    <div class="composer-row">
      <button type="button" class="composer-tool-btn" data-action="chat-tools" title="Composer tools" aria-label="Composer tools">${icon('plus')}</button>
      ${s.steer ? `<span class="mode-indicator">${icon('zap')}</span>` : ''}
      <textarea id="msg-input" rows="1" placeholder="${esc(placeholder)}" aria-label="Message">${esc(s.input)}</textarea>
      <button type="button" class="send-btn${s.steer ? ' direct' : ''}" id="chat-send-btn" data-action="chat-send" title="${s.steer ? 'Send directive' : 'Send message'}" aria-label="${s.steer ? 'Send directive' : 'Send message'}" ${s.typing ? 'disabled' : ''}>${icon(s.steer ? 'zap' : 'send')}</button>
    </div>
    <div class="composer-foot">
      ${composerStatusHtml()}
      <span class="composer-shortcut">Enter to send · Shift+Enter for a new line</span>
    </div>
  </div>`;

  const ta = wrap.querySelector('#msg-input');
  const sendBtn = wrap.querySelector('#chat-send-btn');
  if (!ta) return;
  ta.dataset.maxHeight = '240';
  autoGrow(ta);
  const sync = () => {
    s.input = ta.value;
    autoGrow(ta);
    if (sendBtn) sendBtn.disabled = s.typing || !ta.value.trim();
  };
  ta.addEventListener('input', sync);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (s.typing) return;
      submitComposer();
    }
  });
  if (sendBtn) sendBtn.disabled = s.typing || !ta.value.trim();
}

function renderChatAll(opts = {}) {
  const s = currentSession();
  if (!s || !isCurrentChatView(s.chatId)) return;
  renderHeader();
  renderFeed(opts);
  renderComposer();
  applyChatBg();
}

async function renderChatView(root, chatId) {
  const found = findChat(chatId);
  if (!found) {
    root.innerHTML = `<div class="view"><div class="empty-state"><div class="empty-icon">${icon('chat')}</div><h3>Conversation not found</h3><p>It may have been deleted, or the link is out of date.</p><a class="btn btn-primary" href="#/home">Back to conversations</a></div></div>`;
    return;
  }
  const s = getSession(found);
  currentViewChatId = chatId;
  ui.activeCharacterId = found.chat.characterId;
  ui.activeChatIds[found.chat.characterId] = chatId;
  saveUi();
  emit('state-changed');
  const ids = new Set([found.chat.characterId, ...(found.chat.characterIds || [])]);
  await Promise.all([...ids].map((id) => {
    const c = findCharacter(id);
    return c && !c.isEnvironment ? loadPoses(id, false) : Promise.resolve([]);
  }).map((p) => p.catch(() => [])));

  root.innerHTML = `<section class="view chat-view" data-view="chat">
    <div class="chat-backdrop is-empty" id="chat-bg"></div>
    <div class="chat-bg-rail hidden" id="chat-bg-rail" aria-label="Hidden character images"></div>
    <header class="chat-topbar" id="chat-topbar"></header>
    <div class="chat-scroll" id="chat-scroll" tabindex="-1">
      <div class="chat-feed" id="chat-feed"></div>
    </div>
    <button type="button" class="jump-bottom hidden" id="jump-bottom" data-action="chat-jump-bottom" aria-label="Jump to latest">${icon('chevronDown')}</button>
    <div class="chat-composer-wrap"><div class="chat-composer" id="chat-composer"></div></div>
  </section>`;

  const sc = root.querySelector('#chat-scroll');
  sc.addEventListener('scroll', () => {
    const atBottom = sc.scrollHeight - sc.scrollTop - sc.clientHeight <= 80;
    s.stickToBottom = atBottom;
    updateJumpButton();
  }, { passive: true });
  s.stickToBottom = true;
  renderChatAll();
  requestAnimationFrame(() => { sc.scrollTop = sc.scrollHeight; });
  setTimeout(() => root.querySelector('#msg-input')?.focus({ preventScroll: true }), 80);
}

/* ---- streaming & generation --------------------------------------------- */
function handleStreamEvent(ev, s) {
  if (!s) return;
  if (ev.type === 'delta') {
    if (!s.streaming) s.streaming = { role: 'char', text: '' };
    s.streaming.text += ev.text || '';
    if (isCurrentChatView(s.chatId)) updateStreamingBubble();
    return;
  }
  if (ev.type === 'next_char') {
    if (!s.streaming) s.streaming = { role: 'char', text: '' };
    const prevSpeaker = s.streaming.characterId;
    const speakers = new Set(Array.isArray(s.streaming.speakers) ? s.streaming.speakers : []);
    if (prevSpeaker) speakers.add(prevSpeaker);
    if (ev.characterId) speakers.add(ev.characterId);
    s.streaming.speakers = [...speakers];
    s.streaming.characterId = ev.characterId || null;
    s.streaming.charName = ev.charName || '';
    s.streaming.text = '';
    s.streaming.directing = false;
    if (isCurrentChatView(s.chatId)) { renderFeed({ keepScroll: true }); applyChatBg(); }
    return;
  }
  if (ev.type === 'directing') {
    if (s.streaming) { s.streaming.directing = true; s.streaming.text = ''; }
    if (isCurrentChatView(s.chatId)) { renderFeed({ keepScroll: true }); renderComposer(); }
    return;
  }
  if (ev.type === 'reply_saved') {
    if (ev.chat) mergeChat(s.chat, ev.chat);
    if (ev.node) {
      s.typingAt = ev.node.id;
      if (s.streaming) {
        const speakers = new Set(Array.isArray(s.streaming.speakers) ? s.streaming.speakers : []);
        if (ev.node.characterId) speakers.add(ev.node.characterId);
        if (s.streaming.characterId) speakers.add(s.streaming.characterId);
        s.streaming.speakers = [...speakers];
        s.streaming.text = ''; s.streaming.directing = false;
        if (ev.node.characterId) s.streaming.characterId = ev.node.characterId;
      }
    }
    if (isCurrentChatView(s.chatId)) { renderFeed({ keepScroll: true }); renderComposer(); applyChatBg(); }
    return;
  }
  if (ev.type === 'pose') {
    const isPrimaryPose = !ev.characterId || ev.characterId === s.chat.characterId;
    if (isPrimaryPose) {
      if (ev.reset) s.chat.poseId = ev.poseId || null;
      else if (ev.poseId) s.chat.poseId = ev.poseId;
    }
    if (isCurrentChatView(s.chatId)) applyChatBg();
    if (ev.poseName) {
      const who = ev.charName && isMultiChat(s.chat) ? `${ev.charName} — ` : '';
      toast(ev.reset ? `Back to ${ev.poseName}` : `${who}Pose: ${ev.poseName}`, 'info', 1500);
    }
    return;
  }
  if (ev.type === 'title' && ev.title) {
    s.chat.title = ev.title;
    if (isCurrentChatView(s.chatId)) renderHeader();
    return;
  }
  if (ev.type === 'done') {
    if (ev.chat) mergeChat(s.chat, ev.chat);
    if (ev.title) s.chat.title = ev.title;
    return;
  }
  if (ev.type === 'error') {
    if (ev.chat) mergeChat(s.chat, ev.chat);
    return;
  }
}

async function recoverGeneration(chatId, session) {
  for (let i = 0; i < 45; i++) {
    await sleep(i === 0 ? 500 : 1000);
    try {
      const g = await api(`/chats/${chatId}/generation`);
      if (!g) continue;
      if (g.active) continue;
      if (g.done || g.chat) {
        if (g.error) throw new Error(g.error);
        if (g.chat) { mergeChat(session.chat, g.chat); return g; }
        return { done: true };
      }
      if (!g.active && !g.done) return null;
    } catch (e) {
      if (e.message && !/fetch|network/i.test(e.message)) throw e;
    }
  }
  return null;
}

function finishStream(s, { error = null, onFail = null } = {}) {
  s.typing = false;
  s.typingAt = null;
  s.streaming = null;
  if (error) {
    if (isCurrentChatView(s.chatId)) toast(error, 'error');
    if (onFail) onFail();
  }
  if (isCurrentChatView(s.chatId) && currentSession() === s) {
    renderChatAll();
    requestAnimationFrame(() => {
      const sc = document.getElementById('chat-scroll');
      if (sc && s.stickToBottom) sc.scrollTop = sc.scrollHeight;
    });
  }
  emit('state-changed');
}

async function runStream(path, body, s, { onFail = null } = {}) {
  let terminal = null;
  let streamError = null;
  try {
    terminal = await apiSSE(path, body, (ev) => handleStreamEvent(ev, s));
  } catch (e) {
    streamError = e;
    try {
      const rec = await recoverGeneration(s.chat.id, s);
      if (rec) terminal = rec.error ? { type: 'error', error: rec.error, chat: rec.chat } : { type: 'done', chat: rec.chat };
    } catch (re) { streamError = re; }
  }
  if (terminal?.type === 'error') {
    finishStream(s, { error: terminal.error || 'Generation failed', onFail });
    return terminal;
  }
  if (streamError) {
    finishStream(s, { error: streamError.message || 'Generation failed', onFail });
    return null;
  }
  if (!terminal) {
    // Stream ended without a terminal event: try recovery once.
    try {
      const rec = await recoverGeneration(s.chat.id, s);
      if (rec) { mergeChat(s.chat, rec.chat || s.chat); }
    } catch (e) { finishStream(s, { error: e.message, onFail }); return null; }
  }
  finishStream(s);
  return terminal;
}

function optimisticAdd(chat, role, content, parentId, extra = null) {
  const parent = chat.tree.nodes[parentId] || chat.tree.nodes.root;
  const n = {
    id: 'tmp-' + Math.random().toString(36).slice(2, 10),
    role, content, parent: parent.id, children: [], active: 0,
    createdAt: Date.now(), pending: true,
  };
  if (role === 'injection') n.state = 'pending';
  if (extra?.characterIds?.length) n.characterIds = extra.characterIds.slice();
  chat.tree.nodes[n.id] = n;
  parent.children.push(n.id);
  parent.active = parent.children.length - 1;
  return n;
}
function removeOptimistic(chat, node) {
  if (!node) return;
  delete chat.tree.nodes[node.id];
  const parent = chat.tree.nodes[node.parent];
  if (parent) {
    parent.children = parent.children.filter((x) => x !== node.id);
    parent.active = Math.max(0, Math.min(parent.active || 0, parent.children.length - 1));
  }
}

async function sendUser() {
  const s = currentSession();
  if (!s || s.typing) return;
  const text = s.input.trim();
  if (!text) return;
  s.input = '';
  s.stickToBottom = true;
  const ta = document.getElementById('msg-input');
  if (ta) { ta.value = ''; autoGrow(ta); }
  const parentId = chatTip(s.chat)?.id || 'root';
  const tmp = optimisticAdd(s.chat, 'user', text, parentId);
  s.typing = true;
  s.typingAt = tmp.id;
  s.streaming = { role: 'char', text: '', characterId: s.chat.characterId, charName: s.owner?.name || '', directing: false };
  renderChatAll();
  await runStream(`/chats/${s.chat.id}/messages`, { role: 'user', content: text }, s, {
    onFail: () => {
      removeOptimistic(s.chat, tmp);
      s.input = text;
    },
  });
}

async function sendInjection() {
  const s = currentSession();
  if (!s || s.typing) return;
  const text = s.input.trim();
  if (!text) return;
  const attached = isEnvChat(s.chat) ? s.steerAttached.slice() : [];
  s.input = '';
  const ta = document.getElementById('msg-input');
  if (ta) { ta.value = ''; autoGrow(ta); }
  const parentId = chatTip(s.chat)?.id || 'root';
  const tmp = optimisticAdd(s.chat, 'injection', text, parentId, attached.length ? { characterIds: attached } : null);
  s.steer = false;
  s.steerAttached = [];
  renderChatAll();
  try {
    const r = await api(`/chats/${s.chat.id}/messages`, {
      method: 'POST',
      body: { role: 'injection', content: text, characterIds: attached },
    });
    if (r.chat) mergeChat(s.chat, r.chat);
    if (isCurrentChatView(s.chatId)) { renderChatAll(); }
    emit('state-changed');
    toast('Directive queued for the next scene beat', 'success', 2200);
  } catch (e) {
    removeOptimistic(s.chat, tmp);
    s.input = text;
    s.steer = true;
    if (attached.length) s.steerAttached = attached;
    renderChatAll();
    toast(e.message || 'Could not queue directive', 'error');
  }
}

function submitComposer() {
  const s = currentSession();
  if (!s || s.typing || !s.input.trim()) return;
  if (s.steer) sendInjection();
  else sendUser();
}

async function generateReplyAt(parentId, opts = {}) {
  const s = currentSession();
  if (!s || s.typing || !parentId || parentId === 'root') return;
  const multi = isMultiChat(s.chat);
  s.typing = true;
  s.typingAt = parentId;
  s.stickToBottom = true;
  s.streaming = {
    role: opts.asUser ? 'user' : 'char',
    text: '',
    characterId: opts.characterId || s.chat.characterId,
    charName: '',
    directing: false,
  };
  renderChatAll();
  const body = { parentId };
  if (opts.characterId) body.characterId = opts.characterId;
  if (opts.asUser) { body.asUser = true; body.guidance = opts.guidance || ''; }
  await runStream(`/chats/${s.chat.id}/generate`, body, s);
}

async function respondAsMe() {
  const s = currentSession();
  if (!s || s.typing) return;
  const guidance = s.input.trim();
  s.input = '';
  const tip = chatTip(s.chat);
  if (!tip || tip.id === 'root') return;
  await generateReplyAt(tip.id, { asUser: true, guidance });
}

async function rewriteLastUser() {
  const s = currentSession();
  if (!s || s.typing) return;
  const tip = chatTip(s.chat);
  if (!tip || tip.role !== 'user' || !tip.parent || tip.parent === 'root') return;
  const guidance = s.input.trim();
  s.input = '';
  const parentId = tip.parent;
  s.typing = true;
  s.typingAt = parentId;
  s.stickToBottom = true;
  s.streaming = { role: 'user', text: '', directing: false };
  renderChatAll();
  await runStream(`/chats/${s.chat.id}/generate`, { parentId, asUser: true, guidance }, s);
}

async function regenMsg(id) {
  const s = currentSession();
  if (!s || s.typing) return;
  const node = s.chat.tree.nodes[id];
  if (!node || node.role !== 'char') return;
  if (!isMultiChat(s.chat)) {
    await generateReplyAt(node.parent, { characterId: node.characterId || null });
    return;
  }
  let startId = node.parent;
  for (let i = 0; i < 100; i++) {
    const n = s.chat.tree.nodes[startId];
    if (!n || n.role !== 'char') break;
    startId = n.parent;
  }
  await generateReplyAt(startId, {});
}

async function deleteNodeFlow(id) {
  const s = currentSession();
  if (!s || s.typing) return;
  const node = s.chat.tree.nodes[id];
  if (!node) return;
  const isInj = node.role === 'injection';
  const isScenario = node.role === 'scenario';
  if (isScenario) { toast('The opening scene can be edited, not deleted', 'info'); return; }
  const ok = await confirmDialog({
    title: isInj ? 'Remove directive?' : 'Delete this message?',
    message: isInj
      ? 'The directive will be removed. Messages after it stay in the conversation.'
      : 'This deletes the message, all its alternative versions and everything after it. A database snapshot is saved first.',
    confirmText: isInj ? 'Remove directive' : 'Delete message', danger: true,
  });
  if (!ok) return;
  try {
    const r = await api(`/chats/${s.chat.id}/nodes/${id}`, { method: 'DELETE' });
    mergeChat(s.chat, r.chat);
    if (isCurrentChatView(s.chatId)) { renderChatAll({ keepScroll: true }); }
    emit('state-changed');
    toast(isInj ? 'Directive removed' : 'Message deleted', 'success');
  } catch (e) { toast(e.message, 'error'); }
}

async function saveEdit(id) {
  const s = currentSession();
  if (!s) return;
  const ta = document.getElementById('inline-edit-ta');
  const content = ta?.value.trim() || '';
  if (!content) { toast('Message cannot be empty', 'warn'); ta?.focus(); return; }
  try {
    const r = await api(`/chats/${s.chat.id}/nodes/${id}`, { method: 'PUT', body: { content } });
    mergeChat(s.chat, r.chat);
    s.editingId = null;
    renderChatAll({ keepScroll: true });
    emit('state-changed');
    toast('Message updated', 'success');
  } catch (e) { toast(e.message, 'error'); }
}

async function saveAiEdit(id) {
  const s = currentSession();
  if (!s) return;
  const ta = document.getElementById('inline-ai-ta');
  const instruction = ta?.value.trim() || '';
  if (!instruction) { toast('Describe what to change', 'warn'); ta?.focus(); return; }
  const btn = document.querySelector('[data-action="chat-ai-submit"]');
  if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Rewriting…`; }
  try {
    const r = await api(`/chats/${s.chat.id}/nodes/${id}/ai-edit`, { method: 'POST', body: { instruction } });
    mergeChat(s.chat, r.chat);
    s.aiEditId = null;
    renderChatAll({ keepScroll: true });
    emit('state-changed');
    toast('Reply rewritten', 'success');
  } catch (e) {
    toast(e.message, 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon('sparkles')} Rewrite`; }
  }
}

async function insertOocAt(id) {
  const s = currentSession();
  if (!s) return;
  try {
    const r = await api(`/chats/${s.chat.id}/nodes/${id}/insert-ooc`, { method: 'POST', body: { content: '' } });
    mergeChat(s.chat, r.chat);
    s.editingId = r.node.id;
    renderChatAll({ keepScroll: true });
    setTimeout(() => document.getElementById('inline-edit-ta')?.focus(), 50);
  } catch (e) { toast(e.message, 'error'); }
}

async function switchVariant(id, dir) {
  const s = currentSession();
  if (!s || s.typing) return;
  const node = s.chat.tree.nodes[id];
  const parent = node && s.chat.tree.nodes[node.parent];
  if (!parent) return;
  const idx = parent.children.indexOf(id);
  const targetId = parent.children[idx + dir];
  if (!targetId) return;
  try {
    const r = await api(`/chats/${s.chat.id}/switch`, { method: 'POST', body: { nodeId: targetId } });
    mergeChat(s.chat, r.chat);
    renderChatAll({ keepScroll: true });
    applyChatBg();
    emit('state-changed');
  } catch (e) { toast(e.message, 'error'); }
}

/* ---- chat actions / modals ---------------------------------------------- */
function openChatHistory() {
  const s = currentSession();
  if (!s) return;
  const owner = s.owner;
  const env = isEnvChat(s.chat);
  const chats = (owner?.chats || []).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const body = `<div class="history-panel">
    <div class="history-top">
      <button type="button" class="btn btn-primary" id="history-new-btn">${icon('plus')} ${env ? 'New solo scene' : 'New chat'}</button>
      <span class="spacer"></span>
      <span class="muted-count">${chats.length} conversation${chats.length === 1 ? '' : 's'}</span>
    </div>
    <div class="history-list">
      ${chats.map((ch) => `
        <a class="history-row${ch.id === s.chat.id ? ' active' : ''}" href="#/chat/${encodeURIComponent(ch.id)}">
          <span class="history-main">
            <span class="history-title">${esc(ch.title || 'Untitled chat')}</span>
            <span class="history-sub">${chatPathNodes(ch).filter((n) => n.role !== 'root' && n.role !== 'scenario').length} messages · updated ${esc(timeAgo(ch.updatedAt))}</span>
          </span>
          ${ch.id === s.chat.id ? `<span class="tag tag-live">${icon('check')} Open</span>` : icon('chevronRight')}
        </a>`).join('')}
    </div>
  </div>`;
  openModal({
    title: env ? 'Solo scenes' : `Chats with ${owner?.name || 'character'}`,
    subtitle: 'Switch conversations or manage the one you are in.',
    body, size: 'md', sheet: true,
    onMount({ el, close }) {
      el.querySelectorAll('.history-row').forEach((a) => a.addEventListener('click', () => close()));
      el.querySelector('#history-new-btn')?.addEventListener('click', () => {
        close();
        if (env) openLauncher({ mode: 'solo' });
        else openLauncher({ mode: 'character', characterId: owner?.id });
      });
    },
  });
}

function renameChatFlow() {
  const s = currentSession();
  if (!s) return;
  openModal({
    title: 'Rename conversation',
    size: 'sm',
    body: `<div class="field"><label for="rename-input">Title</label><input id="rename-input" type="text" maxlength="80" value="${esc(s.chat.title || '')}" autocomplete="off"></div>`,
    footer: `<span class="spacer"></span><button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" id="rename-save">${icon('check')} Save title</button>`,
    onMount({ el, close }) {
      const input = el.querySelector('#rename-input');
      const save = async () => {
        const t = input.value.trim();
        if (!t) { toast('Title is required', 'warn'); input.focus(); return; }
        try {
          await renameChat(s.chat.id, t);
          renderHeader();
          emit('state-changed');
          close();
          toast('Conversation renamed', 'success');
        } catch (e) { toast(e.message, 'error'); }
      };
      el.querySelector('#rename-save').addEventListener('click', save);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
      setTimeout(() => { input.focus(); input.select(); }, 60);
    },
  });
}

function openChatMore(anchor) {
  const s = currentSession();
  if (!s) return;
  const env = isEnvChat(s.chat);
  const owner = s.owner;
  const items = [
    { label: 'Rename conversation', icon: 'pencil', onClick: renameChatFlow },
    { label: 'Conversation history', icon: 'clock', onClick: openChatHistory },
    { separator: true },
    { label: 'Compact conversation', icon: 'scroll', desc: 'Summarize older messages', onClick: async () => {
      try {
        const r = await api(`/chats/${s.chat.id}/compact`, { method: 'POST' });
        mergeChat(s.chat, r.chat);
        renderChatAll({ keepScroll: true });
        emit('state-changed');
        toast('Conversation compacted', 'success');
      } catch (e) { toast(e.message, 'error'); }
    } },
    { label: 'Generate new title', icon: 'sparkles', onClick: async () => {
      try {
        const r = await api(`/chats/${s.chat.id}/generate-title`, { method: 'POST' });
        if (r.chat) mergeChat(s.chat, r.chat);
        renderHeader();
        emit('state-changed');
        toast(`Title: ${r.title || s.chat.title}`, 'success');
      } catch (e) { toast(e.message, 'error'); }
    } },
  ];
  if (!env && !isMultiChat(s.chat) && owner) {
    items.push({ separator: true });
    items.push({ label: 'Edit character', icon: 'masks', onClick: () => openCharacterEditor(owner.id) });
  }
  if (env) items.push({ label: 'New solo scene', icon: 'plus', onClick: () => openLauncher({ mode: 'solo' }) });
  items.push({ separator: true });
  items.push({ label: 'Delete conversation', icon: 'trash', danger: true, onClick: async () => {
    const ok = await confirmDialog({
      title: 'Delete conversation?',
      message: `“${s.chat.title || 'Untitled chat'}” and all its branches will be permanently removed. A snapshot is saved first.`,
      confirmText: 'Delete conversation', danger: true,
    });
    if (!ok) return;
    try {
      await deleteChat(s.chat.id);
      sessions.delete(s.chat.id);
      emit('state-changed');
      toast('Conversation deleted', 'success');
      location.hash = '#/home';
    } catch (e) { toast(e.message, 'error'); }
  } });
  openPopover(anchor, items, { width: 250 });
}

function openChatTools(anchor) {
  const s = currentSession();
  if (!s) return;
  const env = isEnvChat(s.chat);
  const multi = isMultiChat(s.chat);
  const items = [
    { heading: 'Composer tools' },
    { label: 'Direct the scene (OOC)', icon: 'zap', active: s.steer, desc: 'Steer what happens next without speaking as yourself', onClick: () => toggleSteer(!s.steer) },
    { label: 'Respond as me', icon: 'user', desc: 'Let AI write your next action in your voice', onClick: () => respondAsMe() },
  ];
  if (env) items.push({ label: 'Attach saved character', icon: 'link', desc: 'Bring a saved character into your directive so you can meet them', onClick: () => { if (!s.steer) toggleSteer(true); openAttachCharacterModal(); } });
  if (multi) {
    items.push({ separator: true });
    items.push({ heading: 'Let a character speak' });
    for (const c of chatCharacters(s.chat)) {
      items.push({ label: c.name, icon: 'user', desc: 'Generate their next reply', onClick: () => {
        const tip = chatTip(s.chat);
        if (tip && !s.typing) generateReplyAt(tip.id, { characterId: c.id });
      } });
    }
  }
  openPopover(anchor, items, { width: 290, align: 'start' });
}

function toggleSteer(active) {
  const s = currentSession();
  if (!s) return;
  s.steer = active;
  if (!active) s.steerAttached = [];
  renderComposer();
  setTimeout(() => document.getElementById('msg-input')?.focus(), 30);
}

function openAttachCharacterModal() {
  const s = currentSession();
  if (!s) return;
  const chars = state.characters.filter((c) => !c.isEnvironment);
  const selected = new Set(s.steerAttached);
  const body = `<div class="attach-modal">
    <p class="field-hint" style="margin-bottom:10px">Attached characters are described in your directive with their persona, variables and signature scene, so the AI can bring them into the solo environment scene.</p>
    ${chars.length ? `<div class="attach-list">${chars.map((c) => `
      <label class="attach-row">
        <input type="checkbox" value="${esc(c.id)}" ${selected.has(c.id) ? 'checked' : ''}>
        ${avatarHtml(c, { size: 'sm' })}
        <span class="attach-row-main"><span class="attach-row-name">${esc(c.name)}</span><span class="attach-row-desc">${esc(trunc(c.description || '', 80))}</span></span>
      </label>`).join('')}</div>` : `<div class="empty-inline">No saved characters yet. Create one in the Characters library first.</div>`}
  </div>`;
  openModal({
    title: 'Attach saved characters',
    subtitle: 'Choose who can appear in this directive.',
    body, size: 'md',
    footer: `<span class="spacer"></span><button type="button" class="btn btn-primary" data-modal-close>${icon('check')} Done</button>`,
    onMount({ el, close }) {
      el.querySelectorAll('.attach-row input').forEach((cb) => cb.addEventListener('change', () => {
        if (cb.checked) { if (!s.steerAttached.includes(cb.value)) s.steerAttached.push(cb.value); }
        else s.steerAttached = s.steerAttached.filter((x) => x !== cb.value);
        renderComposer();
      }));
      el.addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]')) close(); });
    },
  });
}

/* ---- events -------------------------------------------------------------- */
on('click', 'chat-send', () => submitComposer());
on('click', 'chat-jump-bottom', () => {
  const s = currentSession();
  const sc = document.getElementById('chat-scroll');
  if (!s || !sc) return;
  s.stickToBottom = true;
  sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' });
});
on('click', 'chat-tools', (el) => openChatTools(el));
on('click', 'chat-cancel-steer', () => toggleSteer(false));
on('click', 'chat-attach-char', () => openAttachCharacterModal());
on('click', 'chat-detach-char', (el) => {
  const s = currentSession();
  if (!s) return;
  s.steerAttached = s.steerAttached.filter((id) => id !== el.dataset.id);
  renderComposer();
});
on('click', 'chat-generate-tip', () => {
  const s = currentSession();
  if (!s) return;
  const tip = chatTip(s.chat);
  if (tip) generateReplyAt(tip.id);
});
on('click', 'chat-rewrite-user', () => rewriteLastUser());
on('click', 'chat-go-settings', () => { location.hash = '#/settings/ai'; });
on('click', 'chat-history', () => openChatHistory());
on('click', 'chat-more', (el) => openChatMore(el));
on('click', 'chat-rename', () => renameChatFlow());
on('click', 'chat-owner-info', () => {
  const s = currentSession();
  if (!s) return;
  if (s.owner && !s.owner.isEnvironment && !isMultiChat(s.chat)) openCharacterEditor(s.owner.id);
});
on('click', 'chat-copy', async (el) => {
  const s = currentSession();
  if (!s) return;
  const n = s.chat.tree.nodes[el.dataset.id];
  if (!n) return;
  let text = n.content;
  if (n.role === 'char') {
    const sp = speakerInfo(n, s.chat);
    text = expandTags(n.content, sp.isEnvironment ? s.chat.characterId : sp.id, s.chat.scenarioId || s.chat, null, { charName: sp.name });
  } else {
    text = expandTags(n.content, s.chat.characterId, s.chat.scenarioId || s.chat);
  }
  const ok = await copyText(text);
  toast(ok ? 'Copied to clipboard' : 'Could not copy', ok ? 'success' : 'error', 1800);
});
on('click', 'chat-edit', (el) => {
  const s = currentSession();
  if (!s) return;
  s.editingId = el.dataset.id;
  s.aiEditId = null;
  renderFeed({ keepScroll: true });
  setTimeout(() => {
    const ta = document.getElementById('inline-edit-ta');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }, 40);
});
on('click', 'chat-edit-cancel', () => {
  const s = currentSession();
  if (!s) return;
  s.editingId = null; renderFeed({ keepScroll: true });
});
on('click', 'chat-edit-save', (el) => saveEdit(el.dataset.id));
on('click', 'chat-ai-edit', (el) => {
  const s = currentSession();
  if (!s) return;
  s.aiEditId = el.dataset.id; s.editingId = null;
  renderFeed({ keepScroll: true });
  setTimeout(() => document.getElementById('inline-ai-ta')?.focus(), 40);
});
on('click', 'chat-ai-cancel', () => {
  const s = currentSession();
  if (!s) return;
  s.aiEditId = null; renderFeed({ keepScroll: true });
});
on('click', 'chat-ai-submit', (el) => saveAiEdit(el.dataset.id));
on('click', 'chat-delete', (el) => deleteNodeFlow(el.dataset.id));
on('click', 'chat-insert-ooc', (el) => insertOocAt(el.dataset.id));
on('click', 'chat-regen', (el) => regenMsg(el.dataset.id));
on('click', 'chat-variant', (el) => switchVariant(el.dataset.id, Number(el.dataset.dir)));
on('click', 'open-agent', async () => {
  const mod = await import('./agent.js');
  mod.openAgent();
});
on('click', 'chat-bg-bring', (el) => {
  const s = currentSession();
  if (!s) return;
  const id = el.dataset.id;
  if (!id) return;
  s.bgPins = [id, ...(Array.isArray(s.bgPins) ? s.bgPins : []).filter((x) => x !== id)].slice(0, 12);
  applyChatBg();
});
on('click', 'chat-bg-reset', () => {
  const s = currentSession();
  if (!s) return;
  s.bgPins = [];
  applyChatBg();
});
let bgResizeTimer = null;
window.addEventListener('resize', () => {
  if (!currentViewChatId) return;
  clearTimeout(bgResizeTimer);
  bgResizeTimer = setTimeout(() => { if (currentViewChatId) applyChatBg(); }, 120);
});

/* keyboard shortcuts inside inline editors */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const s = currentSession();
    if (s && (s.editingId || s.aiEditId)) {
      e.preventDefault();
      s.editingId = null; s.aiEditId = null;
      if (isCurrentChatView(s.chatId)) renderFeed({ keepScroll: true });
    }
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && isCurrentChatView(currentViewChatId)) {
    const s = currentSession();
    if (s && !s.typing && s.input.trim()) { e.preventDefault(); submitComposer(); }
  }
});

export { renderChatView, openLauncher };
