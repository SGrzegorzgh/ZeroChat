import {
  openModal, toast, icon, esc, confirmDialog, autoGrow,
} from './core.js';
import {
  state, findCharacter, regularCharacters, loadPoses, getPoses, saveCharacter, removeCharacter,
  saveScenario, removeScenario, savePersona, removePersona, updateSettings, savePreset, removePreset,
  api, emit, scenarioRequiredVars, activePersona,
} from './api.js';
import { avatarHtml, personaAvatar, exportEntity } from './render.js';
import { renderPreview } from './markdown.js';
import { PROVIDERS, REASONING } from './core.js';
import { fetchModels, renderModelSuggestions } from './modelpick.js';
import { handleExport, slug } from './views.js';
import { cropImageFile } from './crop.js';

function closeBtn() { return `<button class="btn btn-ghost" data-x-cancel type="button">Cancel</button>`; }
function errorMsg(e) { toast(e.message || 'Something went wrong', 'error'); }

/* ---- Character editor ---------------------------------------------------- */
export function openCharacterEditor(charId = null) {
  const existing = charId ? findCharacter(charId) : null;
  if (charId && !existing) { toast('Character not found', 'error'); return; }
  const draft = {
    emoji: existing?.emoji || '🎭',
    avatar: existing?.avatar || null,
    image: existing?.image || null,
    posesEnabled: existing?.posesEnabled ?? false,
    vars: Object.entries(existing?.variables || {}).map(([key, value]) => ({ key, value: String(value ?? '') })),
  };
  const emojiOptions = ['🎭', '🧙', '🧝', '🧛', '🦊', '🐺', '🦉', '🤖', '👾', '🕵️', '🌸', '🌙', '⭐', '✨', '👑', '⚔️', '🌌', '🔥'];
  const title = existing ? `Edit ${existing.name}` : 'New character';
  const subtitle = existing ? 'Update their persona, opening scene, variables and poses.' : 'Give them a face, a voice, and a place to begin.';

  const body = `<div class="editor">
    <div class="editor-tabs" role="tablist">
      <button type="button" class="editor-tab active" data-ce-tab="profile" role="tab">${icon('masks')} Profile</button>
      <button type="button" class="editor-tab" data-ce-tab="scenario" role="tab">${icon('book')} Signature scene</button>
      <button type="button" class="editor-tab" data-ce-tab="vars" role="tab">${icon('sliders')} Variables</button>
      ${existing ? `<button type="button" class="editor-tab" data-ce-tab="poses" role="tab">${icon('image')} Poses</button>` : ''}
    </div>

    <div class="editor-pane" data-ce-pane="profile">
      <div class="avatar-editor">
        <div class="avatar-editor-preview" id="ce-avatar-preview"></div>
        <div class="avatar-editor-info">
          <div class="field-label">Portrait</div>
          <p class="field-hint">Upload a portrait or use an emoji. You'll crop a square icon, then choose the full chat artwork (or skip it).</p>
          <div class="inline-actions">
            <button type="button" class="btn btn-soft btn-sm" id="ce-upload">${icon('upload')} Upload image</button>
            <button type="button" class="btn btn-ghost btn-sm" id="ce-remove" hidden>${icon('trash')} Remove</button>
            <input type="file" id="ce-avatar-file" accept="image/*" hidden>
          </div>
        </div>
      </div>
      <div class="field">
        <label for="ce-name">Name <span class="req">*</span></label>
        <input id="ce-name" type="text" maxlength="120" placeholder="e.g. Luna Vasquez" value="${esc(existing?.name || '')}" autocomplete="off">
      </div>
      <div class="field">
        <label for="ce-emoji">Emoji fallback</label>
        <div class="emoji-input-row">
          <input id="ce-emoji" type="text" maxlength="8" value="${esc(draft.emoji)}" aria-label="Fallback emoji">
          <div class="emoji-quick">${emojiOptions.map((e) => `<button type="button" class="emoji-chip" data-emoji="${esc(e)}">${esc(e)}</button>`).join('')}</div>
        </div>
      </div>
      <div class="field">
        <label for="ce-desc">Persona / description</label>
        <textarea id="ce-desc" rows="6" placeholder="Who are they? Personality, voice, appearance, mannerisms, how they treat {{user}}…">${esc(existing?.description || '')}</textarea>
        <p class="field-hint">This is sent to the AI as the character's persona. Use <code>{{char}}</code> and <code>{{user}}</code> in supporting text.</p>
      </div>
      <div class="field">
        <label for="ce-note">Private note <span class="optional">Only you see this</span></label>
        <textarea id="ce-note" rows="2" placeholder="A reminder for yourself — never sent to the AI.">${esc(existing?.note || '')}</textarea>
      </div>
    </div>

    <div class="editor-pane hidden" data-ce-pane="scenario">
      <div class="field">
        <label for="ce-scenario">Signature opening scene</label>
        <textarea id="ce-scenario" rows="7" placeholder="*The library is silent except for rain against the tall windows…*&#10;&#10;Write the moment this character's story begins with {{user}}.">${esc(existing?.scenario || '')}</textarea>
        <p class="field-hint">Exclusive to this character. Shown in new chats when you pick their Signature scene. Supports <code>{{char}}</code> and <code>{{user}}</code> only.</p>
      </div>
      <div class="preview-label">Live preview</div>
      <div class="preview-panel" id="ce-scenario-preview"></div>
    </div>

    <div class="editor-pane hidden" data-ce-pane="vars">
      <div class="field-head-row">
        <div>
          <div class="field-label">Character variables</div>
          <p class="field-hint">Custom values substituted into scenarios as <code>{{tag}}</code> for this character. Scenario-specific values override these.</p>
        </div>
        <button type="button" class="btn btn-soft btn-sm" id="ce-add-var">${icon('plus')} Add variable</button>
      </div>
      <div id="ce-vars-list" class="var-rows"></div>
      <p class="field-hint">Keep values short (a word, color, item or number) — they replace the tag inline in the scene text.</p>
    </div>

    ${existing ? `<div class="editor-pane hidden" data-ce-pane="poses">
      <div class="setting-card compact">
        <div class="setting-text">
          <div class="setting-title">Dynamic poses &amp; expressions</div>
          <div class="setting-desc">Let the AI director choose a matching pose image while you chat.</div>
        </div>
        <label class="switch"><input type="checkbox" id="ce-poses-enabled" ${draft.posesEnabled ? 'checked' : ''}><span></span></label>
      </div>
      <div class="pose-toolbar">
        <div class="pose-form" id="ce-pose-form">
          <input type="text" id="ce-pose-name" placeholder="Pose name — e.g. Sitting" maxlength="80" autocomplete="off">
          <input type="text" id="ce-pose-desc" placeholder="When should the director pick this pose?" maxlength="2000" autocomplete="off">
          <button type="button" class="btn btn-soft btn-sm" id="ce-pose-save">${icon('plus')} Add pose</button>
          <button type="button" class="btn btn-ghost btn-sm hidden" id="ce-pose-cancel">Cancel</button>
        </div>
      </div>
      <div class="pose-grid" id="ce-poses-list"><div class="loading-line"><span class="spinner"></span> Loading poses…</div></div>
      <input type="file" id="ce-pose-file" accept="image/*" hidden>
    </div>` : ''}
  </div>`;

  const footer = `<div class="foot-left">
      ${existing ? `<button type="button" class="btn btn-ghost btn-sm" id="ce-export">${icon('download')} Export</button>
      <button type="button" class="btn btn-ghost btn-sm danger-text" id="ce-delete">${icon('trash')} Delete</button>` : ''}
    </div>
    <span class="spacer"></span>
    ${closeBtn()}
    <button type="button" class="btn btn-primary" id="ce-save">${icon('check')} ${existing ? 'Save changes' : 'Create character'}</button>`;

  openModal({
    title, subtitle, body, footer, size: 'lg', sheet: true, className: 'editor-modal',
    onMount({ el, close }) {
      const q = (sel) => el.querySelector(sel);
      const nameInput = q('#ce-name');
      const descInput = q('#ce-desc');
      const scenInput = q('#ce-scenario');
      const emojiInput = q('#ce-emoji');
      const previewEl = q('#ce-scenario-preview');
      const avatarPreview = q('#ce-avatar-preview');
      const removeBtn = q('#ce-remove');
      const varsList = q('#ce-vars-list');

      const refreshAvatar = () => {
        avatarPreview.innerHTML = avatarHtml({ name: nameInput.value.trim() || 'Character', emoji: emojiInput.value.trim() || '🎭', avatar: draft.avatar, image: draft.image }, { size: 'xxl' });
        removeBtn.hidden = !(draft.avatar || draft.image);
      };
      const refreshScenarioPreview = () => {
        if (!previewEl) return;
        previewEl.innerHTML = renderPreview(scenInput.value, {
          characterId: existing?.id || null, signature: true, charName: nameInput.value.trim() || 'the character',
        });
      };
      const switchTab = (tab) => {
        el.querySelectorAll('[data-ce-tab]').forEach((b) => b.classList.toggle('active', b.dataset.ceTab === tab));
        el.querySelectorAll('[data-ce-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.cePane !== tab));
        if (tab === 'scenario') refreshScenarioPreview();
        if (tab === 'poses' && existing) loadPosesTab();
      };
      el.querySelectorAll('[data-ce-tab]').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.ceTab)));

      const renderVars = () => {
        if (!varsList) return;
        varsList.innerHTML = draft.vars.length ? draft.vars.map((v, i) => `
          <div class="var-row" data-var-row="${i}">
            <input type="text" class="var-key" placeholder="tag" value="${esc(v.key)}" aria-label="Variable name" autocomplete="off" spellcheck="false">
            <span class="var-eq">=</span>
            <input type="text" class="var-val" placeholder="value" value="${esc(v.value)}" aria-label="Variable value" autocomplete="off">
            <button type="button" class="icon-btn tiny danger-hover" data-var-remove="${i}" title="Remove variable" aria-label="Remove variable">${icon('x')}</button>
          </div>`).join('') : `<div class="empty-inline">No variables yet. Add one to use <code>{{tag}}</code> placeholders with this character.</div>`;
      };
      renderVars();
      varsList?.addEventListener('input', (e) => {
        const row = e.target.closest('[data-var-row]');
        if (!row) return;
        const i = Number(row.dataset.varRow);
        if (!draft.vars[i]) return;
        if (e.target.classList.contains('var-key')) draft.vars[i].key = e.target.value;
        if (e.target.classList.contains('var-val')) draft.vars[i].value = e.target.value;
      });
      varsList?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-var-remove]');
        if (!b) return;
        draft.vars.splice(Number(b.dataset.varRemove), 1);
        renderVars();
      });
      q('#ce-add-var')?.addEventListener('click', () => {
        draft.vars.push({ key: '', value: '' });
        renderVars();
        const rows = varsList.querySelectorAll('.var-row');
        rows[rows.length - 1]?.querySelector('.var-key')?.focus();
      });

      q('#ce-upload')?.addEventListener('click', () => q('#ce-avatar-file')?.click());
      q('#ce-remove')?.addEventListener('click', () => { draft.avatar = null; draft.image = null; refreshAvatar(); });
      q('#ce-avatar-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
          const r = await cropImageFile(file, { maxDim: 1280, squareSize: 320, fullPass: true });
          if (!r) return;
          draft.avatar = r.square;
          draft.image = r.full;
          refreshAvatar();
        } catch (err) { errorMsg(err); }
      });
      el.querySelectorAll('[data-emoji]').forEach((b) => b.addEventListener('click', () => {
        emojiInput.value = b.dataset.emoji; draft.emoji = b.dataset.emoji; refreshAvatar();
      }));
      nameInput.addEventListener('input', refreshAvatar);
      emojiInput.addEventListener('input', refreshAvatar);
      scenInput?.addEventListener('input', refreshScenarioPreview);
      nameInput.addEventListener('input', () => { if (!el.querySelector('[data-ce-pane="scenario"]').classList.contains('hidden')) refreshScenarioPreview(); });
      refreshAvatar();
      refreshScenarioPreview();

      /* Poses tab logic */
      let poses = [];
      let editingPoseId = null;
      const posesList = q('#ce-poses-list');
      const poseName = q('#ce-pose-name');
      const poseDesc = q('#ce-pose-desc');
      const poseSave = q('#ce-pose-save');
      const poseCancel = q('#ce-pose-cancel');

      const refreshPoseForm = () => {
        if (!poseName) return;
        poseName.value = ''; poseDesc.value = '';
        editingPoseId = null;
        poseSave.innerHTML = `${icon('plus')} Add pose`;
        poseCancel.classList.add('hidden');
        if (!existing) return;
        q('#ce-poses-enabled').checked = draft.posesEnabled;
      };
      const renderPoses = () => {
        if (!posesList) return;
        if (!poses.length) {
          posesList.innerHTML = `<div class="empty-inline">No poses yet. Add poses like Standing, Sitting or Close-up and upload an image for each.</div>`;
          return;
        }
        posesList.innerHTML = poses.map((p) => {
          const img = p.thumb || p.image;
          return `<article class="pose-card${p.isDefault ? ' is-default' : ''}">
            <div class="pose-image"${img ? ` style="background-image:url(&quot;${esc(img)}&quot;)"` : ''}>
              ${img ? '' : `<span class="pose-placeholder">${icon('image')}</span>`}
              ${p.isDefault ? `<span class="pose-default">${icon('starFill')} Default</span>` : ''}
            </div>
            <div class="pose-info">
              <div class="pose-name">${esc(p.name)}</div>
              <div class="pose-desc">${esc(p.description || 'No guidance yet')}</div>
            </div>
            <div class="pose-actions">
              <button type="button" class="btn btn-soft btn-xs" data-pose-act="img" data-id="${esc(p.id)}">${icon('upload')} ${img ? 'Replace' : 'Image'}</button>
              <button type="button" class="icon-btn tiny" data-pose-act="edit" data-id="${esc(p.id)}" title="Edit pose" aria-label="Edit ${esc(p.name)}">${icon('pencil')}</button>
              ${!p.isDefault ? `<button type="button" class="icon-btn tiny" data-pose-act="default" data-id="${esc(p.id)}" title="Make default" aria-label="Make ${esc(p.name)} default">${icon('star')}</button>` : ''}
              <button type="button" class="icon-btn tiny danger-hover" data-pose-act="del" data-id="${esc(p.id)}" title="Delete pose" aria-label="Delete ${esc(p.name)}">${icon('trash')}</button>
            </div>
          </article>`;
        }).join('');
      };
      let posesLoaded = false;
      const loadPosesTab = async (force = false) => {
        if (!existing) return;
        if (posesLoaded && !force) return;
        posesLoaded = true;
        posesList.innerHTML = `<div class="loading-line"><span class="spinner"></span> Loading poses…</div>`;
        poses = await loadPoses(existing.id, true);
        renderPoses();
      };
      q('#ce-poses-enabled')?.addEventListener('change', (e) => { draft.posesEnabled = e.target.checked; });
      poseSave?.addEventListener('click', async () => {
        const name = poseName.value.trim();
        if (!name) { toast('Give the pose a name', 'warn'); poseName.focus(); return; }
        try {
          const wasEditing = editingPoseId;
          if (wasEditing) await api('/poses/' + wasEditing, { method: 'PUT', body: { name, description: poseDesc.value.trim() } });
          else await api(`/characters/${existing.id}/poses`, { method: 'POST', body: { name, description: poseDesc.value.trim() } });
          await loadPoses(existing.id, true);
          poses = getPoses(existing.id);
          renderPoses();
          refreshPoseForm();
          toast(wasEditing ? 'Pose updated' : 'Pose added', 'success');
        } catch (err) { errorMsg(err); }
      });
      poseCancel?.addEventListener('click', refreshPoseForm);
      let poseImageId = null;
      posesList?.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-pose-act]');
        if (!btn) return;
        const p = poses.find((x) => x.id === btn.dataset.id);
        if (!p) return;
        const act = btn.dataset.poseAct;
        if (act === 'img') { poseImageId = p.id; q('#ce-pose-file')?.click(); }
        else if (act === 'edit') {
          editingPoseId = p.id; poseName.value = p.name; poseDesc.value = p.description || '';
          poseSave.innerHTML = `${icon('check')} Save pose`; poseCancel.classList.remove('hidden'); poseName.focus();
        } else if (act === 'default') {
          try {
            await api(`/characters/${existing.id}/poses/${p.id}/default`, { method: 'POST' });
            poses = await loadPoses(existing.id, true);
            renderPoses();
            const fresh = await api('/characters/' + existing.id);
            const st = findCharacter(existing.id);
            if (st) { st.avatar = fresh.avatar; st.image = fresh.image; }
            toast(`Default pose: ${p.name}`, 'success');
            emit('state-changed');
          } catch (err) { errorMsg(err); }
        } else if (act === 'del') {
          const ok = await confirmDialog({ title: `Delete “${p.name}”?`, message: 'This pose image and its guidance will be removed from the character.', confirmText: 'Delete pose', danger: true });
          if (!ok) return;
          try {
            await api('/poses/' + p.id, { method: 'DELETE' });
            poses = await loadPoses(existing.id, true);
            renderPoses(); emit('state-changed');
            toast('Pose deleted', 'success');
          } catch (err) { errorMsg(err); }
        }
      });
      q('#ce-pose-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0]; e.target.value = '';
        const pid = poseImageId; poseImageId = null;
        if (!file || !pid) return;
        try {
          const r = await cropImageFile(file, { maxDim: 1280, squareSize: 320, fullPass: true });
          if (!r) return;
          await api('/poses/' + pid, { method: 'PUT', body: { image: r.full || r.square, thumb: r.square } });
          poses = await loadPoses(existing.id, true);
          renderPoses(); emit('state-changed');
          toast('Pose image updated', 'success');
        } catch (err) { errorMsg(err); }
      });

      const save = async () => {
        const name = nameInput.value.trim();
        if (!name) { toast('Name is required', 'warn'); nameInput.focus(); return; }
        const variables = {};
        for (const v of draft.vars) {
          const k = String(v.key || '').trim();
          if (!k) continue;
          variables[k] = String(v.value ?? '');
        }
        const body = {
          name,
          description: descInput.value,
          note: q('#ce-note').value,
          scenario: scenInput.value,
          emoji: emojiInput.value.trim() || '🎭',
          avatar: draft.avatar,
          image: draft.image,
          variables,
          posesEnabled: existing ? Boolean(q('#ce-poses-enabled')?.checked) : draft.posesEnabled,
        };
        const btn = q('#ce-save');
        btn.disabled = true;
        try {
          const saved = await saveCharacter(existing?.id || null, body);
          close();
          toast(existing ? 'Character saved' : 'Character created', 'success');
          emit('state-changed');
          emit('refresh-view');
        } catch (err) { errorMsg(err); btn.disabled = false; }
      };

      q('#ce-save').addEventListener('click', save);
      q('[data-x-cancel]').addEventListener('click', close);
      q('#ce-export')?.addEventListener('click', () => { if (existing) handleExport('characters', existing.id, `character-${slug(existing.name)}.json`); });
      q('#ce-delete')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Delete ${existing.name}?`,
          message: 'This permanently removes the character, their chats and poses. A database snapshot is saved first.',
          confirmText: 'Delete character', danger: true,
        });
        if (!ok) return;
        try {
          await removeCharacter(existing.id);
          close();
          toast('Character deleted', 'success');
          emit('state-changed');
          if (location.hash.startsWith('#/chat/')) location.hash = '#/home';
          else emit('refresh-view');
        } catch (err) { errorMsg(err); }
      });
    },
  });
}

/* ---- Scenario editor ----------------------------------------------------- */
export function openScenarioEditor(scenarioId = null) {
  const existing = scenarioId ? state.scenarios.find((s) => s.id === scenarioId) : null;
  if (scenarioId && !existing) { toast('Scenario not found', 'error'); return; }
  const draft = {
    characterVariables: JSON.parse(JSON.stringify(existing?.characterVariables || {})),
    personaVariables: JSON.parse(JSON.stringify(existing?.personaVariables || {})),
  };
  const chars = regularCharacters();
  const personas = state.personalities || [];
  let varsCharId = chars[0]?.id || null;
  let varsPersonaId = personas.find((p) => p.id === state.settings.activePersonalityId)?.id || personas[0]?.id || null;

  const body = `<div class="editor">
    <div class="editor-tabs" role="tablist">
      <button type="button" class="editor-tab active" data-sc-tab="write">${icon('pencil')} Write</button>
      <button type="button" class="editor-tab" data-sc-tab="vars">${icon('sliders')} Variables</button>
      <button type="button" class="editor-tab" data-sc-tab="preview">${icon('eye')} Preview</button>
    </div>
    <div class="editor-pane" data-sc-pane="write">
      <div class="field">
        <label for="sc-title">Title <span class="req">*</span></label>
        <input id="sc-title" type="text" maxlength="120" placeholder="e.g. Midnight in the West Wing" value="${esc(existing?.title || '')}" autocomplete="off">
      </div>
      <div class="field">
        <label for="sc-desc">Short description</label>
        <input id="sc-desc" type="text" placeholder="A one-line hook shown on the scenario card" value="${esc(existing?.description || '')}" autocomplete="off">
      </div>
      <div class="field">
        <label for="sc-content">Opening scene <span class="req">*</span></label>
        <textarea id="sc-content" rows="9" class="mono-ish" placeholder="*Rain drums against the tall library windows…*&#10;&#10;Describe the setting, mood and situation. Use {{char}} and {{user}} or custom tags like {{weather}}.">${esc(existing?.content || '')}</textarea>
        <p class="field-hint">This text opens every chat that uses this scenario. Actions in <code>*asterisks*</code>, dialogue in <code>"quotes"</code>.</p>
      </div>
      <div class="field">
        <label for="sc-notes">Special notes <span class="optional">Newline-separated</span></label>
        <textarea id="sc-notes" rows="3" placeholder="Important details the AI should always remember for this scenario…">${esc(existing?.specialNotes || '')}</textarea>
      </div>
    </div>
    <div class="editor-pane hidden" data-sc-pane="vars">
      <div class="vars-split">
        <section class="vars-section">
          <div class="vars-section-head">
            <span class="vars-section-kind">${icon('masks')} Character values</span>
            <span class="muted-count">scenario.characterVariables</span>
          </div>
          <p class="field-hint">Values for each character in this scenario. Stored separately from persona values and overriding that character's own defaults.</p>
          ${chars.length ? `
            <div class="field">
              <label for="sc-var-char">Character</label>
              <select id="sc-var-char">${chars.map((c) => `<option value="${esc(c.id)}" ${c.id === varsCharId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
            </div>
            <div id="sc-vars-list" class="var-rows"></div>` : `<div class="empty-inline">Create a character first to configure scenario variables for them.</div>`}
        </section>
        <section class="vars-section persona-vars-section">
          <div class="vars-section-head">
            <span class="vars-section-kind">${icon('user')} Persona values</span>
            <span class="muted-count">scenario.personaVariables</span>
          </div>
          <p class="field-hint">Values for each persona in this scenario. Kept separate from character values — the same persona can have different values in every scenario.</p>
          ${personas.length ? `
            <div class="field">
              <label for="sc-var-persona">Persona</label>
              <select id="sc-var-persona">${personas.map((p) => `<option value="${esc(p.id)}" ${p.id === varsPersonaId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
            </div>
            <div id="sc-persona-vars-list" class="var-rows"></div>` : `<div class="empty-inline">Create a persona first to configure scenario variables for them.</div>`}
        </section>
      </div>
    </div>
    <div class="editor-pane hidden" data-sc-pane="preview">
      <div class="preview-toolbar">
        <span class="preview-label">Preview with character</span>
        ${chars.length ? `<select id="sc-preview-char">${chars.map((c) => `<option value="${esc(c.id)}" ${c.id === varsCharId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
        <span class="preview-label">and persona</span>
        ${personas.length ? `<select id="sc-preview-persona">${personas.map((p) => `<option value="${esc(p.id)}" ${p.id === varsPersonaId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
      </div>
      <div class="preview-panel" id="sc-preview"></div>
    </div>
  </div>`;

  const footer = `<div class="foot-left">
      ${existing ? `<button type="button" class="btn btn-ghost btn-sm" id="sc-export">${icon('download')} Export</button>
      <button type="button" class="btn btn-ghost btn-sm danger-text" id="sc-delete">${icon('trash')} Delete</button>` : ''}
    </div>
    <span class="spacer"></span>
    ${closeBtn()}
    <button type="button" class="btn btn-primary" id="sc-save">${icon('check')} ${existing ? 'Save scenario' : 'Create scenario'}</button>`;

  openModal({
    title: existing ? 'Edit scenario' : 'New scenario',
    subtitle: existing ? 'Refine the scene, its special notes and per-character / per-persona variables.' : 'Write a reusable place to start stories from.',
    body, footer, size: 'lg', sheet: true,
    onMount({ el, close }) {
      const q = (sel) => el.querySelector(sel);
      const title = q('#sc-title'), desc = q('#sc-desc'), content = q('#sc-content'), notes = q('#sc-notes');
      const varsList = q('#sc-vars-list');
      const personaVarsList = q('#sc-persona-vars-list');
      const previewEl = q('#sc-preview');

      const requiredVars = () => scenarioRequiredVars(content.value);
      const renderCharVars = () => {
        if (!varsList || !varsCharId) return;
        const vars = requiredVars();
        if (!vars.length) {
          varsList.innerHTML = `<div class="empty-inline">Add custom <code>{{tags}}</code> to the opening scene to configure values here. <code>{{char}}</code> and <code>{{user}}</code> are built in.</div>`;
          return;
        }
        const current = draft.characterVariables[varsCharId] || {};
        varsList.innerHTML = vars.map((tag) => {
          const val = String(current[tag] ?? '');
          return `<div class="var-row">
            <code class="var-tag">{{${esc(tag)}}}</code>
            <span class="var-eq">=</span>
            <input type="text" data-sc-var="${esc(tag)}" placeholder="Value for this character…" value="${esc(val)}" autocomplete="off">
          </div>`;
        }).join('');
      };
      const renderPersonaVars = () => {
        if (!personaVarsList || !varsPersonaId) return;
        const vars = requiredVars();
        if (!vars.length) {
          personaVarsList.innerHTML = `<div class="empty-inline">Add custom <code>{{tags}}</code> to the opening scene to configure persona values here.</div>`;
          return;
        }
        const current = draft.personaVariables[varsPersonaId] || {};
        personaVarsList.innerHTML = vars.map((tag) => {
          const val = String(current[tag] ?? '');
          return `<div class="var-row">
            <code class="var-tag persona-tag">{{${esc(tag)}}}</code>
            <span class="var-eq">=</span>
            <input type="text" data-sc-pvar="${esc(tag)}" placeholder="Value for this persona…" value="${esc(val)}" autocomplete="off">
          </div>`;
        }).join('');
      };
      const renderVars = () => { renderCharVars(); renderPersonaVars(); };
      const renderPreviewPane = () => {
        if (!previewEl) return;
        const personaObj = personas.find((p) => p.id === varsPersonaId);
        previewEl.innerHTML = renderPreview(content.value, {
          characterId: varsCharId,
          personaId: varsPersonaId,
          scenarioObj: { characterVariables: draft.characterVariables, personaVariables: draft.personaVariables },
          charName: findCharacter(varsCharId)?.name || undefined,
          personaName: personaObj?.name || undefined,
        });
        const notesArr = notes.value.split('\n').map((l) => l.trim()).filter(Boolean);
        if (notesArr.length) {
          previewEl.insertAdjacentHTML('beforeend', `<div class="preview-notes"><div class="preview-label">Special notes</div>${notesArr.map((l) => `<div class="preview-note-line">${icon('key')} ${esc(l)}</div>`).join('')}</div>`);
        }
      };
      const switchTab = (tab) => {
        el.querySelectorAll('[data-sc-tab]').forEach((b) => b.classList.toggle('active', b.dataset.scTab === tab));
        el.querySelectorAll('[data-sc-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.scPane !== tab));
        if (tab === 'vars') renderVars();
        if (tab === 'preview') renderPreviewPane();
      };
      el.querySelectorAll('[data-sc-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.scTab)));
      q('#sc-var-char')?.addEventListener('change', (e) => {
        varsCharId = e.target.value;
        const pv = q('#sc-preview-char'); if (pv) pv.value = varsCharId;
        renderCharVars();
      });
      q('#sc-var-persona')?.addEventListener('change', (e) => {
        varsPersonaId = e.target.value;
        const pv = q('#sc-preview-persona'); if (pv) pv.value = varsPersonaId;
        renderPersonaVars();
      });
      q('#sc-preview-char')?.addEventListener('change', (e) => {
        varsCharId = e.target.value;
        const vs = q('#sc-var-char'); if (vs) vs.value = varsCharId;
        renderPreviewPane();
      });
      q('#sc-preview-persona')?.addEventListener('change', (e) => {
        varsPersonaId = e.target.value;
        const vs = q('#sc-var-persona'); if (vs) vs.value = varsPersonaId;
        renderPreviewPane();
      });
      varsList?.addEventListener('input', (e) => {
        const inp = e.target.closest('[data-sc-var]');
        if (!inp || !varsCharId) return;
        const tag = inp.dataset.scVar;
        if (!draft.characterVariables[varsCharId]) draft.characterVariables[varsCharId] = {};
        draft.characterVariables[varsCharId][tag] = inp.value;
      });
      personaVarsList?.addEventListener('input', (e) => {
        const inp = e.target.closest('[data-sc-pvar]');
        if (!inp || !varsPersonaId) return;
        const tag = inp.dataset.scPvar;
        if (!draft.personaVariables[varsPersonaId]) draft.personaVariables[varsPersonaId] = {};
        draft.personaVariables[varsPersonaId][tag] = inp.value;
      });
      content.addEventListener('input', () => {
        if (!el.querySelector('[data-sc-pane="vars"]').classList.contains('hidden')) renderVars();
        if (!el.querySelector('[data-sc-pane="preview"]').classList.contains('hidden')) renderPreviewPane();
      });
      notes.addEventListener('input', () => { if (!el.querySelector('[data-sc-pane="preview"]').classList.contains('hidden')) renderPreviewPane(); });
      renderVars();
      renderPreviewPane();

      q('#sc-save').addEventListener('click', async () => {
        const t = title.value.trim(), c = content.value.trim();
        if (!t) { toast('Give the scenario a title', 'warn'); title.focus(); return; }
        if (!c) { toast('Write the opening scene', 'warn'); content.focus(); return; }
        const btn = q('#sc-save'); btn.disabled = true;
        try {
          await saveScenario(existing?.id || null, {
            title: t, description: desc.value.trim(), content: c,
            specialNotes: notes.value,
            characterVariables: draft.characterVariables,
            personaVariables: draft.personaVariables,
          });
          close();
          toast(existing ? 'Scenario saved' : 'Scenario created', 'success');
          emit('state-changed'); emit('refresh-view');
        } catch (err) { errorMsg(err); btn.disabled = false; }
      });
      q('[data-x-cancel]').addEventListener('click', close);
      q('#sc-export')?.addEventListener('click', () => { if (existing) handleExport('scenarios', existing.id, `scenario-${slug(existing.title)}.json`); });
      q('#sc-delete')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: `Delete “${existing.title}”?`, message: 'The scenario will be removed from your library. Existing chats keep their messages.', confirmText: 'Delete scenario', danger: true });
        if (!ok) return;
        try { await removeScenario(existing.id); close(); toast('Scenario deleted', 'success'); emit('state-changed'); emit('refresh-view'); }
        catch (err) { errorMsg(err); }
      });
    },
  });
}

/* ---- Persona editor ------------------------------------------------------ */
export function openPersonaEditor(personaId = null) {
  const existing = personaId ? state.personalities.find((p) => p.id === personaId) : null;
  if (personaId && !existing) { toast('Persona not found', 'error'); return; }
  const draft = {
    avatar: existing?.avatar || null,
    image: existing?.image || null,
    vars: Object.entries(existing?.variables || {}).map(([key, value]) => ({ key, value: String(value ?? '') })),
  };
  const active = existing && existing.id === state.settings.activePersonalityId;
  const body = `<div class="editor">
    <div class="avatar-editor">
      <div class="avatar-editor-preview" id="pf-preview"></div>
      <div class="avatar-editor-info">
        <div class="field-label">Avatar</div>
        <p class="field-hint">Shown beside your messages and in the persona picker.</p>
        <div class="inline-actions">
          <button type="button" class="btn btn-soft btn-sm" id="pf-upload">${icon('upload')} Upload image</button>
          <button type="button" class="btn btn-ghost btn-sm" id="pf-remove" hidden>${icon('trash')} Remove</button>
          <input type="file" id="pf-file" accept="image/*" hidden>
        </div>
      </div>
    </div>
    <div class="field">
      <label for="pf-name">Name <span class="req">*</span></label>
      <input id="pf-name" type="text" maxlength="80" placeholder="e.g. The Brave Hero" value="${esc(existing?.name || '')}" autocomplete="off">
    </div>
    <div class="field">
      <label for="pf-desc">Description</label>
      <textarea id="pf-desc" rows="4" placeholder="Who are you in the story? Personality, appearance, background…">${esc(existing?.description || '')}</textarea>
    </div>
    <div class="field">
      <label for="pf-note">Short note <span class="optional">Shown in pickers</span></label>
      <input id="pf-note" type="text" placeholder="A few words about this persona" value="${esc(existing?.note || '')}" autocomplete="off">
    </div>
    <div class="field-head-row">
      <div>
        <div class="field-label">Persona variables <span class="optional">Defaults for this persona</span></div>
        <p class="field-hint">Fallback <code>{{tag}}</code> values for this persona across every scenario. Each scenario and each saved solo scene has its own separate persona-variable values that override these here.</p>
      </div>
      <button type="button" class="btn btn-soft btn-sm" id="pf-add-var">${icon('plus')} Add variable</button>
    </div>
    <div id="pf-vars-list" class="var-rows"></div>
    <label class="check-line" style="margin-top:14px"><input type="checkbox" id="pf-active" ${active || !existing ? 'checked' : ''}> <span>Use this persona as active in chats</span></label>
  </div>`;
  const footer = `<div class="foot-left">
      ${existing ? `<button type="button" class="btn btn-ghost btn-sm" id="pf-export">${icon('download')} Export</button>
      ${state.personalities.length > 1 ? `<button type="button" class="btn btn-ghost btn-sm danger-text" id="pf-delete">${icon('trash')} Delete</button>` : ''}` : ''}
    </div><span class="spacer"></span>${closeBtn()}<button type="button" class="btn btn-primary" id="pf-save">${icon('check')} ${existing ? 'Save persona' : 'Create persona'}</button>`;

  openModal({
    title: existing ? 'Edit persona' : 'New persona',
    subtitle: 'The identity you play in every conversation.',
    body, footer, size: 'md', sheet: true,
    onMount({ el, close }) {
      const q = (sel) => el.querySelector(sel);
      const preview = q('#pf-preview');
      const name = q('#pf-name');
      const refresh = () => {
        preview.innerHTML = personaAvatar({ name: name.value.trim() || 'You', avatar: draft.avatar, image: draft.image, _kind: 'persona' }, { size: 'xxl' });
        q('#pf-remove').hidden = !(draft.avatar || draft.image);
      };
      name.addEventListener('input', refresh);
      refresh();
      const pfVarsList = q('#pf-vars-list');
      const renderPfVars = () => {
        if (!pfVarsList) return;
        pfVarsList.innerHTML = draft.vars.length ? draft.vars.map((v, i) => `
          <div class="var-row" data-pf-var-row="${i}">
            <input type="text" class="var-key" placeholder="tag" value="${esc(v.key)}" aria-label="Persona variable name" autocomplete="off" spellcheck="false">
            <span class="var-eq">=</span>
            <input type="text" class="var-val" placeholder="default value" value="${esc(v.value)}" aria-label="Persona variable value" autocomplete="off">
            <button type="button" class="icon-btn tiny danger-hover" data-pf-var-remove="${i}" title="Remove variable" aria-label="Remove variable">${icon('x')}</button>
          </div>`).join('') : `<div class="empty-inline">No persona defaults yet. Add <code>{{tag}}</code> values here, or set persona-specific values inside each scenario or solo scene.</div>`;
      };
      renderPfVars();
      pfVarsList?.addEventListener('input', (e) => {
        const row = e.target.closest('[data-pf-var-row]');
        if (!row) return;
        const i = Number(row.dataset.pfVarRow);
        if (!draft.vars[i]) return;
        if (e.target.classList.contains('var-key')) draft.vars[i].key = e.target.value;
        if (e.target.classList.contains('var-val')) draft.vars[i].value = e.target.value;
      });
      pfVarsList?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-pf-var-remove]');
        if (!b) return;
        draft.vars.splice(Number(b.dataset.pfVarRemove), 1);
        renderPfVars();
      });
      q('#pf-add-var')?.addEventListener('click', () => {
        draft.vars.push({ key: '', value: '' });
        renderPfVars();
        const rows = pfVarsList.querySelectorAll('.var-row');
        rows[rows.length - 1]?.querySelector('.var-key')?.focus();
      });
      q('#pf-upload').addEventListener('click', () => q('#pf-file').click());
      q('#pf-remove').addEventListener('click', () => { draft.avatar = null; draft.image = null; refresh(); });
      q('#pf-file').addEventListener('change', async (e) => {
        const file = e.target.files?.[0]; e.target.value = '';
        if (!file) return;
        try {
          const r = await cropImageFile(file, { maxDim: 1024, squareSize: 320, fullPass: true });
          if (!r) return;
          draft.avatar = r.square; draft.image = r.full; refresh();
        } catch (err) { errorMsg(err); }
      });
      q('#pf-save').addEventListener('click', async () => {
        const n = name.value.trim();
        if (!n) { toast('Give the persona a name', 'warn'); name.focus(); return; }
        const btn = q('#pf-save'); btn.disabled = true;
        const variables = {};
        for (const v of draft.vars) {
          const k = String(v.key || '').trim();
          if (k) variables[k] = String(v.value ?? '');
        }
        try {
          const res = await savePersona(existing?.id || null, {
            name: n, description: q('#pf-desc').value, note: q('#pf-note').value,
            avatar: draft.avatar, image: draft.image, variables,
          });
          const id = existing?.id || res.id || state.personalities[state.personalities.length - 1]?.id;
          if (q('#pf-active').checked && id) await updateSettings({ activePersonalityId: id });
          close(); toast(existing ? 'Persona saved' : 'Persona created', 'success');
          emit('state-changed'); emit('refresh-view');
        } catch (err) { errorMsg(err); btn.disabled = false; }
      });
      q('[data-x-cancel]').addEventListener('click', close);
      q('#pf-export')?.addEventListener('click', () => { if (existing) handleExport('personas', existing.id, `persona-${slug(existing.name)}.json`); });
      q('#pf-delete')?.addEventListener('click', async () => {
        if (state.personalities.length <= 1) { toast('Keep at least one persona', 'warn'); return; }
        const ok = await confirmDialog({ title: `Delete ${existing.name}?`, message: 'This persona will be removed from your library.', confirmText: 'Delete persona', danger: true });
        if (!ok) return;
        try {
          const data = await removePersona(existing.id);
          if (state.settings.activePersonalityId === existing.id && data.personalities?.length) await updateSettings({ activePersonalityId: data.personalities[0].id });
          close(); toast('Persona deleted', 'success'); emit('state-changed'); emit('refresh-view');
        } catch (err) { errorMsg(err); }
      });
    },
  });
}

/* ---- Preset editor ------------------------------------------------------- */
export function openPresetEditor(presetId = null) {
  const existing = presetId ? state.presets.find((p) => p.id === presetId) : null;
  if (presetId && !existing) { toast('Preset not found', 'error'); return; }
  const draft = { provider: existing?.provider || state.settings.provider || 'openrouter' };
  const activePresetId = state.settings.activePresetId;
  const providerCards = Object.entries(PROVIDERS).map(([key, meta]) => `
    <button type="button" class="provider-card${key === draft.provider ? ' selected' : ''}" data-provider="${key}">
      <span class="provider-name">${esc(meta.label)}</span>
      <span class="provider-desc">${esc(meta.desc)}</span>
    </button>`).join('');
  const body = `<div class="editor">
    <div class="field">
      <label for="pr-name">Preset name <span class="req">*</span></label>
      <input id="pr-name" type="text" maxlength="60" placeholder="e.g. Slow-burn literary" value="${esc(existing?.name || '')}" autocomplete="off">
    </div>
    <div class="field">
      <label>Provider</label>
      <div class="provider-grid" id="pr-provider-grid">${providerCards}</div>
    </div>
    <div class="field">
      <label for="pr-key">API key <span class="optional">Leave empty to use the main Settings key</span></label>
      <div class="input-with-btn">
        <input id="pr-key" type="password" placeholder="sk-…" value="${esc(existing?.apiKey || '')}" autocomplete="off">
        <button type="button" class="btn btn-ghost btn-sm" id="pr-key-eye" aria-label="Show API key">${icon('eye')}</button>
      </div>
    </div>
    <div class="field">
      <label for="pr-model">Model</label>
      <div class="input-with-btn">
        <input id="pr-model" type="text" placeholder="e.g. anthropic/claude-3.5-sonnet" value="${esc(existing?.model || '')}" autocomplete="off" spellcheck="false">
        <button type="button" class="btn btn-ghost btn-sm" id="pr-fetch">${icon('refresh')} Fetch</button>
      </div>
      <div class="model-suggestions" id="pr-models" hidden></div>
    </div>
    <details class="detail-box">
      <summary>Advanced connection &amp; generation</summary>
      <div class="detail-body">
        <div class="field">
          <label for="pr-url">Base URL <span class="optional">Optional</span></label>
          <input id="pr-url" type="url" placeholder="Provider default — or custom OpenAI-compatible endpoint" value="${esc(existing?.baseUrl || '')}" autocomplete="off">
        </div>
        <div class="field-row">
          <div class="field">
            <label for="pr-temp">Temperature <span class="optional">Override</span></label>
            <div class="check-row">
              <label class="check-line"><input type="checkbox" id="pr-temp-on" ${existing?.temperature != null ? 'checked' : ''}> <span>Use custom</span></label>
              <input id="pr-temp" type="number" min="0" max="2" step="0.1" value="${existing?.temperature != null ? existing.temperature : 0.8}" ${existing?.temperature != null ? '' : 'disabled'}>
            </div>
          </div>
          <div class="field">
            <label for="pr-tokens">Max tokens <span class="optional">Optional</span></label>
            <input id="pr-tokens" type="number" min="16" max="8192" step="16" placeholder="Provider default" value="${existing?.maxTokens || ''}" autocomplete="off">
          </div>
        </div>
        <div class="field">
          <label for="pr-reasoning">Reasoning effort</label>
          <select id="pr-reasoning">${REASONING.map((r) => `<option value="${r}" ${(existing?.reasoning || 'default') === r ? 'selected' : ''}>${r === 'default' ? 'Default (model default)' : r === 'off' ? 'Off (disable thinking)' : r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select>
        </div>
      </div>
    </details>
    <div class="field">
      <label for="pr-prompt">Writing style &amp; system prompt</label>
      <textarea id="pr-prompt" rows="7" placeholder="Describe pacing, tone, formatting, narrative perspective…">${esc(existing?.systemPrompt || '')}</textarea>
      <p class="field-hint">For presets, this prompt replaces the opening instruction; character persona, your persona and the scene are still appended. Leave blank for the default.</p>
    </div>
    <label class="check-line"><input type="checkbox" id="pr-active" ${existing?.id === activePresetId || !existing ? 'checked' : ''}> <span>Use this preset in chats</span></label>
  </div>`;
  const footer = `<div class="foot-left">${existing ? `<button type="button" class="btn btn-ghost btn-sm danger-text" id="pr-delete">${icon('trash')} Delete preset</button>` : ''}</div>
    <span class="spacer"></span>${closeBtn()}<button type="button" class="btn btn-primary" id="pr-save">${icon('check')} ${existing ? 'Save preset' : 'Create preset'}</button>`;

  openModal({
    title: existing ? 'Edit preset' : 'New AI preset',
    subtitle: 'A saved model connection with its own writing style and generation settings.',
    body, footer, size: 'lg', sheet: true,
    onMount({ el, close }) {
      const q = (sel) => el.querySelector(sel);
      const tempOn = q('#pr-temp-on'), tempInput = q('#pr-temp');
      tempOn.addEventListener('change', () => { tempInput.disabled = !tempOn.checked; });
      el.querySelectorAll('[data-provider]').forEach((btn) => btn.addEventListener('click', () => {
        draft.provider = btn.dataset.provider;
        el.querySelectorAll('[data-provider]').forEach((b) => b.classList.toggle('selected', b === btn));
        const url = q('#pr-url');
        const defaults = Object.values(PROVIDERS).map((p) => p.baseUrl).filter(Boolean);
        if (!url.value.trim() || defaults.includes(url.value.trim())) url.value = PROVIDERS[draft.provider]?.baseUrl || '';
      }));
      q('#pr-key-eye').addEventListener('click', () => {
        const inp = q('#pr-key');
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        q('#pr-key-eye').innerHTML = icon(show ? 'eyeOff' : 'eye');
      });
      const modelsEl = q('#pr-models'), modelInput = q('#pr-model');
      q('#pr-fetch').addEventListener('click', async () => {
        const btn = q('#pr-fetch');
        btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> Fetching`;
        try {
          const baseUrl = q('#pr-url').value.trim() || PROVIDERS[draft.provider]?.baseUrl || state.settings.baseUrl || '';
          const apiKey = q('#pr-key').value.trim() || state.settings.apiKey || '';
          const models = await fetchModels({ baseUrl, apiKey });
          renderModelSuggestions(modelsEl, models, modelInput);
        } catch (err) { errorMsg(err); }
        finally { btn.disabled = false; btn.innerHTML = `${icon('refresh')} Fetch`; }
      });
      q('#pr-save').addEventListener('click', async () => {
        const name = q('#pr-name').value.trim();
        if (!name) { toast('Preset name is required', 'warn'); q('#pr-name').focus(); return; }
        const btn = q('#pr-save'); btn.disabled = true;
        const body = {
          name,
          provider: draft.provider,
          baseUrl: q('#pr-url').value.trim(),
          apiKey: q('#pr-key').value.trim(),
          model: q('#pr-model').value.trim(),
          temperature: tempOn.checked ? Number(tempInput.value) : null,
          maxTokens: q('#pr-tokens').value !== '' ? Number(q('#pr-tokens').value) : null,
          reasoning: q('#pr-reasoning').value,
          systemPrompt: q('#pr-prompt').value,
        };
        try {
          const saved = await savePreset(existing?.id || null, body);
          if (q('#pr-active').checked) await updateSettings({ activePresetId: saved.id || existing?.id || null });
          close(); toast(existing ? 'Preset saved' : 'Preset created', 'success');
          emit('state-changed'); emit('refresh-view');
        } catch (err) { errorMsg(err); btn.disabled = false; }
      });
      q('[data-x-cancel]').addEventListener('click', close);
      q('#pr-delete')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: `Delete “${existing.name}”?`, message: 'Chats using this preset will fall back to the main AI connection.', confirmText: 'Delete preset', danger: true });
        if (!ok) return;
        try { await removePreset(existing.id); close(); toast('Preset deleted', 'success'); emit('state-changed'); emit('refresh-view'); }
        catch (err) { errorMsg(err); }
      });
    },
  });
}
