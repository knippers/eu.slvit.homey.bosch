import { K40Client } from "./k40-client";
import { METRICS } from "./metrics";
import { GatewayInfo, Resource } from "./types";

function text(resource: Resource | null): string | null {
  return typeof resource?.value === "string" && resource.value !== ""
    ? resource.value
    : null;
}

/** basicInfo lists all modules on the bus; the first named one is the appliance. */
function productName(basicInfo: Resource | null): string | null {
  for (const item of basicInfo?.values ?? []) {
    const name = (item as { ProductName?: unknown } | null)?.ProductName;
    if (typeof name === "string" && name.trim()) return name.trim();
  }
  return null;
}

/** Reads what the pairing page reports. Requests run one at a time. */
export async function readGatewayInfo(
  client: K40Client,
  login: string
): Promise<GatewayInfo> {
  // Required, so an unusable token or address fails here.
  const firmware = await client.get("/gateway/versionFirmware");
  const brand = await client.getOptional("/gateway/brand");
  const hardware = await client.getOptional("/gateway/versionHardware");
  const systemType = await client.getOptional("/system/type");
  const heatPumpType = await client.getOptional("/heatSources/hs1/heatPumpType");
  const basicInfo = await client.getOptional("/system/basicInfo");

  const metricsFound: string[] = [];
  const metricsMissing: string[] = [];
  for (const { id, path } of METRICS) {
    const resource = await client.getOptional(path);
    (resource ? metricsFound : metricsMissing).push(id);
  }

  return {
    gatewayId: basicInfo?.gatewayId || login,
    brand: text(brand),
    firmware: text(firmware) ?? "?",
    hardware: text(hardware),
    apiVersion: null,
    systemType: text(systemType),
    heatPumpType: text(heatPumpType),
    productName: productName(basicInfo),
    metricsFound,
    metricsMissing,
  };
}
