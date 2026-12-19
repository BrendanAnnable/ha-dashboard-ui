import { LitElement, css, html, nothing, svg, type PropertyValues } from 'lit';
import { fireMoreInfo, type Hass } from '../../core/hass';
import { entities, note, row, summary, validate, type Row, type UpsConfig } from './ups-state';

export class UpsCard extends LitElement {
  static properties = { hass: { attribute: false }, config: { state: true } };
  declare hass?: Hass;
  declare private config?: UpsConfig;
  private watched: string[] = [];

  setConfig(config: UpsConfig) {
    validate(config);
    this.config = config;
    this.watched = config.systems.flatMap(entities);
  }

  getCardSize() {
    return (
      2 + (this.config?.systems.length ?? 0) + Number(this.config?.systems.some((s) => s.kind === 'house'))
    );
  }

  protected shouldUpdate(changed: PropertyValues) {
    const prev = changed.get('hass') as Hass | undefined;
    return !prev || changed.size > 1 || this.watched.some((id) => prev.states[id] !== this.hass?.states[id]);
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const rows = this.config.systems.map((s) => row(s, this.hass!.states));
    const notes = rows
      .filter((r) => r.s.kind === 'house')
      .map(note)
      .filter(Boolean);
    return html`<ha-card
      ><div class="content">
        <header>
          <strong>${this.config.title ?? 'Backup power'}</strong>
          <span class=${rows.some((r) => r.source === 'backup') ? 'alert' : ''}>${summary(rows)}</span>
        </header>
        <div class="grid labels">
          <span>System</span><span>Input</span><span>Charge</span><span>Load</span><span>Runtime</span>
        </div>
        ${rows.map((r) => this.renderRow(r))} ${notes.map((text) => html`<footer>${text}</footer>`)}
      </div></ha-card
    >`;
  }

  private renderRow(r: Row) {
    const { s, source, charge, ratio, runtime, loadText } = r;
    const house = s.kind === 'house';
    const input = source === 'backup' ? (house ? 'off grid' : 'on battery') : source;
    const unit = house && loadText !== '—' ? 'kW' : '';
    const details = (id: string) => () => fireMoreInfo(this, id);
    return html`<div class="grid row ${source}">
      <div class="name">${s.name}${s.subtitle ? html`<small>${s.subtitle}</small>` : nothing}</div>
      ${r.missing
        ? html`<div class="missing">
            <span
              >No
              data${Number.isFinite(r.since)
                ? ' since ' +
                  new Date(r.since).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })
                : ''}</span
            >
          </div>`
        : html` <button class="input" aria-label="${s.name} input ${input}" @click=${details(s.status)}>
              <svg viewBox="0 0 20 24" aria-hidden="true">
                <path d="M7 3v5m6-5v5M3 8h14M4 8v4a6 6 0 0 0 12 0V8M10 18v4" />
              </svg>
              <i>${source === 'connected' ? nothing : html`<b>${source === 'backup' ? '×' : '?'}</b>`}</i>
            </button>
            <button
              class="charge"
              aria-label="${s.name} charge ${charge === undefined ? 'unknown' : charge + '%'}"
              @click=${details(s.charge)}
            >
              <span style="--level:${charge ?? 0}%">${charge === undefined ? '—' : charge + '%'}</span>
            </button>
            <button class="load" aria-label="${s.name} load ${loadText} ${unit}" @click=${details(s.load)}>
              <svg viewBox="0 0 46 46" aria-hidden="true">
                <circle cx="23" cy="23" r="20" stroke="var(--divider-color)" />
                ${ratio
                  ? svg`<circle cx="23" cy="23" r="20" pathLength="100" stroke="var(--ring)"
            stroke-dasharray="${Math.min(100, ratio)} 100" transform="rotate(-90 23 23)" />`
                  : nothing}
              </svg>
              <span>${loadText}${unit ? html`<small>${unit}</small>` : nothing}</span>
            </button>
            <button
              class="time"
              aria-label="${s.name} runtime ${runtime}"
              @click=${details(house ? s.energy : s.runtime)}
            >
              ${runtime}
            </button>`}
    </div>`;
  }

  static styles = css`
    :host {
      display: block;
      color: var(--primary-text-color);
      font-variant-numeric: tabular-nums;
      --mains: light-dark(#008474, #5edccb);
      --ring: light-dark(#456ec6, #9dbbff);
      --backup: light-dark(#a65100, #ffba61);
      --muted: var(--secondary-text-color);
    }
    .content {
      padding: 16px;
      container-type: inline-size;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 15px;
    }
    strong {
      font-size: 16px;
      font-weight: 600;
      flex: none;
    }
    header span,
    footer {
      font-size: 12px;
      line-height: 1.4;
      color: var(--muted);
    }
    header span {
      text-align: right;
    }
    .grid {
      display: grid;
      align-items: center;
      grid-template-columns: 19% 21% 18% 22% 20%;
      text-align: center;
    }
    .labels {
      font-size: 12px;
      line-height: 16px;
      color: var(--muted);
      margin-bottom: 5px;
    }
    .labels :first-child,
    .name {
      text-align: left;
    }
    .labels :nth-child(2) {
      text-align: left;
    }
    .labels :nth-child(4) {
      padding-left: 14%;
    }
    .labels :last-child,
    .time {
      text-align: right;
    }
    .row {
      min-height: 60px;
      --path: var(--mains);
    }
    .row + .row,
    footer {
      border-top: 1px solid var(--divider-color);
    }
    .backup {
      --path: var(--backup);
    }
    .unknown {
      --path: var(--muted);
    }
    .name {
      font-size: 14px;
      font-weight: 500;
      overflow-wrap: anywhere;
      line-height: 1.2;
    }
    small {
      display: block;
      font-size: 11px;
      font-weight: 400;
      color: var(--muted);
    }
    button {
      background: none;
      font: inherit;
      color: inherit;
      min-width: 0;
      cursor: pointer;
      border: 0;
      padding: 0;
      height: 48px;
      position: relative;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      border-radius: 5px;
      z-index: 1;
    }
    .input,
    .charge {
      display: flex;
      align-items: center;
      color: var(--path);
    }
    .input svg {
      width: 20px;
      height: 23px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
    }
    .input i {
      flex: 1;
      display: flex;
      align-items: center;
      margin-left: 3px;
    }
    /* Leave a real gap for the marker on translucent dashboard cards. */
    .input i::before,
    .input i::after {
      content: '';
      flex: 1;
      height: 2px;
      background: currentColor;
    }
    .backup .input,
    .unknown .input {
      color: var(--muted);
    }
    .input b {
      flex: 0 0 18px;
      text-align: center;
      font: 600 16px/18px sans-serif;
      color: var(--path);
    }
    .charge span {
      width: 100%;
      position: relative;
      border: 1.5px solid var(--path);
      border-radius: 5px;
      font-size: 14px;
      line-height: 24px;
      color: var(--primary-text-color);
      isolation: isolate;
    }
    .charge span:before {
      content: '';
      position: absolute;
      inset: 2px;
      border-radius: 2px;
      opacity: 0.22;
      z-index: -1;
      background: linear-gradient(to right, var(--path) var(--level), transparent var(--level));
    }
    .charge span:after {
      content: '';
      position: absolute;
      top: 7px;
      right: -5px;
      width: 3px;
      height: 10px;
      background: var(--path);
      border-radius: 2px;
    }
    .load {
      display: grid;
      place-items: center;
      padding-left: 14%;
    }
    .load:before {
      content: '';
      position: absolute;
      left: 4px;
      right: calc(43% + 21px);
      height: 2px;
      background: var(--path);
    }
    .backup .load:before {
      background:
        radial-gradient(circle, var(--primary-text-color) 1.5px, transparent 2px) 0 50%/12px 4px repeat-x,
        linear-gradient(var(--path), var(--path)) center/100% 2px no-repeat;
      height: 4px;
      animation: flow 1.4s linear infinite;
    }
    @keyframes flow {
      to {
        background-position:
          12px 50%,
          center;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .backup .load:before {
        animation: none;
      }
    }
    .load svg,
    .load span {
      grid-area: 1/1;
    }
    .load svg {
      width: 46px;
      height: 46px;
      fill: none;
      stroke-width: 4;
      stroke-linecap: round;
    }
    .load span {
      font-size: 12px;
      line-height: 1.1;
    }
    .time {
      font-size: clamp(13px, 4.6cqi, 17px);
      font-weight: 600;
      letter-spacing: -0.35px;
      white-space: normal;
      overflow-wrap: anywhere;
    }
    .backup .time,
    .backup .charge span,
    .alert {
      color: var(--backup);
    }
    .missing {
      grid-column: 2/-1;
      color: var(--muted);
      display: flex;
      align-items: center;
      font-size: 12px;
      gap: 10px;
    }
    .missing:before,
    .missing:after {
      content: '';
      flex: 1;
      border-bottom: 1px dashed currentColor;
    }
    footer {
      padding-top: 10px;
      margin-top: 4px;
    }
    @container (max-width:300px) {
      .name,
      .charge span {
        font-size: 12px;
      }
      .labels,
      small {
        font-size: 10px;
      }
      .load svg {
        width: 40px;
        height: 40px;
      }
      .load:before {
        right: calc(43% + 18px);
      }
      .load span {
        font-size: 10px;
      }
    }
  `;
}
