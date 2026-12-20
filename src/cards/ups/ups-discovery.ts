import type { Hass, HassEntity } from '../../core/hass';
import { statusError, type Draft, type Kind, type SensorKey } from './battery-config';
import { hints } from './battery-presets';
export type { Draft } from './battery-config';
export type EditorHass = Hass & {
  devices?: Record<string, { name?: string; name_by_user?: string | null } | undefined>;
};

export interface Field {
  key: SensorKey;
  label: string;
  units?: string[];
}
const watts = ['W', 'kW'];
const charge: Field = { key: 'charge', label: 'Battery charge', units: ['%'] };
const runtime: Field = { key: 'runtime', label: 'Runtime', units: ['s', 'min', 'h'] };
const health: Field = { key: 'health', label: 'Battery health', units: ['%'] };
const capacity: Field = { key: 'capacity', label: 'Capacity', units: ['Wh', 'kWh', 'Ah', 'mAh'] };
const energy: Field = { key: 'energy', label: 'Available energy', units: ['Wh', 'kWh'] };
const voltage: Field = { key: 'voltage', label: 'Battery voltage', units: ['V'] };
const power: Field = { key: 'power', label: 'Battery power', units: watts };
const limits: Field[] = [
  { key: 'rated_power', label: 'Rated battery output', units: watts },
  { key: 'available_power', label: 'Available output', units: watts },
];
const ports: Field[] = [
  { key: 'input_voltage', label: 'Input voltage', units: ['V'] },
  { key: 'output_voltage', label: 'Output voltage', units: ['V'] },
  { key: 'output_power', label: 'Output power', units: watts },
  { key: 'wall_power', label: 'Wall plug draw', units: watts },
];
export const fields: Record<Kind, Field[]> = {
  battery: [
    charge,
    { key: 'status', label: 'Status' },
    { key: 'load', label: 'Load', units: ['%', ...watts] },
    runtime,
    voltage,
    power,
    capacity,
    health,
    energy,
    ...limits,
    ...ports,
  ],
  ups: [
    charge,
    { key: 'status', label: 'UPS status' },
    { key: 'load', label: 'Load', units: ['%'] },
    runtime,
    ...ports,
    voltage,
    power,
    capacity,
    health,
    energy,
  ],
  house: [
    charge,
    { key: 'status', label: 'Grid connection' },
    { key: 'load', label: 'House demand', units: watts },
    energy,
    ...limits,
    health,
    runtime,
    voltage,
    power,
    capacity,
  ],
};

export function accepts(field: Field, entity: HassEntity) {
  const unit = String(entity.attributes.unit_of_measurement ?? '')
    .trim()
    .toLowerCase();
  if (field.key === 'status') return !unit && /^(binary_)?sensor\./.test(entity.entity_id);
  return entity.entity_id.startsWith('sensor.') && !!field.units?.some((u) => u.toLowerCase() === unit);
}

export function missing(system: Draft) {
  const labels = fields[system.kind]
    .filter((f) => {
      const id = system[f.key];
      return (f.key === 'charge' || !!id) && (typeof id !== 'string' || !/^\w+\.\w+$/.test(id));
    })
    .map((f) => f.label);
  if (system.status_map && !system.status) labels.push('Status');
  return labels;
}

export function issue(system: Draft) {
  const absent = missing(system);
  return statusError(system.status_map) || (absent.length ? 'Choose ' + absent.join(', ') + '.' : '');
}

export function discover(hass: EditorHass, kind: Kind) {
  const groups = new Map<string, HassEntity[]>();
  for (const entry of Object.values(hass.entities ?? {})) {
    if (!entry?.device_id || !/^(binary_)?sensor\./.test(entry.entity_id)) continue;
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
      const suffixes = hints[kind][field.key];
      if (!suffixes) continue;
      const matches = sensors.filter((sensor) => {
        if (!accepts(field, sensor)) return false;
        if (kind === 'battery' && field.key === 'charge' && sensor.attributes.device_class === 'battery')
          return true;
        const label = hass.entities?.[sensor.entity_id]?.name?.toLowerCase().replace(/\W+/g, '_');
        return suffixes.some((s) => sensor.entity_id.endsWith('_' + s) || label === s);
      });
      if (matches.length === 1) system[field.key] = matches[0].entity_id;
    }
    if (
      !system.charge ||
      (kind !== 'battery' && !system.status) ||
      (kind === 'house' && (!system.load || !system.energy))
    )
      continue;
    const device = hass.devices?.[id];
    const name = device?.name_by_user || device?.name || system.charge;
    system.name = name;
    results.push({ id, name, system });
  }
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

export function starter(hass: EditorHass): { systems: Draft[] } {
  for (const kind of ['ups', 'house', 'battery'] as const) {
    const ready = discover(hass, kind)[0];
    if (ready) return { systems: [ready.system] };
  }
  return { systems: [{ kind: 'battery' }] };
}
