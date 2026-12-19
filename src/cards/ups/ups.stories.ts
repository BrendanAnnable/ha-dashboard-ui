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
