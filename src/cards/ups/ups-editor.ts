import { LitElement, css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { keyed } from 'lit/directives/keyed.js';
import { accepts, discover, fields, issue, type Draft, type EditorHass, type Field } from './ups-discovery';
import { meanings, statusLabels, type Meaning, type SensorKey } from './battery-config';
import type { HassEntity } from '../../core/hass';

type Config = { type: string; title?: string; systems?: Draft[]; system?: Draft };
const blank = (): Draft => ({ kind: 'battery' });
const domains = ['sensor'];
const statusDomains = ['sensor', 'binary_sensor'];

export class UpsEditor extends LitElement {
  static properties = { hass: { attribute: false }, config: { state: true }, index: { state: true } };
  declare hass?: EditorHass;
  declare private config?: Config;
  private index = 0;
  private complete?: Config;
  private filters = new Map<Field, (entity: HassEntity) => boolean>();

  setConfig(config: Config) {
    if (config.system !== undefined && config.systems !== undefined) {
      throw new Error('Choose system or systems');
    }
    const systems = config.system !== undefined ? [config.system] : (config.systems ?? []);
    if (
      !Array.isArray(systems) ||
      systems.some(
        (s) =>
          !s ||
          typeof s !== 'object' ||
          Array.isArray(s) ||
          (s.kind && s.kind !== 'battery' && s.kind !== 'ups' && s.kind !== 'house'),
      )
    ) {
      throw new Error('Invalid backup power system');
    }
    this.index = Math.min(this.index, Math.max(0, systems.length - 1));
    this.config = config;
    this.complete = this.systems.every((s) => !issue(s)) ? config : undefined;
  }

  private get systems(): Draft[] {
    const c = this.config!;
    const systems = c.system ? [c.system] : c.systems?.length ? c.systems : [blank()];
    return systems.map((s) => (s.kind ? s : { ...s, kind: 'battery' }));
  }

  private updateSystems(systems: Draft[], index = this.index, config = this.config!) {
    this.index = index;
    this.config = config.system ? { ...config, system: systems[0] } : { ...config, systems };
    // Home Assistant owns the preview and save button. Keep an unfinished
    // selection local so it cannot replace a working sensor mapping.
    if (systems.some((s) => issue(s))) return;
    this.complete = this.config;
    this.dispatchEvent(
      new CustomEvent('config-changed', {
        detail: { config: this.config },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private replace(system: Draft) {
    const systems = this.systems;
    systems[this.index] = system;
    this.updateSystems(systems);
  }

  private change(key: SensorKey | 'name' | 'subtitle', value?: string) {
    const system = { ...this.systems[this.index], [key]: value };
    if (!value) delete system[key];
    if (key === 'status' && !value) delete system.status_map;
    this.replace(system);
  }

  private move(offset: number) {
    const systems = this.systems;
    const to = this.index + offset;
    systems.splice(to, 0, ...systems.splice(this.index, 1));
    this.updateSystems(systems, to);
  }

  private listControls(systems: Draft[]) {
    const i = this.index;
    return html`
      <label
        >Card title<input
          .value=${live(this.config!.title ?? '')}
          placeholder=${systems.every((s) => s.kind === 'battery') ? 'Batteries' : 'Backup power'}
          @input=${(e: Event) => {
            const config: Config = { ...this.config!, title: (e.target as HTMLInputElement).value };
            if (!config.title) delete config.title;
            this.updateSystems(this.systems, this.index, config);
          }}
      /></label>
      <div class="group">
        <label
          >System<select
            @change=${(e: Event) => (this.index = (e.target as HTMLSelectElement).selectedIndex)}
          >
            ${systems.map(
              (s, n) => html`<option .selected=${n === i}>${n + 1}. ${s.name || 'New system'}</option>`,
            )}
          </select></label
        >
        <button
          type="button"
          ?disabled=${systems.some((s) => issue(s))}
          @click=${() => this.updateSystems([...this.systems, blank()], systems.length)}
        >
          Add system
        </button>
      </div>
      ${systems.length > 1
        ? html`<div class="actions">
            <button type="button" ?disabled=${!i} @click=${() => this.move(-1)}>Move up</button>
            <button type="button" ?disabled=${i === systems.length - 1} @click=${() => this.move(1)}>
              Move down
            </button>
            <button
              type="button"
              class="remove"
              @click=${() =>
                this.updateSystems(
                  this.systems.filter((_, n) => n !== i),
                  Math.min(i, systems.length - 2),
                )}
            >
              Remove
            </button>
          </div>`
        : nothing}
    `;
  }

  private picker(field: Field, system: Draft) {
    const id = system[field.key] ?? '';
    // Stable filters let Home Assistant reuse the picker results across keystrokes.
    const filter = this.filters.get(field) ?? ((entity: HassEntity) => accepts(field, entity));
    this.filters.set(field, filter);
    const set = (value?: string) => this.change(field.key, value);
    if (customElements.get('ha-entity-picker')) {
      return html`<ha-entity-picker
        .hass=${this.hass}
        .label=${field.label}
        .value=${id}
        .required=${field.key === 'charge'}
        .includeDomains=${field.key === 'status' ? statusDomains : domains}
        .placeholder=${'Select a sensor'}
        .entityFilter=${filter}
        @value-changed=${(e: CustomEvent) => {
          e.stopPropagation();
          set(e.detail.value);
        }}
      ></ha-entity-picker>`;
    }
    // A standalone editor can open before Home Assistant loads its entity picker.
    return html`<label
      >${field.label}<input
        list=${field.key}
        .value=${live(id)}
        placeholder="Search sensors"
        @change=${(e: Event) => set((e.target as HTMLInputElement).value)}
      />
      <datalist id=${field.key}>
        ${Object.values(this.hass!.states).map((entity) =>
          entity && filter(entity)
            ? html`<option value=${entity.entity_id}>${entity.attributes.friendly_name}</option>`
            : nothing,
        )}
      </datalist>
    </label>`;
  }

  private mapping(s: Draft) {
    if (!s.status) return nothing;
    const change = (meaning: Meaning, text: string) => {
      const values = text
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      const map = { ...s.status_map };
      if (values.length) map[meaning] = values;
      else delete map[meaning];
      const next: Draft = { ...s, status_map: map };
      if (!Object.keys(map).length) delete next.status_map;
      this.replace(next);
    };
    return html`<details>
      <summary>Status mapping</summary>
      <p>Current value · ${this.hass!.states[s.status]?.state ?? 'Unknown'}</p>
      <p>Enter matching states separated by commas. Clear all fields to use the preset.</p>
      <div class="sensors">
        ${meanings.map((key) => {
          const value = s.status_map?.[key];
          return html`<label
            >${statusLabels[key]}<input
              .value=${Array.isArray(value) ? value.join(', ') : (value ?? '')}
              @change=${(e: Event) => change(key, (e.target as HTMLInputElement).value)}
          /></label>`;
        })}
      </div>
    </details>`;
  }

  protected render() {
    if (!this.hass || !this.config) return nothing;
    const systems = this.systems;
    const current = systems[this.index];
    const devices = discover(this.hass, current.kind);
    const device = devices.find((d) => d.system.charge === current.charge);
    const house = current.kind === 'house';
    const [charge, status, ...measurements] = fields[current.kind];
    const primary = measurements.filter((f) => ['load', 'runtime'].includes(f.key));
    const extra = measurements.filter((f) => !primary.includes(f));
    const incomplete = systems.findIndex((s) => issue(s));
    return html`
      ${this.config.system ? nothing : this.listControls(systems)}
      <div class="group">
        <label
          >System type<select
            @change=${(e: Event) => {
              const kind = (e.target as HTMLSelectElement).value as Draft['kind'];
              this.replace({ kind });
            }}
          >
            <option value="battery" .selected=${current.kind === 'battery'}>Battery</option>
            <option value="ups" .selected=${current.kind === 'ups'}>UPS</option>
            <option value="house" .selected=${house}>House battery</option>
          </select></label
        >
        ${devices.length
          ? html`<label
              >Fill from device<select
                @change=${(e: Event) => {
                  const select = e.target as HTMLSelectElement;
                  const match = devices.find((d) => d.id === select.value);
                  if (!match) return;
                  const sameDevice = current.charge === match.system.charge;
                  this.replace(sameDevice ? { ...match.system, ...current } : match.system);
                }}
              >
                <option value="" disabled .selected=${!device}>Select device…</option>
                ${devices.map(
                  (d) => html`<option value=${d.id} .selected=${d === device}>${d.name}</option>`,
                )}
              </select></label
            >`
          : nothing}
      </div>
      ${devices.length ? html`<p>A different device replaces the name, label and sensors.</p>` : nothing}
      <div class="group">
        <label
          >Name<input
            placeholder="Sensor name"
            .value=${live(current.name ?? '')}
            @input=${(e: Event) => this.change('name', (e.target as HTMLInputElement).value)}
        /></label>
        <label
          >${current.kind === 'ups' ? 'Circuit' : 'Subtitle'}<input
            placeholder="Optional"
            .value=${live(current.subtitle ?? '')}
            @input=${(e: Event) => this.change('subtitle', (e.target as HTMLInputElement).value)}
        /></label>
      </div>
      ${incomplete !== -1
        ? html`<p class="notice" role="status">
            ${issue(systems[incomplete])}
            ${this.complete
              ? html`Save keeps the last complete preview.
                  <button type="button" @click=${() => this.setConfig(this.complete!)}>
                    Discard unfinished edits
                  </button>`
              : 'Complete the setup before saving.'}
          </p>`
        : nothing}
      ${keyed(
        this.index + current.kind,
        html`
          <h3>Required sensor</h3>
          ${this.picker(charge, current)}
          <h3>Optional sensors</h3>
          ${this.picker(status, current)} ${this.mapping(current)}
          <div class="sensors">${primary.map((f) => this.picker(f, current))}</div>
          <details ?open=${extra.some((f) => current[f.key])}>
            <summary>Additional readings</summary>
            <div class="sensors">${extra.map((f) => this.picker(f, current))}</div>
          </details>
        `,
      )}
    `;
  }

  static styles = css`
    :host {
      display: grid;
      gap: 12px;
      color: var(--primary-text-color);
      padding: 4px 0;
      container-type: inline-size;
    }
    summary {
      cursor: pointer;
      color: var(--primary-color);
      padding: 4px 0;
    }
    details p {
      margin: 8px 0;
    }
    .sensors {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 12px;
    }
    @container (min-width: 460px) {
      .sensors {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .group,
    .actions {
      display: flex;
      align-items: end;
      gap: 10px;
      flex-wrap: wrap;
    }
    label {
      display: grid;
      gap: 5px;
      flex: 1 1 138px;
      min-width: 0;
      font-size: 13px;
      color: var(--secondary-text-color);
    }
    input,
    select,
    button {
      box-sizing: border-box;
      min-width: 0;
      font: inherit;
      color: var(--primary-text-color);
      background: var(--card-background-color);
      border: 1px solid var(--divider-color);
      border-radius: 8px;
      padding: 0 10px;
      min-height: 44px;
    }
    input,
    select {
      width: 100%;
      font-size: 16px;
    }
    select,
    button {
      cursor: pointer;
    }
    button {
      font-weight: 500;
      color: var(--primary-color);
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    button.remove {
      color: var(--error-color, #bf3b3b);
      margin-inline-start: auto;
    }
    h3 {
      font-size: 15px;
      margin: 6px 0 0;
      font-weight: 600;
    }
    p {
      font-size: 13px;
      color: var(--secondary-text-color);
      margin: 0;
      line-height: 1.4;
    }
    .notice {
      border-inline-start: 3px solid var(--warning-color, orange);
      padding-inline-start: 10px;
    }
    .notice button {
      display: block;
      border: none;
      padding: 0;
      background: none;
    }
    ha-entity-picker {
      display: block;
      min-width: 0;
      width: 100%;
    }
  `;
}
