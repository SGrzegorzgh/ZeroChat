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

function resolveScenarioVars(scenarioOrId, soloSceneId = null) {
  if (soloSceneId) {
    const solo = (state.soloScenes || []).find((s) => s.id === soloSceneId);
    if (solo) return solo;
  }
  if (!scenarioOrId) return null;
  if (typeof scenarioOrId === 'string') {
    return (state.scenarios || []).find((s) => s.id === scenarioOrId)
      || (state.soloScenes || []).find((s) => s.id === scenarioOrId)
      || null;
  }
  if (typeof scenarioOrId === 'object') {
    if (scenarioOrId.characterVariables || scenarioOrId.character_variables ||
        scenarioOrId.personaVariables || scenarioOrId.persona_variables) return scenarioOrId;
    const sid = scenarioOrId.scenarioId || scenarioOrId.scenario_id;
    if (sid && sid !== 'signature') return (state.scenarios || []).find((s) => s.id === sid) || null;
    const soloId = scenarioOrId.soloSceneId || scenarioOrId.solo_scene_id;
    if (soloId) return (state.soloScenes || []).find((s) => s.id === soloId) || null;
  }
  return null;
}

export function resolveVars(characterId, scenarioOrId, customVars = null, isSignature = false, opts = {}) {
  if (isSignature) return {};
  const personaId = opts.personaId || null;
  const persona = personaId
    ? (state.personalities || []).find((p) => p.id === personaId) || null
    : activePersona();
  const sc = opts.scenarioObj || resolveScenarioVars(scenarioOrId, opts.soloSceneId || null);
  const c = findCharacter(characterId);

  // Character namespace: defaults, then per-scenario overrides for this character.
  const charVars = { ...(c?.variables && typeof c.variables === 'object' ? c.variables : {}) };
  if (sc && sc.characterVariables && c?.id && sc.characterVariables[c.id]) {
    Object.assign(charVars, sc.characterVariables[c.id]);
  }

  // Persona namespace: persona defaults, then per-scenario (or per-solo-scene)
  // overrides for this persona.
  const personaVars = { ...(persona?.variables && typeof persona.variables === 'object' ? persona.variables : {}) };
  const pid = persona?.id || personaId;
  if (sc && sc.personaVariables && pid && sc.personaVariables[pid]) {
    Object.assign(personaVars, sc.personaVariables[pid]);
  }

  // Keep the namespaces clearly separated in storage/UI; at expansion time
  // persona values are applied first and character values win on collisions.
  const vars = { ...personaVars, ...charVars };
  if (customVars && typeof customVars === 'object') Object.assign(vars, customVars);
  return vars;
}

export function expandTags(text, characterId, scenarioOrId = null, customVars = null, opts = {}) {
  if (text == null) return '';
  const str = String(text);
  if (!str.includes('{{')) return str;
  const c = findCharacter(characterId);
  const persona = opts.persona || (opts.personaId ? (state.personalities || []).find((p) => p.id === opts.personaId) : null) || activePersona();
  const charName = opts.charName || (c && c.name) || 'the character';
  const userName = opts.personaName || (persona && persona.name) || 'the user';
  const isSignature = !!opts.signature;
  const vars = resolveVars(characterId, scenarioOrId, customVars, isSignature, opts);
  const map = new Map(Object.entries(vars).map(([k, v]) => [k.trim().toLowerCase(), String(v ?? '')]));
  let out = str;
  const seen = new Set();
  for (let pass = 0; pass < 12; pass++) {
    if (seen.has(out)) break;
    seen.add(out);
    let changed = false;
    out = out.replace(/\{\{\s*([\w.-]+)\s*\}\}/gi, (match, key) => {
      const k = key.toLowerCase();
      let value = match;
      if (k === 'char' || k === 'character' || k === 'bot' || k === 'char_name' || k === 'character_name') value = charName;
      else if (k === 'user' || k === 'user_name' || k === 'persona') value = userName;
      else if (!isSignature && map.has(k)) value = map.get(k);
      if (value !== match) changed = true;
      return value;
    });
    if (!changed) break;
  }
  return out;
}

/* Preview used in editors: substituted tags are highlighted, undefined ones
   shown as warning chips. Supports both character and persona variable
   namespaces; custom draft scenario maps can be passed via scenarioObj. */
export function renderPreview(raw, {
  characterId = null, personaId = null, scenarioOrId = null, scenarioObj = null,
  soloSceneId = null, customVars = null, charName = null, personaName = null,
  signature = false,
} = {}) {
  if (!String(raw || '').trim()) {
    return `<div class="preview-empty">Nothing to preview yet. Start writing to see it come to life.</div>`;
  }
  const c = findCharacter(characterId);
  const persona = personaId
    ? (state.personalities || []).find((p) => p.id === personaId) || null
    : activePersona();
  const cName = charName || (c && c.name) || 'the character';
  const uName = personaName || (persona && persona.name) || 'the user';
  const vars = resolveVars(characterId, scenarioOrId, customVars, signature, { personaId, scenarioObj, soloSceneId });
  const map = new Map(Object.entries(vars).map(([k, v]) => [k.trim().toLowerCase(), String(v ?? '')]));
  let html = md(expandTags(raw, characterId, scenarioOrId, customVars, { charName: cName, personaName: uName, signature, personaId, scenarioObj, soloSceneId }));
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
    return `<span class="var-missing" title="No character or persona value configured">unset: {{${esc(k)}}}</span>`;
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
