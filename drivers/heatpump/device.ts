import Homey from "homey";
import { logToken } from "../../lib/debug";
import { getGateway, removeGateway, saveGateway } from "../../lib/gateway-store";
import { K40Client, K40Error } from "../../lib/k40-client";
import { DayStart, dailyCop, localDate } from "../../lib/daily-cop";
import {
  METRICS,
  Values,
  addTotalPower,
  readEnergy,
} from "../../lib/metrics";
import { Resource } from "../../lib/types";

const DEFAULT_POLL_SECONDS = 60;
const MIN_POLL_SECONDS = 30;
// One missed answer is no reason to show the device as unavailable.
const MAX_FAILURES = 3;
const SETPOINTS = ["target_temperature", "target_temperature.hot_water"];
const METERS = ["meter_power", "bosch_heat_produced"];
const DAY_START = "heating_day_start";

class HeatPumpDevice extends Homey.Device {
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private failures = 0;
  private firmwareRead = false;
  // Problems that were logged already, so that each is logged once.
  private readonly logged = new Set<string>();

  async onInit() {
    const gateway = getGateway(this.homey, this.getData().id);
    if (gateway) logToken(this.log.bind(this), gateway.token);
    // Setpoints are shown only, because Bosch's local API is read-only.
    for (const name of SETPOINTS) {
      if (!this.hasCapability(name)) continue;
      this.registerCapabilityListener(name, async () => {
        throw new Error(this.homey.__("device.read_only"));
      });
    }
    this.startPolling();
  }

  async onSettings({
    newSettings,
    changedKeys,
  }: {
    newSettings: { [key: string]: boolean | string | number | undefined | null };
    changedKeys: string[];
  }): Promise<void> {
    if (changedKeys.includes("ip_address")) {
      const host = String(newSettings.ip_address ?? "").trim();
      if (!/^[A-Za-z0-9.-]+$/.test(host)) {
        throw new Error(this.homey.__("errors.host_invalid"));
      }
      this.saveHost(host);
    }
    this.startPolling(Number(newSettings.poll_interval));
  }

  async onUninit() {
    this.stopPolling();
  }

  async onDeleted() {
    this.stopPolling();
    const { id } = this.getData();
    const gateway = getGateway(this.homey, id);
    if (!gateway) return;
    removeGateway(this.homey, id);
    await new K40Client(gateway.host, gateway.token)
      .revokeToken()
      .then((result) => this.log("Access token:", result))
      .catch((err) => this.error("Could not revoke the token:", err));
  }

  // Homey finds the module through mDNS, so a new IP address is picked up.

  onDiscoveryResult(result: Homey.DiscoveryResultMDNSSD) {
    return result.id === this.getData().id;
  }

  async onDiscoveryAvailable(result: Homey.DiscoveryResultMDNSSD) {
    await this.useAddress(result.address);
  }

  async onDiscoveryAddressChanged(result: Homey.DiscoveryResultMDNSSD) {
    await this.useAddress(result.address);
  }

  private async useAddress(address: string) {
    if (!address || !this.saveHost(address)) return;
    this.log("The module has a new IP address");
    await this.setSettings({ ip_address: address }).catch(this.error);
  }

  /** Returns whether the address changed. */
  private saveHost(host: string): boolean {
    const { id } = this.getData();
    const gateway = getGateway(this.homey, id);
    if (!gateway || gateway.host === host) return false;
    saveGateway(this.homey, id, { ...gateway, host });
    return true;
  }

  private startPolling(seconds = Number(this.getSetting("poll_interval"))) {
    this.stopPolling();
    const interval = Math.max(MIN_POLL_SECONDS, seconds || DEFAULT_POLL_SECONDS);
    this.timer = this.homey.setInterval(() => this.poll(), interval * 1000);
    this.poll();
  }

  private stopPolling() {
    if (this.timer) this.homey.clearInterval(this.timer);
    this.timer = null;
  }

  private async poll() {
    if (this.polling) return;
    this.polling = true;
    try {
      const gateway = getGateway(this.homey, this.getData().id);
      if (!gateway) throw new K40Error("token_rejected", "No token saved");
      const client = new K40Client(gateway.host, gateway.token);
      await this.show(await this.readValues(client));
      await this.readFirmware(client);
      this.failures = 0;
      if (!this.getAvailable()) await this.setAvailable();
    } catch (err) {
      await this.handleFailure(err);
    } finally {
      this.polling = false;
    }
  }

  private async readValues(client: K40Client): Promise<Values> {
    const values: Values = {};
    // One at a time, to go easy on the module.
    for (const metric of METRICS) {
      if (!metric.capabilities.some((name) => this.hasCapability(name))) continue;
      try {
        const resource = await client.getOptional(metric.path);
        if (resource) {
          Object.assign(values, metric.read(resource));
          if (metric.id === "energy_heating") {
            values["bosch_cop.today"] = await this.readCopToday(resource);
          }
        } else {
          this.logOnce(`${metric.id} is not available`);
        }
      } catch (err) {
        // A strange answer to one request must not hide the other metrics.
        if (!(err instanceof K40Error) || err.code !== "unexpected_response") {
          throw err;
        }
        // Without the heater the total would be too low, so skip it this time.
        if (metric.id === "heater_power") delete values.measure_power;
        this.logOnce(`${metric.id}: ${err.message}`);
      }
    }
    addTotalPower(values);
    return values;
  }

  private async readCopToday(resource: Resource): Promise<number | null> {
    const now = readEnergy(resource);
    if (!now) return null;
    const saved: DayStart | null = this.getStoreValue(DAY_START);
    const date = localDate(this.homey.clock.getTimezone());
    const { start, cop } = dailyCop(saved, now, date);
    if (start !== saved) await this.setStoreValue(DAY_START, start);
    return cop;
  }

  private async show(values: Values) {
    for (const [capability, value] of Object.entries(values)) {
      if (!this.hasCapability(capability)) continue;
      // Meters keep their last reading, so that a gap does not look like a reset.
      if (value === null && METERS.includes(capability)) continue;
      await this.setCapabilityValue(capability, value).catch((err) =>
        this.logOnce(`${capability} does not accept ${value}: ${err.message}`)
      );
    }
  }

  private async readFirmware(client: K40Client) {
    if (this.firmwareRead) return;
    const firmware = await client.getOptional("/gateway/versionFirmware");
    if (firmware) await this.setSettings({ firmware: String(firmware.value) });
    this.firmwareRead = true;
  }

  private async handleFailure(err: unknown) {
    this.failures += 1;
    this.error("Reading the heat pump failed:", err);
    const rejected = err instanceof K40Error && err.code === "token_rejected";
    if (!rejected && this.failures < MAX_FAILURES) return;
    const key = rejected ? "device.pair_again" : "device.unreachable";
    await this.setUnavailable(this.homey.__(key)).catch(this.error);
  }

  private logOnce(message: string) {
    if (this.logged.has(message)) return;
    this.logged.add(message);
    this.log(message);
  }
}

module.exports = HeatPumpDevice;
