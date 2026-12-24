import { api } from './api.js';
import { icon, esc } from './core.js';

export async function fetchModels({ baseUrl, apiKey }) {
  const qs = new URLSearchParams();
  if (baseUrl) qs.set('baseUrl', baseUrl);
  if (apiKey) qs.set('apiKey', apiKey);
  const data = await api('/provider/models?' + qs.toString());
  return data.models || [];
}

export function renderModelSuggestions(container, models, input) {
  if (!container) return;
  if (!models.length) {
    container.innerHTML = `<div class="model-empty">No models returned by that provider.</div>`;
    container.hidden = false;
    return;
  }
  container.hidden = false;
  container.innerHTML = `<div class="model-list-head">${icon('sparkles')} ${models.length} model${models.length === 1 ? '' : 's'} found</div>` +
    models.slice(0, 80).map((m) => `<button type="button" class="model-option" data-model="${esc(m)}">${esc(m)}</button>`).join('');
  container.onclick = (e) => {
    const btn = e.target.closest('[data-model]');
    if (!btn) return;
    input.value = btn.dataset.model;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    container.hidden = true;
  };
}
