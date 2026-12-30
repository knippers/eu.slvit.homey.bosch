import Homey from "homey";
import { logToken } from "../../lib/debug";
import { readGatewayInfo } from "../../lib/gateway-info";
import { getGateway, removeGateway, saveGateway } from "../../lib/gateway-store";
import { K40Client, K40Error, createToken } from "../../lib/k40-client";
import { capabilitiesFor } from "../../lib/metrics";
import type { ScanInbox } from "../../lib/scan-inbox";
import {
  DiscoveredModule,
  GatewayInfo,
  PairInput,
  SavedGateway,
} from "../../lib/types";

// Time for Homey to finish creating the device after the pairing page closes.
const CLEANUP_DELAY_MS = 60_000;

class HeatPumpDriver extends Homey.Driver {
  async onInit() {
    this.log("Heat pump driver has been initialized");
  }

  async onPair(session: Homey.Driver.PairSession): Promise<void> {
    // The gateway stores a limited number of tokens, so pressing Connect again
    // reuses the token of this session instead of creating another one.
    let gateway: SavedGateway | null = null;
    let info: GatewayInfo | null = null;
    const { scans } = this.homey.app as unknown as { scans: ScanInbox };
    const scanCode = scans.open();

    session.setHandler("discover", async () => this.discoverModules());

    session.setHandler("scan_url", async () => this.scanUrl(scanCode));

    session.setHandler("scan_result", async () => scans.take(scanCode));

    session.setHandler("connect", async (data: PairInput) => {
      info = null;
      const input = this.parseInput(data);
      try {
        if (gateway?.host !== input.host || gateway.login !== input.login) {
          if (gateway) await this.revoke(gateway);
          gateway = null;
          gateway = {
            host: input.host,
            login: input.login,
            token: await createToken(input.host, input.login, input.password),
          };
          logToken(this.log.bind(this), gateway.token);
        }
        info = await readGatewayInfo(
          new K40Client(gateway.host, gateway.token),
          gateway.login
        );
        const { host } = gateway;
        info.apiVersion =
          this.discoverModules().find((module) => module.address === host)
            ?.apiVersion ?? null;
      } catch (err) {
        if (err instanceof K40Error) {
          if (err.code === "token_rejected") gateway = null;
          this.error("Connecting failed:", err.code, err.message);
          throw new Error(this.homey.__(`errors.${err.code}`));
        }
        throw err;
      }

      const previous = getGateway(this.homey, info.gatewayId);
      saveGateway(this.homey, info.gatewayId, gateway);
      if (previous && previous.token !== gateway.token) {
        await this.revoke(previous);
      }
      return info;
    });

    session.setHandler("list_devices", async () => {
      if (!info) throw new Error(this.homey.__("errors.connect_first"));
      return [
        {
          name: info.productName ?? "Bosch Compress 5800i",
          data: { id: info.gatewayId },
          capabilities: capabilitiesFor(
            info.metricsFound,
            this.manifest.capabilities
          ),
          settings: { ip_address: gateway?.host, firmware: info.firmware },
        },
      ];
    });

    // Homey can report a disconnect more than once per session.
    let cleanup: NodeJS.Timeout | null = null;
    session.setHandler("disconnect", async () => {
      if (cleanup) this.homey.clearTimeout(cleanup);
      cleanup = this.homey.setTimeout(async () => {
        scans.close(scanCode);
        const abandoned = gateway;
        const id = info?.gatewayId;
        if (!abandoned || (id && this.hasDevice(id))) return;
        gateway = null;
        if (id && getGateway(this.homey, id)?.token === abandoned.token) {
          removeGateway(this.homey, id);
        }
        await this.revoke(abandoned);
      }, CLEANUP_DELAY_MS);
    });
  }

  /**
   * Address of assets/scan/index.html over HTTPS. Homey has a valid certificate
   * for <ip-with-dashes>.homey.homeylocal.com, which points to its local IP.
   */
  private async scanUrl(code: string): Promise<string> {
    const address = await this.homey.cloud.getLocalAddress();
    const host = address.split(":")[0].replace(/\./g, "-");
    const page = `/app/${this.homey.manifest.id}/assets/scan/index.html`;
    const language = this.homey.i18n.getLanguage();
    return `https://${host}.homey.homeylocal.com${page}#${code},${language}`;
  }

  private hasDevice(id: string): boolean {
    return this.getDevices().some((device) => device.getData().id === id);
  }

  /** Modules that Homey found through mDNS (_hvac-open-api._tcp). */
  private discoverModules(): DiscoveredModule[] {
    const results = Object.values(
      this.getDiscoveryStrategy().getDiscoveryResults()
    ) as unknown as Homey.DiscoveryResultMDNSSD[];
    return results
      .filter((result) => result.address)
      .map((result) => {
        const txt = result.txt as { auth_version?: string };
        return {
          id: result.id,
          name: result.name || result.id,
          address: result.address,
          apiVersion: txt?.auth_version ?? null,
        };
      });
  }

  private parseInput(data: PairInput): PairInput {
    const host = (data?.host ?? "").trim();
    const login = (data?.login ?? "").replace(/\s/g, "");
    const password = (data?.password ?? "").trim();
    if (!/^[A-Za-z0-9.-]+$/.test(host)) {
      throw new Error(this.homey.__("errors.host_invalid"));
    }
    if (!login || !password) {
      throw new Error(this.homey.__("errors.credentials_missing"));
    }
    return { host, login, password };
  }

  private async revoke(gateway: SavedGateway) {
    try {
      const result = await new K40Client(
        gateway.host,
        gateway.token
      ).revokeToken();
      this.log("Unused access token:", result);
    } catch (err) {
      this.error("Could not revoke the unused token:", err);
    }
  }
}

module.exports = HeatPumpDriver;
