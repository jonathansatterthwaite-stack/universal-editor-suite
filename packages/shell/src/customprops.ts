/**
 * The user's own properties of a Document or an Item (docs/PLAN.md §10.1): a list of `CustomProperty` in the data, where
 * the Document's kind has a place for it. Each is a Field that says itself what it is, so it is edited like any other.
 */
import type { CustomProperty, FieldType, Json } from '@chimerikal/plugin-api';
import { COLOR, DATE, numberOf } from '@chimerikal/core';
import type { HostField, HostList, HostRow } from './fields';

type Kind = Exclude<FieldType, 'lines' | 'file'>;
export const PROPERTY_TYPES: Record<Kind, string> = {
  number: 'Number', factor: 'Factor', percent: 'Percentage', text: 'Text', choice: 'Dropdown', boolean: 'Checkbox', color: 'Colour', date: 'Date',
};
const NUMBERS: readonly string[] = ['number', 'factor', 'percent'];
const isNumber = (type: string) => NUMBERS.includes(type);
const NAMES: Record<Kind, string> = { number: 'Number', factor: 'Factor', percent: 'Percentage', text: 'Text', choice: 'Choice', boolean: 'Checkbox', color: 'Colour', date: 'Date' };

/** A value of this type that says the same as `v`, as far as it can. */
function valueAs(type: Kind, v: Json | undefined, choices: readonly string[]): Json {
  const text = v === undefined || v === null ? '' : String(v);
  if (isNumber(type)) {
    const n = v === true ? 1 : text.trim() && Number.isFinite(Number(text)) ? Number(text) : 0, { min = -Infinity, max = Infinity } = numberOf({ type });
    return Math.min(max, Math.max(min, n));
  }
  switch (type) {
    case 'boolean': return typeof v === 'number' ? v !== 0 : v === true || /^(true|yes|on|1)$/i.test(text);
    case 'color': return COLOR.test(text) ? text : '#4c8dff';
    case 'date': return DATE.test(text) ? text : '';
    case 'choice': return choices.includes(text) ? text : (choices[0] ?? '');
    default: return text;
  }
}
/** The same property as another type. What meant something only for the old one goes. */
export function retyped(p: CustomProperty, type: Kind): CustomProperty {
  const { name, value } = p;
  if (type === p.type) return p;
  // A half is 50%.
  const as = type === 'percent' && p.type === 'factor' ? Number((Number(value) * 100).toPrecision(12)) : type === 'factor' && p.type === 'percent' ? Number((Number(value) / 100).toPrecision(12)) : value;
  const said = typeof value === 'string' && value.trim() ? [value] : [];
  const choices = type === 'choice' ? [...new Set([...said, 'One', 'Two', 'Three'])] : [];
  return { name, type, value: valueAs(type, as, choices), ...(type === 'choice' ? { choices } : {}) };
}

const isProperty = (p: unknown): p is CustomProperty => !!p && typeof p === 'object' && typeof (p as CustomProperty).name === 'string' && Object.hasOwn(PROPERTY_TYPES, String((p as CustomProperty).type));
const free = (base: string, taken: ReadonlySet<string>) => {
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
  return name;
};

/** The list for Properties. `path` is where it is, or would be. `put`: one property is another from now on. */
export function customList(raw: Json | undefined, path: string, put: (path: string, value: Json, label: string) => void): HostList {
  const all = Array.isArray(raw) ? raw : [];
  const taken = new Set(all.flatMap(p => (isProperty(p) ? [p.name] : [])));
  return {
    path,
    noun: 'property',
    tidy: true,
    add: (Object.keys(PROPERTY_TYPES) as Kind[]).map(type => {
      const choices = ['One', 'Two', 'Three'];
      const value = type === 'percent' ? 50 : type === 'factor' ? 0.5 : valueAs(type, undefined, choices);
      return { label: PROPERTY_TYPES[type], value: { name: free(NAMES[type], taken), type, value, ...(type === 'choice' ? { choices } : {}) } };
    }),
    rows: all.map((p, i): HostRow => {
      const at = `${path}/${i}`;
      if (!isProperty(p)) return { name: typeof p === 'object' && p && !Array.isArray(p) && typeof p.name === 'string' ? p.name : '?', detail: 'cannot be shown' };
      const type = p.type as Kind, choices = Array.isArray(p.choices) ? p.choices.map(String) : [];
      const own: HostField = {
        path: `${at}/value`, label: p.name, type, required: false,
        ...Object.fromEntries((['min', 'max', 'step', 'unit', 'whole'] as const).flatMap(k => (p[k] === undefined || p[k] === null || p[k] === '' ? [] : [[k, p[k]]]))),
        ...(type === 'choice' ? { options: choices.map(value => ({ value, label: value })) } : {}),
      };
      const limits = numberOf(own);
      const long = type === 'text' && !!p.multiline;
      return {
        name: p.name,
        rename: `${at}/name`,
        ...(long ? { detail: String(p.value ?? '').split('\n')[0]!.slice(0, 40) } : { field: own }),
        fields: [
          ...(long ? [{ ...own, label: 'Text', multiline: true }] : []),
          { path: `${at}/name`, label: 'Name', type: 'text', required: true },
          { label: 'Type', type: 'choice', value: type as string, options: Object.entries(PROPERTY_TYPES).map(([value, label]) => ({ value, label })), set: v => put(at, retyped(p, v as Kind) as unknown as Json, 'Change Type') },
          ...(isNumber(type)
            ? ([
                { path: `${at}/min`, value: limits.min ?? null, label: 'Minimum', type: 'number', optional: !limits.bar },
                { path: `${at}/max`, value: limits.max ?? null, label: 'Maximum', type: 'number', optional: !limits.bar },
                { path: `${at}/step`, value: limits.step ?? null, label: 'Step', type: 'number', min: 0.0001, optional: true, description: 'How much it changes at a time while you drag it.' },
                ...(type === 'percent' ? [] : [{ path: `${at}/unit`, value: p.unit ?? '', label: 'Unit', type: 'text', description: 'Shown behind the number, such as kg.' }]),
                { path: `${at}/whole`, value: !!p.whole, label: 'Whole only', type: 'boolean', description: 'Only whole numbers.' },
              ] as HostField[])
            : []),
          ...(type === 'choice' ? [{ path: `${at}/choices`, label: 'Choices', type: 'lines', required: true, description: 'One on each line.' } as HostField] : []),
          ...(type === 'text' ? [{ path: `${at}/multiline`, value: long, label: 'Several lines', type: 'boolean' } as HostField] : []),
        ],
      };
    }),
  };
}
