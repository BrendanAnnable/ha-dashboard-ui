import type { Hass, HassEntity } from '../../core/hass';
import type { SystemConfig } from './ups-state';

type Kind = SystemConfig['kind'];
type SensorKey<T> = T extends SystemConfig ? Exclude<keyof T, 'kind' | 'name' | 'subtitle'> : never;
export type Draft = { kind: Kind; name?: string; subtitle?: string } & Partial<
  Record<SensorKey<SystemConfig>, string>
>;
export type EditorHass = Hass & {
  devices?: Record<string, { name?: string; name_by_user?: string | null } | undefined>;
};

export interface Field {
  key: SensorKey<SystemConfig>;
  label: string;
  units?: string[];
  suffixes: string[];
  optional?: boolean;
}

const power = ['W', 'kW'];
export const fields: Record<Kind, Field[]> = {
  ups: [
    { key: 'status', label: 'UPS status', suffixes: ['status_data'] },
    { key: 'charge', label: 'Battery charge', units: ['%'], suffixes: ['battery_charge'] },
    { key: 'load', label: 'Load', units: ['%'], suffixes: ['load'] },
    { key: 'runtime', label: 'Runtime', units: ['s', 'min', 'h'], suffixes: ['battery_runtime'] },
    {
      key: 'input_voltage',
      label: 'Input voltage',
      units: ['V'],
      suffixes: ['input_voltage'],
      optional: true,
    },
    {
      key: 'output_voltage',
      label: 'Output voltage',
      units: ['V'],
      suffixes: ['output_voltage'],
      optional: true,
    },
    {
      key: 'output_power',
      label: 'Output power',
      units: power,
      suffixes: ['output_realpower', 'output_real_power', 'output_power'],
      optional: true,
    },
    { key: 'wall_power', label: 'Wall plug draw', units: power, suffixes: [], optional: true },
  ],
  house: [
    { key: 'status', label: 'Grid connection', suffixes: ['grid_connection_status'] },
    { key: 'charge', label: 'Battery charge', units: ['%'], suffixes: ['battery_state_of_charge'] },
    { key: 'load', label: 'House demand', units: power, suffixes: ['consumed_power'] },
    {
      key: 'energy',
      label: 'Available energy',
      units: ['Wh', 'kWh'],
      suffixes: ['available_max_discharging_capacity', 'available_maximum_discharging_capacity'],
    },
    {
      key: 'rated_power',
      label: 'Rated battery output',
      units: power,
      suffixes: ['ess_rated_discharging_power'],
    },
    {
      key: 'available_power',
      label: 'Available output',
      units: power,
      suffixes: ['available_max_discharging_power', 'available_maximum_discharging_power'],
    },
    {
      key: 'health',
      label: 'Battery health',
      units: ['%'],
      suffixes: ['battery_state_of_health'],
      optional: true,
    },
  ],
};

export function accepts(field: Field, entity: HassEntity) {
  const unit = String(entity.attributes.unit_of_measurement ?? '')
    .trim()
    .toLowerCase();
  return (
    entity.entity_id.startsWith('sensor.') &&
    (field.units ? field.units.some((u) => u.toLowerCase() === unit) : !unit)
  );
}

export function missing(system: Draft) {
  const labels = fields[system.kind]
    .filter((f) => {
      const id = system[f.key];
      return !(f.optional && !id) && (typeof id !== 'string' || !/^\w+\.\w+$/.test(id));
    })
    .map((f) => f.label);
  if (!system.name?.trim()) labels.unshift('Name');
  return labels;
}

// Work only with enabled sensors belonging to the same registry device. A
// label or object ID can survive a rename of the other, but ties are unsafe.
export function discover(hass: EditorHass, kind: Kind) {
  const groups = new Map<string, HassEntity[]>();
  for (const entry of Object.values(hass.entities ?? {})) {
    if (!entry?.device_id || !entry.entity_id.startsWith('sensor.')) continue;
    const state = hass.states[entry.entity_id];
    if (!state) continue;
    const group = groups.get(entry.device_id) ?? [];
    group.push(state);
    groups.set(entry.device_id, group);
  }
  const results: { id: string; name: string; system: Draft }[] = [];
  for (const [id, sensors] of groups) {
    const system: Draft = { kind };
    for (const field of fields[kind]) {
      if (!field.suffixes.length) continue;
      const matches = sensors.filter((sensor) => {
        if (!accepts(field, sensor)) return false;
        const label = hass.entities?.[sensor.entity_id]?.name?.toLowerCase().replace(/\W+/g, '_');
        return field.suffixes.some((s) => sensor.entity_id.endsWith('_' + s) || label === s);
      });
      if (matches.length === 1) system[field.key] = matches[0].entity_id;
    }
    if (
      !system.status ||
      (kind === 'ups' ? !system.runtime && !system.charge : !system.load || !system.energy)
    )
      continue;
    const device = hass.devices?.[id];
    const name = device?.name_by_user || device?.name || system.status;
    system.name = name;
    results.push({ id, name, system });
  }
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

export function starter(hass: EditorHass): { systems: Draft[] } {
  for (const kind of ['ups', 'house'] as const) {
    const ready = discover(hass, kind).find((d) => !missing(d.system).length);
    if (ready) return { systems: [ready.system] };
  }
  return { systems: [{ kind: 'ups', name: 'UPS' }] };
}
