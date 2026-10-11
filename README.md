# daxial

One settings app for dax-series ZMK keyboards. It talks ZMK Studio RPC to a
connected keyboard and applies changes live, without a firmware rebuild.

## Requirements

- Firmware built with ZMK Studio enabled. Encoder bindings additionally need
  the `cormoran/zmk` fork (custom Studio RPC) and
  `zmk-behavior-runtime-sensor-rotate`. The Trackball, Combos and Macros
  screens appear when the firmware carries `zmk-module-runtime-input-processor`,
  `zmk-feature-runtime-combo` and `zmk-feature-runtime-macro`.
- A Chromium-based browser (Web Serial).
- Node and pnpm as pinned in `.mise.toml`.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Start the app (`/`), plus `/dev.html` with the hardware bridge connector |
| `pnpm bridge` | Relay the keyboard's serial port to `ws://127.0.0.1:8787` so a headless browser can drive real hardware |
| `pnpm test` | Unit tests, including the app's keyboard contract against the fake keyboard |
| `pnpm test:device` | The same contract against the keyboard on USB (read and RAM-only steps) |
| `DAXIAL_FLASH_WRITES=1 pnpm test:device` | Also the steps that write to flash; each restores what it changed |
| `pnpm verify:device` | Walk every feature subsystem on the keyboard on USB: read, one RAM-only change, read back, discard |
| `pnpm identify` | Print the connected keyboard's name and the custom subsystems its firmware carries |
| `pnpm snapshot fixtures/<name>.snapshot.json` | Record a connected keyboard's state as the fake keyboard's seed |
| `pnpm generate` | Regenerate `src/gen` from `proto/` |

`pnpm test:device` needs the serial port free: close any browser tab that is
connected to the keyboard. Set `DAXIAL_PORT` when more than one `usbmodem`
port is present.

## Layout

| Path | Contents |
|---|---|
| `proto/` | Vendored wire definitions and their upstream commits |
| `src/rpc/` | Framing, the request/response client, typed Studio calls |
| `src/subsystems/` | Clients for custom Studio subsystems, one per identifier |
| `src/device/` | A connected keyboard: session, loaded model, JSON snapshot |
| `src/transport/` | Byte pipes the app can ship with: Web Serial and the in-browser fake keyboard |
| `src/keys/`, `src/keymap/` | Keycode table, behavior parameter rules, key legends |
| `src/app/` | `KeyboardStore`: the connection and everything the screens show |
| `src/ui/` | React screens |
| `dev/` | Node-only tooling; nothing under `src/` imports it |
| `test/keyboard-scenarios.ts` | The contract run against both the fake keyboard and hardware |
