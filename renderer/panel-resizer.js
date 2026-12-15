export function bindPanelResizer({ handle, target, cssVariable, storageKey, defaultWidth, minWidth = 180, maxWidth = 440, availableWidth, label, title }) {
  let width = defaultWidth;
  let drag = null;
  const read = () => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      return saved > 0 ? saved : defaultWidth;
    } catch (_) { return defaultWidth; }
  };
  const apply = (value, persist = false) => {
    const available = Math.max(minWidth, Number(availableWidth && availableWidth()) || window.innerWidth);
    width = Math.round(Math.max(minWidth, Math.min(Number(value) || defaultWidth, maxWidth, available)));
    target.style.setProperty(cssVariable, `${width}px`);
    handle.setAttribute('aria-valuenow', String(width));
    if (persist) {
      try { localStorage.setItem(storageKey, String(width)); } catch (_) {}
    }
    return width;
  };
  const finish = event => {
    if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return;
    if (handle.hasPointerCapture(drag.pointerId)) handle.releasePointerCapture(drag.pointerId);
    drag = null;
    handle.classList.remove('active');
    document.body.classList.remove('panel-resizing');
    apply(width, true);
  };
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', label);
  handle.setAttribute('aria-valuemin', String(minWidth));
  handle.setAttribute('aria-valuemax', String(maxWidth));
  handle.title = title;
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !handle.getClientRects().length) return;
    event.preventDefault();
    drag = { pointerId: event.pointerId, x: event.clientX, width };
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('active');
    handle.focus({ preventScroll: true });
    document.body.classList.add('panel-resizing');
  });
  handle.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    apply(drag.width + event.clientX - drag.x);
  });
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', finish);
  handle.addEventListener('dblclick', () => apply(defaultWidth, true));
  handle.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    apply(width + (event.key === 'ArrowRight' ? 16 : -16), true);
  });
  window.addEventListener('resize', () => apply(width));
  return {
    refresh(value) { return apply(value === undefined ? read() : value); },
    get width() { return width; },
  };
}
