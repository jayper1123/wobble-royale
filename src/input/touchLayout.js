// Where the touch buttons go. Plain numbers, so the layout can be tested.

const BASE = 80; // punch button diameter on a phone

/** Button sizes and offsets from the pad's bottom-right corner, in CSS pixels. */
export function touchLayout(width, height) {
  // Phones keep 80 px; tablets grow up to 108 px.
  const size = Math.round(Math.min(108, Math.max(80, Math.min(width, height) * 0.205)));
  const k = size / BASE;
  const at = (right, bottom, d) => ({ right: Math.round(right * k), bottom: Math.round(bottom * k), size: Math.round(d * k) });
  return {
    size,
    pad: { width: Math.round(190 * k), height: Math.round(182 * k) },
    buttons: {
      punch: at(76, 86, 80), // top left of the cluster
      jump: at(3, 38, 72), // right edge, under the thumb
      grab: at(86, 0, 80),
      headbutt: at(4, 122, 60),
    },
  };
}

export function applyTouchLayout(root) {
  const { size, pad, buttons } = touchLayout(window.innerWidth, window.innerHeight);
  document.documentElement.style.setProperty('--tb', `${size}px`);
  Object.assign(root.querySelector('.pad').style, { width: `${pad.width}px`, height: `${pad.height}px` });
  for (const [name, b] of Object.entries(buttons)) {
    Object.assign(root.querySelector(`.touch-btn.${name}`).style, {
      right: `${b.right}px`,
      bottom: `${b.bottom}px`,
      width: `${b.size}px`,
      height: `${b.size}px`,
    });
  }
}
