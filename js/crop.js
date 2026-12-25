/* Interactive image cropper used by all upload flows.
   Two passes for artwork: square avatar/thumb crop, then a free-shape crop
   for the full image (with a skip option). Single square pass for avatars. */
import { openModal, toast, icon } from './core.js';

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(new Error('Could not read that file'));
    fr.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That image could not be decoded'));
    img.src = src;
  });
}

function encodeCanvas(canvas, preferAlpha) {
  try {
    const webp = canvas.toDataURL('image/webp', 0.9);
    if (webp.startsWith('data:image/webp')) return webp;
  } catch {}
  if (preferAlpha) return canvas.toDataURL('image/png');
  return canvas.toDataURL('image/jpeg', 0.9);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* Open the cropper for a File. Resolves with { square, full } or null when
   cancelled. opts: { fullPass = true, squareSize = 320, maxDim = 1280 } */
export async function cropImageFile(file, opts = {}) {
  if (!file) throw new Error('No file selected');
  if (!/^image\//i.test(file.type || '') && !/\.(png|jpe?g|webp|gif|avif|bmp|heic|heif)$/i.test(file.name || '')) {
    throw new Error('Please choose an image file');
  }
  const dataUrl = await readFileAsDataURL(file);
  const img = await loadImage(dataUrl);
  const preferAlpha = /^data:image\/(png|webp|gif|avif)/i.test(dataUrl);
  const squareSize = Math.max(64, Math.round(opts.squareSize || 320));
  const maxDim = Math.max(256, Math.round(opts.maxDim || 1280));
  const fullPass = opts.fullPass !== false;

  return new Promise((resolve) => {
    let finished = false;
    let result = null;
    let cleanup = null;
    const crop = {
      img,
      dataUrl,
      pass: 'square',
      S: 0,
      Fw: 0,
      Fh: 0,
      cover: 1,
      scale: 1,
      steps: 0,
      dx: 0,
      dy: 0,
      square: null,
      f: 1,
      rect: { x: 0, y: 0, w: 0, h: 0 },
      applying: false,
    };

    const body = `<div class="crop-modal-body">
      <div class="crop-view" id="crop-view">
        <img id="crop-img" alt="Image to crop" draggable="false">
        <div id="crop-frame" class="crop-frame hidden" aria-hidden="true">
          <span id="crop-handle" class="crop-handle" title="Drag to resize"></span>
        </div>
      </div>
      <div class="crop-controls">
        <div class="crop-btns">
          <button type="button" class="btn btn-ghost btn-sm" id="crop-rotl">${icon('rotateCcw')} Rotate left</button>
          <button type="button" class="btn btn-ghost btn-sm" id="crop-rotr">${icon('rotate')} Rotate right</button>
        </div>
        <div class="crop-zoom" id="crop-zoom-row">
          <span>Zoom</span>
          <input type="range" id="crop-zoom" min="1" max="3" step="0.05" value="1">
          <span id="crop-zoom-val">1.0×</span>
        </div>
      </div>
      <p class="crop-note" id="crop-note"></p>
    </div>`;

    const footer = `<button type="button" class="btn btn-ghost btn-sm" id="crop-reset">Reset</button>
      <span class="spacer"></span>
      <button type="button" class="btn btn-ghost btn-sm hidden" id="crop-skip">Skip full image</button>
      <button type="button" class="btn btn-ghost btn-sm" id="crop-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="crop-apply">Next: full image</button>`;

    const finish = (value, close) => {
      if (finished) return;
      finished = true;
      result = value;
      close();
      resolve(result);
    };

    openModal({
      title: 'Crop image',
      body,
      footer,
      size: 'sm',
      className: 'crop-modal',
      closeOnBackdrop: false,
      onMount({ el, close }) {
        const q = (sel) => el.querySelector(sel);
        const view = q('#crop-view');
        const imgEl = q('#crop-img');
        const frame = q('#crop-frame');
        const handle = q('#crop-handle');
        const titleEl = q('.modal-head h2');
        const note = q('#crop-note');
        const applyBtn = q('#crop-apply');
        const skipBtn = q('#crop-skip');
        const cancelBtn = q('#crop-cancel');
        const resetBtn = q('#crop-reset');
        const rotL = q('#crop-rotl');
        const rotR = q('#crop-rotr');
        const zoom = q('#crop-zoom');
        const zoomRow = q('#crop-zoom-row');
        const zoomVal = q('#crop-zoom-val');
        imgEl.src = crop.dataUrl;

        const updateCover = () => {
          const nw = crop.img.naturalWidth;
          const nh = crop.img.naturalHeight;
          crop.cover = crop.steps % 2
            ? Math.max(crop.Fw / nh, crop.Fh / nw)
            : Math.max(crop.Fw / nw, crop.Fh / nh);
        };
        const drawnDims = () => ({
          dw: crop.img.naturalWidth * crop.cover * crop.scale,
          dh: crop.img.naturalHeight * crop.cover * crop.scale,
        });
        const clampPan = () => {
          const { dw, dh } = drawnDims();
          const effW = crop.steps % 2 ? dh : dw;
          const effH = crop.steps % 2 ? dw : dh;
          const mx = Math.max(0, (effW - crop.Fw) / 2);
          const my = Math.max(0, (effH - crop.Fh) / 2);
          crop.dx = clamp(crop.dx, -mx, mx);
          crop.dy = clamp(crop.dy, -my, my);
        };
        const applySquareTransform = () => {
          const { dw, dh } = drawnDims();
          imgEl.style.width = dw + 'px';
          imgEl.style.height = dh + 'px';
          imgEl.style.transform = `translate(calc(-50% + ${crop.dx}px), calc(-50% + ${crop.dy}px)) rotate(${crop.steps * 90}deg)`;
        };
        const visualBounds = () => {
          const nw = crop.img.naturalWidth;
          const nh = crop.img.naturalHeight;
          const Vw = Math.round((crop.steps % 2 ? nh : nw) * crop.f);
          const Vh = Math.round((crop.steps % 2 ? nw : nh) * crop.f);
          return { left: (crop.S - Vw) / 2, top: (crop.S - Vh) / 2, w: Vw, h: Vh };
        };
        const applyFreeTransform = () => {
          const nw = crop.img.naturalWidth;
          const nh = crop.img.naturalHeight;
          imgEl.style.width = nw * crop.f + 'px';
          imgEl.style.height = nh * crop.f + 'px';
          imgEl.style.transform = `translate(-50%, -50%) rotate(${crop.steps * 90}deg)`;
        };
        const defaultFreeRect = () => {
          const b = visualBounds();
          let w;
          let h;
          if (b.w >= b.h) {
            w = b.w * 0.92;
            h = w * 9 / 16;
            if (h > b.h * 0.92) { h = b.h * 0.92; w = h * 16 / 9; }
          } else {
            h = b.h * 0.92;
            w = h * 9 / 16;
            if (w > b.w * 0.92) { w = b.w * 0.92; h = w * 16 / 9; }
          }
          w = Math.max(32, Math.round(w));
          h = Math.max(32, Math.round(h));
          crop.rect.w = Math.min(w, Math.round(b.w));
          crop.rect.h = Math.min(h, Math.round(b.h));
          crop.rect.x = Math.round(b.left + (b.w - crop.rect.w) / 2);
          crop.rect.y = Math.round(b.top + (b.h - crop.rect.h) / 2);
        };
        const clampRect = () => {
          const b = visualBounds();
          crop.rect.w = Math.min(crop.rect.w, b.w);
          crop.rect.h = Math.min(crop.rect.h, b.h);
          crop.rect.x = Math.min(Math.max(crop.rect.x, b.left), b.left + b.w - crop.rect.w);
          crop.rect.y = Math.min(Math.max(crop.rect.y, b.top), b.top + b.h - crop.rect.h);
        };
        const positionRect = () => {
          frame.style.left = crop.rect.x + 'px';
          frame.style.top = crop.rect.y + 'px';
          frame.style.width = crop.rect.w + 'px';
          frame.style.height = crop.rect.h + 'px';
        };
        const layout = () => {
          crop.S = view.clientWidth || 300;
          if (crop.pass === 'square') {
            crop.Fw = crop.Fh = crop.S;
            updateCover();
            clampPan();
            applySquareTransform();
          } else {
            crop.f = Math.min(crop.S / crop.img.naturalWidth, crop.S / crop.img.naturalHeight);
            applyFreeTransform();
            if (crop.rect.w) clampRect();
            else defaultFreeRect();
            positionRect();
          }
        };
        const renderUI = () => {
          const free = crop.pass === 'free';
          const title = free ? 'Crop full image' : (fullPass ? 'Crop profile icon' : 'Crop avatar');
          if (titleEl) titleEl.textContent = title;
          note.textContent = free
            ? 'Drag the frame to choose the full image area, and its corner handle to resize. It becomes the chat background and expanded artwork. You can skip this and use the square crop only.'
            : 'Drag the image to reposition it inside the square, and use Zoom or Rotate to frame the portrait. This becomes the profile icon.';
          applyBtn.textContent = free ? 'Apply' : (fullPass ? 'Next: full image' : 'Apply');
          skipBtn.classList.toggle('hidden', !free);
          frame.classList.toggle('hidden', !free);
          zoomRow.classList.toggle('hidden', free);
          zoom.value = '1';
          zoomVal.textContent = '1.0×';
        };
        const startPass = (pass) => {
          crop.pass = pass;
          crop.scale = 1;
          crop.dx = 0;
          crop.dy = 0;
          crop.rect = { x: 0, y: 0, w: 0, h: 0 };
          renderUI();
          layout();
        };

        const applySquareCrop = () => {
          const out = squareSize;
          const k = out / crop.S;
          const { dw, dh } = drawnDims();
          const canvas = document.createElement('canvas');
          canvas.width = out;
          canvas.height = out;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.save();
          ctx.translate(out / 2 + crop.dx * k, out / 2 + crop.dy * k);
          ctx.rotate(crop.steps * Math.PI / 2);
          ctx.drawImage(crop.img, -dw * k / 2, -dh * k / 2, dw * k, dh * k);
          ctx.restore();
          crop.square = encodeCanvas(canvas, preferAlpha);
          if (!fullPass) { finish({ square: crop.square, full: null }, close); return; }
          startPass('free');
          crop.applying = false;
        };

        const applyFreeCrop = () => {
          const nw = crop.img.naturalWidth;
          const nh = crop.img.naturalHeight;
          const RW = crop.steps % 2 ? nh : nw;
          const RH = crop.steps % 2 ? nw : nh;
          const rot = document.createElement('canvas');
          rot.width = RW;
          rot.height = RH;
          const rc = rot.getContext('2d');
          rc.imageSmoothingEnabled = true;
          rc.imageSmoothingQuality = 'high';
          rc.translate(RW / 2, RH / 2);
          rc.rotate(crop.steps * Math.PI / 2);
          rc.drawImage(crop.img, -nw / 2, -nh / 2, nw, nh);

          const b = visualBounds();
          const rx = Math.min(Math.max((crop.rect.x - b.left) / crop.f, 0), RW);
          const ry = Math.min(Math.max((crop.rect.y - b.top) / crop.f, 0), RH);
          const rw = Math.min(crop.rect.w / crop.f, RW - rx);
          const rh = Math.min(crop.rect.h / crop.f, RH - ry);
          const k = Math.min(maxDim / Math.max(rw, rh), 1);
          const W = Math.max(1, Math.round(rw * k));
          const H = Math.max(1, Math.round(rh * k));
          const canvas = document.createElement('canvas');
          canvas.width = W;
          canvas.height = H;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(rot, rx, ry, rw, rh, 0, 0, W, H);
          const full = encodeCanvas(canvas, preferAlpha);
          finish({ square: crop.square, full }, close);
        };

        applyBtn.addEventListener('click', () => {
          if (crop.applying) return;
          crop.applying = true;
          try {
            if (crop.pass === 'square') applySquareCrop();
            else applyFreeCrop();
          } catch (e) {
            crop.applying = false;
            toast(e.message || 'Could not crop that image', 'error');
          }
        });

        skipBtn.addEventListener('click', () => {
          if (crop.pass !== 'free' || crop.applying || !crop.square) return;
          crop.applying = false;
          finish({ square: crop.square, full: null }, close);
        });

        cancelBtn.addEventListener('click', () => finish(null, close));

        resetBtn.addEventListener('click', () => {
          if (crop.applying) return;
          crop.steps = 0;
          crop.scale = 1;
          crop.dx = 0;
          crop.dy = 0;
          if (crop.pass === 'square') {
            zoom.value = '1';
            zoomVal.textContent = '1.0×';
            updateCover();
            clampPan();
            applySquareTransform();
          } else {
            defaultFreeRect();
            applyFreeTransform();
            positionRect();
          }
        });

        const rotate = (delta) => {
          if (crop.applying) return;
          crop.steps = (crop.steps + delta + 4) % 4;
          if (crop.pass === 'square') {
            updateCover();
            clampPan();
            applySquareTransform();
          } else {
            applyFreeTransform();
            clampRect();
            positionRect();
          }
        };
        rotL.addEventListener('click', () => rotate(3));
        rotR.addEventListener('click', () => rotate(1));

        zoom.addEventListener('input', (e) => {
          if (crop.pass !== 'square' || crop.applying) return;
          crop.scale = +e.target.value;
          clampPan();
          applySquareTransform();
          zoomVal.textContent = crop.scale.toFixed(1) + '×';
        });

        // Drag to pan the image in the square pass.
        let panning = false;
        let sx = 0, sy = 0, sdx = 0, sdy = 0;
        view.addEventListener('pointerdown', (e) => {
          if (crop.pass !== 'square' || crop.applying) return;
          panning = true;
          view.setPointerCapture(e.pointerId);
          sx = e.clientX; sy = e.clientY;
          sdx = crop.dx; sdy = crop.dy;
          view.classList.add('grabbing');
        });
        view.addEventListener('pointermove', (e) => {
          if (!panning) return;
          crop.dx = sdx + (e.clientX - sx);
          crop.dy = sdy + (e.clientY - sy);
          clampPan();
          applySquareTransform();
        });
        const endPan = () => { panning = false; view.classList.remove('grabbing'); };
        view.addEventListener('pointerup', endPan);
        view.addEventListener('pointercancel', endPan);

        // Drag the free-crop frame around.
        let framing = false;
        let fx = 0, fy = 0, frx = 0, fry = 0;
        frame.addEventListener('pointerdown', (e) => {
          if (e.target.closest('#crop-handle')) return;
          framing = true;
          frame.setPointerCapture(e.pointerId);
          fx = e.clientX; fy = e.clientY;
          frx = crop.rect.x; fry = crop.rect.y;
          frame.classList.add('grabbing');
        });
        frame.addEventListener('pointermove', (e) => {
          if (!framing) return;
          crop.rect.x = frx + (e.clientX - fx);
          crop.rect.y = fry + (e.clientY - fy);
          clampRect();
          positionRect();
        });
        const endFrame = () => { framing = false; frame.classList.remove('grabbing'); };
        frame.addEventListener('pointerup', endFrame);
        frame.addEventListener('pointercancel', endFrame);

        // Resize the free-crop frame from its bottom-right corner.
        let sizing = false;
        let hx = 0, hy = 0, hw = 0, hh = 0;
        handle.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          sizing = true;
          handle.setPointerCapture(e.pointerId);
          hx = e.clientX; hy = e.clientY;
          hw = crop.rect.w; hh = crop.rect.h;
        });
        handle.addEventListener('pointermove', (e) => {
          if (!sizing) return;
          const b = visualBounds();
          crop.rect.w = clamp(hw + (e.clientX - hx), 32, Math.max(32, b.left + b.w - crop.rect.x));
          crop.rect.h = clamp(hh + (e.clientY - hy), 32, Math.max(32, b.top + b.h - crop.rect.y));
          positionRect();
        });
        const endSize = () => { sizing = false; };
        handle.addEventListener('pointerup', endSize);
        handle.addEventListener('pointercancel', endSize);

        const onResize = () => {
          if (!crop.img) return;
          if (crop.pass === 'free' && crop.rect.w) {
            // Keep the frame proportional when the crop stage changes size.
            const prev = crop.S || 1;
            layout();
            const next = crop.S || 1;
            const ratio = next / prev;
            crop.rect.x *= ratio;
            crop.rect.y *= ratio;
            crop.rect.w *= ratio;
            crop.rect.h *= ratio;
            clampRect();
            positionRect();
          } else {
            layout();
          }
        };
        window.addEventListener('resize', onResize);
        cleanup = () => window.removeEventListener('resize', onResize);

        // Initial layout after the modal is in the DOM.
        renderUI();
        requestAnimationFrame(() => { if (!finished) layout(); });
      },
      onClose() {
        if (cleanup) { cleanup(); cleanup = null; }
        if (!finished) {
          finished = true;
          result = null;
          resolve(null);
        }
      },
    });
  });
}
