/**
 * Scroll behaviour for the whole app, installed once by the Shell:
 *  - anything scrolling gets the class "scrolling" for 0.8 s, so its scrollbar shows and then fades (design.css);
 *  - elements marked data-scroll="drag" can be scrolled by holding the mouse and dragging. A press only becomes
 *    a drag after 6 px of movement, and the click that ends a drag is swallowed so no button fires by accident.
 * Touch screens already scroll by dragging, so only the mouse is handled.
 */
export function installScrolling(): () => void {
  const timers = new WeakMap<Element, number>();
  const flag = (el: Element) => {
    el.classList.add("scrolling");
    window.clearTimeout(timers.get(el));
    timers.set(el, window.setTimeout(() => el.classList.remove("scrolling"), 800));
  };
  const onScroll = (e: Event) => {
    const t = e.target;
    flag(t instanceof Element ? t : document.documentElement);
  };

  let drag: { box: HTMLElement; x: number; y: number; top: number; left: number; moved: boolean } | null = null;
  const onMove = (e: PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      drag.box.classList.add("dragging");
      window.getSelection()?.removeAllRanges();
    }
    drag.box.scrollTop = drag.top - dy;
    drag.box.scrollLeft = drag.left - dx;
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    const d = drag;
    drag = null;
    if (!d?.moved) return;
    d.box.classList.remove("dragging");
    const swallow = (ev: MouseEvent) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !(e.target instanceof Element)) return;
    const box = e.target.closest<HTMLElement>('[data-scroll="drag"]');
    if (!box || (box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth)) return;
    drag = { box, x: e.clientX, y: e.clientY, top: box.scrollTop, left: box.scrollLeft, moved: false };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
  };

  document.addEventListener("scroll", onScroll, true);
  document.addEventListener("pointerdown", onDown);
  return () => {
    document.removeEventListener("scroll", onScroll, true);
    document.removeEventListener("pointerdown", onDown);
    window.removeEventListener("pointermove", onMove);
  };
}
