# Dashboard UI

People checking a Home Assistant dashboard should be able to read a device’s state quickly on a phone or wall display. Follow the active theme, keep related readings together and use Home Assistant’s own history for detail. Distinguish reported values, estimates and unavailable data. Never turn a missing reading into zero.

## Decisions

**19 December 2026 · Backup power.** One inline path per system keeps input, charge, load and runtime together. Compare load with a ring and align runtime on the right. A whole-house system can keep the UPS inputs live during an outage, so show each input independently. Label house runtime as an estimate based on the entire system’s available energy at current demand without solar.

**19 December 2026 · Backup power diagnostics.** Show input and output voltage independently. Time spent on battery and remaining runtime answer different questions. Treat missing telemetry as unknown and reserve fault indicators for measured loss or explicit warnings. Tap a name to expand diagnostics and a reading for history.

**20 December 2026 · Backup power row.** A single `system` belongs inside an Entities list. The parent supplies the frame and spacing. A `systems` list keeps the standalone overview, even for one system. Both use the same readings and interactions.

**20 December 2026 · Visual editing.** Use one editor for backup power rows and standalone cards. Offer device-based suggestions with visible sensor assignments. Keep ambiguous readings manual and separate UPS output from wall input. Opening an editor never rewrites the saved configuration.

**20 December 2026 · Battery capabilities.** Charge alone is sufficient. Show controls for configured readings and keep missing values distinct from zero. Ordinary discharge does not imply an outage. Integration-specific conventions belong in optional presets. An explicit state mapping takes priority.
