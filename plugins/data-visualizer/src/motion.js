/* Motion kit + Notify, shared by every prototype editor (Data Visualizer, Graph Representation).
 * The framework version of both is specified in docs/PLAN.md §7.6.
 *
 *   Motion.kit(dur)          – effects bound to a duration function: () => ms, where 0 means reduced motion
 *     .enter(el, { delay, style: 'pop' | 'rise' | 'fade' })   new element arrives
 *     .exit(el, { remove })                                   element leaves (removed afterwards)
 *     .move(el, dx, dy)                                       FLIP: slide from its old place to its new one
 *     .pop(el)  .pulse(el, delay)  .flash(el)  .ring(el, color)  .shake(el)  .drawIn(svgPath, delay)
 *   Motion.notifier(container) – returns notify(html, kind = '' | 'err'): a toast in the host's standard place
 *   Motion.prefersReduced()    – the OS setting, read in one place
 *   Motion.reduced()           – the Reduced motion Preference: one value for the whole app, starting from the OS setting
 *   Motion.setReduced(on)      – change the Preference (null: follow the OS); every editor that called onReduced(fn) is told, so all Areas follow
 *   Motion.SPEEDS, speedLabel  – the speeds every speed control offers. Speed itself is Editor state (one per Area),
 *                                not a Preference: it is a working choice, not an accessibility need.
 *
 * Reduced motion is handled here, once, for every editor: nothing moves, scales or draws in; feedback
 * that relies on movement (shake) becomes a colour ring instead, and flashes keep their colour only.
 */

  const EASE = 'cubic-bezier(.2,.75,.25,1)';          // settle: moves, fades
  const EASE_OUT = 'cubic-bezier(.25,1.35,.45,1)';    // overshoot: arrivals, pops
  const prefersReduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  let pref = null;
  const subs = new Set();
  const reduced = () => pref === null ? prefersReduced() : pref;
  function setReduced(on) { const was = reduced(); pref = on === null || on === undefined ? null : !!on; if (reduced() !== was) subs.forEach(f => f(reduced())); }
  function onReduced(f) { subs.add(f); return () => subs.delete(f); }
  if (window.matchMedia) {
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.addEventListener) mq.addEventListener('change', () => { if (pref === null) subs.forEach(f => f(reduced())); });
  }
  const SPEEDS = [0.25, 0.5, 1, 2, 4];
  const speedLabel = s => ({ 0.25: '¼×', 0.5: '½×' })[s] || s + '×';

  const ENTER = {
    pop: [{ opacity: 0, scale: '.4', translate: '0 -12px' }, { opacity: 1, scale: '1', translate: '0 0' }],
    rise: [{ opacity: 0, translate: '0 6px' }, { opacity: 1, translate: '0 0' }],
    fade: [{ opacity: 0 }, { opacity: 1 }],
  };

  function kit(dur) {
    const D = () => dur() || 0;
    const still = () => !D();
    const fb = () => D() || 300;                       // feedback timing still applies with motion off
    const k = {
      enter(el, { delay = 0, style = 'pop', duration } = {}) {
        if (!el || still()) return null;
        return el.animate(ENTER[style] || ENTER.pop, { duration: duration || D(), delay, easing: style === 'pop' ? EASE_OUT : EASE, fill: 'backwards' });
      },
      exit(el, { remove = true, duration } = {}) {
        if (!el) return;
        if (still()) { if (remove) el.remove(); return; }
        const a = el.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.5' }], { duration: duration || D() * .8, easing: EASE, fill: 'forwards' });
        if (remove) a.onfinish = () => el.remove();
        return a;
      },
      move(el, dx, dy) {
        if (!el || still() || (Math.abs(dx) <= .5 && Math.abs(dy) <= .5)) return null;
        return el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: D(), easing: EASE });
      },
      pop(el) {
        if (!el || still()) return null;
        return el.animate([{ scale: '1.35' }, { scale: '1' }], { duration: D() * 1.1, easing: EASE_OUT });
      },
      pulse(el, delay = 0) {
        if (!el) return null;
        if (still()) return k.ring(el);
        return el.animate([{ boxShadow: '0 0 0 0 rgba(255,176,32,.95)', scale: '1.18' }, { boxShadow: '0 0 0 14px rgba(255,176,32,0)', scale: '1' }], { duration: D() * 1.5, delay, iterations: 2, easing: 'ease-out' });
      },
      flash(el) {
        if (!el) return null;
        const cs = getComputedStyle(el), grow = still() ? '1' : '1.22';
        return el.animate([{ backgroundColor: '#4a8cff', color: '#ffffff', scale: grow }, { backgroundColor: cs.backgroundColor, color: cs.color, scale: '1' }], { duration: fb() * 1.6, easing: EASE });
      },
      ring(el, color = '#ffb020') {
        if (!el) return null;
        return el.animate([{ boxShadow: `0 0 0 3px ${color}` }, { boxShadow: `0 0 0 3px ${color}`, offset: .7 }, { boxShadow: '0 0 0 3px rgba(0,0,0,0)' }], { duration: fb() * 4 });
      },
      shake(el) {
        if (!el) return null;
        if (still()) return k.ring(el, '#ff6b6b');
        return el.animate([{ translate: '0 0' }, { translate: '-9px 0' }, { translate: '8px 0' }, { translate: '-6px 0' }, { translate: '4px 0' }, { translate: '0 0' }], { duration: D() * 1.3, easing: 'ease-in-out' });
      },
      drawIn(p, delay = 0) {
        if (!p || still() || !p.getTotalLength) return null;
        const len = p.getTotalLength();
        return p.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: D() * 1.4, delay, easing: 'ease-out', fill: 'backwards' });
      },
    };
    return k;
  }

  // Notify: transient messages always appear in the host's one standard place (here, the bottom of the
  // Area's main region). Editors don't make their own toast stacks; they call the host's notify.
  function notifier(container, { life = 3200, max = 3 } = {}) {
    return function notify(html, kind = '') {
      const box = typeof container === 'function' ? container() : container;
      if (!box) return;
      const t = document.createElement('div');
      t.className = 'ui-toast' + (kind ? ' ' + kind : '');
      t.setAttribute('role', kind === 'err' ? 'alert' : 'status');
      t.innerHTML = html;
      box.appendChild(t);
      const a = t.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0', offset: .08 }, { opacity: 1, translate: '0 0', offset: .86 }, { opacity: 0, translate: '0 0' }], { duration: life, fill: 'forwards' });
      a.onfinish = () => t.remove();
      while (box.children.length > max) box.firstElementChild.remove();
    };
  }

  export const Motion = { EASE, EASE_OUT, prefersReduced, reduced, setReduced, onReduced, SPEEDS, speedLabel, kit, notifier };
