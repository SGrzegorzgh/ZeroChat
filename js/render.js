import { icon, esc } from './core.js';
import { fetchExport } from './api.js';
import { downloadJson } from './core.js';

export function avatarHtml(entity, { size = 'md', zoom = false, src = null, cls = '' } = {}) {
  const sizeCls = `avatar-${size}`;
  if (!entity) return `<span class="avatar ${sizeCls} avatar-empty">${icon('user')}</span>`;
  if (entity.isEnvironment) {
    return `<span class="avatar ${sizeCls} avatar-env ${cls}">${icon('env')}</span>`;
  }
  const isPersona = entity.kind === 'persona' || entity._kind === 'persona' || ('description' in entity && !('scenario' in entity) && !('emoji' in entity));
  const img = src || (isPersona ? (entity.avatar || entity.image) : (entity.avatar || entity.image));
  const zoomCls = zoom && img ? ' zoomable' : '';
  if (img) {
    const bk = String(img).replace(/"/g, '&quot;');
    return `<span class="avatar ${sizeCls}${zoomCls} ${cls}" style="background-image:url(&quot;${bk}&quot;)" ${zoom ? 'data-viewer-src="' + esc(img) + '"' : ''}></span>`;
  }
  if (isPersona) {
    const letter = (entity.name || '?').trim().charAt(0).toUpperCase();
    return `<span class="avatar ${sizeCls} avatar-letter ${cls}">${esc(letter)}</span>`;
  }
  if (entity.emoji) return `<span class="avatar ${sizeCls} avatar-emoji ${cls}">${esc(entity.emoji)}</span>`;
  return `<span class="avatar ${sizeCls} avatar-letter ${cls}">${esc((entity.name || '?').trim().charAt(0).toUpperCase())}</span>`;
}

export function personaAvatar(p, opts = {}) {
  return avatarHtml(p ? { ...p, _kind: 'persona' } : null, opts);
}

export function charById(id) {
  return null; // replaced below via api import to avoid circular import issues
}

export function emptyState(iconName, title, text, actionHtml = '') {
  return `<div class="empty-state">
    <div class="empty-icon">${icon(iconName)}</div>
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${actionHtml}
  </div>`;
}

export async function exportEntity(type, id, filename) {
  try {
    const data = await fetchExport(type, id);
    downloadJson(data, filename);
  } catch (e) {
    throw new Error('Export failed: ' + e.message);
  }
}
