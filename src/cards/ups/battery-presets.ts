import {
  meanings,
  normalize,
  type Kind,
  type Meaning,
  type SensorKey,
  type StatusMap,
  type SystemConfig,
} from './battery-config';

// Discovery hints only. Manually assigned entities never depend on their names.
export const hints: Record<Kind, Partial<Record<SensorKey, string[]>>> = {
  battery: {
    charge: ['battery', 'battery_charge', 'battery_level', 'state_of_charge', 'soc'],
    status: ['battery_status', 'charging_state', 'battery_state'],
    runtime: ['battery_runtime', 'time_remaining'],
    voltage: ['battery_voltage'],
    power: ['battery_power'],
    health: ['battery_health', 'state_of_health'],
  },
  ups: {
    status: ['status_data'],
    charge: ['battery_charge'],
    load: ['load'],
    runtime: ['battery_runtime'],
    input_voltage: ['input_voltage'],
    output_voltage: ['output_voltage'],
    output_power: ['output_realpower', 'output_real_power', 'output_power'],
  },
  house: {
    status: ['grid_connection_status'],
    charge: ['battery_state_of_charge'],
    load: ['consumed_power'],
    energy: ['available_max_discharging_capacity', 'available_maximum_discharging_capacity'],
    rated_power: ['ess_rated_discharging_power'],
    available_power: ['available_max_discharging_power', 'available_maximum_discharging_power'],
    health: ['battery_state_of_health'],
  },
};

const defaults = {
  battery: {
    connected: ['connected', 'online'],
    charging: ['charging'],
    discharging: ['discharging'],
    backup: ['backup', 'on battery', 'on_battery'],
  },
  house: { connected: ['on_grid'], backup: ['off_grid_auto', 'off_grid_manual'] },
  ups: { connected: ['online'], backup: ['on battery'] },
};

const faultLabels = {
  FSD: 'Forced shutdown',
  OVER: 'Overload',
  LB: 'Low battery',
  RB: 'Replace battery',
  BYPASS: 'Bypass active',
  OFF: 'UPS offline',
  ALARM: 'UPS alarm',
};

export type Source = Meaning | 'none' | 'unknown';
export function interpret(s: SystemConfig, state?: string): { source: Source; problems: string[] } {
  const value = normalize(state ?? '');
  const problems: string[] = [];
  if (!s.status) return { source: 'none', problems };
  if (!value || value === 'unknown' || value === 'unavailable') return { source: 'unknown', problems };
  if (s.kind === 'ups' && !s.status_map) {
    // Network UPS Tools reports simultaneous flags, e.g. OB LB.
    const flags = new Set(value.toUpperCase().split(/\s+/));
    for (const [flag, label] of Object.entries(faultLabels)) if (flags.has(flag)) problems.push(label);
    if (flags.has('OB')) return { source: 'backup', problems };
    if (flags.has('OL')) return { source: 'connected', problems };
  }
  const map: StatusMap = s.status_map ?? defaults[s.kind ?? 'battery'];
  for (const meaning of meanings) {
    const input = map[meaning];
    if (input && (Array.isArray(input) ? input : [input]).some((v) => normalize(v) === value))
      return { source: meaning, problems };
  }
  return { source: 'unknown', problems };
}
