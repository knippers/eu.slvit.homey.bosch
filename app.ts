import Homey from "homey";
import { ScanInbox } from "./lib/scan-inbox";

class BoschHeatPumpApp extends Homey.App {
  readonly scans = new ScanInbox();

  async onInit() {
    this.log("Bosch Heat Pump app has been initialized");
  }
}

module.exports = BoschHeatPumpApp;
