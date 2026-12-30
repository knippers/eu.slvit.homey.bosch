# Bosch Heat Pump for Homey

Shows what a Bosch Compress 5800i heat pump is doing in Homey, through the local API of its K 40 RF module. It works over your own network, without a cloud account.

> **This is a proof of concept.** It was built for and tried on one heat pump (Compress CS5800iAW 12 E, module firmware 16.00.01). It is not in the Homey App Store, comes without support, and is not affiliated with Bosch.

## What you get

| Group | Metrics |
| --- | --- |
| Energy | Current power, electricity used, heat produced, electric heater power |
| Temperatures | Outdoor, room, room setpoint, boiler, boiler setpoint, flow, flow setpoint, return |
| Status | Operating mode, compressor speed, system pressure, fault |
| Efficiency | COP today, COP heating (since installation) |

- Both COP values cover heating only, without hot water and cooling. COP today starts at the first reading of the day and stays empty until heating has used 0.1 kWh.
- Current power is the compressor plus the electric heater. Bosch does not say whether the fan and pumps are included.
- Bosch's local API is read-only, so you can see the setpoints but not change them.
- The app reads the heat pump every 60 seconds. You can change that in the device settings.

## What you need

- A Homey Pro with Homey 12.0.0 or later
- A Bosch heat pump with a K 40 RF module on firmware 15.00.01 or later, on the same network as Homey
- The label on the front of the module, with its login, password and QR code
- A computer with [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 24 or later

## Install it on your Homey

1. Install the Homey command line tool:

   ```bash
   npm install --global homey
   ```

2. Get the code and its dependencies:

   ```bash
   git clone https://github.com/knippers/eu.slvit.homey.bosch.git
   cd eu.slvit.homey.bosch
   npm install
   ```

3. Log in with your Homey account and choose your Homey:

   ```bash
   homey login
   homey select
   ```

4. Install the app:

   ```bash
   homey app install
   ```

To update later, run `git pull`, `npm install` and `homey app install` again.

## Add the heat pump

1. In the Homey app, add a device and choose **Bosch Heat Pump**.
2. Tap the magnifier to find the module, or type its IP address.
3. Scan the QR code on the module, or type the login and password from the label.
4. Press the **WLAN** and **Wireless** buttons on the module together for 1 second. The LEDs blink blue.
5. Tap **Connect** within 5 minutes, then **Continue**, and add the heat pump.

The scanner was tried on iOS and in Chrome on macOS, not yet on Android. Typing the details always works.

## If something goes wrong

| Problem | What to do |
| --- | --- |
| The module is not found | Check that it is on the same network as Homey, or look up its IP address in your router. |
| The module waits for its buttons | Press WLAN and Wireless together again, then connect within 5 minutes. |
| The module has no room for another connection | Remove the access of another app or integration first. |
| The heat pump is unavailable in Homey | Check the module's IP address in the device settings. |
| Homey asks you to add the heat pump again | The module no longer accepts the saved token. Add it again; the device and its history stay. |

## Your data

The password is used once to request an access token and is not saved. The app keeps the module's address, login and token on Homey. Deleting the device asks the module to revoke the token.

## Development

```bash
homey app run                       # run with live logs, needs Docker; stop with Ctrl+C
npx tsc --noEmit                    # check the types
homey app validate --level publish  # check the manifest
```

`homey app run` prints the access token in the console for debugging. The token gives read access to your heat pump and does not expire, so remove that line before you share a log.

[CLAUDE.md](CLAUDE.md) describes the code structure, how to add a metric and what was learned about the module. Claude Code reads it automatically.

## Credits

- [Bosch Open Local API documentation](https://developer.bosch-homecomfortgroup.com/developer/k40/open-local-api/)
- QR scanning: [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT), based on zxing-cpp (Apache 2.0)
