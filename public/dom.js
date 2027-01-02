// Building elements, and the small pieces of interface that anything can use.

/** @returns {any} */
export const $ = id => document.getElementById(id);

/** Builds an element. Text is always inserted as text, so player names cannot inject HTML. */
export function h(tag, props, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.flat().filter(c => c || c === 0));
  return element;
}

export const button = (label, onclick, props) => h('button', { type: 'button', onclick, ...props }, label);

/** A label that explains itself, one line per item, when you point at it, tap it or tab to it. */
export function tip(label, lines, props) {
  const box = h('span', { className: 'tip', popover: 'manual', ariaHidden: 'true' }, lines.map(line => h('span', {}, line)));
  const show = e => {
    if (!box.matches(':popover-open')) box.showPopover();
    const at = e.currentTarget.getBoundingClientRect();
    const { width, height } = box.getBoundingClientRect();
    const below = at.bottom + 6 + height < innerHeight;
    box.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, (at.left + at.right - width) / 2))}px`;
    box.style.top = `${below ? at.bottom + 6 : at.top - height - 6}px`;
  };
  const hide = () => box.hidePopover();
  return [h('span', {
    role: 'button', tabIndex: 0, ...props,
    onpointerenter: show, onfocus: show, onclick: show, onblur: hide,
    onpointerleave: e => { if (e.pointerType !== 'touch') hide(); }, // lifting a finger counts as leaving
  }, label), box];
}

// Tapping anywhere else closes a tip. Safari doesn't focus what you tap, so blur isn't enough.
document.addEventListener('pointerdown', ({ target }) => {
  for (const box of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.tip:popover-open'))) {
    if (!box.previousElementSibling.contains(/** @type {Node} */ (target))) box.hidePopover();
  }
});

// Clicking outside a dialog closes it. The space around one counts as the dialog itself, so compare positions.
document.addEventListener('click', ({ target, clientX, clientY }) => {
  if (!(target instanceof HTMLDialogElement) || !target.open) return;
  const { left, right, top, bottom } = target.getBoundingClientRect();
  if (clientX < left || clientX > right || clientY < top || clientY > bottom) target.close();
});

let toastTimer;

/** Shows a message for a few seconds. */
export function toast(text) {
  $('toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').textContent = ''), 4000);
}
