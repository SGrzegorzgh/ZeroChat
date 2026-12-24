import { openModal, toast, icon, esc } from './core.js';
import { api, bootstrap, emit } from './api.js';

export function openImportDialog() {
  openModal({
    title: 'Import library data',
    subtitle: 'Add characters, scenarios, saved solo scenes, personas or variables from a ZeroChat / compatible JSON file.',
    size: 'md',
    body: `<div class="import-drop" id="import-drop">
      <div class="import-icon">${icon('upload')}</div>
      <h3>Choose a JSON file</h3>
      <p>Supports full ZeroChat backups, character cards, scenario exports and persona exports. Existing matching items are updated; nothing is deleted.</p>
      <label class="btn btn-primary" for="import-file">${icon('folder')} Browse files</label>
      <input id="import-file" type="file" accept=".json,application/json" hidden>
      <div class="import-status" id="import-status" hidden></div>
    </div>`,
    onMount({ el, close }) {
      const input = el.querySelector('#import-file');
      const status = el.querySelector('#import-status');
      const drop = el.querySelector('#import-drop');
      const run = async (file) => {
        if (!file) return;
        status.hidden = false;
        status.className = 'import-status';
        status.innerHTML = `<span class="spinner"></span> Importing ${esc(file.name)}…`;
        try {
          const text = await file.text();
          let data;
          try { data = JSON.parse(text); } catch { throw new Error('That file is not valid JSON'); }
          const res = await api('/import', { method: 'POST', body: data });
          const imp = res.imported || {};
          const parts = [];
          if (imp.characters) parts.push(`${imp.characters} character${imp.characters === 1 ? '' : 's'}`);
          if (imp.scenarios) parts.push(`${imp.scenarios} scenario${imp.scenarios === 1 ? '' : 's'}`);
          if (imp.soloScenes) parts.push(`${imp.soloScenes} solo scene${imp.soloScenes === 1 ? '' : 's'}`);
          if (imp.personas) parts.push(`${imp.personas} persona${imp.personas === 1 ? '' : 's'}`);
          if (imp.variables) parts.push(`${imp.variables} variable value${imp.variables === 1 ? '' : 's'}`);
          status.className = 'import-status success';
          status.innerHTML = `${icon('check')} Imported ${esc(parts.join(', ') || 'no items')}.`;
          await bootstrap();
          emit('state-changed');
          emit('refresh-view');
          toast('Import complete', 'success');
          setTimeout(close, 900);
        } catch (e) {
          status.className = 'import-status error';
          status.innerHTML = `${icon('alert')} ${esc(e.message)}`;
        }
      };
      input.addEventListener('change', (e) => run(e.target.files?.[0]));
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('dragging'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
      drop.addEventListener('drop', (e) => {
        e.preventDefault(); drop.classList.remove('dragging');
        run(e.dataTransfer?.files?.[0]);
      });
    },
  });
}
