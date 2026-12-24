import { esc } from './core.js';
import { state, findCharacter, activePersona } from './api.js';

/* Lightweight roleplay markdown:
   **bold**, *italic (actions)*, `code`, "spoken lines" get a brighter span,
   numbered lists are kept sequential, newlines become line breaks. */
export function md(raw) {
  let t = esc(String(raw ?? ''));
  t = t.replace(/```([\s\S]*?)```/g, (_, code) => `<pre class="md-pre">${code.trim()}</pre>`);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  t = t.replace(/&quot;(.*?)&quot;/g, '<span class="dlg">$1</span>');
  const lines = t.split('\n');
  let currentNum = null;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)(\d+)([.)]\s+)(.*)$/);
    if (m) {
      const n = parseInt(m[2], 10);
      currentNum = currentNum === null ? n : currentNum + 1;
      lines[i] = `${m[1]}<span class="md-num">${currentNum}${m[3]}</span>${m[4]}`;
    } else if (lines[i].trim()) {
      currentNum = null;
    }
  }
  return lines.join('<br>');
}

function resolveScenarioVars(scenarioOrId) {
  if (!scenarioOrId) return null;
  if (typeof scenarioOrId === 'string') {
    return state.scenarios.find((s) => s.id === scenarioOrId) || null;
  }
  if (typeof scenarioOrId === 'object') {
    if (scenarioOrId.characterVariables || scenarioOrId.character_variables) return scenarioOrId;
    const id = scenarioOrId.scenarioId || scenarioOrId.scenario_id;
    if (id && id !== 'signature') return state.scenarios.find((s) => s.id === id) || null;
  }
  return null;
}

export function resolveVars(characterId, scenarioOrId, customVars = null, isSignature = false) {
  if (isSignature) return {};
  let vars = {};
  const sc = resolveScenarioVars(scenarioOrId);
  if (sc && sc.characterVariables && sc.characterVariables[characterId]) {
    vars = { ...sc.characterVariables[characterId] };
  }
  const c = findCharacter(characterId);
  if (!Object.keys(vars).length && c && c.variables && typeof c.variables === 'object') {
    vars = { ...c.variables };
  }
  if (customVars && typeof customVars === 'object') vars = { ...vars, ...customVars };
  return vars;
}

export function expandTags(text, characterId, scenarioOrId = null, customVars = null, opts = {}) {
  if (text == null) return '';
  const str = String(text);
  if (!str.includes('{{')) return str;
  const c = findCharacter(characterId);
  const persona = activePersona();
  const charName = opts.charName || (c && c.name) || 'the character';
  const userName = (persona && persona.name) || 'the user';
  const isSignature = !!opts.signature;
  const vars = resolveVars(characterId, scenarioOrId, customVars, isSignature);
  const map = new Map(Object.entries(vars).map(([k, v]) => [k.trim().toLowerCase(), String(v ?? '')]));
  return str.replace(/\{\{\s*([\w.-]+)\s*\}\}/gi, (match, key) => {
    const k = key.toLowerCase();
    if (k === 'char' || k === 'character' || k === 'bot' || k === 'char_name' || k === 'character_name') return charName;
    if (k === 'user' || k === 'user_name' || k === 'persona') return userName;
    if (!isSignature && map.has(k)) return map.get(k);
    return match;
  });
}

/* Preview used in editors: substituted tags are highlighted, undefined ones
   shown as warning chips. */
export function renderPreview(raw, {
  characterId = null, scenarioOrId = null, customVars = null, charName = null, signature = false,
} = {}) {
  if (!String(raw || '').trim()) {
    return `<div class="preview-empty">Nothing to preview yet. Start writing to see it come to life.</div>`;
  }
  const c = findCharacter(characterId);
  const persona = activePersona();
  const cName = charName || (c && c.name) || 'the character';
  const uName = (persona && persona.name) || 'the user';
  const vars = resolveVars(characterId, scenarioOrId, customVars, signature);
  const map = new Map(Object.entries(vars).map(([k, v]) => [k.trim().toLowerCase(), String(v ?? '')]));
  let html = md(expandTags(raw, characterId, scenarioOrId, customVars, { charName: cName, signature }));
  html = html.replace(/\{\{\s*([\w.-]+)\s*\}\}/gi, (match, key) => {
    const k = key.toLowerCase();
    if (k === 'char' || k === 'character' || k === 'bot' || k === 'char_name' || k === 'character_name') {
      return `<mark class="var-chip">${esc(cName)}</mark>`;
    }
    if (k === 'user' || k === 'user_name' || k === 'persona') {
      return `<mark class="var-chip user">${esc(uName)}</mark>`;
    }
    if (signature) return `<span class="var-missing" title="Signature scenarios only support {{char}} and {{user}}">unsupported: {{${esc(k)}}}</span>`;
    if (map.has(k)) {
      const val = map.get(k);
      if (val.trim()) return `<mark class="var-chip">${esc(val)}</mark>`;
      return `<span class="var-missing" title="This variable is empty">empty: {{${esc(k)}}}</span>`;
    }
    return `<span class="var-missing" title="No value configured for this character">unset: {{${esc(k)}}}</span>`;
  });
  return html;
}

export function plainExcerpt(raw, n = 160) {
  const t = String(raw || '')
    .replace(/\{\{\s*[\w.-]+\s*\}\}/g, '')
    .replace(/[*_`#>-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
}
