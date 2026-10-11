# daxial

One settings app for dax-series ZMK keyboards. It talks ZMK Studio RPC to a
connected keyboard and applies changes live, without a firmware rebuild.

## Requirements

- Firmware built with ZMK Studio enabled. Encoder bindings additionally need
  the `cormoran/zmk` fork (custom Studio RPC) and
  `zmk-behavior-runtime-sensor-rotate`.
- A Chromium-based browser (Web Serial).
- Node and pnpm as pinned in `.mise.toml`.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Start the app |
| `pnpm test` | Unit tests, including the app's keyboard contract against the fake keyboard |
| `pnpm test:device` | The same contract against the keyboard on USB (read and RAM-only steps) |
| `DAXIAL_FLASH_WRITES=1 pnpm test:device` | Also the steps that write to flash; each restores what it changed |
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
| `src/transport/` | Byte pipes the app can ship with |
| `dev/` | Node-only tooling; nothing under `src/` imports it |
| `test/keyboard-scenarios.ts` | The contract run against both the fake keyboard and hardware |
