export const sensorKeys = [
  'charge',
  'status',
  'load',
  'runtime',
  'voltage',
  'power',
  'capacity',
  'energy',
  'health',
  'input_voltage',
  'output_voltage',
  'wall_power',
  'output_power',
  'rated_power',
  'available_power',
] as const;
export type SensorKey = (typeof sensorKeys)[number];
export const statusLabels = {
  connected: 'Connected',
  charging: 'Charging',
  discharging: 'Discharging',
  backup: 'On battery',
};
export type Meaning = keyof typeof statusLabels;
export type StatusMap = Partial<Record<Meaning, string | string[]>>;
export type Kind = 'battery' | 'ups' | 'house';
export type SystemConfig = {
  name?: string;
  subtitle?: string;
  kind?: Kind;
  charge: string;
  status_map?: StatusMap;
} & Partial<Record<SensorKey, string>>;

export type Draft = Partial<SystemConfig> & { kind: Kind };

export const normalize = (text: string) => text.trim().toLowerCase();
export const meanings = Object.keys(statusLabels) as Meaning[];

export function statusError(map: StatusMap | undefined) {
  if (map === undefined) return;
  if (!map || typeof map !== 'object' || Array.isArray(map) || !Object.keys(map).length)
    return 'Set a status mapping';
  const used = new Set<string>();
  for (const [key, input] of Object.entries(map)) {
    if (!Object.hasOwn(statusLabels, key)) return 'Unsupported status mapping';
    const values = Array.isArray(input) ? input : [input];
    if (!values.length) return 'Enter a status value';
    for (const item of values) {
      if (typeof item !== 'string' || !item.trim() || ['unknown', 'unavailable'].includes(normalize(item)))
        return 'Enter a valid status value';
      const value = normalize(item);
      if (used.has(value)) return 'Use each status value only once';
      used.add(value);
    }
  }
}
