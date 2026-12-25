import {
  icon, esc, toast, confirmDialog, PROVIDERS, REASONING, on, downloadJson,
} from './core.js';
import {
  state, updateSettings, applyChatVars, applyTheme, ui, saveUi, emit,
  activePreset, effectiveAi, providerLabel, removePreset, fetchExport,
} from './api.js';
import { openPresetEditor } from './editors.js';
import { openImportDialog } from './import.js';
import { fetchModels, renderModelSuggestions } from './modelpick.js';

const TABS = [
  { id: 'ai', label: 'AI Connection', icon: 'zap' },
  { id: 'presets', label: 'AI Presets', icon: 'sparkles' },
  { id: 'appearance', label: 'Appearance & Visuals', icon: 'palette' },
  { id: 'features', label: 'Features & Chats', icon: 'sliders' },
  { id: 'data', label: 'Backup & Data', icon: 'data' },
];

function statusSummary() {
  const s = state.settings;
  const ai = effectiveAi();
  const live = !!(ai.apiKey || ai.provider === 'ollama');
  const preset = activePreset();
  return { live, ai, preset, provider: providerLabel(ai.provider), model: ai.model || 'Default model' };
}

function providerCards(selected, prefix = '') {
  return Object.entries(PROVIDERS).map(([key, p]) => `
    <button type="button" class="provider-card${selected === key ? ' selected' : ''}" data-${prefix ? prefix + '-' : ''}provider="${key}">
      <span class="provider-name">${esc(p.label)}</span>
      <span class="provider-desc">${esc(p.desc)}</span>
    </button>`).join('');
}

function modelField({ id, value, placeholder = 'Model id…' }) {
  return `<div class="field">
    <label for="${id}">Model</label>
    <div class="input-with-btn">
      <input id="${id}" type="text" placeholder="${esc(placeholder)}" value="${esc(value || '')}" autocomplete="off" spellcheck="false">
      <button type="button" class="btn btn-ghost btn-sm" id="${id}-fetch">${icon('refresh')} Fetch list</button>
    </div>
    <div class="model-suggestions" id="${id}-models" hidden></div>
    <p class="field-hint">Pick a model from your provider or type any supported model id.</p>
  </div>`;
}

function keyField({ id, value, placeholder = 'sk-…' }) {
  return `<div class="field">
    <label for="${id}">API key</label>
    <div class="input-with-btn">
      <input id="${id}" type="password" placeholder="${esc(placeholder)}" value="${esc(value || '')}" autocomplete="off">
      <button type="button" class="btn btn-ghost btn-sm" id="${id}-eye" aria-label="Show or hide API key">${icon('eye')}</button>
    </div>
    <p class="field-hint">Stored locally in SQLite. It is only sent to your chosen provider.</p>
  </div>`;
}

function saveBar() {
  return `<div class="settings-save-bar"><span class="save-hint">Changes apply to new AI replies immediately after saving.</span><span class="spacer"></span><button type="button" class="btn btn-primary" id="set-save">${icon('check')} Save changes</button></div>`;
}

/* ---- AI tab -------------------------------------------------------------- */
function aiTabHtml() {
  const s = state.settings;
  const st = statusSummary();
  const provider = s.provider || 'openrouter';
  return `<div class="settings-stack">
    <div class="status-hero ${st.live ? 'is-live' : 'is-sim'}">
      <div class="status-hero-icon">${icon(st.live ? 'zap' : 'sparkles')}</div>
      <div class="status-hero-main">
        <div class="status-hero-title">${st.live ? `Connected to ${esc(st.provider)}` : 'Simulated mode'}</div>
        <div class="status-hero-desc">${st.live
          ? `Replies will use <strong>${esc(st.model)}</strong>${st.preset ? ` via preset <strong>${esc(st.preset.name)}</strong>` : ''}.`
          : 'No API key is configured yet. Replies are simulated samples until you connect a provider below.'}</div>
      </div>
      <a href="#/settings/presets" class="btn btn-ghost btn-sm">${icon('sparkles')} Presets</a>
    </div>

    <section class="settings-card">
      <div class="card-head"><h3>Main AI connection</h3><p>Used for roleplay replies whenever no preset overrides it.</p></div>
      <div class="field"><label>Provider</label><div class="provider-grid" id="set-prov-grid">${providerCards(provider)}</div></div>
      ${keyField({ id: 'set-key', value: s.apiKey || '' })}
      ${modelField({ id: 'set-model', value: s.model || '', placeholder: 'e.g. anthropic/claude-3.5-sonnet' })}
      <details class="detail-box"><summary>${icon('sliders')} Advanced options</summary><div class="detail-body">
        <div class="field">
          <label for="set-url">Base URL <span class="optional">Optional</span></label>
          <input id="set-url" type="url" placeholder="Provider default — or custom OpenAI-compatible endpoint" value="${esc(s.baseUrl || '')}">
          <p class="field-hint">Leave empty for the provider default. Useful for LM Studio, OpenRouter or any compatible proxy.</p>
        </div>
        <div class="field">
          <label for="set-temp">Creativity / temperature <span class="range-val" id="set-temp-val">${Number(s.temperature ?? 0.8).toFixed(1)}</span></label>
          <input id="set-temp" type="range" min="0" max="2" step="0.1" value="${Number(s.temperature ?? 0.8)}">
          <p class="field-hint">Lower is steadier, higher is more varied. 0.7 – 1.0 works well for roleplay.</p>
        </div>
      </div></details>
    </section>

    <section class="settings-card">
      <div class="card-head-row">
        <div class="card-head"><h3>Agent connection</h3><p>Give the Build Agent its own fast model, separate from roleplay presets.</p></div>
        <label class="switch"><input type="checkbox" id="set-agent-override" ${s.agentOverride ? 'checked' : ''}><span></span></label>
      </div>
      <div id="set-agent-fields" class="${s.agentOverride ? '' : 'hidden'}">
        <div class="field"><label>Agent provider</label><div class="provider-grid" id="set-agent-prov-grid">${providerCards(s.agentProvider || 'openrouter', 'agent')}</div></div>
        ${keyField({ id: 'set-agent-key', value: s.agentApiKey || '', placeholder: 'Uses main API key if empty' })}
        ${modelField({ id: 'set-agent-model', value: s.agentModel || '', placeholder: 'e.g. google/gemini-2.0-flash-001' })}
        <div class="field-row">
          <div class="field"><label for="set-agent-url">Agent base URL <span class="optional">Optional</span></label><input id="set-agent-url" type="url" placeholder="Provider default" value="${esc(s.agentBaseUrl || '')}"></div>
          <div class="field"><label for="set-agent-reasoning">Reasoning effort</label><select id="set-agent-reasoning">${REASONING.map((r) => `<option value="${r}" ${(s.agentReasoning || 'default') === r ? 'selected' : ''}>${r === 'default' ? 'Default' : r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select></div>
        </div>
      </div>
    </section>

    <details class="settings-card collapsible">
      <summary class="card-head"><h3>Agent image generation &amp; editing</h3><p>Optional dedicated image endpoint for the Build Agent.</p></summary>
      <div class="detail-body">
        <div class="field"><label for="set-img-url">Image endpoint URL <span class="optional">Optional</span></label><input id="set-img-url" type="url" placeholder="Defaults to the Agent base URL" value="${esc(s.agentImageBaseUrl || '')}"></div>
        <div class="field"><label for="set-img-key">Image API key <span class="optional">Optional</span></label><input id="set-img-key" type="password" placeholder="Defaults to the Agent key" value="${esc(s.agentImageApiKey || '')}" autocomplete="off"></div>
        <div class="field-row">
          <div class="field"><label for="set-img-model">Image model</label><input id="set-img-model" type="text" placeholder="gpt-image-1" value="${esc(s.agentImageModel || '')}"></div>
          <div class="field"><label for="set-img-edit">Image edit model</label><input id="set-img-edit" type="text" placeholder="gpt-image-1" value="${esc(s.agentImageEditModel || '')}"></div>
        </div>
      </div>
    </details>
    ${saveBar()}
  </div>`;
}

function initAiTab(root) {
  let provider = state.settings.provider || 'openrouter';
  let agentProvider = state.settings.agentProvider || 'openrouter';
  const q = (sel) => root.querySelector(sel);
  root.querySelectorAll('[data-provider]').forEach((btn) => btn.addEventListener('click', () => {
    provider = btn.dataset.provider;
    root.querySelectorAll('#set-prov-grid .provider-card').forEach((b) => b.classList.toggle('selected', b === btn));
    const url = q('#set-url');
    const defaults = Object.values(PROVIDERS).map((p) => p.baseUrl).filter(Boolean);
    if (url && (!url.value.trim() || defaults.includes(url.value.trim()))) url.value = PROVIDERS[provider]?.baseUrl || '';
    q('#set-model').placeholder = PROVIDERS[provider]?.models?.[0] ? 'e.g. ' + PROVIDERS[provider].models[0] : 'Model id…';
  }));
  root.querySelectorAll('[data-agent-provider]').forEach((btn) => btn.addEventListener('click', () => {
    agentProvider = btn.dataset.agentProvider;
    root.querySelectorAll('#set-agent-prov-grid .provider-card').forEach((b) => b.classList.toggle('selected', b === btn));
  }));
  q('#set-agent-override')?.addEventListener('change', (e) => q('#set-agent-fields')?.classList.toggle('hidden', !e.target.checked));
  q('#set-temp')?.addEventListener('input', (e) => { const v = q('#set-temp-val'); if (v) v.textContent = Number(e.target.value).toFixed(1); });
  const bindEye = (id) => {
    const btn = q('#' + id + '-eye'), inp = q('#' + id);
    if (!btn || !inp) return;
    btn.addEventListener('click', () => {
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.innerHTML = icon(show ? 'eyeOff' : 'eye');
    });
  };
  bindEye('set-key'); bindEye('set-agent-key');
  const bindFetch = (id, getProvider) => {
    const btn = q('#' + id + '-fetch'), input = q('#' + id), list = q('#' + id + '-models');
    if (!btn || !input || !list) return;
    btn.addEventListener('click', async () => {
      btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Fetching`;
      try {
        const pv = getProvider();
        const baseUrl = pv === 'agent' ? (q('#set-agent-url').value.trim() || q('#set-url')?.value.trim() || '') : (q('#set-url')?.value.trim() || '');
        const apiKey = pv === 'agent' ? (q('#set-agent-key').value.trim() || q('#set-key')?.value.trim() || '') : (q('#set-key')?.value.trim() || '');
        const fallbackBase = pv === 'agent' ? (PROVIDERS[agentProvider]?.baseUrl || '') : (PROVIDERS[provider]?.baseUrl || '');
        const models = await fetchModels({ baseUrl: baseUrl || fallbackBase, apiKey });
        renderModelSuggestions(list, models, input);
      } catch (e) { toast(e.message, 'error'); }
      finally { btn.disabled = false; btn.innerHTML = `${icon('refresh')} Fetch list`; }
    });
    input.addEventListener('input', () => { list.hidden = true; });
  };
  bindFetch('set-model', () => provider);
  bindFetch('set-agent-model', () => 'agent');

  q('#set-save')?.addEventListener('click', async () => {
    const btn = q('#set-save'); btn.disabled = true;
    try {
      await updateSettings({
        provider,
        apiKey: q('#set-key').value.trim(),
        model: q('#set-model').value.trim(),
        baseUrl: q('#set-url').value.trim(),
        temperature: Number(q('#set-temp').value),
        agentOverride: q('#set-agent-override').checked,
        agentProvider,
        agentApiKey: q('#set-agent-key').value.trim(),
        agentModel: q('#set-agent-model').value.trim(),
        agentBaseUrl: q('#set-agent-url').value.trim(),
        agentReasoning: q('#set-agent-reasoning').value,
        agentImageBaseUrl: q('#set-img-url').value.trim(),
        agentImageApiKey: q('#set-img-key').value.trim(),
        agentImageModel: q('#set-img-model').value.trim(),
        agentImageEditModel: q('#set-img-edit').value.trim(),
      });
      toast('AI settings saved', 'success');
      emit('state-changed');
      emit('refresh-view');
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  });
}

/* ---- Presets tab --------------------------------------------------------- */
function presetSummary(p) {
  return [
    PROVIDERS[p.provider]?.label || p.provider,
    p.model || 'inherits main model',
    p.temperature != null ? `temp ${Number(p.temperature).toFixed(1)}` : null,
    p.reasoning && p.reasoning !== 'default' ? `reasoning ${p.reasoning}` : null,
    p.maxTokens ? `max ${p.maxTokens}` : null,
  ].filter(Boolean).join(' · ');
}

function presetsTabHtml() {
  const activeId = state.settings.activePresetId;
  const presets = state.presets || [];
  return `<div class="settings-stack">
    <section class="settings-card">
      <div class="card-head-row">
        <div class="card-head"><h3>Roleplay presets</h3><p>A preset bundles a provider, model, generation settings and writing style rules. The active preset overrides the main AI connection.</p></div>
        <button type="button" class="btn btn-primary btn-sm" data-action="preset-new">${icon('plus')} New preset</button>
      </div>
      <div class="preset-list">
        <button type="button" class="preset-row${!activeId ? ' active' : ''}" data-action="preset-use" data-id="">
          <span class="preset-radio">${!activeId ? icon('check') : ''}</span>
          <span class="preset-main">
            <span class="preset-name">Main AI connection <span class="tag tag-soft">Default</span></span>
            <span class="preset-desc">Uses the API key, model and temperature configured in AI Connection.</span>
          </span>
        </button>
        ${presets.map((p) => {
          const active = p.id === activeId;
          return `<div class="preset-row${active ? ' active' : ''}">
            <button type="button" class="preset-radio-btn" data-action="preset-use" data-id="${esc(p.id)}" title="Use this preset" aria-label="Use ${esc(p.name)}">
              <span class="preset-radio">${active ? icon('check') : ''}</span>
            </button>
            <span class="preset-main">
              <span class="preset-name">${esc(p.name)} ${active ? `<span class="tag tag-live">${icon('check')} Active</span>` : ''}</span>
              <span class="preset-desc">${esc(presetSummary(p))}</span>
              ${p.systemPrompt ? `<span class="preset-prompt">${esc(truncatePlain(p.systemPrompt, 150))}</span>` : ''}
            </span>
            <span class="preset-actions">
              <button type="button" class="icon-btn" data-action="preset-edit" data-id="${esc(p.id)}" title="Edit preset" aria-label="Edit ${esc(p.name)}">${icon('pencil')}</button>
              <button type="button" class="icon-btn danger-hover" data-action="preset-delete" data-id="${esc(p.id)}" title="Delete preset" aria-label="Delete ${esc(p.name)}">${icon('trash')}</button>
            </span>
          </div>`;
        }).join('')}
      </div>
      ${!presets.length ? `<p class="field-hint" style="margin-top:12px">No presets yet. Create one to switch writing styles and models instantly from the sidebar or chat header.</p>` : ''}
    </section>
  </div>`;
}
const truncatePlain = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};
function initPresetsTab() {}

/* ---- Appearance & Visuals tab -------------------------------------------- */
function appearanceTabHtml() {
  const s = state.settings;
  const posePct = Math.round((Number.isFinite(+s.poseLikelihood) ? +s.poseLikelihood : 0.6) * 100);
  const ctx = Number.isFinite(+s.poseContextCount) ? +s.poseContextCount : 3;
  const opPct = Math.round((Number.isFinite(+s.bgOpacity) ? +s.bgOpacity : 0.35) * 100);
  const bgDim = Math.round((Number.isFinite(+s.bgDim) ? +s.bgDim : 0.35) * 100);
  const blur = Number.isFinite(+s.bgBlur) ? +s.bgBlur : 0;
  const panelBlur = Number.isFinite(+s.panelBlur) ? +s.panelBlur : 0;
  const panelDim = Math.round((Number.isFinite(+s.panelDim) ? +s.panelDim : 1) * 100);
  const dim = Math.round((Number.isFinite(+s.actionDim) ? +s.actionDim : 0.72) * 100);
  return `<div class="settings-stack">
    <section class="settings-card">
      <div class="card-head"><h3>Interface theme</h3><p>Personal preference saved to this browser only.</p></div>
      <div class="theme-choice-row">
        <button type="button" class="theme-choice${ui.theme !== 'light' ? ' selected' : ''}" data-theme-choice="dark"><span class="theme-swatch swatch-dark"></span><span>Dark</span>${ui.theme !== 'light' ? icon('check') : ''}</button>
        <button type="button" class="theme-choice${ui.theme === 'light' ? ' selected' : ''}" data-theme-choice="light"><span class="theme-swatch swatch-light"></span><span>Light</span>${ui.theme === 'light' ? icon('check') : ''}</button>
      </div>
    </section>

    <section class="settings-card">
      <div class="card-head"><h3>Dynamic poses &amp; expressions</h3><p>Let the director choose a matching character image as the scene changes.</p></div>
      <div class="setting-row"><div class="setting-text"><div class="setting-title">Enable dynamic poses</div><div class="setting-desc">Requires pose images on the character and an AI connection.</div></div><label class="switch"><input type="checkbox" id="set-pose-agent" ${s.poseAgent ? 'checked' : ''}><span></span></label></div>
      <div class="setting-row"><div class="setting-text"><div class="setting-title">Re-evaluate with every message</div><div class="setting-desc">When off, the director selects a pose once and keeps it steady.</div></div><label class="switch"><input type="checkbox" id="set-pose-recheck" ${s.poseRecheck !== false ? 'checked' : ''}><span></span></label></div>
      <details class="detail-box"><summary>${icon('cpu')} Expression engine settings (Jev)</summary><div class="detail-body">
        <div class="field-row">
          <div class="field"><label for="set-pose-provider">Decision provider</label><select id="set-pose-provider">${['openrouter', 'custom', 'openai'].map((p) => `<option value="${p}" ${(s.poseProvider || 'openrouter') === p ? 'selected' : ''}>${p === 'openrouter' ? 'OpenRouter (Jev)' : p === 'custom' ? 'Custom (OpenAI-compatible)' : 'OpenAI'}</option>`).join('')}</select></div>
          <div class="field"><label for="set-pose-model">Decision model</label><input id="set-pose-model" type="text" placeholder="typesafe/jev-1.13" value="${esc(s.poseModel || '')}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label for="set-pose-url">Decision base URL</label><input id="set-pose-url" type="text" placeholder="Leave blank for OpenRouter" value="${esc(s.poseBaseUrl || '')}"></div>
          <div class="field"><label for="set-pose-key">Decision API key</label><input id="set-pose-key" type="password" placeholder="Uses main key if blank" value="${esc(s.poseApiKey || '')}" autocomplete="off"></div>
        </div>
        <div class="field"><label for="set-pose-like">Swap sensitivity <span class="range-val" id="set-pose-like-val">${posePct}%</span></label><input id="set-pose-like" type="range" min="0" max="100" step="1" value="${posePct}"><p class="field-hint">Minimum confidence required before swapping. Higher means steadier poses.</p></div>
        <div class="field"><label for="set-pose-ctx">Context window <span class="range-val" id="set-pose-ctx-val">${ctx === 0 ? 'Latest reply only' : ctx + ' messages'}</span></label><input id="set-pose-ctx" type="range" min="0" max="10" step="1" value="${ctx}"><p class="field-hint">How many recent messages the director reads to judge the mood.</p></div>
      </div></details>
    </section>

    <section class="settings-card">
      <div class="card-head"><h3>Chat background &amp; readability</h3><p>Control how character artwork sits behind the conversation.</p></div>
      <div class="field"><label for="set-bg-op">Background opacity <span class="range-val" id="set-bg-op-val">${opPct}%</span></label><input id="set-bg-op" type="range" min="0" max="100" step="1" value="${opPct}"><p class="field-hint">0% hides the backdrop completely.</p></div>
      <div class="field"><label for="set-bg-dim">Background image darkening <span class="range-val" id="set-bg-dim-val">${bgDim}%</span></label><input id="set-bg-dim" type="range" min="0" max="100" step="1" value="${bgDim}"><p class="field-hint">Darkens the whole background artwork behind the chat windows. 0% leaves the image untouched; higher values make the scene calmer and darker.</p></div>
      <div class="field"><label for="set-bg-blur">Background image blur <span class="range-val" id="set-bg-blur-val">${blur}px</span></label><input id="set-bg-blur" type="range" min="0" max="24" step="1" value="${blur}"><p class="field-hint">Blur applied to the artwork itself. 0 keeps the image sharp.</p></div>
      <div class="field"><label for="set-panel-blur">Chat window blur (glass panels) <span class="range-val" id="set-panel-blur-val">${panelBlur}px</span></label><input id="set-panel-blur" type="range" min="0" max="24" step="1" value="${panelBlur}"><p class="field-hint">Blur behind chat bars, bubbles, scenario cards and the composer. 0 keeps the artwork crisp behind them; default 0px.</p></div>
      <div class="field"><label for="set-panel-dim">Chat window darkening <span class="range-val" id="set-panel-dim-val">${panelDim}%</span></label><input id="set-panel-dim" type="range" min="0" max="100" step="1" value="${panelDim}"><p class="field-hint">How much dark tint the chat bars, cards, bubbles and composer add over the artwork. 100% is the original rich dark glass; lower values let the background image show through brighter, and 0% removes the tint.</p></div>
      <div class="field"><label for="set-act-dim">Action text brightness <span class="range-val" id="set-act-dim-val">${dim}%</span></label><input id="set-act-dim" type="range" min="30" max="100" step="1" value="${dim}"><p class="field-hint">Brightness of *actions* compared to spoken lines.</p></div>
      <div class="field-row">
        <div class="field"><label for="set-bg-mode">Group background layout</label><select id="set-bg-mode">${[['single', 'One character full screen'], ['split-tb', 'Split top / bottom'], ['split-lr', 'Split left / right']].map(([v, l]) => `<option value="${v}" ${(s.bgMode || 'single') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label for="set-bg-fit">Split image fit</label><select id="set-bg-fit">${[['contain', 'Whole image'], ['cover', 'Crop to fill']].map(([v, l]) => `<option value="${v}" ${(s.bgFit || 'contain') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
    </section>
    ${saveBar()}
  </div>`;
}

function initAppearanceTab(root) {
  const q = (sel) => root.querySelector(sel);
  root.querySelectorAll('[data-theme-choice]').forEach((btn) => btn.addEventListener('click', () => {
    ui.theme = btn.dataset.themeChoice; saveUi(); applyTheme(); applyChatVars();
    toast(`Theme: ${ui.theme}`, 'success');
    emit('refresh-view');
  }));
  const pct = (id, labelId, suffix = '%') => {
    const el = q(id), lab = q(labelId);
    el?.addEventListener('input', () => { if (lab) lab.textContent = el.value + suffix; });
  };
  pct('#set-pose-like', '#set-pose-like-val');
  const ctxEl = q('#set-pose-ctx'), ctxLabel = q('#set-pose-ctx-val');
  ctxEl?.addEventListener('input', () => {
    const v = Number(ctxEl.value);
    if (ctxLabel) ctxLabel.textContent = v === 0 ? 'Latest reply only' : `${v} message${v === 1 ? '' : 's'}`;
  });
  pct('#set-bg-op', '#set-bg-op-val');
  pct('#set-bg-dim', '#set-bg-dim-val');
  pct('#set-bg-blur', '#set-bg-blur-val', 'px');
  pct('#set-panel-blur', '#set-panel-blur-val', 'px');
  pct('#set-panel-dim', '#set-panel-dim-val');
  pct('#set-act-dim', '#set-act-dim-val');
  q('#set-bg-op')?.addEventListener('input', (e) => document.documentElement.style.setProperty('--bg-op', String(Number(e.target.value) / 100)));
  q('#set-bg-dim')?.addEventListener('input', (e) => document.documentElement.style.setProperty('--bg-dim', String(Number(e.target.value) / 100)));
  q('#set-bg-blur')?.addEventListener('input', (e) => document.documentElement.style.setProperty('--bg-blur', e.target.value + 'px'));
  q('#set-panel-blur')?.addEventListener('input', (e) => document.documentElement.style.setProperty('--panel-blur', e.target.value + 'px'));
  q('#set-panel-dim')?.addEventListener('input', (e) => document.documentElement.style.setProperty('--panel-dim', String(Number(e.target.value) / 100)));
  q('#set-act-dim')?.addEventListener('input', (e) => document.documentElement.style.setProperty('--act-dim', String(Number(e.target.value) / 100)));

  q('#set-save')?.addEventListener('click', async () => {
    const btn = q('#set-save'); btn.disabled = true;
    try {
      await updateSettings({
        poseAgent: q('#set-pose-agent').checked,
        poseRecheck: q('#set-pose-recheck').checked,
        poseProvider: q('#set-pose-provider').value,
        poseModel: q('#set-pose-model').value.trim(),
        poseBaseUrl: q('#set-pose-url').value.trim(),
        poseApiKey: q('#set-pose-key').value.trim(),
        poseLikelihood: Number(q('#set-pose-like').value) / 100,
        poseContextCount: Number(q('#set-pose-ctx').value),
        bgOpacity: Number(q('#set-bg-op').value) / 100,
        bgDim: Number(q('#set-bg-dim').value) / 100,
        bgBlur: Number(q('#set-bg-blur').value),
        panelBlur: Number(q('#set-panel-blur').value),
        panelDim: Number(q('#set-panel-dim').value) / 100,
        actionDim: Number(q('#set-act-dim').value) / 100,
        bgMode: q('#set-bg-mode').value,
        bgFit: q('#set-bg-fit').value,
      });
      applyChatVars();
      toast('Visual settings saved', 'success');
      emit('state-changed'); emit('refresh-view');
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  });
}

/* ---- Features tab -------------------------------------------------------- */
function featuresTabHtml() {
  const s = state.settings;
  const strat = s.longChatStrategy || 'nothing';
  const thresh = s.compactThreshold != null ? s.compactThreshold : 80;
  const keep = s.compactKeepRatio != null ? s.compactKeepRatio : 25;
  return `<div class="settings-stack">
    <section class="settings-card">
      <div class="card-head"><h3>Assistant &amp; editing</h3><p>Turn optional helpers on or off to keep the interface focused.</p></div>
      <div class="setting-row"><div class="setting-text"><div class="setting-title">Build Agent drawer</div><div class="setting-desc">Shows the AI Agent button that can create characters, scenarios, images and site content with you.</div></div><label class="switch"><input type="checkbox" id="set-feat-agent" ${s.agentSidebarEnabled !== false ? 'checked' : ''}><span></span></label></div>
      <div class="setting-row"><div class="setting-text"><div class="setting-title">On-the-fly AI response editing</div><div class="setting-desc">Adds a Rewrite button on character replies to adjust them with a quick AI instruction.</div></div><label class="switch"><input type="checkbox" id="set-feat-ai-edit" ${s.aiEditEnabled !== false ? 'checked' : ''}><span></span></label></div>
      <div class="field" style="padding-top:14px">
        <label for="set-agent-max-iterations">Build Agent max tool steps per turn</label>
        <input id="set-agent-max-iterations" type="number" min="1" max="100" step="1" value="${Number.isFinite(+s.agentMaxIterations) ? Math.round(+s.agentMaxIterations) : 30}">
        <p class="field-hint">Maximum tool-call rounds the Agent may use in a single message before it must wrap up. Default 30, max 100. Duplicate or stalled calls are still stopped automatically.</p>
      </div>
      <div class="setting-row"><div class="setting-text"><div class="setting-title">Automatic chat titles</div><div class="setting-desc">Ask the AI for a short evocative title as a conversation grows.</div></div><label class="switch"><input type="checkbox" id="set-feat-auto-title" ${s.autoTitleEnabled !== false ? 'checked' : ''}><span></span></label></div>
      <div id="set-title-fields" class="sub-fields ${s.autoTitleEnabled !== false ? '' : 'hidden'}">
        <div class="field-row">
          <div class="field"><label for="set-title-interval">Generate every N messages</label><input id="set-title-interval" type="number" min="2" max="50" step="1" value="${s.autoTitleInterval || 6}"></div>
          <div class="field"><label for="set-title-idle">Untitled chat idle minutes</label><input id="set-title-idle" type="number" min="5" max="1440" step="5" value="${s.autoTitleIdleMinutes || 60}"></div>
        </div>
      </div>
    </section>

    <section class="settings-card">
      <div class="card-head"><h3>Group scenes</h3><p>Multi-character conversations are written in a single turn and split into per-character beats you can branch and edit.</p></div>
      <div class="setting-row"><div class="setting-text"><div class="setting-title">Enable multi-character chats</div><div class="setting-desc">Allows choosing two or more characters for a shared scene.</div></div><label class="switch"><input type="checkbox" id="set-feat-multi" ${s.multiCharEnabled !== false ? 'checked' : ''}><span></span></label></div>
      <div id="set-multi-fields" class="sub-fields ${s.multiCharEnabled !== false ? '' : 'hidden'}">
        <div class="field"><label for="set-multi-rounds">Max character beats per turn</label><input id="set-multi-rounds" type="number" min="1" max="5" step="1" value="${s.multiCharMaxRounds || 2}"><p class="field-hint">How many character replies can happen before the turn pauses for you.</p></div>
      </div>
    </section>

    <section class="settings-card">
      <div class="card-head"><h3>Long conversations</h3><p>Decide what happens when a chat approaches the model's context window.</p></div>
      <div class="field">
        <label for="set-long-strategy">When the conversation approaches the limit</label>
        <select id="set-long-strategy">
          <option value="nothing" ${strat === 'nothing' ? 'selected' : ''}>Do nothing — let the provider decide</option>
          <option value="compact" ${strat === 'compact' ? 'selected' : ''}>Compact — summarize older messages with AI</option>
          <option value="delete" ${strat === 'delete' ? 'selected' : ''}>Trim — remove oldest messages, keep the opening scene</option>
        </select>
      </div>
      <div id="set-context-fields" class="${strat === 'nothing' ? 'hidden' : ''}">
        <div class="field"><label for="set-max-tokens">Max context tokens</label><input id="set-max-tokens" type="number" min="512" max="2000000" step="256" value="${s.maxContextTokens || 8192}"><p class="field-hint">Match your model's context window (e.g. 8k, 32k, 128k, 200k).</p></div>
        <div class="field"><label for="set-compact-thresh">Trigger threshold <span class="range-val" id="set-compact-thresh-val">${thresh}%</span></label><input id="set-compact-thresh" type="range" min="20" max="99" step="1" value="${thresh}"></div>
        <div class="field ${strat === 'compact' ? '' : 'hidden'}" id="set-keep-wrap"><label for="set-compact-keep">Recent messages kept intact <span class="range-val" id="set-compact-keep-val">${keep}%</span></label><input id="set-compact-keep" type="range" min="5" max="60" step="5" value="${keep}"></div>
      </div>
    </section>
    ${saveBar()}
  </div>`;
}

function initFeaturesTab(root) {
  const q = (sel) => root.querySelector(sel);
  q('#set-feat-auto-title')?.addEventListener('change', (e) => q('#set-title-fields')?.classList.toggle('hidden', !e.target.checked));
  q('#set-feat-multi')?.addEventListener('change', (e) => q('#set-multi-fields')?.classList.toggle('hidden', !e.target.checked));
  const strat = q('#set-long-strategy');
  strat?.addEventListener('change', () => {
    const show = strat.value !== 'nothing';
    q('#set-context-fields')?.classList.toggle('hidden', !show);
    q('#set-keep-wrap')?.classList.toggle('hidden', strat.value !== 'compact');
  });
  q('#set-compact-thresh')?.addEventListener('input', (e) => { q('#set-compact-thresh-val').textContent = e.target.value + '%'; });
  q('#set-compact-keep')?.addEventListener('input', (e) => { q('#set-compact-keep-val').textContent = e.target.value + '%'; });
  q('#set-save')?.addEventListener('click', async () => {
    const btn = q('#set-save'); btn.disabled = true;
    try {
      await updateSettings({
        agentSidebarEnabled: q('#set-feat-agent').checked,
        agentMaxIterations: Math.min(100, Math.max(1, Math.round(Number(q('#set-agent-max-iterations').value) || 30))),
        aiEditEnabled: q('#set-feat-ai-edit').checked,
        autoTitleEnabled: q('#set-feat-auto-title').checked,
        autoTitleInterval: Number(q('#set-title-interval').value) || 6,
        autoTitleIdleMinutes: Number(q('#set-title-idle').value) || 60,
        multiCharEnabled: q('#set-feat-multi').checked,
        multiCharMaxRounds: Number(q('#set-multi-rounds').value) || 2,
        longChatStrategy: q('#set-long-strategy').value,
        maxContextTokens: Number(q('#set-max-tokens').value) || 8192,
        compactThreshold: Number(q('#set-compact-thresh').value),
        compactKeepRatio: Number(q('#set-compact-keep').value),
      });
      toast('Feature settings saved', 'success');
      emit('state-changed'); emit('refresh-view');
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  });
}

/* ---- Data tab ------------------------------------------------------------ */
function dataTabHtml() {
  const chars = state.characters.filter((c) => !c.isEnvironment).length;
  const chats = state.characters.reduce((n, c) => n + (c.chats || []).length, 0);
  return `<div class="settings-stack">
    <section class="settings-card">
      <div class="card-head"><h3>Your library at a glance</h3><p>Everything is stored locally in SQLite. Backups and snapshots stay on this machine.</p></div>
      <div class="data-stats">
        <div class="data-stat"><strong>${chars}</strong><span>characters</span></div>
        <div class="data-stat"><strong>${state.scenarios.length}</strong><span>scenarios</span></div>
        <div class="data-stat"><strong>${(state.soloScenes || []).length}</strong><span>solo scenes</span></div>
        <div class="data-stat"><strong>${state.personalities.length}</strong><span>personas</span></div>
        <div class="data-stat"><strong>${chats}</strong><span>conversations</span></div>
        <div class="data-stat"><strong>${state.presets.length}</strong><span>presets</span></div>
      </div>
    </section>
    <div class="data-action-grid">
      <section class="settings-card data-card">
        <div class="data-card-icon">${icon('download')}</div>
        <h3>Export complete backup</h3>
        <p>Download one JSON file with every character, scenario, saved solo scene, persona, variable and preset. Chats stay in the local database.</p>
        <button type="button" class="btn btn-primary" data-action="export-all-data">${icon('download')} Export backup</button>
      </section>
      <section class="settings-card data-card">
        <div class="data-card-icon">${icon('upload')}</div>
        <h3>Import backup or cards</h3>
        <p>Add characters, scenarios, personas, variables or full backups from any compatible JSON file. Matching items are updated, nothing is deleted.</p>
        <button type="button" class="btn btn-primary" data-action="open-import">${icon('upload')} Import JSON</button>
      </section>
    </div>
    <section class="settings-card">
      <div class="card-head"><h3>Database compatibility</h3></div>
      <div class="compat-list">
        <div class="compat-row">${icon('check')} <span>Fully compatible with existing ZeroChat databases — schema upgrades are additive and preserve chats, branches, poses and settings.</span></div>
        <div class="compat-row">${icon('check')} <span>Automatic database snapshots are kept before destructive operations.</span></div>
        <div class="compat-row">${icon('check')} <span>Zero external dependencies — runs on Node.js built-ins and a local SQLite file.</span></div>
      </div>
    </section>
  </div>`;
}

function initDataTab(root) {
  root.querySelector('[data-action="export-all-data"]')?.addEventListener('click', async (e) => {
    e.preventDefault(); e.stopPropagation();
    try {
      const data = await fetchExport('all');
      downloadJson(data, 'zerochat-backup.json');
      toast('Backup downloaded', 'success');
    } catch (err) { toast(err.message, 'error'); }
  });
}

/* ---- settings route render ----------------------------------------------- */
export function renderSettingsView(root, tab = 'ai') {
  const active = TABS.some((t) => t.id === tab) ? tab : 'ai';
  root.innerHTML = `<div class="view settings-view" data-view="settings">
    <header class="view-head">
      <div>
        <div class="eyebrow"><span class="eyebrow-dot"></span> Configuration</div>
        <h1>Settings</h1>
        <p class="view-sub">Connect AI models, shape writing styles and tune how ZeroChat looks and behaves.</p>
      </div>
    </header>
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="Settings sections">
        ${TABS.map((t) => `<a class="settings-nav-item${t.id === active ? ' active' : ''}" href="#/settings/${t.id}">${icon(t.icon)} <span>${esc(t.label)}</span></a>`).join('')}
      </nav>
      <div class="settings-content" id="settings-content">
        ${active === 'ai' ? aiTabHtml() : active === 'presets' ? presetsTabHtml() : active === 'appearance' ? appearanceTabHtml() : active === 'features' ? featuresTabHtml() : dataTabHtml()}
      </div>
    </div>
  </div>`;
  const content = root.querySelector('#settings-content');
  if (active === 'ai') initAiTab(content);
  else if (active === 'presets') initPresetsTab(content);
  else if (active === 'appearance') initAppearanceTab(content);
  else if (active === 'features') initFeaturesTab(content);
  else initDataTab(content);
}

/* ---- preset actions ------------------------------------------------------ */
on('click', 'preset-new', () => openPresetEditor(null));
on('click', 'preset-use', async (el) => {
  try {
    await updateSettings({ activePresetId: el.dataset.id || null });
    toast(el.dataset.id ? 'Preset activated' : 'Using main AI connection', 'success');
    emit('state-changed'); emit('refresh-view');
  } catch (e) { toast(e.message, 'error'); }
});
on('click', 'preset-edit', (el) => openPresetEditor(el.dataset.id));
on('click', 'preset-delete', async (el) => {
  const p = state.presets.find((x) => x.id === el.dataset.id);
  if (!p) return;
  const ok = await confirmDialog({
    title: `Delete “${p.name}”?`,
    message: 'Chats using this preset will fall back to the main AI connection.',
    confirmText: 'Delete preset', danger: true,
  });
  if (!ok) return;
  try { await removePreset(p.id); toast('Preset deleted', 'success'); emit('state-changed'); emit('refresh-view'); }
  catch (e) { toast(e.message, 'error'); }
});

