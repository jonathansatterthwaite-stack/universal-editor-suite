import { describe, expect, it } from 'vitest';
import { rankSearch, type SearchItem } from '../src/search';

const item = (label: string, path?: string, o: Partial<SearchItem> = {}): SearchItem => ({ id: `${path ?? ''}/${label}`, label, ...(path ? { path } : {}), run: () => {}, ...o });
const items = [
  item('Undo', 'Edit', { command: 'screen.undo' }),
  item('Undo History…', 'Edit', { command: 'screen.undo.history' }),
  item('Redo', 'Edit', { command: 'screen.redo', disabled: true }),
  item('Toggle Maximize Area', 'View', { command: 'screen.area.maximize' }),
  item('Data: Sort', undefined, { command: 'dataviz.sort' }),
  item('Theme: Light', undefined, { command: 'theme.set' }),
];
const labels = (q: string, recent?: string[]) => rankSearch(items, q, recent).map(i => i.label);

describe('Command search', () => {
  it('needs every word of the query, in the name, the menu or the Command id', () => {
    expect(labels('max area')).toEqual(['Toggle Maximize Area']);
    expect(labels('edit undo')).toEqual(['Undo', 'Undo History…']);
    expect(labels('dataviz')).toEqual(['Data: Sort']);
    expect(labels('nothing like this')).toEqual([]);
  });

  it('puts names that start with the query first, then names whose words do', () => {
    expect(labels('un')).toEqual(['Undo', 'Undo History…']);
    expect(labels('light')).toEqual(['Theme: Light']);
    expect(labels('area')[0]).toBe('Toggle Maximize Area');
  });

  it('puts what cannot run now last', () => {
    expect(labels('do')).toEqual(['Undo', 'Undo History…', 'Redo']);
  });

  it('puts recent ones first among equals, and first of all with no query', () => {
    expect(labels('undo', ['Edit/Undo History…'])).toEqual(['Undo History…', 'Undo']);
    expect(labels('', ['/Theme: Light'])[0]).toBe('Theme: Light');
  });
});
