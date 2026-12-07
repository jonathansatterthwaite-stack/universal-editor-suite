import { For } from 'solid-js';

/** Plain text with <b>…</b> for emphasis (the Notification format, docs/PLAN.md §7.5). Nothing else is interpreted. */
export function Rich(props: { text: string }) {
  const parts = () => props.text.split(/<b>(.*?)<\/b>/g);
  return <For each={parts()} keyed={false}>{(p, i) => (i % 2 ? <b>{p()}</b> : <>{p()}</>)}</For>;
}
