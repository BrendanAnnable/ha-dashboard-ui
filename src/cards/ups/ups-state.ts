import type { Hass, HassEntity } from '../../core/hass';

interface System {
  name: string;
  subtitle?: string;
  status: string;
  charge: string;
  load: string;
}

export type SystemConfig = System &
  (
    | {
        kind: 'ups';
        runtime: string;
        input_voltage?: string;
        output_voltage?: string;
        wall_power?: string;
        output_power?: string;
      }
    | { kind: 'house'; energy: string; rated_power: string; available_power: string; health?: string }
  );

export type UpsConfig =
  | { title?: string; systems: SystemConfig[]; system?: never }
  | { system: SystemConfig; systems?: never; title?: never };

export function validate(config: UpsConfig) {
  const inline = config?.system !== undefined;
  if (inline && config.systems !== undefined) {
    throw new Error('Choose either system for a row or systems for a card');
  }
  const systems = inline ? [config.system] : config?.systems;
  if (!Array.isArray(systems) || !systems.length) {
    throw new Error('Set system to one backup power source or systems to a nonempty list');
  }
  for (const s of systems) {
    if (
      !s?.name ||
      !['ups', 'house'].includes(s.kind) ||
      entities(s).some((id) => typeof id !== 'string' || !id.includes('.'))
    ) {
      throw new Error('Each system needs a name, kind and all its sensor IDs');
    }
  }
  return { inline, systems, title: config.title };
}

export function entities(s: SystemConfig) {
  const extra =
    s.kind === 'ups' ? [s.input_voltage, s.output_voltage, s.wall_power, s.output_power] : [s.health];
  return [
    ...extra.filter((id): id is string => id !== undefined),
    s.status,
    s.charge,
    s.load,
    ...(s.kind === 'ups' ? [s.runtime] : [s.energy, s.rated_power, s.available_power]),
  ];
}

type Reading = HassEntity | undefined;
function value(e: Reading, scales: Record<string, number>): number | undefined {
  if (!e?.state.trim()) return;
  const unit = String(e.attributes.unit_of_measurement ?? '')
    .trim()
    .toLowerCase();
  const v = Number(e.state) * scales[unit];
  return Number.isFinite(v) && v >= 0 ? v : undefined;
}

function input(s: SystemConfig, e: Reading) {
  const status = e?.state.trim().toLowerCase() ?? '';
  if (s.kind === 'house') {
    if (status === 'on_grid') return 'connected';
    if (['off_grid_auto', 'off_grid_manual'].includes(status)) return 'backup';
  } else {
    // NUT status_data can contain multiple flags, for example OB LB.
    const flags = status.split(/\s+/);
    if (flags.includes('ob') || status === 'on battery') return 'backup';
    if (flags.includes('ol') || status === 'online') return 'connected';
  }
  return 'unknown';
}

const percent = { '%': 1 };
const power = { kw: 1, w: 0.001 };
const duration = { s: 1 / 60, min: 1, h: 60 };

function time(minutes: number | undefined, estimated: boolean) {
  if (minutes === undefined || !Number.isFinite(minutes)) return '—';
  const prefix = estimated ? '≈' : '';
  if (minutes > 0 && minutes < 1) return '<1 min';
  if (estimated && minutes >= 120) return '≈' + Math.round(minutes / 60) + ' h';
  const m = Math.round(minutes);
  if (m < 60) return prefix + m + ' min';
  return prefix + Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm';
}

function houseReadings(s: SystemConfig & { kind: 'house' }, states: Hass['states']) {
  const load = value(states[s.load], power);
  const rated = value(states[s.rated_power], power);
  const limit = value(states[s.available_power], power);
  const energy = value(states[s.energy], { kwh: 1, wh: 0.001 });
  const percentLoad = load !== undefined && rated ? (load / rated) * 100 : NaN;
  const ratio = Number.isFinite(percentLoad) ? percentLoad : undefined;
  const minutes =
    load && rated && limit !== undefined && load <= Math.min(rated, limit) && energy !== undefined
      ? (energy / load) * 60
      : undefined;
  return { load, ratio, minutes, energy };
}

export function row(s: SystemConfig, states: Hass['states']) {
  const source = input(s, states[s.status]);
  const battery = value(states[s.charge], percent);
  const charge = battery !== undefined && battery <= 100 ? Math.round(battery) : undefined;
  const upsLoad = s.kind === 'ups' ? value(states[s.load], percent) : undefined;
  const { load, ratio, minutes, energy } =
    s.kind === 'house'
      ? houseReadings(s, states)
      : {
          load: upsLoad,
          ratio: upsLoad,
          minutes: value(states[s.runtime], duration),
          energy: undefined,
        };
  const volts = (id?: string) => (id ? value(states[id], { v: 1 }) : undefined);
  const inputV = s.kind === 'ups' ? volts(s.input_voltage) : undefined;
  const outputV = s.kind === 'ups' ? volts(s.output_voltage) : undefined;
  const outputUnknown = s.kind === 'ups' && !!s.output_voltage && outputV === undefined;
  const problems = s.kind === 'ups' ? warnings(states[s.status], outputV) : [];
  const missing =
    !problems.length &&
    source === 'unknown' &&
    [charge, load, minutes, energy, inputV, outputV].every((n) => n === undefined);
  const changes = entities(s).map((id) => states[id]);
  const since =
    missing && changes.every((e) => e?.state === 'unavailable' && e.last_changed)
      ? Math.max(...changes.map((e) => Date.parse(e!.last_changed!)))
      : NaN;
  const loadText =
    load === undefined ? '—' : s.kind === 'house' ? String(Number(load.toFixed(2))) : Math.round(load) + '%';
  return {
    s,
    source,
    charge,
    ratio,
    loadText,
    missing,
    since,
    inputV,
    outputV,
    outputUnknown,
    problems,
    runtime: outputV === 0 ? '—' : time(minutes, s.kind === 'house'),
  };
}

export type Row = ReturnType<typeof row>;

export function summary(rows: Row[]) {
  if (rows.every((r) => r.missing)) return 'No data';
  const faults = rows.reduce((n, r) => n + r.problems.length, 0);
  if (faults) return faults === 1 ? '1 fault' : faults + ' faults';
  if (rows.some((r) => r.outputUnknown && !r.missing)) return 'Output unknown';
  const transfers = rows.filter((r) => r.source === 'backup' && r.s.kind === 'ups');
  if (transfers.length > 1 && rows.every((r) => r.source === 'connected' || transfers.includes(r))) {
    return transfers.length + ' on battery';
  }
  const alerts = [
    ...rows.filter((r) => r.source === 'backup'),
    ...rows.filter((r) => r.source === 'unknown'),
  ].map(
    ({ s, source }) =>
      s.name + (source === 'unknown' ? ' unknown' : s.kind === 'house' ? ' off grid' : ' on battery'),
  );
  return alerts.join(' · ') || (rows.some((r) => r.s.kind === 'house') ? 'Grid connected' : 'All on mains');
}

export function note(r: Row) {
  const estimate = r.runtime !== '—' ? r.s.name + ' runtime assumes the current load with no solar.' : '';
  const ring =
    r.ratio === undefined ? '' : 'The ring shows ' + Math.round(r.ratio) + '% of rated battery output.';
  return [estimate, ring].filter(Boolean).join(' ');
}

const faultLabels = {
  FSD: 'Forced shutdown',
  OVER: 'Overload',
  LB: 'Low battery',
  RB: 'Replace battery',
  BYPASS: 'Bypass active',
  OFF: 'UPS offline',
  ALARM: 'UPS alarm',
};

function warnings(status: Reading, outputV?: number) {
  const flags = new Set(status?.state.toUpperCase().split(/\s+/));
  const labels = Object.entries(faultLabels)
    .filter(([code]) => flags.has(code))
    .map(([, label]) => label);
  if (outputV === 0) labels.unshift('No output · 0 V');
  return labels;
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

// Keep the original OB time when the device adds a second flag, such as LB.
export function transferStart(e: Reading, previous: number | undefined, now: number) {
  const reported = Date.parse(e?.last_changed ?? '');
  if (previous !== undefined && previous <= now) return previous;
  return Number.isFinite(reported) && reported <= now ? reported : undefined;
}

export function details(r: Row, states: Hass['states'], duration: string) {
  const { s, source } = r;
  const format = (e: Reading, scales: Record<string, number>, unit: string, digits: number) => {
    const n = value(e, scales);
    return n === undefined ? 'Not reported' : Number(n.toFixed(digits)) + (unit === '%' ? '' : ' ') + unit;
  };
  const lines: [string, string][] = [];
  if (s.kind === 'house') {
    lines.push(
      ['Grid', source === 'connected' ? 'Connected' : source === 'backup' ? 'Off grid' : 'Unknown'],
      ['Available energy', format(states[s.energy], { kwh: 1, wh: 0.001 }, 'kWh', 2)],
    );
    if (s.health) lines.push(['Battery health', format(states[s.health], percent, '%', 1)]);
    lines.push(
      ['House demand', format(states[s.load], power, 'kW', 2)],
      ['Rated battery output', format(states[s.rated_power], power, 'kW', 2)],
    );
  } else {
    const status = source === 'connected' ? 'Online' : source === 'backup' ? 'On battery' : 'Unknown';
    lines.push(['Status', status]);
    if (r.problems.length) lines.push(['Warnings', r.problems.join(' · ')]);
    if (s.input_voltage) lines.push(['Input voltage', voltage(r.inputV, true)]);
    if (s.output_voltage) lines.push(['Output voltage', voltage(r.outputV, true)]);
    if (duration) lines.push(['Time on battery', duration]);
    const watts = (id?: string) => format(id ? states[id] : undefined, { w: 1, kw: 1000 }, 'W', 0);
    if (s.wall_power) lines.push(['Wall plug draw', watts(s.wall_power)]);
    lines.push(['Output power', watts(s.output_power)]);
  }
  return lines;
}
