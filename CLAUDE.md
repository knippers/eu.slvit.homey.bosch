# Bosch Compress for Homey

Homey app (SDK v3, TypeScript, Homey Compose) that reads a Bosch Compress 5800i through the local API of its K 40 RF module. Proof of concept, one driver: `heatpump`. See README.md for installation and pairing.

## Commands

```bash
npx tsc --noEmit                    # types, safe at any time
homey app validate --level publish  # manifest
homey app run                       # on the selected Homey, needs Docker
```

- `homey app validate`, `build` and `run` all write to `.homeybuild/`. Do not run the first two here while `homey app run` is active: copy the project elsewhere and validate the copy.
- `homey app run --clean` deletes the paired devices. Do not use it without asking.
- There are no automated tests.

## Structure

| Path | Purpose |
| --- | --- |
| `.homeycompose/`, `drivers/heatpump/*.compose.json` | Sources of the manifest. The CLI writes the full `app.json` to `.homeybuild/`; never edit that one. |
| `lib/metrics.ts` | The metrics: API path, capabilities and conversion |
| `lib/daily-cop.ts` | COP of today, from the counters at the first reading of the day |
| `lib/k40-client.ts` | Token requests (port 9442) and data requests (port 9443) |
| `lib/gateway-info.ts` | Module details for the pairing page |
| `lib/gateway-store.ts` | Address, login and token in the app settings |
| `lib/scan-inbox.ts`, `api.ts` | Pass the scanned text from the scanner page to the pairing page |
| `lib/debug.ts` | Prints the token, only when `homey app run` sets `DEBUG=1` |
| `drivers/heatpump/device.ts` | Reads the metrics and updates the device |
| `drivers/heatpump/driver.ts`, `pair/connect.html` | Pairing |
| `assets/scan/` | Live QR scanner |

## Adding a metric

1. Look up the path in Bosch's [OpenAPI file](https://developer.bosch-homecomfortgroup.com/openapi/k40-local.yaml). Not every heat pump offers every path; a missing one returns 404.
2. Add an entry to `METRICS` in `lib/metrics.ts`. Use `readNumber` or `readTemperature`, because the module reports special states as numbers (see below).
3. Add the capability to `drivers/heatpump/driver.compose.json`, with an English and Dutch title. Prefer Homey's own capabilities. Otherwise add one to `.homeycompose/capabilities/`, with an icon in `assets/capabilities/`.
4. Migrate paired devices. Homey does not give them new capabilities: call `addCapability` and `setCapabilityOptions` in `device.ts`, and only when `hasCapability` says it is missing.

Daniel wants about 20 metrics at most.

## Removing a metric

Homey can only remove a custom capability from a paired device while the app still defines it. Without the definition, `removeCapability` fails with "Invalid Capability". So take it out of the driver, call `removeCapability` in `device.ts`, and delete the file in `.homeycompose/capabilities/` only after every paired device has been updated.

## Homey

- `meter_power` must hold electricity used only. Homey Energy derives usage from its rise, so heat has its own capability (`bosch_heat_produced`).
- Meters keep their last value when a reading is missing, so that a gap does not look like a reset.
- Homey apps run in UTC. Use `localDate()` with Homey's time zone for anything per day.
- All pairing pages share one document and the global jQuery `$`. Keep the script of `connect.html` inside its function: a global of its own gave a blank page after Continue.
- The Homey app loads pairing pages over HTTP, where the camera is blocked. The scanner is therefore a separate page that Homey serves over HTTPS.
- `tsconfig.json` excludes `assets/`: those scripts run in a browser, and compiling them for Node breaks them.

## K 40 RF module

- The API is read-only. The certificate is self-signed.
- Getting a token requires pressing WLAN and Wireless on the module. Tokens do not expire and the module stores a limited number, so revoke any that are not used.
- A value can be a special code, listed in the resource's `state`, such as 255 or -32768. Some resources report that code divided by 10.
- `/heatSources/actualSupplyTemperature` read colder than the return water while heating. The app uses `/heatSources/hs1/supplyFlowCondenserTemp`.
- `/heatSources/hs1/pumpVolumeFlow` returns 65535 at low flow.
- `/signals/*` is undocumented.
- Read one path at a time, to go easy on the module.

## Homey App Store

- `README.txt` and `README.nl.txt` are the store texts: one or two plain paragraphs, without links, lists or Markdown. `README.md` is for GitHub.
- The name has at most four words, without "Homey" or a protocol name. The description does not repeat the name or the store text.
- The images are 3D renders made for this app. No logos, Bosch product photos or Homey hardware.
- Check with `homey app validate --level publish`. `verified` is for verified companies, but the app passes that too.

## Rules

- Never write a real login, password, token, MAC address or serial number in code, tests, docs or commits.
- User-facing texts go in both `locales/en.json` and `locales/nl.json`, or in both languages in the compose files.
- Code, comments and documentation are in English.
