/** Before anything else hears of it, and without holding up the wheel. */
const FIRST = { capture: true, passive: true };

/**
 * Marks the page while the keyboard was used last: what it asks for is there at once, see
 * `--ease-ui` in `styles.css`. The pointer has to press or turn something to take over, because
 * rows also move below one that lies still.
 */
export function watchLastInput(): () => void {
  const root = document.documentElement;
  const keyboard = () => { root.toggleAttribute('data-keyboard', true); };
  const pointer = () => { root.toggleAttribute('data-keyboard', false); };
  window.addEventListener('keydown', keyboard, FIRST);
  window.addEventListener('pointerdown', pointer, FIRST);
  window.addEventListener('wheel', pointer, FIRST);
  return () => {
    window.removeEventListener('keydown', keyboard, FIRST);
    window.removeEventListener('pointerdown', pointer, FIRST);
    window.removeEventListener('wheel', pointer, FIRST);
  };
}

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name);

/** Milliseconds that a movement or a fade takes now; 0 when it is not to be seen. */
export function motionMs(name: '--ease-ui' | '--ease-fade'): number {
  // "150ms" as it is written, ".15s" as the build makes it.
  const [, time, unit] = /^\s*([\d.]+)(m?s)/.exec(token(name)) ?? [];
  return time ? Math.round(Number(time) * (unit === 's' ? 1000 : 1)) : 0;
}

/** The one curve that everything moves along. */
export const curve = () => token('--ease-curve');

/** Leaving is shorter than coming: it was already decided. */
const LEAVE_MS = 100;

/**
 * Lets something that is about to be taken off the page fade from how it looks in this moment.
 * Only a picture of it does: nothing waits for the end, and no click, key or screen reader finds it.
 */
export function leaveFading(element: HTMLElement): void {
  const { opacity, transform } = getComputedStyle(element);
  if (!motionMs('--ease-fade') || opacity === '0') return;
  const picture = element.cloneNode(true) as HTMLElement;
  picture.inert = true;
  picture.classList.add('leaving');
  picture.style.transform = transform;
  document.body.append(picture);
  // A copy starts at the top of what was scrolled.
  const copies = picture.querySelectorAll('*');
  element.querySelectorAll('*').forEach(({ scrollTop }, i) => {
    if (scrollTop) copies[i].scrollTop = scrollTop;
  });
  picture.scrollTop = element.scrollTop;
  const fade = picture.animate({ opacity: [opacity, '0'] }, { duration: LEAVE_MS, easing: curve() });
  fade.onfinish = () => picture.remove();
}
