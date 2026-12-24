import {
  $, $$, icon, esc, timeAgo, fmtDate, trunc, toast, confirmDialog,
  openPopover, downloadJson, on,
} from './core.js';
import {
  state, regularCharacters, environmentCharacter, allChats, chatPreview, chatMessageCount,
  activePersona, activePreset, effectiveAi, providerLabel, emit,
  deleteChat, removeScenario, removePersona, removeSoloScene, updateSettings, saveScenario,
} from './api.js';
import { avatarHtml, personaAvatar, emptyState, exportEntity } from './render.js';
import { openCharacterEditor, openScenarioEditor, openPersonaEditor } from './editors.js';
import { openLauncher } from './launcher.js';
import { plainExcerpt } from './markdown.js';

/* Expose openLauncher actions through a tiny indirection so views don't need
   to know launcher internals. */
export const openNewChat = (opts = {}) => openLauncher(opts);

/* ---- Home / Chats library ------------------------------------------------ */
let homeQuery = '';

function homeChatRows(items, q) {
  const query = (q || '').trim().toLowerCase();
  const filtered = !query ? items : items.filter(({ chat, owner }) => {
    const hay = [
      chat.title,
      owner?.name || 'Environment',
      chat.scenarioTitle || '',
      chatPreview(chat),
    ].join(' ').toLowerCase();
    return hay.includes(query);
  });
  if (!items.length) {
    return emptyState('chats', 'No stories yet', 'Start a conversation with a character, or step into a solo environment and see where the scene takes you.', `<button class="btn btn-primary" data-action="new-chat">${icon('plus')} Start a story</button>`);
  }
  if (!filtered.length) {
    return emptyState('search', 'No matching conversations', `Nothing matches “${q}”. Try a different title, character or phrase.`);
  }
  return filtered.slice(0, 30).map(({ chat, owner, isEnv, isMulti }) => {
    const avatar = isEnv
      ? avatarHtml({ isEnvironment: true }, { size: 'md' })
      : isMulti
        ? `<span class="stack-avatars">${(chat.characterIds || []).slice(0, 3).map((id) => {
            const c = state.characters.find((x) => x.id === id);
            return c ? avatarHtml(c, { size: 'sm' }) : '';
          }).join('')}</span>`
        : avatarHtml(owner, { size: 'md' });
    const kind = isEnv ? 'Solo environment' : isMulti ? `${(chat.characterIds || []).length} characters` : (owner?.name || 'Character');
    const scen = chat.scenarioTitle && chat.scenarioTitle !== 'Signature Scenario' ? `<span class="tag tag-soft">${icon('clapper')} ${esc(chat.scenarioTitle)}</span>` : '';
    return `<a class="chat-row" href="#/chat/${encodeURIComponent(chat.id)}" data-chat-id="${esc(chat.id)}">
      <span class="chat-row-avatar">${avatar}</span>
      <span class="chat-row-main">
        <span class="chat-row-top">
          <span class="chat-row-title">${esc(chat.title || 'Untitled chat')}</span>
          <span class="chat-row-time">${esc(timeAgo(chat.updatedAt))}</span>
        </span>
        <span class="chat-row-preview">${esc(trunc(chatPreview(chat), 140))}</span>
        <span class="chat-row-meta">
          <span class="chat-row-kind">${esc(kind)}</span>
          ${scen}
          <span class="dot-sep">·</span>
          <span>${chatMessageCount(chat)} message${chatMessageCount(chat) === 1 ? '' : 's'}</span>
        </span>
      </span>
      <span class="chat-row-go">${icon('arrowRight')}</span>
    </a>`;
  }).join('');
}

function renderHomeChatList() {
  const wrap = $('#home-chat-list');
  if (!wrap) return;
  const items = allChats().sort((a, b) => (b.chat.updatedAt || 0) - (a.chat.updatedAt || 0));
  const q = ($('#home-search')?.value || '').trim();
  wrap.innerHTML = homeChatRows(items, q);
  const count = $('#home-chat-count');
  if (count) count.textContent = `${items.length} conversation${items.length === 1 ? '' : 's'}`;
}

export function renderHomeView(root) {
  const chars = regularCharacters();
  const env = environmentCharacter();
  const chats = allChats();
  const persona = activePersona();
  const preset = activePreset();
  const ai = effectiveAi();
  const live = !!(ai.apiKey || ai.provider === 'ollama');
  const multiEnabled = state.settings.multiCharEnabled !== false;
  const recentChars = chars.slice(0, 6);

  root.innerHTML = `<div class="view home-view" data-view="home">
    <section class="home-hero">
      <div class="hero-copy">
        <div class="eyebrow"><span class="eyebrow-dot"></span> Your private story studio</div>
        <h1>Pick up where the<br><em>story left off.</em></h1>
        <p class="hero-sub">Chat with characters you create, direct a scene in your own words, or wander an environment alone. Every conversation is saved locally in your own library.</p>
        <div class="hero-actions">
          <button class="btn btn-primary btn-lg" data-action="new-chat">${icon('plus')} New story</button>
          <button class="btn btn-soft btn-lg" data-action="new-solo">${icon('env')} Solo environment</button>
          ${multiEnabled ? `<button class="btn btn-ghost btn-lg" data-action="new-group">${icon('users')} Group scene</button>` : ''}
        </div>
        <div class="hero-status">
          <span class="status-pill ${live ? 'live' : 'sim'}"><span class="status-dot"></span>${live ? `Live · ${providerLabel(ai.provider)}${ai.model ? ' · ' + esc(trunc(ai.model, 24)) : ''}` : 'Simulated mode · add an API key in Settings'}</span>
          <span class="hero-cast-line">Playing as <strong>${esc(persona?.name || 'You')}</strong>${preset ? ` · style <strong>${esc(preset.name)}</strong>` : ''}</span>
        </div>
      </div>
      <div class="hero-orbit" aria-hidden="true">
        <div class="orbit-card orbit-main">
          <div class="orbit-avatar">${personaAvatar(persona, { size: 'xl' })}</div>
          <div class="orbit-name">${esc(persona?.name || 'Your persona')}</div>
          <div class="orbit-desc">${esc(persona?.note || persona?.description || 'The character you play in every scene.')}</div>
        </div>
        <div class="orbit-chip chip-a">${icon('sparkles')} <span>${esc(preset?.name || (live ? 'Ready to write' : 'Simulated mode'))}</span></div>
        <div class="orbit-chip chip-b">${icon('branch')} <span>Branches &amp; rewrites</span></div>
        <div class="orbit-chip chip-c">${icon('image')} <span>Dynamic poses</span></div>
      </div>
    </section>

    <section class="stat-strip" aria-label="Library overview">
      <a class="stat-card" href="#/characters"><span class="stat-ico">${icon('masks')}</span><span class="stat-value">${chars.length}</span><span class="stat-label">Characters</span></a>
      <a class="stat-card" href="#/scenarios"><span class="stat-ico">${icon('clapper')}</span><span class="stat-value">${state.scenarios.length}</span><span class="stat-label">Scenarios</span></a>
      <a class="stat-card" href="#/home"><span class="stat-ico">${icon('chats')}</span><span class="stat-value">${chats.length}</span><span class="stat-label">Conversations</span></a>
      <a class="stat-card" href="#/personas"><span class="stat-ico">${icon('user')}</span><span class="stat-value">${state.personalities.length}</span><span class="stat-label">Personas</span></a>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <div class="section-kicker">Continue</div>
          <h2>Recent conversations</h2>
        </div>
        <div class="section-tools">
          <label class="search-field" for="home-search">
            ${icon('search')}
            <input id="home-search" type="search" placeholder="Search conversations…" autocomplete="off" value="${esc(homeQuery)}">
          </label>
          <span class="muted-count" id="home-chat-count"></span>
        </div>
      </div>
      <div class="chat-list" id="home-chat-list"></div>
    </section>

    <section class="section-block">
      <div class="section-head">
        <div>
          <div class="section-kicker">Your cast</div>
          <h2>Characters</h2>
        </div>
        <a class="btn btn-ghost btn-sm" href="#/characters">View library ${icon('arrowRight')}</a>
      </div>
      ${recentChars.length ? `<div class="home-cast-grid">${recentChars.map((c) => `
        <article class="cast-mini-card">
          <a class="cast-mini-main" href="#/characters" data-action="char-edit" data-id="${esc(c.id)}">
            ${avatarHtml(c, { size: 'lg' })}
            <div class="cast-mini-info">
              <div class="cast-mini-name">${esc(c.name)}</div>
              <div class="cast-mini-desc">${esc(trunc(c.description, 90))}</div>
            </div>
          </a>
          <div class="cast-mini-foot">
            <span class="mini-meta">${icon('chats')} ${(c.chats || []).length} chat${(c.chats || []).length === 1 ? '' : 's'}</span>
            <button class="btn btn-soft btn-xs" data-action="char-new-chat" data-id="${esc(c.id)}">${icon('plus')} Chat</button>
          </div>
        </article>`).join('')}</div>` : emptyState('masks', 'No characters yet', 'Create a character with a portrait, opening scene and poses — or ask the AI Agent to build one with you.', `<button class="btn btn-primary" data-action="new-character">${icon('plus')} New character</button>`)}
    </section>

    ${env ? `<section class="solo-banner">
      <div class="solo-banner-icon">${icon('env')}</div>
      <div class="solo-banner-text">
        <div class="section-kicker">No character required</div>
        <h3>Solo environment chats</h3>
        <p>Describe a place and explore it alone. Only the environment is narrated — and you can attach saved characters to a directive whenever you want to meet someone.${(state.soloScenes || []).length ? ` <strong>${state.soloScenes.length} saved scene${state.soloScenes.length === 1 ? '' : 's'}</strong> ready to reuse.` : ''}</p>
      </div>
      <button class="btn btn-soft" data-action="new-solo">${icon('arrowRight')} Enter an environment</button>
    </section>` : ''}
  </div>`;

  renderHomeChatList();
}

/* ---- Characters library -------------------------------------------------- */
let charQuery = '';

function characterCardsHtml(query = '') {
  const q = (query || '').trim().toLowerCase();
  let chars = regularCharacters();
  if (q) {
    chars = chars.filter((c) => [c.name, c.description, c.note, c.scenario].join(' ').toLowerCase().includes(q));
  }
  if (!chars.length) return emptyState('masks', q ? 'No matching characters' : 'No characters yet', q ? 'Try a different name or phrase.' : 'Create a character with a portrait, persona, opening scene and poses.', `<button class="btn btn-primary" data-action="new-character">${icon('plus')} New character</button>`);
  return chars.map((c) => {
    const poses = c.poses || [];
    const poseCount = poses.filter((p) => p.hasImage || p.image).length;
    const varCount = Object.keys(c.variables || {}).filter((k) => String(c.variables[k] ?? '').trim()).length;
    const hasSig = !!(c.scenario && c.scenario.trim());
    return `<article class="entity-card char-card">
      <div class="entity-card-top">
        <div class="entity-card-avatar" data-action="char-edit" data-id="${esc(c.id)}">${avatarHtml(c, { size: 'xl' })}</div>
        <div class="entity-card-title-wrap">
          <h3 class="entity-card-title">${esc(c.name)}</h3>
          <div class="tag-row">
            ${hasSig ? `<span class="tag tag-accent">${icon('book')} Signature scene</span>` : `<span class="tag tag-soft">${icon('book')} Open start</span>`}
            ${c.posesEnabled ? `<span class="tag tag-soft">${icon('image')} Poses${poseCount ? ` · ${poseCount}` : ''}</span>` : ''}
          </div>
        </div>
      </div>
      <p class="entity-desc">${esc(c.description || 'No description yet.')}</p>
      ${c.note ? `<p class="entity-note">${icon('key')} Private note: ${esc(trunc(c.note, 90))}</p>` : ''}
      <div class="entity-meta">
        <span>${icon('chats')} ${(c.chats || []).length} chat${(c.chats || []).length === 1 ? '' : 's'}</span>
        <span>${icon('sliders')} ${varCount} variable${varCount === 1 ? '' : 's'}</span>
      </div>
      <div class="card-actions">
        <button class="btn btn-primary btn-sm" data-action="char-new-chat" data-id="${esc(c.id)}">${icon('plus')} New chat</button>
        <button class="icon-btn" data-action="char-edit" data-id="${esc(c.id)}" title="Edit character" aria-label="Edit ${esc(c.name)}">${icon('pencil')}</button>
        <button class="icon-btn" data-action="char-export" data-id="${esc(c.id)}" title="Export character" aria-label="Export ${esc(c.name)}">${icon('download')}</button>
        <button class="icon-btn danger-hover" data-action="char-more" data-id="${esc(c.id)}" title="More actions" aria-label="More actions for ${esc(c.name)}">${icon('more')}</button>
      </div>
    </article>`;
  }).join('');
}

export function renderCharactersView(root) {
  root.innerHTML = `<div class="view library-view" data-view="characters">
    <header class="view-head">
      <div>
        <div class="eyebrow"><span class="eyebrow-dot"></span> Library</div>
        <h1>Characters</h1>
        <p class="view-sub">Build the people who live in your stories — each with a persona, opening scene, variables and expressive poses.</p>
      </div>
      <div class="view-actions">
        <button class="btn btn-ghost" data-action="open-import">${icon('upload')} Import</button>
        <button class="btn btn-ghost" data-action="export-all-characters">${icon('download')} Export all</button>
        <button class="btn btn-primary" data-action="new-character">${icon('plus')} New character</button>
      </div>
    </header>
    <div class="library-toolbar">
      <label class="search-field" for="chars-search">${icon('search')}<input id="chars-search" type="search" placeholder="Search characters…" value="${esc(charQuery)}" autocomplete="off"></label>
      <span class="muted-count" id="chars-count"></span>
    </div>
    <div class="entity-grid" id="chars-grid">${characterCardsHtml(charQuery)}</div>
  </div>`;
  updateCharsCount();
}
function updateCharsCount() {
  const list = regularCharacters();
  const el = $('#chars-count');
  if (el) el.textContent = `${list.length} character${list.length === 1 ? '' : 's'}`;
}

/* ---- Scenarios library --------------------------------------------------- */
let scenQuery = '';

function scenarioCardsHtml(query = '') {
  const q = (query || '').trim().toLowerCase();
  let items = state.scenarios || [];
  if (q) items = items.filter((s) => [s.title, s.description, s.content, s.specialNotes].join(' ').toLowerCase().includes(q));
  if (!items.length) return emptyState('clapper', q ? 'No matching scenarios' : 'No scenarios yet', q ? 'Try another search.' : 'Scenarios are reusable opening scenes with {{char}}, {{user}} and your own custom variables.', `<button class="btn btn-primary" data-action="new-scenario">${icon('plus')} New scenario</button>`);
  return items.map((s) => {
    const vars = [];
    const re = /\{\{\s*([\w.-]+)\s*\}\}/g;
    let m;
    while ((m = re.exec(s.content || '')) !== null) {
      const k = m[1].trim().toLowerCase();
      if (k !== 'char' && k !== 'user' && !vars.includes(k)) vars.push(k);
    }
    const notes = (s.specialNotes || '').split('\n').filter((l) => l.trim()).length;
    return `<article class="entity-card scenario-card">
      <div class="scenario-card-head">
        <span class="scenario-icon">${icon('clapper')}</span>
        <div class="scenario-head-text">
          <h3 class="entity-card-title">${esc(s.title)}</h3>
          <p class="entity-sub">${esc(s.description || 'Reusable opening scene')}</p>
        </div>
      </div>
      <p class="entity-desc scenario-excerpt">${esc(plainExcerpt(s.content, 220))}</p>
      <div class="tag-row">
        ${vars.length ? vars.slice(0, 5).map((v) => `<code class="tag tag-code">{{${esc(v)}}}</code>`).join('') : `<span class="tag tag-soft">${icon('sparkles')} No custom variables</span>`}
        ${vars.length > 5 ? `<span class="tag tag-soft">+${vars.length - 5}</span>` : ''}
        ${notes ? `<span class="tag tag-soft">${icon('key')} ${notes} note${notes === 1 ? '' : 's'}</span>` : ''}
      </div>
      <div class="card-actions">
        <button class="btn btn-primary btn-sm" data-action="scen-play" data-id="${esc(s.id)}">${icon('play')} Play</button>
        <button class="btn btn-ghost btn-sm" data-action="scen-edit" data-id="${esc(s.id)}">${icon('pencil')} Edit</button>
        <span class="spacer"></span>
        <button class="icon-btn" data-action="scen-export" data-id="${esc(s.id)}" title="Export scenario" aria-label="Export ${esc(s.title)}">${icon('download')}</button>
        <button class="icon-btn danger-hover" data-action="scen-delete" data-id="${esc(s.id)}" title="Delete scenario" aria-label="Delete ${esc(s.title)}">${icon('trash')}</button>
      </div>
    </article>`;
  }).join('');
}

function soloSceneCardsHtml() {
  const scenes = state.soloScenes || [];
  if (!scenes.length) {
    return `<div class="empty-inline solo-empty">No saved solo scenes yet. Write one in the Solo environment launcher and it will stay here for reuse.</div>`;
  }
  return `<div class="solo-scene-grid">${scenes.map((sc) => {
    const title = sc.title || plainExcerpt(sc.content, 48) || 'Untitled solo scene';
    return `<article class="entity-card solo-scene-card">
      <div class="scenario-card-head">
        <span class="scenario-icon solo-icon">${icon('env')}</span>
        <div class="scenario-head-text">
          <h3 class="entity-card-title">${esc(title)}</h3>
          <p class="entity-sub">Environment only · saved ${esc(timeAgo(sc.updatedAt))}</p>
        </div>
      </div>
      <p class="entity-desc scenario-excerpt">${esc(plainExcerpt(sc.content, 210))}</p>
      <div class="card-actions">
        <button class="btn btn-primary btn-sm" data-action="solo-play" data-id="${esc(sc.id)}">${icon('play')} Play solo</button>
        <button class="btn btn-ghost btn-sm" data-action="solo-edit" data-id="${esc(sc.id)}">${icon('pencil')} Edit</button>
        <span class="spacer"></span>
        <button class="icon-btn" data-action="solo-export" data-id="${esc(sc.id)}" title="Export solo scene" aria-label="Export ${esc(title)}">${icon('download')}</button>
        <button class="icon-btn danger-hover" data-action="solo-delete" data-id="${esc(sc.id)}" title="Delete solo scene" aria-label="Delete ${esc(title)}">${icon('trash')}</button>
      </div>
    </article>`;
  }).join('')}</div>`;
}

export function renderScenariosView(root) {
  root.innerHTML = `<div class="view library-view" data-view="scenarios">
    <header class="view-head">
      <div>
        <div class="eyebrow"><span class="eyebrow-dot"></span> Library</div>
        <h1>Scenarios</h1>
        <p class="view-sub">Reusable places to begin. Write a scene once, set its variables, and drop any character into it.</p>
      </div>
      <div class="view-actions">
        <button class="btn btn-ghost" data-action="open-import">${icon('upload')} Import</button>
        <button class="btn btn-ghost" data-action="export-all-scenarios">${icon('download')} Export all</button>
        <button class="btn btn-ghost" data-action="new-solo-scene">${icon('env')} New solo scene</button>
        <button class="btn btn-primary" data-action="new-scenario">${icon('plus')} New scenario</button>
      </div>
    </header>
    <div class="library-toolbar">
      <label class="search-field" for="scen-search">${icon('search')}<input id="scen-search" type="search" placeholder="Search scenarios…" value="${esc(scenQuery)}" autocomplete="off"></label>
      <span class="muted-count">${(state.scenarios || []).length} scenario${(state.scenarios || []).length === 1 ? '' : 's'}</span>
    </div>
    <div class="entity-grid" id="scen-grid">${scenarioCardsHtml(scenQuery)}</div>
    <section class="section-block solo-library-section">
      <div class="section-head">
        <div>
          <div class="section-kicker">No character required</div>
          <h2>Saved solo scenes</h2>
        </div>
        <span class="muted-count">${(state.soloScenes || []).length} scene${(state.soloScenes || []).length === 1 ? '' : 's'}</span>
      </div>
      ${soloSceneCardsHtml()}
    </section>
  </div>`;
}

/* ---- Personas library ---------------------------------------------------- */
export function renderPersonasView(root) {
  const personas = state.personalities || [];
  const activeId = state.settings.activePersonalityId;
  root.innerHTML = `<div class="view library-view" data-view="personas">
    <header class="view-head">
      <div>
        <div class="eyebrow"><span class="eyebrow-dot"></span> Identity</div>
        <h1>Personas</h1>
        <p class="view-sub">Who you are in the story. Switch personas at any time — every chat uses the active one as “you”.</p>
      </div>
      <div class="view-actions">
        <button class="btn btn-ghost" data-action="open-import">${icon('upload')} Import</button>
        <button class="btn btn-ghost" data-action="export-all-personas">${icon('download')} Export all</button>
        <button class="btn btn-primary" data-action="new-persona">${icon('plus')} New persona</button>
      </div>
    </header>
    ${personas.length ? `<div class="persona-grid">${personas.map((p) => {
      const active = p.id === activeId;
      return `<article class="entity-card persona-card${active ? ' is-active' : ''}">
        <div class="persona-card-top">
          ${personaAvatar(p, { size: 'xl' })}
          <div class="persona-head-text">
            <div class="persona-name-row">
              <h3 class="entity-card-title">${esc(p.name)}</h3>
              ${active ? `<span class="tag tag-live">${icon('check')} Playing now</span>` : ''}
            </div>
            <p class="entity-sub">${esc(p.note || 'Your character in every chat')}</p>
          </div>
        </div>
        <p class="entity-desc">${esc(p.description || 'No description yet.')}</p>
        <div class="card-actions">
          ${active ? `<span class="btn btn-ghost btn-sm is-disabled">${icon('check')} Active</span>` : `<button class="btn btn-primary btn-sm" data-action="persona-use" data-id="${esc(p.id)}">${icon('user')} Play as</button>`}
          <button class="icon-btn" data-action="persona-edit" data-id="${esc(p.id)}" title="Edit persona" aria-label="Edit ${esc(p.name)}">${icon('pencil')}</button>
          <span class="spacer"></span>
          <button class="icon-btn" data-action="persona-export" data-id="${esc(p.id)}" title="Export persona" aria-label="Export ${esc(p.name)}">${icon('download')}</button>
          <button class="icon-btn danger-hover" data-action="persona-delete" data-id="${esc(p.id)}" title="Delete persona" aria-label="Delete ${esc(p.name)}">${icon('trash')}</button>
        </div>
      </article>`;
    }).join('')}</div>` : emptyState('user', 'No personas yet', 'Create a persona to give your messages a name and avatar.', `<button class="btn btn-primary" data-action="new-persona">${icon('plus')} New persona</button>`)}
  </div>`;
}

/* ---- events -------------------------------------------------------------- */
on('input', 'home-search', (el) => {
  homeQuery = el.value;
  renderHomeChatList();
});
on('input', 'chars-search', (el) => {
  charQuery = el.value;
  const grid = $('#chars-grid');
  if (grid) grid.innerHTML = characterCardsHtml(charQuery);
  updateCharsCount();
});
on('input', 'scen-search', (el) => {
  scenQuery = el.value;
  const grid = $('#scen-grid');
  if (grid) grid.innerHTML = scenarioCardsHtml(scenQuery);
});

function charActionButtons(c) {
  return [
    { label: 'Open a new chat', icon: 'plus', onClick: () => openLauncher({ mode: 'character', characterId: c.id }) },
    { label: 'Edit character', icon: 'pencil', onClick: () => openCharacterEditor(c.id) },
    { label: 'Export JSON', icon: 'download', onClick: () => handleExport('characters', c.id, `character-${slug(c.name)}.json`) },
    { separator: true },
    { label: 'Delete character', icon: 'trash', danger: true, onClick: () => handleDeleteCharacter(c) },
  ];
}
const slug = (s) => String(s || 'item').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'item';

async function handleExport(type, id, filename) {
  try {
    await exportEntity(type, id, filename);
    toast('Export ready', 'success');
  } catch (e) { toast(e.message, 'error'); }
}
async function handleDeleteCharacter(c) {
  const chats = (c.chats || []).length;
  const ok = await confirmDialog({
    title: `Delete ${c.name}?`,
    message: `This permanently removes the character${chats ? `, its ${chats} conversation${chats === 1 ? '' : 's'}` : ''} and all their poses and messages. A database snapshot is saved automatically.`,
    confirmText: 'Delete character', danger: true,
  });
  if (!ok) return;
  try {
    const { removeCharacter } = await import('./api.js');
    await removeCharacter(c.id);
    toast(`Deleted ${c.name}`, 'success');
    emit('refresh-view');
  } catch (e) { toast(e.message, 'error'); }
}

on('click', 'new-chat', () => openLauncher({}));
on('click', 'new-solo', () => openLauncher({ mode: 'solo' }));
on('click', 'new-group', () => openLauncher({ mode: 'group' }));
on('click', 'new-character', () => openCharacterEditor(null));
on('click', 'new-scenario', () => openScenarioEditor(null));
on('click', 'new-persona', () => openPersonaEditor(null));
on('click', 'char-new-chat', (el) => openLauncher({ mode: 'character', characterId: el.dataset.id }));
on('click', 'char-edit', (el) => { const c = state.characters.find((x) => x.id === el.dataset.id); if (c) openCharacterEditor(c.id); });
on('click', 'char-export', (el) => { const c = state.characters.find((x) => x.id === el.dataset.id); if (c) handleExport('characters', c.id, `character-${slug(c.name)}.json`); });
on('click', 'char-more', (el, e) => {
  const c = state.characters.find((x) => x.id === el.dataset.id);
  if (!c) return;
  openPopover(el, charActionButtons(c), { width: 220 });
});
on('click', 'char-delete', async (el) => {
  const c = state.characters.find((x) => x.id === el.dataset.id);
  if (c) handleDeleteCharacter(c);
});
on('click', 'scen-play', (el) => openLauncher({ mode: 'scenario', scenarioId: el.dataset.id }));
on('click', 'scen-edit', (el) => { const s = state.scenarios.find((x) => x.id === el.dataset.id); if (s) openScenarioEditor(s.id); });
on('click', 'scen-export', (el) => { const s = state.scenarios.find((x) => x.id === el.dataset.id); if (s) handleExport('scenarios', s.id, `scenario-${slug(s.title)}.json`); });
on('click', 'scen-delete', async (el) => {
  const s = state.scenarios.find((x) => x.id === el.dataset.id);
  if (!s) return;
  const ok = await confirmDialog({
    title: `Delete “${s.title}”?`,
    message: 'This removes the scenario from your library. Existing chats keep their messages. A database snapshot is saved automatically.',
    confirmText: 'Delete scenario', danger: true,
  });
  if (!ok) return;
  try { await removeScenario(s.id); toast('Scenario deleted', 'success'); emit('refresh-view'); }
  catch (e) { toast(e.message, 'error'); }
});
on('click', 'persona-use', async (el) => {
  try { await updateSettings({ activePersonalityId: el.dataset.id }); toast('Persona switched', 'success'); emit('state-changed'); emit('refresh-view'); }
  catch (e) { toast(e.message, 'error'); }
});
on('click', 'persona-edit', (el) => { const p = state.personalities.find((x) => x.id === el.dataset.id); if (p) openPersonaEditor(p.id); });
on('click', 'persona-export', (el) => { const p = state.personalities.find((x) => x.id === el.dataset.id); if (p) handleExport('personas', p.id, `persona-${slug(p.name)}.json`); });
on('click', 'persona-delete', async (el) => {
  const p = state.personalities.find((x) => x.id === el.dataset.id);
  if (!p) return;
  if (state.personalities.length <= 1) { toast('Keep at least one persona', 'warn'); return; }
  const ok = await confirmDialog({
    title: `Delete ${p.name}?`,
    message: 'This persona will be removed from your library. Existing chats keep their messages.',
    confirmText: 'Delete persona', danger: true,
  });
  if (!ok) return;
  try { const data = await removePersona(p.id); if (state.settings.activePersonalityId === p.id && data.personalities?.length) await updateSettings({ activePersonalityId: data.personalities[0].id }); toast('Persona deleted', 'success'); emit('state-changed'); emit('refresh-view'); }
  catch (e) { toast(e.message, 'error'); }
});
on('click', 'delete-chat', async (el, e) => {
  e.preventDefault(); e.stopPropagation();
  const id = el.dataset.id;
  const found = allChats().find((x) => x.chat.id === id);
  if (!found) return;
  const ok = await confirmDialog({
    title: 'Delete conversation?',
    message: `“${found.chat.title || 'Untitled chat'}” and its message branches will be permanently removed. A snapshot is saved first.`,
    confirmText: 'Delete chat', danger: true,
  });
  if (!ok) return;
  try { await deleteChat(id); toast('Conversation deleted', 'success'); emit('state-changed'); emit('refresh-view'); }
  catch (err) { toast(err.message, 'error'); }
});

on('click', 'new-solo-scene', () => openLauncher({ mode: 'solo' }));
on('click', 'solo-play', (el) => openLauncher({ mode: 'solo', soloSceneId: el.dataset.id }));
on('click', 'solo-edit', (el) => openLauncher({ mode: 'solo', soloSceneId: el.dataset.id }));
on('click', 'solo-export', (el) => {
  const sc = (state.soloScenes || []).find((x) => x.id === el.dataset.id);
  if (sc) handleExport('soloScenes', sc.id, `solo-scene-${slug(sc.title || 'scene')}.json`);
});
on('click', 'solo-delete', async (el) => {
  const sc = (state.soloScenes || []).find((x) => x.id === el.dataset.id);
  if (!sc) return;
  const title = sc.title || plainExcerpt(sc.content, 48) || 'this solo scene';
  const ok = await confirmDialog({
    title: 'Delete saved solo scene?',
    message: `“${title}” will be removed from your saved solo scenes library. Existing chats are not affected.`,
    confirmText: 'Delete scene', danger: true,
  });
  if (!ok) return;
  try { await removeSoloScene(sc.id); toast('Saved solo scene deleted', 'success'); emit('state-changed'); emit('refresh-view'); }
  catch (e) { toast(e.message, 'error'); }
});

on('click', 'export-all-characters', () => handleExport('characters', null, 'zerochat-characters.json'));
on('click', 'export-all-scenarios', () => handleExport('scenarios', null, 'zerochat-scenarios.json'));
on('click', 'export-all-personas', () => handleExport('personas', null, 'zerochat-personas.json'));
on('click', 'open-import', async () => {
  const { openImportDialog } = await import('./import.js');
  openImportDialog();
});

export { handleExport, slug };
