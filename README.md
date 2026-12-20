# ha-dashboard-ui

Custom rows and cards for Home Assistant dashboards. The countdown and channel
rows wrap Home Assistant's own elements. Backup power works as either a row or
a standalone card. Every state is developed and tested in Storybook.

| Element | What it shows |
|---|---|
| [`custom:dash-countdown-row`](#countdown-row) | Any entity row, with a second line counting down to a timestamp sensor or `timer.*` entity |
| [`custom:dash-channel-row`](#channel-row) | A light or relay run by a motion-controlled channel: Motion, Presence, Fading off, or the countdown to its automatic turn-off |
| [`custom:dash-countdown-tile`](#countdown-tile) | A built-in tile card with a live countdown (or hold label) appended to its secondary line |
| [`custom:dash-climate-panel`](#climate-panel) | Tactile hero climate card with target/room temp, −/+ steppers, power pill, countdown/hold status, and HVAC mode bar |
| [`custom:dash-preset-panel`](#preset-panel) | Segmented preset bar card for lights, fans, or any multi-preset entity, with optional motion-channel status |
| [`custom:dash-status-bar`](#status-bar) | Slim tablet top status bar with clock, date, weather, and glanceable status or navigation chips |
| [`custom:dash-ups`](#backup-power) | Battery charge and optional readings for any integration, with UPS and house battery presets |

## Install

**Marketplace** (built into Home Assistant; HACS on older versions):
Marketplace → ⋮ → Custom repositories → add
`https://github.com/BrendanAnnable/ha-dashboard-ui` as **Dashboard** →
install **HA Dashboard UI**. It adds the dashboard resource and offers each new
release as an update.

**Manually:** download `ha-dashboard-ui.js` from the
[latest release](https://github.com/BrendanAnnable/ha-dashboard-ui/releases/latest)
into `config/www/`, then add `/local/ha-dashboard-ui.js` as a JavaScript module
under Settings → Dashboards → ⋮ → Resources.

The rows go inside an entities card alongside built-in rows; the cards go
anywhere a built-in Lovelace card does.

## Backup power

Only a charge sensor reporting a percentage is required. Use any Home Assistant
integration. Omit `kind` for the generic Battery layout. The name defaults to the
sensor's friendly name. Tap charge for history and expand the name for any extra
readings.

```yaml
type: custom:dash-ups
systems:
  - charge: sensor.headphones_level
  - name: Power station
    charge: sensor.pack_percent
    status: sensor.pack_mode
    status_map:
      connected: [idle, full]
      charging: ac_input
      discharging: supplying_load
      backup: emergency
    power: sensor.pack_power
    voltage: sensor.pack_voltage
    capacity: sensor.pack_capacity
    health: sensor.pack_health
    runtime: sensor.pack_time_remaining
```

The generic layout accepts `load` in % or W/kW, signed `power` in W/kW,
`voltage` in V, `capacity` in Wh/kWh or Ah/mAh and `health` in %. Capacity
is a label only. An estimate needs usable `energy` and a positive `load` in
power units. A configured runtime sensor takes precedence. The card displays
signed power as reported and never guesses supply state from its sign.

Use a sensor or binary sensor for `status`. Under **Status mapping**, enter one
or more comma-separated values for each meaning. In YAML use a string or a
list of strings. Quote binary values such as "on" and "off". Values match the
entire state, ignoring case and surrounding spaces. An explicit map replaces
the preset decoder, including any UPS flags. Unmapped states remain unknown.
Discharging alone never starts a backup timer.

With the optional UPS and House presets, the plug shows input availability. A broken
line means the UPS is on battery or the house is off grid. Each device reports its
own status, so a UPS can stay online while the house is off grid. Tap a name to
expand the system details. Tap a reading for its Home Assistant history.

### Visual editor

In an Entities card, open the pencil beside a backup power row. To add a new
row, insert this starter under `entities` in the code editor, then switch back
to the visual editor and open the row. Complete the sensor selection before saving.

```yaml
- type: custom:dash-ups
  system:
    kind: battery
```

For a standalone card, search for **Backup power** in Add card. The editor starts
with the first complete detected system if available. Use **Add system** to
include more devices. The editor can rename, reorder and remove systems.

Choose **Battery**, **UPS** or **House battery**. **Fill from device** matches enabled sensors
on one device by name and unit. A different device resets that system's labels
and readings. Choose missing or ambiguous readings manually. Select the combined
plant for a whole-house estimate. Assign any wall plug separately.

Complete edits update Home Assistant's preview. Incomplete changes stay in the
editor until the required fields are filled. Save uses the last complete preview.

### YAML examples

Use `system` for one row inside an Entities card. Copy a UPS or House entry from
the overview under this key. The list supplies the frame and spacing.

```yaml
type: entities
entities:
  - sensor.rack_temperature
  - type: custom:dash-ups
    system:
      name: Rack
      kind: ups
      status: sensor.rack_status_data
      charge: sensor.rack_battery_charge
      load: sensor.rack_load
      runtime: sensor.rack_battery_runtime
      input_voltage: sensor.rack_input_voltage
      output_voltage: sensor.rack_output_voltage
  - sensor.rack_power
```

Use `systems` for a standalone overview with a heading,
even for a single system. Supply only one of the two keys.

```yaml
type: custom:dash-ups
title: Backup power
systems:
  - name: Rack
    kind: ups
    status: sensor.rack_status_data
    charge: sensor.rack_battery_charge
    load: sensor.rack_load
    runtime: sensor.rack_battery_runtime
    input_voltage: sensor.rack_input_voltage
    output_voltage: sensor.rack_output_voltage
  - name: House
    subtitle: Sigenergy
    kind: house
    status: sensor.plant_grid_connection_status
    charge: sensor.plant_battery_state_of_charge
    health: sensor.plant_battery_state_of_health
    load: sensor.plant_consumed_power
    energy: sensor.plant_available_max_discharging_capacity
    rated_power: sensor.plant_ess_rated_discharging_power
    available_power: sensor.plant_available_max_discharging_power
```

Only charge is mandatory in each system. The two presets recognize common device conventions. UPS status accepts NUT flags (`OL`, `OB`, including combined flags), Online
or On Battery. Charge and UPS load use percent. UPS runtime supports s, min and h.

Input and output voltage sensors use V. Zero output triggers a fault and hides
runtime. A missing configured output shows “Output unknown”. NUT flags such as
LB, OVER, RB and BYPASS display warnings, including when mains power is present.
The battery timer uses the status change time reported by Home Assistant. Device
polling can delay it. Reopening the dashboard after a flag change can shorten it.

Optional UPS `wall_power` and `output_power` sensors accept W or kW. Their readings
appear separately in details. The card never estimates output from load percentage.
House details include available energy, demand, rated output and optional `health` (%).

For a house, use the plant totals, including both inverters when present.
Grid status accepts `on_grid`, `off_grid_auto` and `off_grid_manual`. Load is current
household demand in W or kW. The ring compares demand with rated battery output.
Estimated runtime divides available discharge energy (Wh or kWh) by demand,
assuming steady consumption, no solar and no conversion losses. It is hidden
when demand is zero, exceeds rated or available discharge power, or any input
to that calculation is missing. Tap the estimate for available energy history.

## Countdown row

For anything with a timestamp sensor or `timer.*` entity saying when it will
next change: a towel rail on a timer, a door that relocks itself.

```yaml
type: entities
entities:
  - type: custom:dash-countdown-row
    entity: lock.front_door
    deadline_entity: sensor.front_door_relock_at
    countdown_text: Locks in {time}
    due_text: Locking
```

| Option | Default | |
|---|---|---|
| `entity` | required | The entity the row shows and toggles |
| `deadline_entity` | required | A timestamp sensor (`device_class: timestamp`) or `timer.*` entity |
| `countdown_text` | `Off in {time}` | Second line while counting down; `{time}` reads `3m 05s` or `42s` |
| `due_text` | `Turning off` | Second line from the deadline until a minute after it |

For a `timer.*` entity, the countdown reads `attributes.finishes_at` while the
timer is `active` and is empty when `idle`, `paused`, or `unavailable`. For a
timestamp sensor, the second line is empty when the sensor is unknown or its
time is more than a minute past, so a stale sensor never leaves the row stuck.
Entities with on/off states get a toggle; others (a lock) show their state.

## Countdown tile

Wraps Home Assistant's built-in `tile` card and appends a live countdown (or
optional hold label) to its secondary line—for example, a climate tile showing
`Cool · Off in 15m 00s`, `Cool · Turning off`, or `Cool · Lights on`.

```yaml
type: custom:dash-countdown-tile
entity: climate.office_ac
deadline_entity: timer.office_ac_auto_off
hold_entity: binary_sensor.office_lights
hold_text: Lights on
features:
  - type: climate-hvac-modes
    hvac_modes: [off, cool, heat, fan_only]
  - type: target-temperature
```

| Option | Default | |
|---|---|---|
| `entity` | required | The entity shown by the tile |
| `deadline_entity` | required | A `timer.*` entity or timestamp sensor (`device_class: timestamp`) |
| `countdown_text` | `Off in {time}` | Suffix while counting down; `{time}` reads `3m 05s` or `42s` |
| `due_text` | `Turning off` | Suffix from the deadline until a minute after it |
| `hold_entity` | — | Optional entity whose `on` state shows `hold_text` when no countdown is active |
| `hold_text` | — | Suffix shown when `hold_entity` is `on` and no countdown is running |

When `entity` is `off`, `unavailable`, or `unknown`, the countdown/hold suffix is
hidden. All standard Home Assistant `tile` card options (`name`, `icon`,
`color`, `hide_state`, `vertical`, `features`, `features_position`,
`tap_action`, `icon_tap_action`, etc.) are forwarded directly to `hui-tile-card`.
When `hide_state: true`, the suffix displays on its own without a leading `·`.

## Channel row

For a light or relay controlled by a motion "channel": a device that exposes
the switched entity alongside three sensors:

| Sensor | Entity's own name | Reads |
|---|---|---|
| Status | `Status` | `off`, `on`, `motion`, `presence`, `timer` or `fading` |
| Occupancy | `Occupied` | binary sensor, `on` while someone is detected |
| Turn-off time | `Motion Off Deadline` | timestamp of the automatic turn-off |

The row finds them on the entity's device by those names (or, if renamed, by
entity IDs ending `_status`, `_occupied` and `_motion_off_deadline`), so a row
usually needs only the entity:

```yaml
type: entities
entities:
  - type: custom:dash-channel-row
    entity: light.hallway_lights
  # A light on another device that the hallway channel switches:
  - type: custom:dash-channel-row
    entity: light.hallway_strip
    channel_entity: light.hallway_lights
    icon: mdi:led-strip-variant
```

While the entity is on, the second line says **Motion**, **Presence**,
**Fading off**, or counts down (**Off in 3m 12s**, then **Turning off**). With no
usable Status sensor, occupancy stands in for Motion. When the entity is off,
the second line is empty.

| Option | Default | |
|---|---|---|
| `entity` | required | The entity the row shows and toggles |
| `channel_entity` | `entity` | The entity whose device holds the channel's sensors |
| `status_entity`, `occupied_entity`, `deadline_entity` | found on the device | Set to use a specific sensor |
| `countdown_text`, `due_text` | as the countdown row | |

Both rows also accept the usual row options: `name`, `icon`, `color`,
`state_color`, `secondary_info` (shown when the row has nothing else to say),
`tap_action`, `hold_action`, `double_tap_action`.

`custom:channel-countdown-row` is an older name for the channel row and still
works.

## Climate panel

A tactile hero climate control card for wall and desk tablets: large target
temperature, room temperature, optional power pill (`Cool · 100 W`), live
countdown or hold line, `−` / `+` steppers, and a segmented HVAC mode bar. Tap
the header for `more-info`.

```yaml
type: custom:dash-climate-panel
entity: climate.office_ac
name: Office Aircon
hvac_modes: [cool, heat, dry, fan_only]
deadline_entity: timer.office_ac_auto_off
hold_entity: light.office_lights
hold_text: Held · Lights on
power_entity: sensor.office_aircon_power_monitor_channel_1_power
```

| Option | Default | |
|---|---|---|
| `entity` | required | `climate.*` entity ID |
| `name` | entity `friendly_name` | Header label |
| `hvac_modes` | `[cool, heat]` | Modes shown alongside `Off` (`cool`, `heat`, `dry`, `fan_only`, `auto`) |
| `deadline_entity` | — | Optional `timer.*` or timestamp sensor for the live countdown |
| `countdown_text`, `due_text` | `Off in {time}` / `Turning off` | Countdown and due text templates |
| `hold_entity`, `hold_text` | — | Optional entity and label shown when `on` and no countdown is active |
| `power_entity` | — | Optional power sensor appended to the header status pill |
| `step` | entity `target_temp_step` or `1` | Temperature step for `−` / `+` |

## Preset panel

A segmented preset bar card for multi-preset entities such as room lights or
ceiling fans. Optionally displays motion-channel status (`Presence`, `Motion`,
`Off in 4m 12s`) in the header pill. Tap the header for `more-info`.

```yaml
type: custom:dash-preset-panel
entity: light.office_lights
name: Office Lights
presets:
  - label: Off
    icon: mdi:lightbulb-off
    color: neutral
    action: light.turn_off
    match: { state: off }
  - label: Dim
    icon: mdi:brightness-6
    color: amber
    action: light.turn_on
    data: { brightness_pct: 50 }
    match: { state: on, brightness_min: 1, brightness_max: 180 }
  - label: Full
    icon: mdi:brightness-7
    color: amber
    action: light.turn_on
    data: { brightness_pct: 100 }
    match: { state: on, brightness_min: 181, brightness_max: 255 }
```

| Option | Default | |
|---|---|---|
| `entity` | required | Target entity ID |
| `name` | entity `friendly_name` | Header label |
| `presets` | required | Non-empty list of `{ label, icon?, color?, action, data?, match }` (`color`: `neutral`, `amber`, `purple`, `cool`, `green`, `heat`; `match`: `{ state?, preset_mode?, brightness_min?, brightness_max? }`) |
| `channel_entity`, `status_entity`, `occupied_entity`, `deadline_entity`, `countdown_text`, `due_text` | as the channel row | Optional channel/countdown status in the header pill |

## Status bar

A slim tablet top bar showing the clock, date, weather (tap for `more-info`),
and compact status or navigation chips.

```yaml
type: custom:dash-status-bar
time_format: 12h
weather_entity: weather.home
chips:
  - entity: sensor.battery_soc
    secondary_entity: sensor.solar_power
    icon: mdi:battery-80
    decimals: 0
    secondary_decimals: 1
    warn_below: 20
  - label: Front Door
    entity: lock.front_door
    icon: mdi:lock
    ok_state: locked
    warn_state: unlocked
  - label: Cameras
    icon: mdi:cctv
    navigate_path: /office-command/cameras
```

| Option | Default | |
|---|---|---|
| `show_clock` | `true` | Show the clock and date on the left |
| `time_format` | `12h` | `12h` or `24h` |
| `weather_entity` | — | Optional `weather.*` entity (icon + temperature) |
| `chips` | `[]` | List of chip objects (see below) |

Each chip accepts `label`, `entity`, `value_attribute` (dot-separated attribute
path supporting array indices, e.g. `detailedForecast.0.per_kwh`, falling back
to `state`), `secondary_entity`, `icon`, `unit` (`%`, `°`, and `¢` attach
without a space), `scale` (multiplies numeric values before rounding and
threshold checks), `decimals`, `secondary_decimals`, `navigate_path`, and
`tap_action` (`more-info`, `toggle`, `none`).

Chip tones (`danger` > `warn` > `ok` > `default`) support `ok_state`,
`ok_above`, `ok_below`, `warn_state`, `warn_above`, `warn_below`, `warn_entity`
(warns when `'on'`, with optional inline `warn_badge` tag such as `DW`),
`danger_state`, `danger_above`, and `danger_below`. Optional trailing `badge`
(`{ attribute, equals, icon?, else_text? }`) renders `icon` when the entity
attribute matches `equals` or muted `else_text` when the attribute is defined
with any other value.

## Develop

```sh
npm install
npm run storybook   # every state, light and dark, plus a timeline you can scrub or play
npm test            # unit tests, and every story run in Chromium with its assertions
npm run build       # dist/ha-dashboard-ui.js
```

In Storybook, Home Assistant's elements (`hui-generic-entity-row`,
`state-badge`, `ha-entity-toggle`, `hui-tile-card`, `ha-card`, `ha-icon`) are
replaced by stand-ins in `.storybook/ha-stand-ins.ts`, styled from Home
Assistant's frontend. Inside Home Assistant the real ones are used, so check a
change on a real dashboard before releasing.

Release: bump `version` in `package.json`, commit, and push a matching tag
(`v0.2.0`). The release workflow builds the file and attaches it to a GitHub
release, which the Marketplace offers as an update.
