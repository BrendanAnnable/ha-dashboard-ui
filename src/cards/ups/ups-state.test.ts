import { describe, expect, it } from 'vitest';
import { fakeHass } from '../../storybook/fixtures';
import {
  details,
  elapsed,
  transferStart,
  voltage,
  note,
  row,
  summary,
  validate,
  type SystemConfig,
  type UpsConfig,
} from './ups-state';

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
  it('selects the layout by key and rejects ambiguous or invalid YAML', () => {
    expect(validate({ system: ups })).toMatchObject({ inline: true, systems: [ups] });
    expect(validate({ systems: [ups] })).toMatchObject({ inline: false, systems: [ups] });
    for (const config of [
      {},
      { system: ups, systems: [house] },
      { system: null },
      { system: [ups] },
      { system: { ...house, energy: '' } },
    ]) {
      expect(() => validate(config as UpsConfig)).toThrow();
    }
  });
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
    expect(summary([view(ups, { 'sensor.status': reading('OB LB') }), view(house)])).toBe('1 fault');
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

describe('UPS diagnostics', () => {
  const device = {
    ...ups,
    input_voltage: 'sensor.in',
    output_voltage: 'sensor.out',
    wall_power: 'sensor.plug',
    output_power: 'sensor.watts',
  };
  const onBattery = {
    'sensor.in': reading(0, 'V'),
    'sensor.out': reading(230, 'V'),
    'sensor.status': reading('OB'),
  };

  it('distinguishes no supply, no output and absent readings, including zero load', () => {
    expect(view(device, onBattery)).toMatchObject({
      inputV: 0,
      outputV: 230,
      problems: [],
      loadText: '0%',
      runtime: '2h 50m',
    });
    expect(view(device, { ...onBattery, 'sensor.out': reading(0, 'V') })).toMatchObject({
      problems: ['No output · 0 V'],
      runtime: '—',
    });
    for (const value of [reading('unknown', 'V'), reading(0, 'W'), reading(-1, 'V')]) {
      expect(view(device, { 'sensor.out': value })).toMatchObject({ outputUnknown: true, problems: [] });
    }
    expect(view(ups)).toMatchObject({ outputUnknown: false, problems: [] });
    expect(voltage(0.1)).not.toBe('0 V');
    expect(voltage(239.71, true)).toBe('239.7 V');
  });
  it('keeps warnings independent of input and prioritises measured loss', () => {
    expect(view(device, { ...onBattery, 'sensor.status': reading('OL RB BYPASS') })).toMatchObject({
      source: 'connected',
      problems: ['Replace battery', 'Bypass active'],
    });
    const r = view(device, {
      ...onBattery,
      'sensor.status': reading('OB LB OVER'),
      'sensor.out': reading(0, 'V'),
    });
    expect(r.problems).toEqual(['No output · 0 V', 'Overload', 'Low battery']);
    expect(summary([r])).toBe('3 faults');
    expect(row(device, {}).missing).toBe(true);
    expect(row(device, fakeHass({ 'sensor.status': reading('FSD') }).states).missing).toBe(false);
  });
  it('handles concurrent transfers, unavailable times and additional flags', () => {
    const now = Date.parse('2026-01-02T00:05:00Z');
    const stamp = (age: number) => ({
      entity_id: 'sensor.status',
      ...reading('OB'),
      last_changed: new Date(now - age).toISOString(),
    });
    const start = transferStart(stamp(90000), undefined, now);
    expect(elapsed(start, now)).toBe('1m 30s');
    expect(elapsed(transferStart(stamp(5000), start, now), now)).toBe('1m 30s');
    expect(elapsed(transferStart(stamp(30000), undefined, now), now)).toBe('30s');
    expect(transferStart(stamp(-5000), undefined, now)).toBeUndefined();
    expect(elapsed(undefined, now)).toBe('');
    expect(summary([view(device, onBattery), view({ ...device, name: 'Office' }, onBattery)])).toBe(
      '2 on battery',
    );
  });
  it('keeps wall draw separate and reports only measured watts', () => {
    const states = fakeHass({ ...readings, ...onBattery, 'sensor.plug': reading(0.385, 'kW') }).states;
    expect(Object.fromEntries(details(row(device, states), states, '30s'))).toMatchObject({
      'Time on battery': '30s',
      'Output power': 'Not reported',
      'Wall plug draw': '385 W',
    });
    const watts = fakeHass({ 'sensor.watts': reading(0, 'W') }).states;
    expect(Object.fromEntries(details(row(device, states), watts, ''))['Output power']).toBe('0 W');
  });
});

describe('battery capabilities', () => {
  const basic = { charge: 'sensor.charge' };
  const flex = {
    ...basic,
    status: 'binary_sensor.supply',
    status_map: {
      connected: 'on',
      backup: ['off', 'emergency'],
      charging: 'topping up',
      discharging: 'running',
    },
  };
  it('renders just a charge sensor without claiming a grid connection', () => {
    for (const kind of [undefined, 'battery', 'ups', 'house'] as const) {
      const s = { ...basic, kind };
      validate({ system: s });
      const r = view(s);
      expect(r).toMatchObject({
        source: 'none',
        charge: 37,
        missing: false,
        fullPath: false,
        runtimeId: undefined,
      });
      expect(details(r, {}, '')).toEqual([]);
      expect(summary([r])).toBe('');
      expect(view(s, { 'sensor.charge': reading(0, '%') }).charge).toBe(0);
      expect(row(s, {}).missing).toBe(true);
    }
    expect(() => validate({ system: {} as SystemConfig })).toThrow();
  });
  it('keeps the custom state mapping independent from the optional preset', () => {
    for (const [state, source] of Object.entries({
      ON: 'connected',
      off: 'backup',
      emergency: 'backup',
      'Topping up': 'charging',
      running: 'discharging',
      unavailable: 'unknown',
      OL: 'unknown',
    })) {
      const r = view({ ...flex, kind: 'ups' }, { 'binary_sensor.supply': reading(state) });
      expect(r.source).toBe(source);
      expect(r.problems).toEqual([]);
    }
    expect(() =>
      validate({ system: { ...flex, status_map: { connected: 'on', backup: ' On ' } } }),
    ).toThrow();
    expect(() => validate({ system: { ...flex, status_map: { backup: 'unavailable' } } })).toThrow();
    expect(() => validate({ system: { ...basic, status_map: { connected: 'online' } } })).toThrow();
    expect(view({ ...basic, status: 'sensor.status' }, { 'sensor.status': reading('OB LB') })).toMatchObject({
      source: 'unknown',
      problems: [],
    });
  });
  it('separates signed power and capacity from demand and available energy', () => {
    const s = {
      ...basic,
      voltage: 'sensor.volts',
      capacity: 'sensor.size',
      power: 'sensor.watts',
      health: 'sensor.health',
      load: 'sensor.demand',
    };
    const states = fakeHass({
      ...readings,
      'sensor.volts': reading(12.62, 'V'),
      'sensor.size': reading(50, 'Ah'),
      'sensor.watts': reading(-260, 'W'),
      'sensor.health': reading(98, '%'),
    }).states;
    const v = row(s, states);
    expect(v.runtimeId).toBeUndefined();
    expect(Object.fromEntries(details(v, states, ''))).toEqual({
      'Battery voltage': '12.62 V',
      Capacity: '50 Ah',
      'Battery power': '-260 W',
      'Battery health': '98%',
    });
    const estimate = { ...s, energy: 'sensor.available' };
    expect(view(estimate).runtime).toBe('≈13 h');
    expect(view({ ...estimate, runtime: 'sensor.runtime' }).runtime).toBe('2h 50m');
    expect(
      view({ ...estimate, runtime: 'sensor.runtime' }, { 'sensor.runtime': reading('unavailable') }).runtime,
    ).toBe('—');
  });
});
