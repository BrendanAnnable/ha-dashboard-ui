import type { Meta, StoryObj } from '@storybook/web-components-vite';
import { expect } from 'storybook/test';
import { fakeHass } from '../../storybook/fixtures';
import { UpsCard } from './ups';
import type { UpsEditor } from './ups-editor';

function demo(row: boolean) {
  const host = document.createElement('div');
  host.style.maxWidth = '520px';
  const entity = (state: string, unit = '') => ({
    state,
    device: 'ups',
    attributes: { unit_of_measurement: unit },
  });
  const hass = {
    ...fakeHass({
      'sensor.rack_status_data': entity('OL'),
      'sensor.rack_load': entity('40', '%'),
      'sensor.rack_battery_charge': entity('97', '%'),
      'sensor.rack_battery_runtime': entity('48', 'min'),
      'sensor.rack_output_voltage': entity('231', 'V'),
      'sensor.rack_input_voltage': entity('230', 'V'),
    }),
    devices: { ups: { name: 'Rack' } },
  };
  const editor = UpsCard.getConfigElement() as UpsEditor;
  const preview = document.createElement('dash-ups') as UpsCard;
  const { systems } = UpsCard.getStubConfig(hass);
  const config = {
    type: 'custom:dash-ups',
    ...(row ? { system: { ...systems[0], subtitle: 'Power 4' } } : { systems }),
  };
  editor.hass = hass;
  preview.hass = hass;
  editor.setConfig(config);
  preview.setConfig(config as Parameters<UpsCard['setConfig']>[0]);
  editor.addEventListener('config-changed', (ev) => {
    const next = (ev as CustomEvent).detail.config;
    editor.setConfig(next);
    preview.setConfig(next);
  });
  host.append(preview, editor);
  return host;
}

export default { title: 'Cards/Backup power editor' } satisfies Meta;
type Story = StoryObj;
export const Row: Story = {
  render: () => demo(true),
  play: async ({ canvasElement }) => {
    const editor = canvasElement.querySelector('dash-ups-editor') as UpsEditor;
    const preview = canvasElement.querySelector('dash-ups') as UpsCard;
    await editor.updateComplete;
    const root = editor.shadowRoot!;
    const events: CustomEvent[] = [];
    editor.addEventListener('config-changed', (ev) => events.push(ev as CustomEvent));
    const label = root.querySelector<HTMLInputElement>('input[placeholder="Optional"]')!;
    label.value = 'Power 1';
    label.dispatchEvent(new Event('input'));
    await preview.updateComplete;
    await expect(preview.shadowRoot!.querySelector('small')!.textContent).toBe('Power 1');
    await expect(events[0].detail.config.system.status).toBe('sensor.rack_status_data');
    await expect(events[0].detail.config.systems).toBeUndefined();
    const voltage = root.querySelector<HTMLInputElement>('input[list="output_voltage"]')!;
    voltage.value = '';
    voltage.dispatchEvent(new Event('change'));
    await expect(events[1].detail.config.system).not.toHaveProperty('output_voltage');
    const kind = root.querySelector('select')!;
    kind.value = 'house';
    kind.dispatchEvent(new Event('change'));
    await editor.updateComplete;
    await expect(events).toHaveLength(2);
    root.querySelector<HTMLButtonElement>('.notice button')!.click();
    await editor.updateComplete;
    await expect(kind.value).toBe('ups');
  },
};
export const Standalone: Story = {
  render: () => demo(false),
  play: async ({ canvasElement }) => {
    const editor = canvasElement.querySelector('dash-ups-editor') as UpsEditor;
    const preview = canvasElement.querySelector('dash-ups') as UpsCard;
    await editor.updateComplete;
    const root = editor.shadowRoot!;
    root.querySelector<HTMLButtonElement>('button')!.click();
    await editor.updateComplete;
    await expect(preview.shadowRoot!.querySelectorAll('section')).toHaveLength(1);
    const select = root.querySelectorAll('select')[2];
    select.value = 'ups';
    select.dispatchEvent(new Event('change'));
    await preview.updateComplete;
    await expect(preview.shadowRoot!.querySelectorAll('section')).toHaveLength(2);
    root.querySelector<HTMLButtonElement>('.remove')!.click();
    await preview.updateComplete;
    await expect(preview.shadowRoot!.querySelectorAll('section')).toHaveLength(1);
  },
};

export const ChargeOnly: Story = {
  render: () => {
    const editor = UpsCard.getConfigElement() as UpsEditor;
    editor.hass = fakeHass({
      'sensor.level': { state: '54', attributes: { unit_of_measurement: '%' } },
      'binary_sensor.grid': { state: 'on' },
    });
    editor.setConfig({ type: 'custom:dash-ups', system: { kind: 'battery', charge: 'sensor.level' } });
    return editor;
  },
  play: async ({ canvasElement }) => {
    const editor = canvasElement.querySelector('dash-ups-editor') as UpsEditor;
    await editor.updateComplete;
    const root = editor.shadowRoot!;
    const events: CustomEvent[] = [];
    editor.addEventListener('config-changed', (ev) => events.push(ev as CustomEvent));
    const set = async (input: HTMLInputElement, value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('change'));
      await editor.updateComplete;
    };
    const status = root.querySelector<HTMLInputElement>('input[list="status"]')!;
    await set(status, 'binary_sensor.grid');
    const inputs = root.querySelectorAll<HTMLInputElement>('details input');
    await set(inputs[0], 'on');
    await set(inputs[3], 'off, isolated');
    await expect(events.at(-1)!.detail.config.system.status_map).toEqual({
      connected: ['on'],
      backup: ['off', 'isolated'],
    });
    await set(inputs[3], 'on');
    await expect(root.querySelector('.notice')?.textContent).toContain('only once');
    await expect(events).toHaveLength(3);
    await set(status, '');
    await expect(events.at(-1)!.detail.config.system).toEqual({ kind: 'battery', charge: 'sensor.level' });
  },
};
