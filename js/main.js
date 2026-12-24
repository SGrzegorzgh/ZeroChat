import {
  $, $$, icon, esc, toast, openPopover, closePopover, openViewer, initGlobalEvents, bindModalEscape,
  hasOpenModal, downloadJson, on, trunc, timeAgo,
} from './core.js';
import {
  state, ui, saveUi, bootstrap, applyTheme, applyChatVars, emit, bus, allChats, regularCharacters,
  activePersona, activePreset, effectiveAi, providerLabel, updateSettings, findCharacter,
  isEnvChat, chatPreview, fetchExport, chatTip,
} from './api.js';
import {
  renderHomeView, renderCharactersView, renderScenariosView, renderPersonasView,
} from './views.js';
import { renderSettingsView } from './settings.js';
import { renderChatView } from './chat.js';
import { openLauncher } from './launcher.js';
import {
  openCharacterEditor, openScenarioEditor, openPersonaEditor, openPresetEditor,
} from './editors.js';
import { openImportDialog } from './import.js';
import { openAgent, closeAgent, isAgentOpen } from './agent.js';

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  if (!raw || raw === 'home') return { view: 'home' };
  const parts = raw.split('/');
  if (parts[0] === 'chat' && parts[1]) return { view: 'chat', chatId: decodeURIComponent(parts.slice(1).join('/')) };
  if (['characters', 'scenarios', 'personas'].includes(parts[0])) return { view: parts[0] };
  if (parts[0] === 'settings') return { view: 'settings', tab: parts[1] || 'ai' };
  return { view: 'home' };
}

function go(hash) {
  if (location.hash === hash) renderRoute();
  else location.hash = hash;
}

/* ---- sidebar ------------------------------------------------------------- */
function renderSidebar() {
  const sb = $('#sidebar');
  if (!sb) return;
  const route = parseRoute();
  const persona = activePersona();
  const preset = activePreset();
  const ai = effectiveAi();
  const live = !!(ai.apiKey || ai.provider === 'ollama');
  const chats = allChats().sort((a, b) => (b.chat.updatedAt || 0) - (a.chat.updatedAt || 0));
  const chars = regularCharacters();
  const recent = chats.slice(0, 5);
  const navItem = (href, view, iconName, label, count) => {
    const active = route.view === view || (view === 'home' && route.view === 'chat');
    return `<a class="side-nav-item${active ? ' active' : ''}" href="${href}" ${active ? 'aria-current="page"' : ''}>
      ${icon(iconName)} <span class="side-nav-label">${esc(label)}</span>
      ${count !== undefined ? `<span class="side-nav-count">${count}</span>` : ''}
    </a>`;
  };
  const recentHtml = recent.length ? recent.map(({ chat, owner, isEnv, isMulti }) => {
    const av = isEnv
      ? `<span class="avatar avatar-xs avatar-env">${icon('env')}</span>`
      : isMulti
        ? `<span class="stack-avatars tiny">${(chat.characterIds || []).slice(0, 2).map((id) => {
            const c = findCharacter(id);
            return c ? `<span class="avatar avatar-xs avatar-emoji">${esc(c.emoji || '🎭')}</span>` : '';
          }).join('')}</span>`
        : `<span class="avatar avatar-xs ${owner?.avatar ? '' : 'avatar-emoji'}" ${owner?.avatar ? `style="background-image:url(&quot;${esc(owner.avatar)}&quot;)"` : ''}>${owner?.avatar ? '' : esc(owner?.emoji || '🎭')}</span>`;
    return `<a class="side-recent${route.view === 'chat' && route.chatId === chat.id ? ' active' : ''}" href="#/chat/${encodeURIComponent(chat.id)}">
      ${av}
      <span class="side-recent-main"><span class="side-recent-title">${esc(trunc(chat.title || 'Untitled chat', 24))}</span><span class="side-recent-sub">${esc(isEnv ? 'Solo environment' : isMulti ? 'Group scene' : (owner?.name || 'Character'))} · ${esc(timeAgo(chat.updatedAt))}</span></span>
    </a>`;
  }).join('') : `<div class="side-recent-empty">No conversations yet.<br>Your stories will appear here.</div>`;

  sb.innerHTML = `<div class="side-head">
      <a class="brand" href="#/home" aria-label="ZeroChat home">
        <span class="brand-mark">${icon('sparkles')}</span>
        <span class="brand-text">Zero<span>Chat</span></span>
      </a>
      <button type="button" class="icon-btn side-close mobile-only" data-action="close-sidebar" aria-label="Close navigation">${icon('x')}</button>
    </div>
    <button type="button" class="btn btn-primary side-new-btn" data-action="new-chat">${icon('plus')} <span>New story</span><kbd>⌘K</kbd></button>
    <nav class="side-nav" aria-label="Library">
      ${navItem('#/home', 'home', 'chats', 'Conversations', chats.length)}
      ${navItem('#/characters', 'characters', 'masks', 'Characters', chars.length)}
      ${navItem('#/scenarios', 'scenarios', 'clapper', 'Scenarios', state.scenarios.length)}
      ${navItem('#/personas', 'personas', 'user', 'Personas', state.personalities.length)}
      ${navItem('#/settings/ai', 'settings', 'settings', 'Settings')}
    </nav>
    <div class="side-section-head"><span>Recent</span><button type="button" class="side-search-btn" data-action="open-palette" title="Search everything (Ctrl+K)" aria-label="Search everything">${icon('search')}</button></div>
    <div class="side-recents">${recentHtml}</div>
    <div class="side-spacer"></div>
    <div class="side-foot">
      <button type="button" class="side-context" data-action="side-persona" title="Switch persona">
        ${persona ? `<span class="avatar avatar-sm ${persona.avatar ? '' : 'avatar-letter'}" ${persona.avatar ? `style="background-image:url(&quot;${esc(persona.avatar)}&quot;)"` : ''}>${persona.avatar ? '' : esc((persona.name || '?').charAt(0).toUpperCase())}</span>` : ''}
        <span class="side-context-text"><span class="side-context-label">Playing as</span><span class="side-context-value">${esc(persona?.name || 'Choose persona')}</span></span>
        ${icon('chevronDown')}
      </button>
      <button type="button" class="side-context" data-action="side-preset" title="Switch AI preset">
        <span class="side-context-ico">${icon('sparkles')}</span>
        <span class="side-context-text"><span class="side-context-label">Style · ${live ? 'Live' : 'Simulated'}</span><span class="side-context-value">${esc(preset?.name || (live ? providerLabel(ai.provider) : 'No preset'))}</span></span>
        <span class="status-dot ${live ? 'live' : 'sim'}"></span>
      </button>
      ${state.settings.agentSidebarEnabled !== false ? `<button type="button" class="side-agent-btn" data-action="open-agent">${icon('sparkles')} <span>Build Agent</span><span class="side-agent-badge">AI</span></button>` : ''}
      <div class="side-foot-row">
        <a class="side-icon-link" href="#/settings/appearance" title="Appearance" aria-label="Appearance settings">${icon('palette')}</a>
        <button type="button" class="side-icon-link" data-action="toggle-theme" title="Toggle light/dark theme" aria-label="Toggle theme">${icon(ui.theme === 'light' ? 'moon' : 'sun')}</button>
        <span class="spacer"></span>
        <a class="side-icon-link" href="#/settings/data" title="Backup & data" aria-label="Backup and data">${icon('data')}</a>
      </div>
    </div>`;
}

/* ---- route rendering ----------------------------------------------------- */
let renderToken = 0;
async function renderRoute() {
  const token = ++renderToken;
  closePopover();
  document.body.classList.remove('sidebar-open');
  const route = parseRoute();
  const root = $('#view-root');
  if (!root) return;
  document.body.dataset.view = route.view;
  renderSidebar();
  root.classList.toggle('is-chat', route.view === 'chat');
  try {
    if (route.view === 'chat') {
      await renderChatView(root, route.chatId);
    } else if (route.view === 'home') {
      renderHomeView(root); root.scrollTop = 0;
    } else if (route.view === 'characters') {
      renderCharactersView(root); root.scrollTop = 0;
    } else if (route.view === 'scenarios') {
      renderScenariosView(root); root.scrollTop = 0;
    } else if (route.view === 'personas') {
      renderPersonasView(root); root.scrollTop = 0;
    } else if (route.view === 'settings') {
      renderSettingsView(root, route.tab); root.scrollTop = 0;
    }
  } catch (e) {
    if (token !== renderToken) return;
    console.error('[render]', e);
    root.innerHTML = `<div class="view"><div class="empty-state"><div class="empty-icon">${icon('alert')}</div><h3>Something went wrong</h3><p>${esc(e.message || 'Could not render this view.')}</p><a class="btn btn-primary" href="#/home">Back to conversations</a></div></div>`;
  }
  if (token === renderToken) renderSidebar();
}

/* ---- command palette ----------------------------------------------------- */
let paletteOpen = false;
let paletteItems = [];
let paletteSel = 0;
let paletteQuery = '';

function buildPaletteItems(q) {
  const query = q.trim().toLowerCase();
  const items = [];
  const cmd = (label, desc, iconName, run) => ({ kind: 'command', label, desc, icon: iconName, run });
  const commands = [
    cmd('New story', 'Start a character chat, solo scene or group scene', 'plus', () => openLauncher({})),
    cmd('Solo environment', 'Begin a character-less environment scene', 'env', () => openLauncher({ mode: 'solo' })),
    cmd('Group scene', 'Start a shared scene with multiple characters', 'users', () => openLauncher({ mode: 'group' })),
    cmd('New character', 'Create a character with persona and poses', 'masks', () => openCharacterEditor(null)),
    cmd('New scenario', 'Write a reusable opening scene', 'clapper', () => openScenarioEditor(null)),
    cmd('New persona', 'Create a new identity for yourself', 'user', () => openPersonaEditor(null)),
    cmd('New AI preset', 'Add a model + writing style preset', 'sparkles', () => openPresetEditor(null)),
    cmd('Open settings', 'AI connection, appearance, features and data', 'settings', () => go('#/settings/ai')),
    cmd('Open Build Agent', 'Build and edit site content with AI', 'sparkles', () => openAgent()),
    cmd('Toggle theme', `Switch to ${ui.theme === 'dark' ? 'light' : 'dark'} mode`, ui.theme === 'dark' ? 'sun' : 'moon', () => { ui.theme = ui.theme === 'dark' ? 'light' : 'dark'; saveUi(); applyTheme(); emit('refresh-view'); }),
    cmd('Import JSON', 'Import characters, scenarios, personas or backups', 'upload', () => openImportDialog()),
    cmd('Export backup', 'Download all characters, scenarios, personas and presets', 'download', async () => { try { downloadJson(await fetchExport('all'), 'zerochat-backup.json'); toast('Backup downloaded', 'success'); } catch (e) { toast(e.message, 'error'); } }),
  ];
  const match = (text) => !query || text.toLowerCase().includes(query);
  for (const c of commands) if (match(c.label + ' ' + c.desc)) items.push(c);

  const chats = allChats().sort((a, b) => (b.chat.updatedAt || 0) - (a.chat.updatedAt || 0));
  for (const { chat, owner, isEnv, isMulti } of chats) {
    const ownerName = isEnv ? 'Solo environment' : isMulti ? 'Group scene' : (owner?.name || 'Character');
    const hay = `${chat.title} ${ownerName} ${chatPreview(chat)}`;
    if (!match(hay)) continue;
    items.push({
      kind: 'chat', label: chat.title || 'Untitled chat', desc: `${ownerName} · ${timeAgo(chat.updatedAt)}`,
      icon: isEnv ? 'env' : isMulti ? 'users' : 'chat',
      run: () => go('#/chat/' + encodeURIComponent(chat.id)),
    });
    if (items.length > 34 && query === '') break;
  }
  if (query) {
    for (const c of regularCharacters()) {
      if (!match(`${c.name} ${c.description || ''}`)) continue;
      items.push({ kind: 'character', label: `Chat with ${c.name}`, desc: trunc(c.description || 'Character', 70), icon: 'masks', run: () => openLauncher({ mode: 'character', characterId: c.id }) });
    }
    for (const s of state.scenarios || []) {
      if (!match(`${s.title} ${s.description || ''}`)) continue;
      items.push({ kind: 'scenario', label: `Play “${s.title}”`, desc: trunc(s.description || 'Scenario', 70), icon: 'clapper', run: () => openLauncher({ mode: 'scenario', scenarioId: s.id }) });
    }
    for (const p of state.personalities || []) {
      if (!match(`${p.name} ${p.description || ''}`)) continue;
      items.push({ kind: 'persona', label: `Play as ${p.name}`, desc: trunc(p.note || p.description || 'Persona', 70), icon: 'user', run: async () => { try { await updateSettings({ activePersonalityId: p.id }); toast(`Playing as ${p.name}`, 'success'); emit('state-changed'); emit('refresh-view'); } catch (e) { toast(e.message, 'error'); } } });
    }
  }
  return items.slice(0, 60);
}

function renderPaletteList() {
  const list = document.getElementById('palette-list');
  const input = document.getElementById('palette-input');
  if (!list || !input) return;
  paletteQuery = input.value;
  paletteItems = buildPaletteItems(paletteQuery);
  if (paletteSel >= paletteItems.length) paletteSel = 0;
  if (!paletteItems.length) {
    list.innerHTML = `<div class="palette-empty">No results for “${esc(paletteQuery)}”.</div>`;
    return;
  }
  let lastKind = null;
  const icons = { command: 'command', chat: 'chat', character: 'masks', scenario: 'clapper', persona: 'user' };
  list.innerHTML = paletteItems.map((it, i) => {
    const head = it.kind !== lastKind ? `<div class="palette-group">${it.kind === 'command' ? 'Actions' : it.kind === 'chat' ? 'Conversations' : it.kind === 'character' ? 'Characters' : it.kind === 'scenario' ? 'Scenarios' : 'Personas'}</div>` : '';
    lastKind = it.kind;
    return `${head}<button type="button" class="palette-item${i === paletteSel ? ' selected' : ''}" data-palette-idx="${i}">
      <span class="palette-item-icon">${icon(it.icon || icons[it.kind] || 'search')}</span>
      <span class="palette-item-main"><span class="palette-item-label">${esc(it.label)}</span><span class="palette-item-desc">${esc(it.desc)}</span></span>
      ${i === paletteSel ? `<span class="palette-enter">↵</span>` : ''}
    </button>`;
  }).join('');
}

function execPalette(idx) {
  const it = paletteItems[idx];
  if (!it) return;
  closePalette();
  setTimeout(() => { try { it.run?.(); } catch (e) { toast(e.message, 'error'); } }, 0);
}

function closePalette() {
  const root = document.getElementById('palette-root');
  if (!root) return;
  paletteOpen = false;
  root.innerHTML = '';
  document.body.classList.remove('palette-open');
}

function openPalette(prefill = '') {
  const root = document.getElementById('palette-root');
  if (!root) return;
  closePopover();
  paletteOpen = true;
  paletteSel = 0;
  document.body.classList.add('palette-open');
  root.innerHTML = `<div class="palette-backdrop" id="palette-backdrop">
    <div class="palette-dialog" role="dialog" aria-modal="true" aria-label="Command palette">
      <div class="palette-search">${icon('search')}<input id="palette-input" type="text" placeholder="Search conversations, characters, scenarios or type a command…" value="${esc(prefill)}" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
      <div class="palette-list" id="palette-list"></div>
      <div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
    </div>
  </div>`;
  const input = document.getElementById('palette-input');
  renderPaletteList();
  setTimeout(() => { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }, 30);
  input.addEventListener('input', () => { paletteSel = 0; renderPaletteList(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteSel = Math.min(paletteSel + 1, paletteItems.length - 1); renderPaletteList(); scrollPaletteSel(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); paletteSel = Math.max(paletteSel - 1, 0); renderPaletteList(); scrollPaletteSel(); }
    else if (e.key === 'Enter') { e.preventDefault(); execPalette(paletteSel); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  });
  document.getElementById('palette-backdrop').addEventListener('click', (e) => { if (e.target.id === 'palette-backdrop') closePalette(); });
  document.getElementById('palette-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-palette-idx]');
    if (btn) execPalette(Number(btn.dataset.paletteIdx));
  });
}
function scrollPaletteSel() {
  const sel = document.querySelector('.palette-item.selected');
  sel?.scrollIntoView({ block: 'nearest' });
}

/* ---- context popovers ---------------------------------------------------- */
on('click', 'side-persona', (btn) => {
  const activeId = state.settings.activePersonalityId;
  openPopover(btn, (state.personalities || []).map((p) => ({
    label: p.name, desc: trunc(p.note || p.description || 'Persona', 48), icon: 'user', active: p.id === activeId,
    onClick: async () => {
      try { await updateSettings({ activePersonalityId: p.id }); toast(`Playing as ${p.name}`, 'success'); emit('state-changed'); emit('refresh-view'); }
      catch (e) { toast(e.message, 'error'); }
    },
  })), { width: 260 });
});
on('click', 'side-preset', (btn) => {
  const activeId = state.settings.activePresetId;
  const items = [{ label: 'Main AI connection', desc: 'Provider settings from AI Connection', icon: 'zap', active: !activeId, onClick: async () => { try { await updateSettings({ activePresetId: null }); toast('Using main AI connection', 'success'); emit('state-changed'); emit('refresh-view'); } catch (e) { toast(e.message, 'error'); } } }];
  for (const p of state.presets || []) {
    items.push({ label: p.name, desc: `${providerLabel(p.provider)}${p.model ? ' · ' + p.model : ''}`, icon: 'sparkles', active: p.id === activeId, onClick: async () => { try { await updateSettings({ activePresetId: p.id }); toast(`Preset: ${p.name}`, 'success'); emit('state-changed'); emit('refresh-view'); } catch (e) { toast(e.message, 'error'); } } });
  }
  openPopover(btn, items, { width: 270 });
});
on('click', 'side-agent', () => openAgent());

/* ---- global actions ------------------------------------------------------ */
on('click', 'open-sidebar', () => document.body.classList.add('sidebar-open'));
on('click', 'close-sidebar', () => document.body.classList.remove('sidebar-open'));
on('click', 'toggle-theme', () => {
  ui.theme = ui.theme === 'dark' ? 'light' : 'dark';
  saveUi(); applyTheme();
  emit('state-changed'); emit('refresh-view');
});
on('click', 'open-palette', () => openPalette());
on('click', 'new-chat', () => openLauncher({}));

/* avatar / image viewer */
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-viewer-src]');
  if (target && !e.target.closest('button')) {
    const src = target.dataset.viewerSrc;
    if (src) { e.preventDefault(); openViewer(src); }
  }
}, true);

/* keyboard shortcuts */
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (paletteOpen) closePalette(); else openPalette();
    return;
  }
  if (e.key === 'Escape') {
    if (paletteOpen) { e.preventDefault(); closePalette(); return; }
    if (hasOpenModal()) return;
    if (document.body.classList.contains('sidebar-open')) { document.body.classList.remove('sidebar-open'); return; }
    if (isAgentOpen()) { closeAgent(); return; }
  }
});

/* ---- events from modules ------------------------------------------------- */
bus.addEventListener('state-changed', () => renderSidebar());
bus.addEventListener('refresh-view', () => renderRoute());
bus.addEventListener('chat-created', () => renderSidebar());
window.addEventListener('hashchange', () => renderRoute());

/* ---- init ---------------------------------------------------------------- */
function initStaticChrome() {
  const openSb = document.querySelector('[data-action="open-sidebar"]');
  if (openSb) openSb.innerHTML = icon('menu');
  const pal = document.querySelector('[data-action="open-palette"]');
  if (pal) pal.innerHTML = icon('search');
  applyTheme();
}

async function boot() {
  applyTheme();
  initStaticChrome();
  initGlobalEvents(document);
  bindModalEscape();
  try {
    await bootstrap();
  } catch (e) {
    $('#view-root').innerHTML = `<div class="view"><div class="empty-state"><div class="empty-icon">${icon('alert')}</div><h3>Could not reach the backend</h3><p>${esc(e.message || 'Start the server with node server.js and reload.')}</p></div></div>`;
    return;
  }
  renderSidebar();
  await renderRoute();
}

boot();
