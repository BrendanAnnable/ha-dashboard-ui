import type { Meta, StoryObj } from '@storybook/web-components-vite';
import { expect } from 'storybook/test';
import { fakeHass, type FakeEntity } from '../../storybook/fixtures';
import type { UpsCard } from './ups';
import type { SystemConfig } from './ups-state';

function example(gridOut = false, upsOut = false) {
  const card = document.createElement('dash-ups') as UpsCard;
  const sensors: Record<string, FakeEntity> = {};
  const sensor = (id: string, state: number | string, unit = '') => {
    id = id.toLowerCase();
    sensors['sensor.' + id] = { state: String(state), attributes: { unit_of_measurement: unit } };
    return 'sensor.' + id;
  };
  const systems: SystemConfig[] = ['Rack', 'Study', 'Office', 'Lounge'].map((name, i) => ({
    name,
    kind: 'ups',
    status: sensor(name + '_status', i === 0 && upsOut ? 'OB' : 'OL'),
    charge: sensor(name + '_charge', i === 0 && upsOut ? 83 : 100, '%'),
    runtime: sensor(name + '_runtime', [12, 53, 122, 170][i], 'min'),
    load: sensor(name + '_load', [61, 21, 4, 0][i], '%'),
  }));
  systems.push({
    name: 'House',
    subtitle: 'Sigenergy',
    kind: 'house',
    status: sensor('grid', gridOut ? 'off_grid_auto' : 'on_grid'),
    charge: sensor('soc', 37, '%'),
    energy: sensor('available', 33.98, 'kWh'),
    load: sensor('demand', 2.62, 'kW'),
    rated_power: sensor('rated', 52.8, 'kW'),
    available_power: sensor('limit', 79, 'kW'),
  });
  card.setConfig({ systems });
  card.hass = fakeHass(sensors);
  card.style.maxWidth = '400px';
  return card;
}

export default { title: 'Cards/Backup power', render: () => example() } satisfies Meta;
type Story = StoryObj;
const getCard = (canvas: HTMLElement) => canvas.querySelector('dash-ups') as UpsCard;
export const Connected: Story = {
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    const root = card.shadowRoot!;
    await expect(root.querySelectorAll('.connected')).toHaveLength(5);
    await expect(root.querySelector('footer')?.textContent).toContain('5%');
    const events: string[] = [];
    card.addEventListener('hass-more-info', (ev) => events.push((ev as CustomEvent).detail.entityId));
    root.querySelectorAll<HTMLButtonElement>('.time').forEach((button) => button.click());
    await expect(events[4]).toBe('sensor.available');
    await expect(events[0]).toBe('sensor.rack_runtime');
  },
};
export const OffGrid: Story = {
  render: () => example(true),
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    await expect(card.shadowRoot!.querySelectorAll('.connected')).toHaveLength(4);
    await expect(card.shadowRoot!.querySelector('header')?.textContent).toContain('House off grid');
  },
};
export const OneOnBattery: Story = { render: () => example(false, true) };
export const TranslucentCard: Story = {
  globals: { theme: 'dark' },
  render: () => {
    const card = example(false, true);
    card.style.background = 'linear-gradient(120deg, #344460, #812b40)';
    card.style.setProperty('--ha-card-background', 'rgba(0, 0, 0, 0.25)');
    card.style.setProperty('--card-background-color', 'var(--ha-card-background)');
    card.hass!.states['sensor.study_status']!.state = 'unknown';
    return card;
  },
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    const markers = [...card.shadowRoot!.querySelectorAll('.input b')];
    await expect(markers.map((marker) => marker.textContent)).toEqual(['×', '?']);
    for (const marker of markers) {
      await expect(getComputedStyle(marker).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      await expect(getComputedStyle(marker.parentElement!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    }
  },
};
export const Reconnecting: Story = {
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    const connected = card.hass;
    card.hass = fakeHass({});
    await card.updateComplete;
    await expect(card.shadowRoot!.querySelectorAll('.missing')).toHaveLength(5);
    card.hass = connected;
    await card.updateComplete;
    await expect(card.shadowRoot!.querySelectorAll('.missing')).toHaveLength(0);
  },
};

function diagnostics(single?: 'ups' | 'house') {
  const card = example(false, true);
  const config: SystemConfig[] = ['Rack', 'Study', 'Office', 'Lounge'].map((name) => {
    const base = 'sensor.' + name.toLowerCase();
    return {
      name,
      kind: 'ups',
      status: base + '_status',
      charge: base + '_charge',
      runtime: base + '_runtime',
      load: base + '_load',
      input_voltage: base + '_in',
      output_voltage: base + '_out',
    };
  });
  const house: SystemConfig = {
    name: 'House',
    kind: 'house',
    status: 'sensor.grid',
    charge: 'sensor.soc',
    energy: 'sensor.available',
    load: 'sensor.demand',
    rated_power: 'sensor.rated',
    available_power: 'sensor.limit',
    health: 'sensor.health',
  };
  card.setConfig(
    single ? { system: single === 'house' ? house : config[0] } : { systems: [...config, house] },
  );
  const states = card.hass!.states;
  function sensor(id: string, state: string, unit: string) {
    states[id] = { entity_id: id, state, attributes: { unit_of_measurement: unit } };
  }
  sensor('sensor.health', '99', '%');
  for (const name of ['rack', 'study', 'office', 'lounge']) {
    sensor('sensor.' + name + '_in', name === 'rack' ? '0' : '241.4', 'V');
    sensor('sensor.' + name + '_out', name === 'rack' ? '230' : '241.4', 'V');
  }
  states['sensor.rack_status']!.last_changed = new Date(Date.now() - 90000).toISOString();
  return card;
}

export const EntityRow: Story = {
  render: () => diagnostics('ups'),
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    const root = card.shadowRoot!;
    await expect(root.querySelector('ha-card, header, .labels, footer')).toBeNull();
    await expect(root.querySelectorAll('section')).toHaveLength(1);
    await expect(root.querySelector('.caption')?.textContent).toContain('On battery');
    root.querySelector<HTMLButtonElement>('.name')!.click();
    await card.updateComplete;
    await expect(root.querySelector('dl')?.textContent).toContain('230.0 V');
    const events: string[] = [];
    card.addEventListener('hass-more-info', (ev) => events.push((ev as CustomEvent).detail.entityId));
    root.querySelector<HTMLButtonElement>('button.output')!.click();
    await expect(events).toEqual(['sensor.rack_out']);
    const connected = card.hass;
    card.hass = fakeHass({});
    await card.updateComplete;
    await expect(root.querySelector('.missing')).toBeTruthy();
    card.hass = connected;
    root.querySelector<HTMLButtonElement>('.name')!.click();
    await card.updateComplete;
    await expect(root.querySelector('.missing')).toBeNull();
    await expect(root.querySelector('.caption')?.textContent).toContain('On battery');
  },
};

export const HouseRow: Story = {
  render: () => diagnostics('house'),
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    const root = card.shadowRoot!;
    await expect(root.querySelector('.time')?.textContent).toContain('≈');
    await expect(root.textContent).not.toContain('no solar');
    root.querySelector<HTMLButtonElement>('.name')!.click();
    await card.updateComplete;
    await expect(root.textContent).toContain('no solar');
    await expect(root.querySelector('dl')?.textContent).toContain('99%');
  },
};

export const VoltageAndDetails: Story = {
  render: () => diagnostics(),
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    const root = card.shadowRoot!;
    const names = root.querySelectorAll<HTMLButtonElement>('.name');
    await expect(root.querySelector('.caption')!.textContent).toContain('On battery · 1m');
    names[0].click();
    await card.updateComplete;
    await expect(names[0].getAttribute('aria-expanded')).toBe('true');
    await expect(root.querySelector('dl:not([hidden])')!.textContent).toContain('230.0 V');
    const events: string[] = [];
    card.addEventListener('hass-more-info', (ev) => events.push((ev as CustomEvent).detail.entityId));
    root.querySelectorAll<HTMLButtonElement>('button.input,button.output').forEach((b) => b.click());
    await expect(events.slice(0, 2)).toEqual(['sensor.rack_in', 'sensor.rack_out']);
    names[4].click();
    await card.updateComplete;
    await expect(names[0].getAttribute('aria-expanded')).toBe('false');
    await expect(root.querySelector('dl:not([hidden])')!.textContent).toContain('99%');
    names[4].click();
    await card.updateComplete;
    await expect(root.querySelector('dl:not([hidden])')).toBeNull();
  },
};

export const OutputLoss: Story = {
  render: () => {
    const card = diagnostics();
    card.hass!.states['sensor.rack_out']!.state = '0';
    card.hass!.states['sensor.study_status']!.state = 'OL RB';
    card.hass!.states['sensor.office_out']!.state = 'unavailable';
    return card;
  },
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    const root = card.shadowRoot!;
    await expect(root.querySelector('.failed .time')!.textContent?.trim()).toBe('—');
    await expect(root.querySelector('.failed .output b')!.textContent).toBe('×');
    await expect(root.querySelector('.unreported .output b')!.textContent).toBe('?');
    await expect(root.querySelector('.connected .fault')!.textContent).toBe('Replace battery');
    const states = card.hass!.states;
    card.hass = {
      ...card.hass!,
      states: {
        ...states,
        'sensor.rack_status': { ...states['sensor.rack_status']!, state: 'OL' },
        'sensor.rack_out': { ...states['sensor.rack_out']!, state: '240' },
      },
    };
    await card.updateComplete;
    await expect(root.querySelector('.failed, .backup')).toBeNull();
  },
};

export const Batteries: Story = {
  render: () => {
    const card = document.createElement('dash-ups') as UpsCard;
    card.style.maxWidth = '480px';
    card.setConfig({
      systems: [
        { charge: 'sensor.level' },
        {
          name: 'Power station',
          charge: 'sensor.soc',
          status: 'sensor.mode',
          status_map: { charging: 'AC supply', discharging: 'output', backup: 'emergency' },
          load: 'sensor.usage',
          runtime: 'sensor.left',
          capacity: 'sensor.size',
          voltage: 'sensor.voltage',
          health: 'sensor.health',
          power: 'sensor.power',
        },
        { name: 'Bike', charge: 'sensor.bike', status: 'sensor.bike_state', runtime: 'sensor.ride' },
        { name: 'Camera', charge: 'sensor.camera' },
      ],
    });
    const reading = (state: string, unit: string) => ({ state, attributes: { unit_of_measurement: unit } });
    card.hass = fakeHass({
      'sensor.level': { ...reading('78', '%'), name: 'Headphones' },
      'sensor.soc': reading('62', '%'),
      'sensor.mode': { state: 'AC supply' },
      'sensor.usage': reading('27', '%'),
      'sensor.left': reading('155', 'min'),
      'sensor.size': reading('1024', 'Wh'),
      'sensor.voltage': reading('51.2', 'V'),
      'sensor.power': reading('-142', 'W'),
      'sensor.health': reading('97', '%'),
      'sensor.bike': reading('37', '%'),
      'sensor.bike_state': { state: 'discharging' },
      'sensor.ride': reading('52', 'min'),
      'sensor.camera': reading('0', '%'),
    });
    return card;
  },
  play: async ({ canvasElement }) => {
    const card = getCard(canvasElement);
    await card.updateComplete;
    const root = card.shadowRoot!;
    const rows = root.querySelectorAll('.row');
    await expect(root.querySelector('.labels,.plug,.backup')).toBeNull();
    await expect(rows[0].querySelector('.name')?.textContent).toContain('Headphones');
    await expect(rows[0].querySelector('.time,.state,.load')).toBeNull();
    await expect(rows[1].querySelector('.state')?.textContent?.trim()).toBe('Charging');
    await expect(rows[2].querySelector('.state')?.textContent?.trim()).toBe('Discharging');
    await expect(rows[3].querySelector('.charge')?.textContent?.trim()).toBe('0%');
    rows[1].querySelector<HTMLButtonElement>('.name')!.click();
    await card.updateComplete;
    await expect(root.querySelector('dl:not([hidden])')?.textContent).toContain('-142 W');
  },
};
