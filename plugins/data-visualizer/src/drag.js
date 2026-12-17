/* One pointer drag, shared by every drag in the Data Visualizer (reordering Cards, moving and connecting
 * graph nodes), so they all start, end and cancel the same way.
 *
 *   track(pointerdownEvent, { start, move, drop, cancel, after, threshold })
 *
 * start()     – the pointer has moved `threshold` px (default 6): the drag begins. Return false to refuse it.
 * move(ev)    – every pointer move while dragging
 * drop(ev)    – released while dragging
 * cancel()    – Esc, or the browser took the pointer away; the caller puts things back
 * after()     – on release after any drag, dropped or cancelled: the click that follows is not a click
 */
export function track(e, { start = () => {}, move = () => {}, drop = () => {}, cancel = () => {}, after = () => {}, threshold = 6 }) {
  // Listen on the window the pointer is in: an Area can be in a child window (PLAN.md, Multiple windows).
  const w = e.view || window, sx = e.clientX, sy = e.clientY;
  let on = false, live = true;
  const off = () => { w.removeEventListener('pointermove', mv); w.removeEventListener('pointercancel', cn); w.removeEventListener('keydown', key, true); };
  const mv = ev => {
    if (!on) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < threshold) return;
      if (start() === false) { live = false; off(); w.removeEventListener('pointerup', up); return; }
      on = true;
    }
    move(ev);
  };
  const stop = () => { if (!live) return; live = false; off(); cancel(); };
  const up = ev => {
    w.removeEventListener('pointerup', up); off();
    if (!on) return;
    after();
    if (live) { live = false; drop(ev); }
  };
  const cn = () => { w.removeEventListener('pointerup', up); if (on) stop(); };
  const key = ev => { if (ev.key === 'Escape' && on) { ev.stopPropagation(); stop(); } };
  w.addEventListener('pointermove', mv); w.addEventListener('pointerup', up);
  w.addEventListener('pointercancel', cn); w.addEventListener('keydown', key, true);
}
