type Child = Node | string | null | undefined | false;
/** Tiny element helper; text is always inserted as text, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...kids: Child[]
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') n.className = String(v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, String(v));
  }
  n.append(...(kids.filter((c) => c !== null && c !== undefined && c !== false) as (Node | string)[]));
  return n;
}
export function svg(tag: string, attrs: Record<string, string | number>, ...kids: SVGElement[]): SVGElement {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  n.append(...kids);
  return n;
}
/** The game's name, as on the loading page: the second word floats. */
export const logo = (tag: 'h1' | 'div') =>
  el(
    tag,
    { class: 'name', 'aria-label': 'Gravity Zero' },
    'Gravity',
    el('br'),
    ...[...'Zero'].map((c) => el('i', {}, c)),
  );
