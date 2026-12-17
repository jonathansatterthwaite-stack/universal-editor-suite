import { describe, expect, it } from 'vitest';
import { areaShape } from '../src/instances';

describe('an Area’s shape', () => {
  it('is wide for a low strip, tall for a thin column, and regular otherwise', () => {
    expect(areaShape(900, 90)).toBe('wide');
    expect(areaShape(720, 239)).toBe('wide');
    expect(areaShape(1200, 300)).toBe('regular'); // wide enough, but too high for one row
    expect(areaShape(500, 200)).toBe('regular');
    expect(areaShape(120, 600)).toBe('tall');
    expect(areaShape(400, 400)).toBe('regular');
  });

  it('is regular before the Area is laid out', () => {
    expect(areaShape(0, 0)).toBe('regular');
    expect(areaShape(800, 0)).toBe('regular');
  });
});
