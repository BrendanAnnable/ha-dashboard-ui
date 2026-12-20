import { describe, expect, it } from 'vitest';
import { fakeHass } from '../../storybook/fixtures';
import { accepts, discover, fields, missing, starter } from './ups-discovery';

const reading = (unit = '', device = 'office') => ({
  state: '0',
  device,
  attributes: { unit_of_measurement: unit },
});
const ups = {
  'sensor.rack_status_data': reading(),
  'sensor.rack_battery_charge': reading('%'),
  'sensor.rack_battery_runtime': reading('min'),
  'sensor.rack_load': reading('%'),
  'sensor.rack_input_voltage': reading('V'),
  'sensor.rack_output_voltage': reading('V'),
  'sensor.rack_output_realpower': reading('W'),
};
const plant = {
  'sensor.sigen_plant_grid_connection_status': reading(),
  'sensor.sigen_plant_battery_state_of_charge': reading('%'),
  'sensor.sigen_plant_available_max_discharging_capacity': reading('kWh'),
  'sensor.sigen_plant_consumed_power': reading('kW'),
  'sensor.sigen_plant_ess_rated_discharging_power': reading('kW'),
  'sensor.sigen_plant_available_max_discharging_power': reading('kW'),
  'sensor.sigen_plant_battery_state_of_health': reading('%'),
};

describe('backup power device suggestions', () => {
  it('starts with an enabled device and never infers a wall plug', () => {
    const hass = {
      ...fakeHass({ ...ups, 'sensor.office_plug_power': reading('W', 'plug') }),
      devices: { office: { name: 'Rack', name_by_user: 'Office' } },
    };
    const system = discover(hass, 'ups')[0].system;
    expect(missing(system)).toEqual([]);
    expect(system).toMatchObject({
      name: 'Office',
      output_power: 'sensor.rack_output_realpower',
      load: 'sensor.rack_load',
    });
    expect(system.wall_power).toBeUndefined();
    expect(starter(hass)).toEqual({ systems: [system] });
  });
  it('leaves ties, wrong units, absent states and cross-device readings blank', () => {
    const hass = fakeHass({
      ...ups,
      'sensor.other_load': reading('%'),
      'sensor.rack_input_voltage': reading('A'),
      'sensor.rack_output_voltage': reading('V', 'other'),
    });
    delete hass.states['sensor.rack_output_realpower'];
    const system = discover(hass, 'ups')[0].system;
    expect(system.load).toBeUndefined();
    expect(missing(system)).toEqual([]);
    for (const k of ['input_voltage', 'output_voltage', 'output_power']) expect(system).not.toHaveProperty(k);
    expect(starter(hass).systems[0]).not.toHaveProperty('load');
  });
  it('uses a complete plant and ignores individual inverter readings', () => {
    const hass = fakeHass({
      ...plant,
      'sensor.inverter_battery_state_of_charge': reading('%', 'inverter'),
      'sensor.inverter_available_max_discharging_capacity': reading('kWh', 'inverter'),
    });
    const matches = discover(hass, 'house');
    expect(matches).toHaveLength(1);
    expect(matches[0].system).toMatchObject({
      charge: 'sensor.sigen_plant_battery_state_of_charge',
      energy: 'sensor.sigen_plant_available_max_discharging_capacity',
    });
    expect(starter(hass).systems[0]).toEqual(matches[0].system);
  });
  it('supports renamed sensors, limits picker units and tolerates a missing registry', () => {
    const hass = fakeHass({ ...ups, 'sensor.minutes': { ...reading('h'), name: 'Battery runtime' } });
    delete hass.states['sensor.rack_battery_runtime'];
    expect(discover(hass, 'ups')[0].system.runtime).toBe('sensor.minutes');
    const field = fields.ups.find((f) => f.key === 'runtime')!;
    expect(accepts(field, hass.states['sensor.minutes']!)).toBe(true);
    expect(accepts(field, hass.states['sensor.rack_load']!)).toBe(false);
    expect(discover({ states: hass.states }, 'ups')).toEqual([]);
  });
});

it('offers unrelated integrations with a unique battery percentage and rejects ambiguous devices', () => {
  const battery = {
    state: '79',
    device: 'headset',
    attributes: { device_class: 'battery', unit_of_measurement: '%' },
  };
  const hass = fakeHass({ 'sensor.unusual': battery, 'sensor.load': reading('%', 'headset') });
  expect(discover(hass, 'battery')[0].system.charge).toBe('sensor.unusual');
  expect(starter(hass).systems[0].kind).toBe('battery');
  expect(discover(fakeHass({ 'sensor.left': battery, 'sensor.right': battery }), 'battery')).toHaveLength(0);
  const status = fields.battery.find((f) => f.key === 'status')!;
  expect(accepts(status, { entity_id: 'binary_sensor.grid', state: 'on', attributes: {} })).toBe(true);
});
