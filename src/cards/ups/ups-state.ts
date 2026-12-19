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
    | { kind: 'ups'; runtime: string }
    | { kind: 'house'; energy: string; rated_power: string; available_power: string }
  );

export interface UpsConfig {
  title?: string;
  systems: SystemConfig[];
}

export function validate(config: UpsConfig) {
  if (!Array.isArray(config?.systems) || !config.systems.length) {
    throw new Error('Set systems to a list of backup power sources');
  }
  for (const s of config.systems) {
    if (
      !s?.name ||
      !['ups', 'house'].includes(s.kind) ||
      entities(s).some((id) => typeof id !== 'string' || !id.includes('.'))
    ) {
      throw new Error('Each system needs a name, kind and all its sensor IDs');
    }
  }
}

export function entities(s: SystemConfig) {
  return [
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
  const missing = source === 'unknown' && [charge, load, minutes, energy].every((n) => n === undefined);
  const changes = entities(s).map((id) => states[id]);
  const since =
    missing && changes.every((e) => e?.state === 'unavailable' && e.last_changed)
      ? Math.max(...changes.map((e) => Date.parse(e!.last_changed!)))
      : NaN;
  const loadText =
    load === undefined ? '—' : s.kind === 'house' ? String(Number(load.toFixed(2))) : Math.round(load) + '%';
  return { s, source, charge, ratio, loadText, missing, since, runtime: time(minutes, s.kind === 'house') };
}

export type Row = ReturnType<typeof row>;

export function summary(rows: Row[]) {
  if (rows.every((r) => r.missing)) return 'No data';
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
