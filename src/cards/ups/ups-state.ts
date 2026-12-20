import type { Hass, HassEntity } from '../../core/hass';
import { sensorKeys, statusError, statusLabels, type SystemConfig } from './battery-config';
import { interpret } from './battery-presets';
export type { SystemConfig } from './battery-config';

export type UpsConfig =
  | { title?: string; systems: SystemConfig[]; system?: never }
  | { system: SystemConfig; systems?: never; title?: never };

export function validate(config: UpsConfig) {
  const inline = config?.system !== undefined;
  if (inline && config.systems !== undefined)
    throw new Error('Choose either system for a row or systems for a card');
  const systems = inline ? [config.system] : config?.systems;
  if (!Array.isArray(systems) || !systems.length) throw new Error('Choose at least one battery');
  for (const s of systems) {
    if (
      !s?.charge ||
      !['ups', 'house', 'battery', undefined].includes(s.kind) ||
      entities(s).some((id) => typeof id !== 'string' || !/^\w+\.\w+$/.test(id))
    ) {
      throw new Error('Select a charge sensor and valid optional readings');
    }
    const error = statusError(s.status_map);
    if (error) throw new Error(error);
    if (s.status_map && !s.status) throw new Error('Select a status sensor before mapping its values');
  }
  return { inline, systems, title: config.title };
}

export function entities(s: SystemConfig) {
  return sensorKeys.map((key) => s[key]).filter((id): id is string => id !== undefined);
}

type Reading = HassEntity | undefined;
const unitOf = (e: Reading) =>
  String(e?.attributes.unit_of_measurement ?? '')
    .trim()
    .toLowerCase();
function value(e: Reading, scales: Record<string, number>, signed = false) {
  if (!e?.state.trim()) return;
  const v = Number(e.state) * scales[unitOf(e)];
  return Number.isFinite(v) && (signed || v >= 0) ? v : undefined;
}
const percent = { '%': 1 };
const power = { kw: 1, w: 0.001 };
const energyUnits = { kwh: 1, wh: 0.001 };
const duration = { s: 1 / 60, min: 1, h: 60 };
function time(minutes: number | undefined, estimated: boolean) {
  if (minutes === undefined || !Number.isFinite(minutes)) return '—';
  const prefix = estimated ? '≈' : '';
  if (minutes > 0 && minutes < 1) return prefix + '<1 min';
  if (estimated && minutes >= 120) return '≈' + Math.round(minutes / 60) + ' h';
  const m = Math.round(minutes);
  if (m < 60) return prefix + m + ' min';
  return prefix + Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
}

export function row(s: SystemConfig, states: Hass['states']) {
  const read = (id?: string) => (id ? states[id] : undefined);
  const name = s.name?.trim() || String(read(s.charge)?.attributes.friendly_name || s.charge);
  const { source, problems } = interpret(s, read(s.status)?.state);
  const battery = value(read(s.charge), percent);
  const charge = battery !== undefined && battery <= 100 ? Math.round(battery) : undefined;
  const loadPercent = value(read(s.load), percent);
  const demand = value(read(s.load), power);
  const rated = value(read(s.rated_power), power);
  const limit = value(read(s.available_power), power);
  const energy = value(read(s.energy), energyUnits);
  const ratio = loadPercent ?? (demand !== undefined && rated ? (demand / rated) * 100 : undefined);
  const estimated = !!(!s.runtime && s.load && s.energy && loadPercent === undefined);
  const minutes = s.runtime
    ? value(read(s.runtime), duration)
    : demand &&
        energy !== undefined &&
        (!s.rated_power || (rated !== undefined && rated >= demand)) &&
        (!s.available_power || (limit !== undefined && limit >= demand))
      ? (energy / demand) * 60
      : undefined;
  const inputV = value(read(s.input_voltage), { v: 1 });
  const outputV = value(read(s.output_voltage), { v: 1 });
  const outputUnknown = !!s.output_voltage && outputV === undefined;
  if (outputV === 0) problems.unshift('No output · 0 V');

  const changes = entities(s).map(read);
  const missing =
    !problems.length &&
    (source === 'unknown' || source === 'none') &&
    [
      charge,
      loadPercent,
      demand,
      minutes,
      energy,
      inputV,
      outputV,
      value(read(s.power), power, true),
      value(read(s.voltage), { v: 1 }),
      value(read(s.health), percent),
      value(read(s.capacity), capacityUnits),
      value(read(s.output_power), power),
      value(read(s.wall_power), power),
    ].every((n) => n === undefined);
  const since =
    missing && changes.every((e) => e?.state === 'unavailable' && e.last_changed)
      ? Math.max(...changes.map((e) => Date.parse(e!.last_changed!)))
      : NaN;
  const showWatts = s.kind !== 'house' && demand !== undefined && demand < 1;
  const loadText =
    loadPercent !== undefined
      ? Math.round(loadPercent) + '%'
      : demand !== undefined
        ? String(Number((showWatts ? demand * 1000 : demand).toFixed(2)))
        : '—';
  const loadUnit = demand === undefined ? '' : showWatts ? 'W' : 'kW';
  const runtime = outputV === 0 ? '—' : time(minutes, estimated);
  const runtimeId = s.runtime ?? (estimated ? s.energy : undefined);
  const fullPath = !!(
    s.status &&
    s.load &&
    runtimeId &&
    !s.status_map &&
    (s.kind === 'ups' || s.kind === 'house')
  );
  const status =
    source === 'none'
      ? ''
      : source === 'unknown'
        ? 'Unknown'
        : source === 'backup' && s.kind === 'house'
          ? 'Off grid'
          : source === 'connected' && s.kind === 'ups'
            ? 'Online'
            : statusLabels[source];
  return {
    s,
    name,
    source,
    status,
    charge,
    ratio,
    loadText,
    loadUnit,
    missing,
    since,
    inputV,
    outputV,
    outputUnknown,
    problems,
    runtime,
    runtimeId,
    estimated,
    fullPath,
  };
}

export type Row = ReturnType<typeof row>;

export function summary(rows: Row[]) {
  if (rows.every((r) => r.missing)) return 'No data';
  const faults = rows.reduce((n, r) => n + r.problems.length, 0);
  if (faults) return faults === 1 ? '1 fault' : faults + ' faults';
  if (rows.some((r) => r.outputUnknown && !r.missing)) return 'Output unknown';
  const transfers = rows.filter((r) => r.source === 'backup' && r.s.kind !== 'house');
  if (transfers.length > 1 && rows.every((r) => r.source === 'connected' || transfers.includes(r))) {
    return transfers.length + ' on battery';
  }
  const alerts = rows
    .filter((r) => r.source === 'backup' || r.source === 'unknown' || r.missing)
    .map((r) => r.name + ' ' + (r.missing ? 'no data' : r.status.toLowerCase()));
  if (alerts.length) return alerts.join(' · ');
  if (!rows.every((r) => r.source === 'connected')) return '';
  return rows.some((r) => r.s.kind === 'house')
    ? 'Grid connected'
    : rows.every((r) => r.s.kind === 'ups')
      ? 'All on mains'
      : 'Connected';
}

export function note(r: Row) {
  const estimate =
    r.estimated && r.runtime !== '—'
      ? r.name +
        (r.s.kind === 'house'
          ? ' runtime assumes the current load with no solar.'
          : ' runtime assumes constant demand with no charging.')
      : '';
  const ring =
    !r.fullPath || !r.loadUnit || r.ratio === undefined
      ? ''
      : 'The ring shows ' + Math.round(r.ratio) + '% of rated battery output.';
  return [estimate, ring].filter(Boolean).join(' ');
}
export function voltage(v: number | undefined, precise = false) {
  if (v === undefined) return '—';
  if (v > 0 && v < (precise ? 0.05 : 0.5)) return precise ? '<0.1 V' : '<1 V';
  return v.toFixed(precise ? 1 : 0) + ' V';
}

export function elapsed(start: number | undefined, now: number) {
  if (start === undefined || !Number.isFinite(start) || start > now) return '';
  const seconds = Math.floor((now - start) / 1000);
  const mins = Math.floor(seconds / 60);
  if (!mins) return seconds + 's';
  if (mins >= 60) return Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm';
  return mins + 'm ' + String(seconds % 60).padStart(2, '0') + 's';
}

// Keep the start time across consecutive backup reports.
export function transferStart(e: Reading, previous: number | undefined, now: number) {
  const reported = Date.parse(e?.last_changed ?? '');
  if (previous !== undefined && previous <= now) return previous;
  return Number.isFinite(reported) && reported <= now ? reported : undefined;
}

const capacityUnits = { wh: 1, kwh: 1, ah: 1, mah: 1 };
function measurement(e: Reading, units: Record<string, number>, signed = false) {
  if (value(e, units, signed) === undefined) return '—';
  return String(Number(e!.state)) + ' ' + String(e!.attributes.unit_of_measurement).trim();
}

export function details(r: Row, states: Hass['states'], duration: string) {
  const { s } = r;
  const format = (id: string, scales: Record<string, number>, unit: string, digits: number) => {
    const n = value(states[id], scales);
    return n === undefined ? 'Not reported' : Number(n.toFixed(digits)) + (unit === '%' ? '' : ' ') + unit;
  };
  const lines: [string, string][] = [];
  if (s.status) lines.push([s.kind === 'house' ? 'Grid' : 'Status', r.status]);
  if (r.problems.length) lines.push(['Warnings', r.problems.join(' · ')]);
  if (duration) lines.push(['Time on battery', duration]);
  if (s.voltage) lines.push(['Battery voltage', measurement(states[s.voltage], { v: 1 })]);
  if (s.power) lines.push(['Battery power', measurement(states[s.power], power, true)]);
  if (s.capacity) lines.push(['Capacity', measurement(states[s.capacity], capacityUnits)]);
  if (s.energy) lines.push(['Available energy', format(s.energy, energyUnits, 'kWh', 2)]);
  if (s.health) lines.push(['Battery health', format(s.health, percent, '%', 1)]);
  if (s.kind === 'house' && s.load) lines.push(['House demand', format(s.load, power, 'kW', 2)]);
  if (s.rated_power) lines.push(['Rated battery output', format(s.rated_power, power, 'kW', 2)]);
  if (s.available_power && !r.fullPath)
    lines.push(['Available output', format(s.available_power, power, 'kW', 2)]);
  if (s.input_voltage) lines.push(['Input voltage', voltage(r.inputV, true)]);
  if (s.output_voltage) lines.push(['Output voltage', voltage(r.outputV, true)]);
  if (s.wall_power) lines.push(['Wall plug draw', format(s.wall_power, { w: 1, kw: 1000 }, 'W', 0)]);
  if (s.output_power) lines.push(['Output power', format(s.output_power, { w: 1, kw: 1000 }, 'W', 0)]);
  else if (s.kind === 'ups' && r.fullPath) lines.push(['Output power', 'Not reported']);
  return lines;
}
