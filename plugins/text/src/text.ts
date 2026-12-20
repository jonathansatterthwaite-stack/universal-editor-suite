/** Text Documents: plain text, every character kept as it is. The base of the Text Editor: every
 * other kind it shows is text with something more (Rich Text: index.ts), and can be made into this one. */
import type { DocumentFormat, DocumentKind, Json, PropertyPanel } from '@chimerikal/plugin-api';

export const TEXT = 'text';
export const textOf = (data: Json | undefined) => (data && typeof data === 'object' && !Array.isArray(data) && typeof data.text === 'string' ? data.text : '');

export const textKind: DocumentKind = {
  id: TEXT,
  create: () => ({ text: '' }),
  items: () => [],
  describe(data, item): PropertyPanel[] {
    if (item !== undefined) return [];
    const t = textOf(data);
    return [{ title: 'Text', fields: [{ label: 'Lines', value: t.split('\n').length }, { label: 'Characters', value: t.length }] }];
  },
};

export const textFormat: DocumentFormat = {
  id: 'text.plain',
  read: async (f, host) => ({ text: (await host.text(f)).replace(/\r\n?/g, '\n') }),
  write: async d => textOf(d.data),
};
