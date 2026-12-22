import { DestroyRef, Directive, ElementRef, afterNextRender, inject } from '@angular/core';

/**
 * Marks a scroll container whose content runs past its right edge: the host gets `is-scrolled-x`
 * once scrolled sideways, and a soft fade is laid over its right edge while there is more to see,
 * so a wide table does not look cut off. The host's parent must be positioned (relative).
 */
@Directive({ selector: '[appScrollEdges]' })
export class ScrollEdges {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const fade = document.createElement('div');
      fade.className = 'scroll-fade';
      fade.setAttribute('aria-hidden', 'true');
      host.parentElement?.appendChild(fade);
      let frame = 0;
      const update = () => {
        frame = 0;
        const more = host.scrollWidth - host.clientWidth - host.scrollLeft > 1;
        host.classList.toggle('is-scrolled-x', host.scrollLeft > 0);
        fade.hidden = !more;
        if (!more) return;
        fade.style.top = `${host.offsetTop}px`;
        fade.style.height = `${host.clientHeight}px`;
        fade.style.left = `${host.offsetLeft + host.clientWidth - 32}px`;
      };
      const schedule = () => (frame ||= requestAnimationFrame(update));
      host.addEventListener('scroll', schedule, { passive: true });
      const ro = new ResizeObserver(schedule);
      ro.observe(host);
      const mo = new MutationObserver(schedule);
      mo.observe(host, { childList: true, subtree: true });
      schedule();
      destroy.onDestroy(() => {
        host.removeEventListener('scroll', schedule);
        ro.disconnect();
        mo.disconnect();
        cancelAnimationFrame(frame);
        fade.remove();
      });
    });
  }
}
