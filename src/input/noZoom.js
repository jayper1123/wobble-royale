// iOS Safari ignores user-scalable=no and doesn't fully honour touch-action, so
// zoom gestures are cancelled here as well. The game's own controls listen to
// pointer events, which keep firing when a touch event is cancelled.
const DOUBLE_TAP_MS = 350;
const TAP_SLOP = 12; // px a finger may move and still count as a tap
const GAME = '#game, #touch';
const TYPING = 'input, textarea, label';

export function blockZoom(doc = document) {
  const active = { passive: false };
  const view = window.visualViewport;
  // If the page is somehow zoomed already, stand aside so it can be pinched back.
  const zoomed = () => (view?.scale ?? 1) > 1.01;
  view?.addEventListener('resize', () => doc.documentElement.classList.toggle('zoomed', zoomed()));
  const cancel = (e) => {
    if (e.cancelable && !zoomed()) e.preventDefault();
  };

  // Safari's pinch events.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) doc.addEventListener(type, cancel, active);
  doc.addEventListener('dblclick', (e) => !e.target.closest(TYPING) && e.preventDefault(), active);

  let start = null;
  let lastTap = -Infinity;
  doc.addEventListener(
    'touchstart',
    (e) => {
      // On the game surface this stops double-tap zoom, the magnifier and callouts.
      if (e.target.closest(GAME)) return cancel(e);
      const t = e.touches[0];
      start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
      if (e.touches.length > 1 && !e.target.closest(`button, ${TYPING}`)) cancel(e);
    },
    active,
  );
  doc.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) return cancel(e);
      if (e.target.closest('input')) return;
      const panel = e.target.closest('.panel');
      if (panel && panel.scrollHeight > panel.clientHeight) return; // let menus scroll
      cancel(e);
    },
    active,
  );
  doc.addEventListener(
    'touchend',
    (e) => {
      if (zoomed() || e.target.closest(`${GAME}, ${TYPING}`)) return;
      const t = e.changedTouches[0];
      if (!start || Math.hypot(t.clientX - start.x, t.clientY - start.y) > TAP_SLOP) return;
      const quick = e.timeStamp - lastTap < DOUBLE_TAP_MS;
      lastTap = e.timeStamp;
      if (!quick || !e.cancelable) return;
      // A second quick tap would zoom. Cancel it and press the button ourselves.
      e.preventDefault();
      e.target.closest('button')?.click();
    },
    active,
  );
}
