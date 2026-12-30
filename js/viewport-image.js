/* Georeferenced image drawn on a canvas the size of the map, so zooming in never stretches an <img>
   to hundreds of thousands of pixels. iPhones run out of memory on that and Safari kills the page.
   The image must be in Web Mercator, as L.imageOverlay assumes. */
const MAX_RATIO = 2;

// The part of the image on the canvas: source pixels (s) and canvas pixels (d). Null when they do not meet.
export function visiblePart(img, rect, view) {
  const left = Math.max(rect.x, 0), top = Math.max(rect.y, 0), right = Math.min(rect.x + rect.w, view.w), bottom = Math.min(rect.y + rect.h, view.h);
  if (!(right > left && bottom > top)) return null;
  const kx = img.w / rect.w, ky = img.h / rect.h;
  return { sx: (left - rect.x) * kx, sy: (top - rect.y) * ky, sw: (right - left) * kx, sh: (bottom - top) * ky, dx: left, dy: top, dw: right - left, dh: bottom - top };
}
// Canvas pixels per CSS pixel: sharp while the image has detail to show, 1 once it is being enlarged.
export function drawRatio(imgWidth, rectWidth, dpr) {
  return Math.max(1, Math.min(MAX_RATIO, dpr || 1, imgWidth / rectWidth));
}

export function createViewportImage(L) {
  return L.Renderer.extend({
    options: { padding: .35, feather: 0, opacity: 1, className: '', alt: '' },
    initialize(url, bounds, options) { L.Renderer.prototype.initialize.call(this, options); this._url = url; this._imageBounds = L.latLngBounds(bounds); },
    getBounds() { return this._imageBounds; },
    setOpacity(value) { this.options.opacity = value; if (this._container) this._container.style.opacity = value; return this; },
    bringToFront() { if (this._map && this._container && this._container !== this._container.parentNode.lastChild) L.DomUtil.toFront(this._container); return this; },
    _initContainer() {
      const c = this._container = L.DomUtil.create('canvas', 'eq-viewport-image ' + this.options.className);
      c.style.pointerEvents = 'none'; c.style.opacity = this.options.opacity;
      if (this.options.alt) { c.setAttribute('role', 'img'); c.setAttribute('aria-label', this.options.alt); }
      if (this._source || this._image) return;      // already loaded, or drawn by the page itself
      const img = this._image = new Image(); img.decoding = 'async';
      if (this.options.crossOrigin) img.crossOrigin = this.options.crossOrigin;
      img.onload = () => {
        this._source = this._prepare(img);
        if (!this._source) { this.fire('error'); return; }
        if (this._map) this._paint();
        this.fire('load');
      };
      img.onerror = () => { this._image = null; this.fire('error'); };
      img.src = this._url;
    },
    // What gets drawn. A layer whose image needs reprojecting returns a canvas (and sets _imageBounds), or null if it is unusable.
    _prepare(img) { return img; },
    // Hand the canvas memory back at once; Safari otherwise keeps it until garbage collection.
    _destroyContainer() { this._container.width = this._container.height = 0; this._container.remove(); delete this._container; },
    _update() {
      L.Renderer.prototype._update.call(this); this._paint();
    },
    _paint() {
      const c = this._container, b = this._bounds; if (!c || !b) return;
      const size = b.getSize(), map = this._map, nw = map.latLngToLayerPoint(this._imageBounds.getNorthWest()).subtract(b.min), se = map.latLngToLayerPoint(this._imageBounds.getSouthEast()).subtract(b.min);
      const rect = { x: nw.x, y: nw.y, w: se.x - nw.x, h: se.y - nw.y }, img = this._source;
      const iw = img && (img.naturalWidth || img.width), ih = img && (img.naturalHeight || img.height);
      const part = img && visiblePart({ w: iw, h: ih }, rect, { w: size.x, h: size.y });
      L.DomUtil.setPosition(c, b.min);
      if (!part) { c.width = c.height = 0; return; }
      const k = drawRatio(iw, rect.w, window.devicePixelRatio);
      c.width = Math.round(size.x * k); c.height = Math.round(size.y * k); c.style.width = size.x + 'px'; c.style.height = size.y + 'px';
      const g = c.getContext('2d'); g.scale(k, k); g.imageSmoothingQuality = 'high';
      g.drawImage(img, part.sx, part.sy, part.sw, part.sh, part.dx, part.dy, part.dw, part.dh);
      const f = this.options.feather; if (!f) return;
      g.globalCompositeOperation = 'destination-in';
      for (const line of [[rect.x, 0, rect.x + rect.w, 0], [0, rect.y, 0, rect.y + rect.h]]) {
        const fade = g.createLinearGradient(...line);
        fade.addColorStop(0, 'transparent'); fade.addColorStop(f, '#000'); fade.addColorStop(1 - f, '#000'); fade.addColorStop(1, 'transparent');
        g.fillStyle = fade; g.fillRect(0, 0, size.x, size.y);
      }
    }
  });
}
