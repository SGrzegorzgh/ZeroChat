import {
  openModal, toast, icon, esc, trunc, confirmDialog,
} from './core.js';
import {
  state, ui, saveUi, regularCharacters, environmentCharacter, createChat, api,
  scenarioRequiredVars, scenarioMissingVars, saveSoloScene, removeSoloScene,
} from './api.js';
import { avatarHtml } from './render.js';
import { plainExcerpt } from './markdown.js';

function openCreatedChat(chat, close) {
  ui.activeCharacterId = chat.characterId;
  ui.activeChatIds[chat.characterId] = chat.id;
  for (const cid of chat.characterIds || []) ui.activeChatIds[cid] = chat.id;
  saveUi();
  close();
  const target = '#/chat/' + encodeURIComponent(chat.id);
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

export function openLauncher(opts = {}) {
  if (document.querySelector('.modal-backdrop.open .launcher-modal')) return;
  const multiEnabled = state.settings.multiCharEnabled !== false;
  const initialMode = opts.mode === 'solo' ? 'solo' : (opts.mode === 'group' && multiEnabled) ? 'group' : 'character';
  const initialSolo = opts.soloSceneId ? (state.soloScenes || []).find((x) => x.id === opts.soloSceneId) : null;
  const initialSoloPersonaId = (state.personalities || []).find((p) => p.id === state.settings.activePersonalityId)?.id
    || (state.personalities || [])[0]?.id || null;
  const st = {
    tab: initialMode,
    step: 'choose',               // character flow: choose | opening | vars
    charId: opts.characterId || null,
    charQuery: '',
    scenarioId: opts.scenarioId || null,
    choice: 'open',               // open | signature | ai | scenario:<id>
    aiOpening: null,
    aiLoading: false,
    soloText: initialSolo ? initialSolo.content : '',
    soloTitle: initialSolo ? (initialSolo.title || '') : '',
    soloSceneId: initialSolo ? initialSolo.id : null,
    soloSaveOnStart: true,
    soloPersonaVars: initialSolo && initialSolo.personaVariables ? JSON.parse(JSON.stringify(initialSolo.personaVariables)) : {},
    soloVarsPersonaId: initialSoloPersonaId,
    soloVarTagsKey: null,
    groupSelected: new Set(opts.characterIds || []),
    groupQuery: '',
    groupChoice: 'open',          // open | ai
    groupOpening: null,
    groupIdea: '',
    groupFeedback: '',
    groupInsp: new Set(),
    groupPickerOpen: false,
    groupLoading: false,
    groupLoadingMode: '',
    loading: false,
    varsScenarioId: null,
    varsCharId: null,
    vars: {},
    varsError: '',
  };
  if (st.charId && st.scenarioId) {
    st.choice = 'scenario:' + st.scenarioId;
    st.step = 'opening';
  } else if (st.charId) {
    const c = state.characters.find((x) => x.id === st.charId);
    st.choice = c?.scenario?.trim() ? 'signature' : 'open';
    st.step = 'opening';
  }

  const body = `<div class="launcher" id="launcher-root"></div>`;
  openModal({
    title: 'Start a new story',
    subtitle: 'Choose how you want to enter the scene.',
    body, size: 'xl', className: 'launcher-modal',
    onMount({ el, close }) {
      const root = el.querySelector('#launcher-root');

      const personasNote = () => {
        const p = state.personalities.find((x) => x.id === state.settings.activePersonalityId) || state.personalities[0];
        return p ? `Playing as <strong>${esc(p.name)}</strong>` : '';
      };

      /* ---- character step: choose ---- */
      const charPickerHtml = () => {
        const q = st.charQuery.trim().toLowerCase();
        let chars = regularCharacters();
        if (q) chars = chars.filter((c) => [c.name, c.description, c.note].join(' ').toLowerCase().includes(q));
        if (!chars.length) {
          return `<div class="launcher-empty">${icon('masks')}<h3>${q ? 'No characters match' : 'No characters yet'}</h3><p>${q ? 'Try another search.' : 'Create a character first, or start in a solo environment.'}</p>${!q ? `<button class="btn btn-primary btn-sm" data-ln="go-new-char">${icon('plus')} New character</button>` : ''}</div>`;
        }
        return `<div class="launcher-char-grid">${chars.map((c) => `
          <button type="button" class="launcher-char-card" data-ln="pick-char" data-id="${esc(c.id)}">
            ${avatarHtml(c, { size: 'lg' })}
            <span class="launcher-char-info">
              <span class="launcher-char-name">${esc(c.name)}</span>
              <span class="launcher-char-desc">${esc(trunc(c.description || 'No description yet', 92))}</span>
              <span class="launcher-char-meta">${c.scenario ? `${icon('book')} Signature scene` : ''}${c.posesEnabled ? ` ${icon('image')} Poses` : ''}</span>
            </span>
            <span class="launcher-char-go">${icon('arrowRight')}</span>
          </button>`).join('')}</div>`;
      };

      /* ---- character step: opening ---- */
      const openingHtml = () => {
        const c = state.characters.find((x) => x.id === st.charId);
        if (!c) return '';
        const vars = [];
        const selectedScenId = st.choice.startsWith('scenario:') ? st.choice.slice(9) : null;
        const sig = (c.scenario || '').trim();
        const scenarios = state.scenarios || [];
        const choiceCard = (key, iconName, title, desc, bodyText, extra = '') => {
          const active = st.choice === key;
          return `<button type="button" class="opening-card${active ? ' selected' : ''}" data-ln="pick-choice" data-choice="${esc(key)}">
            <span class="opening-radio">${active ? icon('check') : ''}</span>
            <span class="opening-icon">${icon(iconName)}</span>
            <span class="opening-main">
              <span class="opening-title">${esc(title)}</span>
              <span class="opening-desc">${esc(desc)}</span>
              ${bodyText ? `<span class="opening-excerpt">${esc(plainExcerpt(bodyText, 210))}</span>` : ''}
              ${extra}
            </span>
          </button>`;
        };
        const sigCard = sig ? choiceCard('signature', 'book', 'Signature scene', 'This character’s exclusive opening scene.', sig) : '';
        const openCard = choiceCard('open', 'sparkles', 'Open scene', 'Begin with a blank page and let the first message set the tone.');
        const aiBody = st.aiOpening
          ? `<span class="opening-excerpt">${esc(plainExcerpt(st.aiOpening.scenario, 210))}</span>${(st.aiOpening.messages || []).length ? `<span class="opening-mini-note">${icon('chats')} ${(st.aiOpening.messages || []).length} opening beat${(st.aiOpening.messages || []).length === 1 ? '' : 's'} will be added</span>` : ''}`
          : '';
        const aiCard = `<div class="opening-card ai-card${st.choice === 'ai' ? ' selected' : ''}">
          <button type="button" class="opening-card-hit" data-ln="pick-choice" data-choice="ai" aria-label="Use AI generated opening"></button>
          <span class="opening-radio">${st.choice === 'ai' ? icon('check') : ''}</span>
          <span class="opening-icon">${icon('sparkles')}</span>
          <span class="opening-main">
            <span class="opening-title">AI-generated opening</span>
            <span class="opening-desc">Let the agent write a fresh opening scene and first reply tailored to ${esc(c.name)} and your preset.</span>
            ${aiBody}
          </span>
          <span class="opening-ai-actions">
            <button type="button" class="btn btn-soft btn-sm" data-ln="gen-char-opening" ${st.aiLoading ? 'disabled' : ''}>${st.aiLoading ? `<span class="spinner"></span> Writing…` : icon(st.aiOpening ? 'rotate' : 'sparkles') + ' ' + (st.aiOpening ? 'Regenerate' : 'Draft opening')}</button>
          </span>
        </div>`;
        const scenCards = scenarios.length ? scenarios.map((s) => {
          const key = 'scenario:' + s.id;
          const active = st.choice === key;
          const missing = scenarioMissingVars(s, c.id).length;
          const req = scenarioRequiredVars(s.content);
          return `<button type="button" class="opening-card${active ? ' selected' : ''}" data-ln="pick-choice" data-choice="${esc(key)}">
            <span class="opening-radio">${active ? icon('check') : ''}</span>
            <span class="opening-icon">${icon('clapper')}</span>
            <span class="opening-main">
              <span class="opening-title">${esc(s.title)} ${req.length ? `<span class="tag tag-soft">${req.length} var${req.length === 1 ? '' : 's'}</span>` : ''}${missing ? `<span class="tag tag-warn">${missing} missing</span>` : ''}</span>
              <span class="opening-desc">${esc(s.description || 'Reusable scenario')}</span>
              <span class="opening-excerpt">${esc(plainExcerpt(s.content, 190))}</span>
            </span>
          </button>`;
        }).join('') : `<div class="opening-empty">No saved scenarios yet. Create one from the Scenarios library to reuse it here.</div>`;

        return `<div class="launcher-selected-bar">
            <div class="selected-char">
              ${avatarHtml(c, { size: 'md' })}
              <div><div class="selected-name">${esc(c.name)}</div><div class="selected-sub">${esc(trunc(c.description, 90))}</div></div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-ln="change-char">${icon('arrowLeft')} Change character</button>
          </div>
          <div class="opening-section">
            <div class="opening-section-title">Choose an opening</div>
            ${openCard}
            ${sigCard}
            ${aiCard}
          </div>
          <div class="opening-section">
            <div class="opening-section-title">Or start from a scenario</div>
            <div class="opening-scenarios">${scenCards}</div>
          </div>
          <div class="launcher-foot">
            <span class="launcher-note">${personasNote()}</span>
            <span class="spacer"></span>
            <button type="button" class="btn btn-ghost" data-ln="cancel">Cancel</button>
            <button type="button" class="btn btn-primary" data-ln="start-char" ${st.loading ? 'disabled' : ''}>${st.loading ? `<span class="spinner"></span> Starting…` : `${icon('play')} Start chat`}</button>
          </div>`;
      };

      /* ---- character step: missing variables ---- */
      const varsHtml = () => {
        const c = state.characters.find((x) => x.id === st.varsCharId);
        const s = state.scenarios.find((x) => x.id === st.varsScenarioId);
        if (!c || !s) return '';
        const tags = scenarioRequiredVars(s.content);
        return `<div class="launcher-selected-bar">
            <div class="selected-char">${avatarHtml(c, { size: 'md' })}<div><div class="selected-name">${esc(c.name)}</div><div class="selected-sub">${esc(s.title)}</div></div></div>
            <button type="button" class="btn btn-ghost btn-sm" data-ln="vars-back">${icon('arrowLeft')} Back to opening</button>
          </div>
          <div class="vars-step">
            <div class="opening-section-title">Configure scenario variables</div>
            <p class="field-hint">These values are substituted into <code>{{tag}}</code> placeholders in the opening scene for ${esc(c.name)}.</p>
            ${tags.map((tag) => {
              const val = st.vars[tag] ?? '';
              return `<div class="var-row">
                <code class="var-tag">{{${esc(tag)}}}</code>
                <span class="var-eq">=</span>
                <input type="text" data-ln-var="${esc(tag)}" value="${esc(val)}" placeholder="Value for ${esc(c.name)}…" autocomplete="off">
              </div>`;
            }).join('')}
            ${st.varsError ? `<div class="form-error">${icon('alert')} ${esc(st.varsError)}</div>` : ''}
          </div>
          <div class="launcher-foot">
            <span class="launcher-note">${personasNote()}</span>
            <span class="spacer"></span>
            <button type="button" class="btn btn-ghost" data-ln="cancel">Cancel</button>
            <button type="button" class="btn btn-primary" data-ln="vars-start">${icon('check')} Save values &amp; start</button>
          </div>`;
      };

      /* ---- solo tab ---- */
      const deriveSoloTitle = (text) => {
        const t = String(text || '')
          .replace(/\{\{[^}]*\}\}/g, '')
          .replace(/[*_`#>-]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (!t) return 'Untitled solo scene';
        return t.length > 48 ? t.slice(0, 47).trimEnd() + '…' : t;
      };
      const savedSoloHtml = () => {
        const list = state.soloScenes || [];
        if (!list.length) return `<div class="opening-empty">No saved solo scenes yet. Save one to reuse this environment anytime.</div>`;
        return `<div class="saved-solo-list">${list.map((sc) => {
          const active = st.soloSceneId === sc.id;
          return `<div class="saved-scene-card${active ? ' selected' : ''}">
            <button type="button" class="saved-scene-main" data-ln="load-solo" data-id="${esc(sc.id)}">
              <span class="saved-scene-title">${esc(sc.title || deriveSoloTitle(sc.content))}</span>
              <span class="saved-scene-preview">${esc(plainExcerpt(sc.content, 100))}</span>
            </button>
            <button type="button" class="saved-scene-del" data-ln="delete-solo" data-id="${esc(sc.id)}" title="Delete saved scene" aria-label="Delete ${esc(sc.title || 'saved scene')}">${icon('trash')}</button>
          </div>`;
        }).join('')}</div>`;
      };
      const soloPersonaVarsInnerHtml = () => {
        const personas = state.personalities || [];
        const tags = scenarioRequiredVars(st.soloText);
        st.soloVarTagsKey = tags.join('|');
        if (!personas.length) return `<div class="empty-inline">Create a persona first to configure scene-specific persona variables.</div>`;
        if (!tags.length) return `<div class="empty-inline">Add custom <code>{{tags}}</code> to the environment text to configure values for a persona in this solo scene. <code>{{user}}</code> is built in.</div>`;
        const pid = st.soloVarsPersonaId;
        const current = (st.soloPersonaVars && st.soloPersonaVars[pid]) || {};
        return tags.map((tag) => {
          const val = String(current[tag] ?? '');
          return `<div class="var-row">
            <code class="var-tag persona-tag">{{${esc(tag)}}}</code>
            <span class="var-eq">=</span>
            <input type="text" data-ln-solo-pvar="${esc(tag)}" placeholder="Value for this persona in this scene…" value="${esc(val)}" autocomplete="off">
          </div>`;
        }).join('');
      };
      const refreshSoloPersonaVars = (force = false) => {
        const box = el.querySelector('#ln-solo-persona-vars');
        if (!box) return;
        const tagsKey = scenarioRequiredVars(st.soloText).join('|');
        if (!force && st.soloVarTagsKey === tagsKey) return;
        st.soloVarTagsKey = tagsKey;
        box.innerHTML = soloPersonaVarsInnerHtml();
      };
      const soloHtml = () => `
        <div class="solo-launcher-head">
          <div class="solo-launcher-icon">${icon('env')}</div>
          <div>
            <h3>Enter a world of your own</h3>
            <p>No character is assigned to this chat. You are on your own and the AI narrates only the environment — sights, sounds, weather and consequences of your actions.</p>
          </div>
        </div>
        <div class="field">
          <label for="ln-solo-title">Scene title <span class="optional">Optional — we can name it for you</span></label>
          <input id="ln-solo-title" type="text" maxlength="120" data-ln-solo-title placeholder="e.g. Stormbound Lighthouse" value="${esc(st.soloTitle)}" autocomplete="off">
        </div>
        <div class="field">
          <label for="ln-solo-text">Describe the environment <span class="req">*</span></label>
          <textarea id="ln-solo-text" rows="6" data-ln-solo placeholder="e.g. *A rain-soaked neon alley at midnight. Water drips from rusted fire escapes, and a distant train rumbles beneath the street…*">${esc(st.soloText)}</textarea>
          <p class="field-hint">Only the place and atmosphere are described. Later, while typing a directive in the chat, you can attach saved characters for your solo character to meet.</p>
        </div>
        <div class="idea-row">
          <span class="idea-label">Need a spark?</span>
          ${[
            ['Abandoned lighthouse', '*A storm-battered lighthouse on a cliff, its lamp long dark, waves hammering the rocks below while the door creaks open behind you.*'],
            ['Neon alley', '*A rain-soaked neon alley at midnight. Holograms flicker against wet brick, and a low hum vibrates through the pavement.*'],
            ['Overgrown station', '*An abandoned train station reclaimed by vines and wildflowers. Sunlight pours through broken glass onto a single ticking clock.*'],
            ['Quiet archive', '*A vast candlelit archive after closing time. Endless shelves rise into shadow, and somewhere a page turns by itself.*'],
          ].map(([label, text]) => `<button type="button" class="idea-chip" data-ln="solo-idea" data-text="${esc(text)}">${esc(label)}</button>`).join('')}
        </div>
        <div class="opening-section solo-persona-vars-section">
          <div class="opening-section-title">
            <span>Persona variables for this solo scene</span>
            <span class="vars-section-kind person">${icon('user')} separate from character values</span>
          </div>
          <p class="field-hint" style="margin-bottom:8px">Values set here belong only to this solo scene and the selected persona; they override that persona's defaults inside this environment.</p>
          <div class="solo-persona-row">
            <label for="ln-solo-persona">Persona</label>
            <select id="ln-solo-persona" data-ln-solo-persona>
              ${(state.personalities || []).map((p) => `<option value="${esc(p.id)}" ${p.id === st.soloVarsPersonaId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div id="ln-solo-persona-vars" class="var-rows">${soloPersonaVarsInnerHtml()}</div>
        </div>
        <div class="opening-section saved-solo-section">
          <div class="opening-section-title">
            <span>Saved solo scenes${(state.soloScenes || []).length ? ` · ${state.soloScenes.length}` : ''}</span>
            <button type="button" class="btn btn-ghost btn-xs" data-ln="new-solo-scene">${icon('plus')} New blank</button>
          </div>
          ${savedSoloHtml()}
        </div>
        <div class="launcher-foot">
          <label class="check-line solo-save-check"><input type="checkbox" data-ln-solo-save ${st.soloSaveOnStart ? 'checked' : ''}> <span>Save to library when starting</span></label>
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost" data-ln="cancel">Cancel</button>
          <button type="button" class="btn btn-ghost" data-ln="save-solo" ${st.loading ? 'disabled' : ''}>${icon('check')} ${st.soloSceneId ? 'Update scene' : 'Save scene'}</button>
          <button type="button" class="btn btn-primary" data-ln="start-solo" ${st.loading ? 'disabled' : ''}>${st.loading ? `<span class="spinner"></span> Starting…` : `${icon('play')} Begin solo scene`}</button>
        </div>`;

      /* ---- group tab ---- */
      const groupHtml = () => {
        if (!multiEnabled) {
          return `<div class="launcher-empty">${icon('users')}<h3>Group chats are turned off</h3><p>Enable multi-character conversations in Settings → Features to start a shared scene.</p><button type="button" class="btn btn-ghost btn-sm" data-ln="cancel">Close</button></div>`;
        }
        const q = st.groupQuery.trim().toLowerCase();
        let chars = regularCharacters();
        if (q) chars = chars.filter((c) => [c.name, c.description].join(' ').toLowerCase().includes(q));
        const count = st.groupSelected.size;
        const maxRounds = Math.max(1, Number(state.settings.multiCharMaxRounds) || 2);
        const selected = [...st.groupSelected].map((id) => state.characters.find((c) => c.id === id)).filter(Boolean);
        const scenarios = state.scenarios || [];
        const attachedScens = [...st.groupInsp].map((id) => scenarios.find((s) => s.id === id)).filter(Boolean);
        const inspChips = attachedScens.length
          ? attachedScens.map((s) => `<span class="group-insp-chip">${icon('clapper')}<span title="${esc(s.title)}">${esc(trunc(s.title, 32))}</span><button type="button" class="chip-x" data-ln="remove-group-scenario" data-id="${esc(s.id)}" aria-label="Remove ${esc(s.title)}">${icon('x')}</button></span>`).join('')
          : `<span class="field-hint" style="margin:0">None attached — optional.</span>`;
        const inspPicker = st.groupPickerOpen ? `<div class="group-insp-list">${scenarios.length ? scenarios.map((s) => {
          const on = st.groupInsp.has(s.id);
          return `<button type="button" class="group-insp-item${on ? ' selected' : ''}" data-ln="toggle-group-scenario" data-id="${esc(s.id)}">
            <span class="pick-check">${on ? icon('check') : ''}</span>
            <span class="group-insp-main"><span class="group-insp-title">${esc(s.title)}</span><span class="group-insp-desc">${esc(s.description || plainExcerpt(s.content, 90))}</span></span>
          </button>`;
        }).join('') : `<div class="opening-empty">No saved scenarios yet.</div>`}</div>` : '';
        const aiLoadingLabel = st.groupLoadingMode === 'revise' ? 'Revising…' : 'Writing…';
        const aiPreview = st.groupOpening
          ? `<div class="opening-excerpt">${esc(plainExcerpt(st.groupOpening.scenario, 240))}</div>${(st.groupOpening.messages || []).length ? `<div class="opening-mini-note">${icon('chats')} ${(st.groupOpening.messages || []).length} opening beat${(st.groupOpening.messages || []).length === 1 ? '' : 's'}</div>` : ''}`
          : '';
        const draftPanel = st.groupOpening ? `<div class="group-draft">
            <div class="group-draft-head">${icon('sparkles')} <span>Current draft</span></div>
            <div class="group-draft-scene">${esc(st.groupOpening.scenario || '')}</div>
            ${(st.groupOpening.messages || []).map((m) => `<div class="group-draft-msg"><strong>${esc(m.characterName || 'Character')}:</strong> ${esc(trunc(m.content || '', 220))}</div>`).join('')}
          </div>
          <div class="field">
            <label for="ln-group-feedback">Revise this draft <span class="optional">Changes you want</span></label>
            <textarea id="ln-group-feedback" rows="2" data-ln-group-feedback placeholder="e.g. Make it tenser, move it to a rainy rooftop, have them argue first…">${esc(st.groupFeedback)}</textarea>
          </div>`
          : '';
        const aiPanel = `<div class="group-ai-panel">
            <div class="field">
              <label for="ln-group-idea">Scene idea <span class="optional">Optional — the AI invents one if left blank</span></label>
              <textarea id="ln-group-idea" rows="2" data-ln-group-idea placeholder="e.g. They all get stuck in a cabin during a storm and old tensions surface…">${esc(st.groupIdea)}</textarea>
            </div>
            <div class="field">
              <label>Inspiration scenarios <span class="optional">Attach existing scenarios for tone or setup ideas</span></label>
              <div class="group-insp-chips">
                ${inspChips}
                <button type="button" class="btn btn-ghost btn-xs" data-ln="toggle-group-scenarios">${icon(st.groupPickerOpen ? 'check' : 'paperclip')} ${st.groupPickerOpen ? 'Done' : 'Attach scenarios'}</button>
              </div>
              ${inspPicker}
            </div>
            ${draftPanel}
            ${st.groupOpening ? `<div class="group-ai-actions"><button type="button" class="btn btn-soft btn-sm" data-ln="revise-group-opening" ${st.groupLoading || count < 2 ? 'disabled' : ''}>${st.groupLoadingMode === 'revise' ? `<span class="spinner"></span> ${aiLoadingLabel}` : `${icon('sparkles')} Revise draft`}</button></div>` : ''}
          </div>`;
        return `<div class="group-layout">
          <div class="group-pick">
            <div class="opening-section-title">Choose 2 or more characters <span class="muted-count">${count} selected</span></div>
            <label class="search-field" for="ln-group-search">${icon('search')}<input id="ln-group-search" type="search" placeholder="Search characters…" value="${esc(st.groupQuery)}" data-ln-group-search autocomplete="off"></label>
            <div class="launcher-char-grid compact">${chars.length ? chars.map((c) => {
              const on = st.groupSelected.has(c.id);
              return `<button type="button" class="launcher-char-card compact${on ? ' selected' : ''}" data-ln="toggle-group" data-id="${esc(c.id)}">
                ${avatarHtml(c, { size: 'md' })}
                <span class="launcher-char-info"><span class="launcher-char-name">${esc(c.name)}</span><span class="launcher-char-desc">${esc(trunc(c.description || '', 64))}</span></span>
                <span class="pick-check">${on ? icon('check') : ''}</span>
              </button>`;
            }).join('') : `<div class="opening-empty">No characters found.</div>`}</div>
          </div>
          <div class="group-opening">
            <div class="opening-section-title">Opening scene</div>
            ${selected.length ? `<div class="selected-chips">${selected.map((c) => `<span class="selected-chip">${avatarHtml(c, { size: 'xs' })} ${esc(c.name)}</span>`).join('')}</div>` : `<div class="opening-empty">Pick at least two characters to see opening options.</div>`}
            <button type="button" class="opening-card${st.groupChoice === 'open' ? ' selected' : ''}" data-ln="group-choice" data-choice="open">
              <span class="opening-radio">${st.groupChoice === 'open' ? icon('check') : ''}</span>
              <span class="opening-icon">${icon('sparkles')}</span>
              <span class="opening-main"><span class="opening-title">Open scene</span><span class="opening-desc">A shared scene with no pre-set script — everyone meets naturally.</span></span>
            </button>
            <div class="opening-card ai-card${st.groupChoice === 'ai' ? ' selected' : ''}">
              <button type="button" class="opening-card-hit" data-ln="group-choice" data-choice="ai" aria-label="Use AI generated group opening"></button>
              <span class="opening-radio">${st.groupChoice === 'ai' ? icon('check') : ''}</span>
              <span class="opening-icon">${icon('sparkles')}</span>
              <span class="opening-main"><span class="opening-title">AI-generated group opening</span><span class="opening-desc">The agent writes a shared opening bringing all ${selected.length || 'selected'} characters together, with opening beats. Add an idea, attach inspiration scenarios, then revise the draft until it feels right.</span>${aiPreview}</span>
              <span class="opening-ai-actions"><button type="button" class="btn btn-soft btn-sm" data-ln="gen-group-opening" ${st.groupLoading || count < 2 ? 'disabled' : ''}>${st.groupLoading ? `<span class="spinner"></span> ${aiLoadingLabel}` : icon(st.groupOpening ? 'rotate' : 'sparkles') + ' ' + (st.groupOpening ? 'Regenerate' : 'Draft opening')}</button></span>
            </div>
            ${aiPanel}
            <p class="field-hint">Max ${maxRounds} character beat${maxRounds === 1 ? '' : 's'} per turn. In shared scenes each beat is saved as its own branchable message.</p>
          </div>
        </div>
        <div class="launcher-foot">
          <span class="launcher-note">${personasNote()}</span>
          <span class="spacer"></span>
          <button type="button" class="btn btn-ghost" data-ln="cancel">Cancel</button>
          <button type="button" class="btn btn-primary" data-ln="start-group" ${st.loading || count < 2 ? 'disabled' : ''}>${st.loading ? `<span class="spinner"></span> Starting…` : `${icon('play')} Start group scene`}</button>
        </div>`;
      };

      const render = () => {
        const tabs = [
          { id: 'character', label: 'Character', icon: 'masks' },
          { id: 'solo', label: 'Solo environment', icon: 'env' },
          ...(multiEnabled ? [{ id: 'group', label: 'Group scene', icon: 'users' }] : []),
        ];
        let main = '';
        if (st.tab === 'character') {
          if (st.step === 'vars') main = varsHtml();
          else if (st.step === 'opening') main = openingHtml();
          else main = `<div class="launcher-pick-head">
              <label class="search-field" for="ln-char-search">${icon('search')}<input id="ln-char-search" type="search" placeholder="Search characters by name or description…" value="${esc(st.charQuery)}" data-ln-char-search autocomplete="off"></label>
              <span class="muted-count">${regularCharacters().length} character${regularCharacters().length === 1 ? '' : 's'}</span>
            </div>
            <div id="ln-char-grid">${charPickerHtml()}</div>`;
        } else if (st.tab === 'solo') main = soloHtml();
        else main = groupHtml();

        root.innerHTML = `<div class="launcher-tabs" role="tablist">
            ${tabs.map((t) => `<button type="button" class="launcher-tab${st.tab === t.id ? ' active' : ''}" role="tab" aria-selected="${st.tab === t.id}" data-ln="tab" data-tab="${t.id}">${icon(t.icon)} <span>${esc(t.label)}</span></button>`).join('')}
          </div>
          <div class="launcher-body">${main}</div>`;
      };

      /* ---- helpers ---- */
      const selectChar = (id) => {
        const c = state.characters.find((x) => x.id === id);
        if (!c) return;
        st.charId = id;
        st.aiOpening = null;
        st.choice = c.scenario?.trim() ? 'signature' : 'open';
        if (st.scenarioId) {
          const sc = state.scenarios.find((s) => s.id === st.scenarioId);
          if (sc) st.choice = 'scenario:' + sc.id;
        }
        st.scenarioId = null;
        st.step = 'opening';
        render();
      };

      const startCharacter = async () => {
        const c = state.characters.find((x) => x.id === st.charId);
        if (!c) return;
        const choice = st.choice;
        if (choice === 'ai' && !st.aiOpening) {
          await generateCharOpening();
          if (!st.aiOpening) return;
        }
        let scenario = null;
        if (choice.startsWith('scenario:')) {
          scenario = state.scenarios.find((s) => s.id === choice.slice(9));
          if (!scenario) { toast('Scenario not found', 'error'); return; }
          const missing = scenarioMissingVars(scenario, c.id);
          if (missing.length) {
            st.step = 'vars';
            st.varsScenarioId = scenario.id;
            st.varsCharId = c.id;
            const existing = scenario.characterVariables?.[c.id] || {};
            st.vars = {};
            for (const tag of scenarioRequiredVars(scenario.content)) st.vars[tag] = String(existing[tag] ?? '');
            st.varsError = '';
            render();
            return;
          }
        }
        st.loading = true;
        render();
        try {
          const payload = { characterId: c.id };
          if (choice === 'signature') payload.scenarioId = 'signature';
          else if (choice === 'ai') payload.initialScenarioContent = st.aiOpening;
          else if (scenario) payload.scenarioId = scenario.id;
          else payload.scenarioId = 'open';
          const chat = await createChat(payload);
          openCreatedChat(chat, close);
        } catch (e) {
          st.loading = false; render(); toast(e.message, 'error');
        }
      };

      const generateCharOpening = async () => {
        const c = state.characters.find((x) => x.id === st.charId);
        if (!c || st.aiLoading) return;
        st.aiLoading = true; st.choice = 'ai'; render();
        try {
          const r = await api('/agent/generate-scenario', { method: 'POST', body: { characterId: c.id } });
          st.aiOpening = {
            scenario: typeof r.scenario === 'string' ? r.scenario : '',
            messages: Array.isArray(r.messages) ? r.messages : [],
          };
          toast('Opening drafted', 'success');
        } catch (e) { toast(e.message || 'Could not draft an opening', 'error'); }
        st.aiLoading = false; render();
      };

      const syncSoloFields = () => {
        const ta = el.querySelector('#ln-solo-text');
        const titleEl = el.querySelector('#ln-solo-title');
        if (ta) st.soloText = ta.value;
        if (titleEl) st.soloTitle = titleEl.value;
        return (ta ? ta.value : st.soloText).trim();
      };
      const saveSoloDraft = async (silent = false) => {
        const text = syncSoloFields();
        if (!text) { if (!silent) toast('Describe the environment first', 'warn'); return null; }
        const hadId = st.soloSceneId;
        const title = st.soloTitle.trim() || deriveSoloTitle(text);
        try {
          const saved = await saveSoloScene(hadId, {
            title,
            content: text,
            personaVariables: st.soloPersonaVars || {},
          });
          st.soloSceneId = saved.id;
          st.soloTitle = saved.title || title;
          st.soloText = saved.content || text;
          if (!silent) { toast(hadId ? 'Solo scene updated' : 'Solo scene saved', 'success'); render(); }
          return saved;
        } catch (e) {
          if (!silent) toast(e.message || 'Could not save solo scene', 'error');
          return null;
        }
      };
      const startSolo = async () => {
        const text = syncSoloFields();
        if (!text) { toast('Describe the environment first', 'warn'); el.querySelector('#ln-solo-text')?.focus(); return; }
        const env = environmentCharacter();
        if (!env) { toast('Solo environment is not ready — reload the page', 'error'); return; }
        st.loading = true; render();
        try {
          let title = st.soloTitle.trim();
          let soloSceneId = st.soloSceneId || null;
          if (st.soloSaveOnStart) {
            const saved = await saveSoloDraft(true);
            if (saved) { title = saved.title || title; soloSceneId = saved.id; }
          }
          if (!title) title = deriveSoloTitle(text);
          const chat = await createChat({
            characterId: env.id,
            initialScenarioContent: { scenario: text, title, ...(soloSceneId ? { soloSceneId } : {}) },
          });
          openCreatedChat(chat, close);
        } catch (e) { st.loading = false; render(); toast(e.message, 'error'); }
      };

      const startGroup = async () => {
        const ids = [...st.groupSelected];
        if (ids.length < 2) { toast('Select at least two characters', 'warn'); return; }
        if (st.groupChoice === 'ai' && !st.groupOpening) {
          await generateGroupOpening('draft');
          if (!st.groupOpening) return;
        }
        const first = state.characters.find((c) => c.id === ids[0]);
        if (!first) return;
        st.loading = true; render();
        try {
          const payload = { characterId: first.id, characterIds: ids };
          if (st.groupChoice === 'ai' && st.groupOpening) payload.initialScenarioContent = st.groupOpening;
          else payload.scenarioId = 'open';
          const chat = await createChat(payload);
          openCreatedChat(chat, close);
        } catch (e) { st.loading = false; render(); toast(e.message, 'error'); }
      };

      const syncGroupFields = () => {
        const ideaEl = el.querySelector('[data-ln-group-idea]');
        if (ideaEl) st.groupIdea = ideaEl.value;
        const fbEl = el.querySelector('[data-ln-group-feedback]');
        if (fbEl) st.groupFeedback = fbEl.value;
      };

      const generateGroupOpening = async (mode = 'draft') => {
        const ids = [...st.groupSelected];
        if (ids.length < 2 || st.groupLoading) return;
        syncGroupFields();
        if (mode === 'revise') {
          if (!st.groupOpening) return;
          if (!st.groupFeedback.trim()) {
            toast('Describe what to change in the draft', 'warn');
            el.querySelector('[data-ln-group-feedback]')?.focus();
            return;
          }
        }
        st.groupLoading = true;
        st.groupLoadingMode = mode;
        st.groupChoice = 'ai';
        render();
        try {
          const payload = {
            characterIds: ids,
            idea: st.groupIdea.trim(),
            inspirationScenarioIds: [...st.groupInsp],
          };
          if (mode === 'revise') {
            payload.feedback = st.groupFeedback.trim();
            payload.currentDraft = st.groupOpening;
          }
          const r = await api('/agent/generate-group-scenario', { method: 'POST', body: payload });
          st.groupOpening = {
            scenario: typeof r.scenario === 'string' ? r.scenario : '',
            messages: Array.isArray(r.messages) ? r.messages : [],
          };
          if (mode === 'revise') st.groupFeedback = '';
          toast(mode === 'revise' ? 'Group draft revised' : 'Group opening drafted', 'success');
        } catch (e) { toast(e.message || 'Could not draft the opening', 'error'); }
        st.groupLoading = false;
        st.groupLoadingMode = '';
        render();
      };

      const saveVarsAndStart = async () => {
        const s = state.scenarios.find((x) => x.id === st.varsScenarioId);
        const c = state.characters.find((x) => x.id === st.varsCharId);
        if (!s || !c) return;
        const tags = scenarioRequiredVars(s.content);
        const missing = tags.filter((t) => !String(st.vars[t] ?? '').trim());
        if (missing.length) {
          st.varsError = `Still missing: ${missing.map((t) => `{{${t}}}`).join(', ')}`;
          render();
          return;
        }
        try {
          const cv = JSON.parse(JSON.stringify(s.characterVariables || {}));
          cv[c.id] = { ...(cv[c.id] || {}) };
          for (const t of tags) cv[c.id][t] = String(st.vars[t]).trim();
          const saved = await api('/scenarios/' + s.id, { method: 'PUT', body: { characterVariables: cv } });
          const idx = state.scenarios.findIndex((x) => x.id === s.id);
          if (idx !== -1) state.scenarios[idx] = saved;
          st.step = 'opening';
          st.choice = 'scenario:' + s.id;
          st.loading = true;
          render();
          const chat = await createChat({ characterId: c.id, scenarioId: s.id });
          openCreatedChat(chat, close);
        } catch (e) { st.loading = false; render(); toast(e.message, 'error'); }
      };

      /* ---- events ---- */
      el.addEventListener('click', async (e) => {
        const actionEl = e.target.closest('[data-ln]');
        if (!actionEl) return;
        const act = actionEl.dataset.ln;
        if (act === 'tab') {
          st.tab = actionEl.dataset.tab;
          st.step = st.tab === 'character' && st.charId ? 'opening' : 'choose';
          render();
        } else if (act === 'pick-char') {
          selectChar(actionEl.dataset.id);
        } else if (act === 'change-char') {
          st.charId = null; st.step = 'choose'; st.aiOpening = null; st.choice = 'open'; render();
        } else if (act === 'pick-choice') {
          st.choice = actionEl.dataset.choice;
          render();
        } else if (act === 'gen-char-opening') {
          e.stopPropagation();
          generateCharOpening();
        } else if (act === 'start-char') {
          startCharacter();
        } else if (act === 'vars-back') {
          st.step = 'opening'; st.varsError = ''; render();
        } else if (act === 'vars-start') {
          saveVarsAndStart();
        } else if (act === 'solo-idea') {
          st.soloText = actionEl.dataset.text || '';
          render();
          setTimeout(() => el.querySelector('#ln-solo-text')?.focus(), 40);
        } else if (act === 'load-solo') {
          const sc = (state.soloScenes || []).find((x) => x.id === actionEl.dataset.id);
          if (sc) {
            st.soloSceneId = sc.id;
            st.soloTitle = sc.title || '';
            st.soloText = sc.content || '';
            st.soloPersonaVars = sc.personaVariables ? JSON.parse(JSON.stringify(sc.personaVariables)) : {};
            st.soloVarTagsKey = null;
            render();
            setTimeout(() => el.querySelector('#ln-solo-text')?.focus(), 40);
          }
        } else if (act === 'delete-solo') {
          const sc = (state.soloScenes || []).find((x) => x.id === actionEl.dataset.id);
          if (!sc) return;
          const ok = await confirmDialog({
            title: `Delete saved scene?`,
            message: `“${sc.title || deriveSoloTitle(sc.content)}” will be removed from your solo scene library. Existing chats are not affected.`,
            confirmText: 'Delete scene', danger: true,
          });
          if (!ok) return;
          try {
            await removeSoloScene(sc.id);
            if (st.soloSceneId === sc.id) { st.soloSceneId = null; }
            toast('Saved solo scene deleted', 'success');
            render();
          } catch (err) { toast(err.message, 'error'); }
        } else if (act === 'new-solo-scene') {
          st.soloSceneId = null;
          st.soloTitle = '';
          st.soloText = '';
          st.soloPersonaVars = {};
          st.soloVarTagsKey = null;
          render();
          setTimeout(() => el.querySelector('#ln-solo-text')?.focus(), 40);
        } else if (act === 'save-solo') {
          saveSoloDraft(false);
        } else if (act === 'start-solo') {
          startSolo();
        } else if (act === 'toggle-group') {
          const id = actionEl.dataset.id;
          if (st.groupSelected.has(id)) st.groupSelected.delete(id); else st.groupSelected.add(id);
          st.groupOpening = null;
          st.groupFeedback = '';
          render();
        } else if (act === 'group-choice') {
          st.groupChoice = actionEl.dataset.choice; render();
        } else if (act === 'gen-group-opening') {
          e.stopPropagation(); generateGroupOpening('draft');
        } else if (act === 'revise-group-opening') {
          generateGroupOpening('revise');
        } else if (act === 'toggle-group-scenarios') {
          syncGroupFields();
          st.groupPickerOpen = !st.groupPickerOpen;
          render();
        } else if (act === 'toggle-group-scenario') {
          syncGroupFields();
          const id = actionEl.dataset.id;
          if (st.groupInsp.has(id)) st.groupInsp.delete(id);
          else if (st.groupInsp.size >= 6) toast('Attach up to 6 inspiration scenarios', 'warn');
          else st.groupInsp.add(id);
          render();
        } else if (act === 'remove-group-scenario') {
          syncGroupFields();
          st.groupInsp.delete(actionEl.dataset.id);
          render();
        } else if (act === 'start-group') {
          startGroup();
        } else if (act === 'go-new-char') {
          close();
          import('./editors.js').then((m) => m.openCharacterEditor(null));
        } else if (act === 'cancel') {
          close();
        }
      });

      el.addEventListener('input', (e) => {
        const t = e.target;
        if (t.matches('[data-ln-char-search]')) {
          st.charQuery = t.value;
          const grid = el.querySelector('#ln-char-grid');
          if (grid) grid.innerHTML = charPickerHtml();
        } else if (t.matches('[data-ln-group-search]')) {
          st.groupQuery = t.value;
          // Re-render only the grid to keep focus in search.
          const grid = el.querySelector('.group-pick .launcher-char-grid');
          const pos = t.selectionStart;
          render();
          const next = el.querySelector('[data-ln-group-search]');
          if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
        } else if (t.matches('[data-ln-group-idea]')) {
          st.groupIdea = t.value;
        } else if (t.matches('[data-ln-group-feedback]')) {
          st.groupFeedback = t.value;
        } else if (t.matches('[data-ln-solo]')) {
          st.soloText = t.value;
          refreshSoloPersonaVars(false);
        } else if (t.matches('[data-ln-solo-pvar]')) {
          if (!st.soloVarsPersonaId) return;
          if (!st.soloPersonaVars[st.soloVarsPersonaId]) st.soloPersonaVars[st.soloVarsPersonaId] = {};
          st.soloPersonaVars[st.soloVarsPersonaId][t.dataset.lnSoloPvar] = t.value;
        } else if (t.matches('[data-ln-solo-title]')) {
          st.soloTitle = t.value;
        } else if (t.matches('[data-ln-var]')) {
          st.vars[t.dataset.lnVar] = t.value;
          st.varsError = '';
        }
      });

      el.addEventListener('change', (e) => {
        const t = e.target;
        if (t.matches('[data-ln-solo-save]')) st.soloSaveOnStart = t.checked;
        else if (t.matches('[data-ln-solo-persona]')) {
          st.soloVarsPersonaId = t.value;
          refreshSoloPersonaVars(true);
        }
      });

      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          if (st.tab === 'character' && st.step === 'opening') { e.preventDefault(); startCharacter(); }
          else if (st.tab === 'solo') { e.preventDefault(); startSolo(); }
          else if (st.tab === 'group') { e.preventDefault(); startGroup(); }
        }
      });

      render();
      setTimeout(() => root.querySelector('#ln-char-search, #ln-solo-text, #ln-group-search')?.focus(), 80);
    },
  });
}
