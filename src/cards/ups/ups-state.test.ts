import { describe, expect, it } from 'vitest';
import { fakeHass } from '../../storybook/fixtures';
import { note, row, summary, validate, type SystemConfig } from './ups-state';

const ups = {
  kind: 'ups',
  name: 'Study',
  charge: 'sensor.charge',
  status: 'sensor.status',
  load: 'sensor.load',
  runtime: 'sensor.runtime',
} as const;
const house = {
  kind: 'house',
  name: 'House',
  charge: 'sensor.charge',
  status: 'sensor.grid',
  load: 'sensor.demand',
  energy: 'sensor.available',
  rated_power: 'sensor.rated',
  available_power: 'sensor.limit',
} as const;
const reading = (state: string | number, unit = '') => ({
  state: String(state),
  attributes: { unit_of_measurement: unit },
});
const readings = {
  'sensor.charge': reading(37, '%'),
  'sensor.status': reading('OL CHRG'),
  'sensor.load': reading(0, '%'),
  'sensor.runtime': reading(170, 'min'),
  'sensor.grid': reading('on_grid'),
  'sensor.demand': reading(2.62, 'kW'),
  'sensor.available': reading(33.98, 'kWh'),
  'sensor.rated': reading(52.8, 'kW'),
  'sensor.limit': reading(79.16, 'kW'),
};
const view = (s: SystemConfig, overrides = {}) => row(s, fakeHass({ ...readings, ...overrides }).states);

describe('backup power', () => {
  it('requires explicit sensors', () => {
    expect(() => validate({ systems: [] })).toThrow();
    expect(() => validate({ systems: [{ ...house, energy: '' }] })).toThrow();
    validate({ systems: [house, ups] });
  });
  it('keeps reported zero separate from missing or invalid data', () => {
    expect(view(ups)).toMatchObject({ source: 'connected', loadText: '0%', runtime: '2h 50m' });
    expect(
      view(ups, {
        'sensor.load': reading('', '%'),
        'sensor.charge': reading(101, '%'),
        'sensor.status': reading('unavailable'),
      }),
    ).toMatchObject({ loadText: '—', charge: undefined, source: 'unknown', missing: false });
    expect(view(ups, { 'sensor.runtime': reading(0, 's') }).runtime).toBe('0 min');
    expect(summary([row(ups, {}), row(house, {})])).toBe('No data');
  });
  it.each([
    [45, 's', '<1 min'],
    [720, 's', '12 min'],
    [1.5, 'h', '1h 30m'],
    [12, '', '—'],
    [-1, 'min', '—'],
  ] as const)('normalizes %s %s', (v, u, result) =>
    expect(view(ups, { 'sensor.runtime': reading(v, u) }).runtime).toBe(result),
  );
  it('separates grid connection from each UPS input', () => {
    expect(summary([view(ups), view(house)])).toBe('Grid connected');
    expect(summary([view(ups, { 'sensor.status': reading('OB LB') }), view(house)])).toBe('Study on battery');
    for (const state of ['off_grid_auto', 'off_grid_manual']) {
      expect(summary([view(ups), view(house, { 'sensor.grid': reading(state) })])).toBe('House off grid');
    }
  });
  it('estimates from available plant energy and demand, with compatible units', () => {
    expect(view(house)).toMatchObject({ runtime: '≈13 h', loadText: '2.62' });
    expect(note(view(house))).toContain('5% of rated');
    expect(
      view(house, { 'sensor.available': reading(33980, 'Wh'), 'sensor.demand': reading(2620, 'W') }).runtime,
    ).toBe('≈13 h');
    expect(view(house, { 'sensor.available': reading(0, 'kWh') }).runtime).toBe('≈0 min');
  });
  it('suppresses invalid and unsustainable estimates', () => {
    for (const demand of [0, -1, 53, 'unknown', 'Infinity']) {
      expect(view(house, { 'sensor.demand': reading(demand, 'kW') }).runtime).toBe('—');
    }
    expect(view(house, { 'sensor.limit': reading(2, 'kW') }).runtime).toBe('—');
    for (const name of ['limit', 'rated', 'available', 'demand']) {
      expect(view(house, { ['sensor.' + name]: reading('unavailable') }).runtime).toBe('—');
    }
  });
});
