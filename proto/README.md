# Vendored protobuf definitions

The wire format is owned by the firmware. Each directory pins the commit the
pilot firmware (dax6) is built against; update the copy and this table together.

| Directory | Upstream | Commit |
|---|---|---|
| `zmk-studio/` | `cormoran/zmk-studio-messages` (`proto/zmk/`) | `89b81d2e587fce807b668dff2a6967a40beef421` |
| `modules/cormoran/rsr/` | `cormoran/zmk-behavior-runtime-sensor-rotate` (`proto/cormoran/rsr/`) | `8b1125ed676c1f5e14145d217984f33d0ebdcef4` |

`*.options` files are nanopb size limits. The app does not compile them, but
they are the firmware-side maximums a request must stay within.

Regenerate TypeScript with `pnpm generate`.
