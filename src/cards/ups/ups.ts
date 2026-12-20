import { LitElement, css, html, nothing, svg, type PropertyValues } from 'lit';
import { fireMoreInfo, type Hass } from '../../core/hass';
import { starter, type EditorHass } from './ups-discovery';
import {
  details,
  elapsed,
  entities,
  note,
  row,
  summary,
  transferStart,
  validate,
  voltage,
  type Row,
  type UpsConfig,
} from './ups-state';

export class UpsCard extends LitElement {
  static getConfigElement() {
    return document.createElement('dash-ups-editor');
  }
  static getStubConfig(hass: EditorHass) {
    return starter(hass);
  }

  static properties = { hass: { attribute: false }, config: { state: true }, expanded: { state: true } };
  declare hass?: Hass;
  declare private config?: ReturnType<typeof validate>;
  private expanded = -1;
  private watched: string[] = [];
  private starts = new Map<string, number>();
  private timer?: number;
  private rows: Row[] = [];

  setConfig(config: UpsConfig) {
    this.config = validate(config);
    this.expanded = -1;
    this.starts.clear();
    this.watched = this.config.systems.flatMap(entities);
  }

  getCardSize() {
    if (this.config?.inline) return 1;
    return (
      2 + (this.config?.systems.length ?? 0) + Number(this.config?.systems.some((s) => s.kind === 'house'))
    );
  }

  connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }

  disconnectedCallback() {
    window.clearInterval(this.timer);
    this.timer = undefined;
    this.starts.clear();
    super.disconnectedCallback();
  }

  protected shouldUpdate(changed: PropertyValues) {
    const prev = changed.get('hass') as Hass | undefined;
    return !prev || changed.size > 1 || this.watched.some((id) => prev.states[id] !== this.hass?.states[id]);
  }

  protected willUpdate() {
    this.rows = this.hass && this.config ? this.config.systems.map((s) => row(s, this.hass!.states)) : [];
    const next = new Map<string, number>();
    for (const { s, source } of this.rows) {
      if (!s.status || s.kind === 'house' || source !== 'backup') continue;
      const start = transferStart(this.hass!.states[s.status], this.starts.get(s.status), Date.now());
      if (start !== undefined) next.set(s.status, start);
    }
    this.starts = next;
    if (next.size && this.isConnected && this.timer === undefined) {
      this.timer = window.setInterval(() => this.requestUpdate(), 1000);
    } else if (!next.size && this.timer !== undefined) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  protected render() {
    if (!this.config || !this.hass) return nothing;
    const rows = this.rows;
    if (this.config.inline) {
      const explanation = this.expanded === 0 ? note(rows[0]) : '';
      return html`<div class="inline">
        ${this.renderRow(rows[0], 0)} ${explanation ? html`<p>${explanation}</p>` : nothing}
      </div>`;
    }
    const notes = rows.map(note).filter(Boolean);
    const aligned = rows.every((r) => r.fullPath);
    const hasVolts = rows.some(({ s }) => s.kind === 'ups' && (s.input_voltage || s.output_voltage));
    const tone = rows.some((r) => r.problems.length)
      ? 'fault'
      : rows.some((r) => r.source === 'backup')
        ? 'alert'
        : '';
    return html`<ha-card
      ><div class="content">
        <header>
          <strong
            >${this.config.title ??
            (rows.every((r) => !r.s.kind || r.s.kind === 'battery') ? 'Batteries' : 'Backup power')}</strong
          >
          <span role="status" class=${tone}>${summary(rows)}</span>
        </header>
        ${aligned
          ? html`<div class="grid labels">
              <span>System</span><span></span><span>${hasVolts ? 'In' : 'Input'}</span> <span>Charge</span
              ><span>${hasVolts ? 'Out' : ''}</span><span>Load</span><span>Runtime</span>
            </div>`
          : nothing}
        ${rows.map((r, i) => this.renderRow(r, i))} ${notes.map((text) => html`<footer>${text}</footer>`)}
      </div></ha-card
    >`;
  }

  private wire(
    name: string,
    id: string | undefined,
    volts: number | undefined,
    marker: string,
    side: 'input' | 'output',
  ) {
    const path = html`<i>${marker ? html`<b>${marker}</b>` : nothing}</i>`;
    if (!id) return html`<span class="wire ${side}" aria-hidden="true">${path}</span>`;
    return html`<button
      class="wire ${side}"
      aria-label="${name} ${side} voltage ${volts === undefined ? 'unknown' : voltage(volts, true)}"
      @click=${() => fireMoreInfo(this, id)}
    >
      <span>${voltage(volts)}</span>${path}
    </button>`;
  }

  private renderRow(r: Row, index: number) {
    const { s, source, charge, ratio, runtime, loadText, problems, outputV, outputUnknown } = r;
    const house = s.kind === 'house';
    const input = source === 'backup' ? (house ? 'off grid' : 'on battery') : source;
    const unit = r.loadUnit;
    const open = this.expanded === index;
    const duration = elapsed(s.status ? this.starts.get(s.status) : undefined, Date.now());
    const battery =
      house && source === 'backup'
        ? 'Off grid'
        : source === 'backup'
          ? ['On battery', duration].filter(Boolean).join(' · ')
          : '';
    const warning = problems.length
      ? problems[0] + (problems.length > 1 ? ' +' + (problems.length - 1) : '')
      : '';
    const caption = r.missing ? '' : warning || (outputUnknown ? 'Output unknown' : battery);
    const compact = !r.fullPath;
    const showCaption = caption && (!compact || caption !== battery);
    const lines = details(r, this.hass!.states, duration);
    const more = lines.length > 0;
    const history = (id: string) => () => fireMoreInfo(this, id);
    const outputState = outputV === 0 ? 'failed' : outputUnknown ? 'unreported' : '';
    return html`<section>
      <div
        class="${compact ? 'compact' : 'grid'} row ${source} ${outputState} ${caption && !compact
          ? 'captioned'
          : ''}"
      >
        <button
          class="name"
          aria-expanded=${more ? String(open) : nothing}
          aria-controls=${more ? 'details-' + index : nothing}
          @click=${() => {
            if (more) this.expanded = open ? -1 : index;
            else fireMoreInfo(this, s.charge);
          }}
        >
          ${r.name}${s.subtitle ? html`<small>${s.subtitle}</small>` : nothing}
          ${more ? html`<span aria-hidden="true">›</span>` : nothing}
        </button>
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
          : html`
              ${compact
                ? nothing
                : html`<button
                      class="plug"
                      aria-label="${r.name} input ${input}"
                      @click=${history(s.status!)}
                    >
                      <svg viewBox="0 0 20 24" aria-hidden="true">
                        <path d="M7 3v5m6-5v5M3 8h14M4 8v4a6 6 0 0 0 12 0V8M10 18v4" />
                      </svg>
                    </button>
                    ${this.wire(
                      r.name,
                      house ? undefined : s.input_voltage,
                      r.inputV,
                      source === 'connected' ? '' : source === 'backup' ? '×' : '?',
                      'input',
                    )}`}
              <button
                class="charge"
                aria-label="${r.name} charge ${charge === undefined ? 'unknown' : charge + '%'}"
                @click=${history(s.charge)}
              >
                <span style="--level:${charge ?? 0}%">${charge === undefined ? '—' : charge + '%'}</span>
              </button>
              ${compact
                ? nothing
                : this.wire(
                    r.name,
                    house ? undefined : s.output_voltage,
                    outputV,
                    outputV === 0 ? '×' : outputUnknown ? '?' : '',
                    'output',
                  )}
              ${s.load
                ? html`<button
                    class="load"
                    aria-label="${r.name} load ${loadText} ${unit}"
                    @click=${history(s.load)}
                  >
                    <svg viewBox="0 0 46 46" aria-hidden="true">
                      <circle cx="23" cy="23" r="20" stroke="var(--divider-color)" />
                      ${ratio
                        ? svg`<circle cx="23" cy="23" r="20" pathLength="100" stroke="var(--ring)" stroke-dasharray="${Math.min(100, ratio)} 100" transform="rotate(-90 23 23)"/>`
                        : nothing}
                    </svg>
                    <span>${loadText}${unit ? html`<small>${unit}</small>` : nothing}</span>
                  </button>`
                : nothing}
              ${r.runtimeId
                ? html`<button
                    class="time"
                    aria-label="${r.name} runtime ${runtime}"
                    @click=${history(r.runtimeId)}
                  >
                    ${runtime}
                  </button>`
                : nothing}
              ${compact && s.status
                ? html`<button
                    class="state"
                    aria-label="${r.name} status ${r.status}"
                    @click=${history(s.status)}
                  >
                    ${battery || r.status}
                  </button>`
                : nothing}
              ${showCaption
                ? html`<span class="caption ${warning ? 'fault' : outputUnknown ? '' : 'alert'}"
                    >${caption}</span
                  >`
                : nothing}
            `}
      </div>
      <dl id="details-${index}" ?hidden=${!open}>
        ${open
          ? lines.map(
              ([key, val]) =>
                html`<dt>${key}</dt>
                  <dd>${val}</dd>`,
            )
          : nothing}
      </dl>
    </section>`;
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
      --fault: light-dark(#b82736, #ff939b);
    }
    .content,
    .inline {
      container-type: inline-size;
    }
    .content {
      padding: 16px;
    }
    .inline .row:not(.captioned) {
      min-height: 48px;
    }
    .inline p {
      margin: 0;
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
    .inline p,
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
      --plug: 21px;
      --gauge: 44px;
      grid-template-columns: 19% var(--plug) minmax(0, 1fr) 16% minmax(0, 1fr) var(--gauge) 21%;
      text-align: center;
    }
    .compact {
      display: grid;
      grid-template-columns: 32% minmax(0, 1fr) auto auto;
      align-items: center;
      align-content: center;
      padding: 4px 0;
      box-sizing: border-box;
      --gauge: 40px;
    }
    .compact .name {
      grid-column: 1;
      grid-row: 1;
      height: auto;
      min-height: 44px;
      padding-inline-end: 20px;
    }
    .compact .name span {
      right: 8px;
    }
    .compact:has(.state) .name {
      min-height: 26px;
      align-self: end;
    }
    .compact .charge {
      grid-column: 2;
      grid-row: 1/3;
      margin-inline-end: 5px;
    }
    .compact .load {
      grid-column: 3;
      grid-row: 1/3;
      margin-inline-start: 7px;
    }
    .compact .time {
      grid-column: 4;
      grid-row: 1/3;
      width: min(21cqi, 100px);
      padding-inline-start: 4px;
    }
    .compact .state {
      grid-column: 1;
      grid-row: 2;
      text-align: left;
      height: auto;
      min-height: 22px;
      align-self: start;
      font-size: 12px;
      color: var(--secondary-text-color);
      overflow-wrap: anywhere;
    }
    .compact .caption {
      grid-column: 1/-1;
      grid-row: 3;
      text-align: center;
      padding-bottom: 4px;
    }
    .compact.backup .state {
      color: var(--backup);
    }
    .compact.charging .state {
      color: var(--mains);
    }
    .compact .missing {
      grid-row: 1/3;
    }
    @container (max-width:320px) {
      .compact {
        --gauge: 34px;
      }
      .compact .state {
        font-size: 11px;
      }
      .compact .name {
        padding-inline-end: 5px;
      }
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
    .labels :last-child,
    .time {
      text-align: right;
    }
    .row {
      min-height: 64px;
      --path: var(--mains);
    }
    section + section,
    footer {
      border-top: 1px solid var(--divider-color);
    }
    .backup {
      --path: var(--backup);
    }
    .unknown {
      --path: var(--muted);
    }
    button.name {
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

    .name span {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      font-size: 19px;
      line-height: 1;
      color: var(--muted);
    }
    .name[aria-expanded='true'] span {
      transform: translateY(-50%) rotate(90deg);
    }
    .name:hover {
      text-decoration: underline;
    }
    .plug {
      z-index: 1;
    }
    .plug::before {
      content: '';
      position: absolute;
      inset: 0 -3px;
    }
    .wire,
    .plug,
    .charge {
      display: flex;
      align-items: center;
      color: var(--path);
    }
    .wire {
      position: relative;
      justify-content: center;
    }
    .plug svg {
      width: min(100%, 20px);
      height: 23px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
    }
    .wire i {
      display: flex;
      align-items: center;
      width: 100%;
    }
    .wire i::before,
    .wire i::after {
      content: '';
      flex: 1;
      height: 2px;
      background: currentColor;
    }
    .wire b {
      flex: 0 0 18px;
      text-align: center;
      font: 600 16px/18px sans-serif;
    }
    .wire span {
      position: absolute;
      bottom: calc(50% + 4px);
      font-size: 12px;
      white-space: nowrap;
      color: var(--muted);
    }
    .backup .input,
    .backup .plug,
    .unreported .output {
      color: var(--muted);
    }
    .backup .input b,
    .backup .input span {
      color: var(--backup);
    }
    .backup:not(.unreported) .output span {
      color: var(--primary-text-color);
      font-weight: 600;
    }
    .output {
      margin-left: 4px;
    }
    .failed {
      --path: var(--fault);
    }
    .fault,
    .failed .output span,
    .backup.failed .output span,
    .row.failed .time,
    .row.failed .charge span {
      color: var(--fault);
    }
    .captioned {
      box-sizing: border-box;
      min-height: 76px;
      grid-template-rows: auto auto;
      padding: 3px 0 6px;
    }
    .caption {
      grid-column: 3/6;
      color: var(--muted);
      font-size: 11px;
      line-height: 14px;
      pointer-events: none;
    }
    .caption.fault {
      color: var(--fault);
      font-weight: 600;
    }
    dl:not([hidden]) {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 6px 10px;
      padding: 10px 12px;
      background: color-mix(in srgb, var(--primary-text-color) 5%, transparent);
      border-radius: 8px;
      margin: 0 0 10px;
      font-size: 12px;
      line-height: 1.4;
    }
    dt {
      color: var(--muted);
    }
    dd {
      margin: 0;
      text-align: right;
      font-weight: 500;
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
    }
    .backup:not(.failed):not(.unreported) .output i {
      background:
        radial-gradient(circle, var(--primary-text-color) 1.5px, transparent 2px) 0 50%/12px 4px repeat-x,
        linear-gradient(var(--path), var(--path)) center/100% 2px no-repeat;
      height: 4px;
      animation: flow 1.4s linear infinite;
    }
    .backup:not(.failed):not(.unreported) .output i::before,
    .backup:not(.failed):not(.unreported) .output i::after {
      display: none;
    }
    @keyframes flow {
      to {
        background-position:
          12px 50%,
          center;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .backup:not(.failed):not(.unreported) .output i {
        animation: none;
      }
    }
    .load svg,
    .load span {
      grid-area: 1/1;
    }
    .load svg {
      width: var(--gauge);
      height: var(--gauge);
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
    @container (max-width:365px) {
      .grid {
        --plug: 18px;
        --gauge: 40px;
      }
      button.name,
      .charge span {
        font-size: 13px;
      }
      .labels,
      .load span,
      .wire span {
        font-size: 11px;
      }
      .name span {
        display: none;
      }
    }
    @container (max-width:320px) {
      .grid {
        --plug: 16px;
        --gauge: 36px;
      }
      button.name,
      .charge span,
      .time {
        font-size: 12px;
      }
      .labels,
      .load span,
      .wire span,
      small,
      .caption {
        font-size: 10px;
      }
      .wire b {
        flex-basis: 15px;
      }
    }
  `;
}
