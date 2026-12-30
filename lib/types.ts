/** A resource as returned by the K 40 RF data API (port 9443). */
export interface Resource {
  id: string;
  type: string;
  writeable?: 0 | 1;
  value?: string | number;
  values?: unknown[];
  unitOfMeasure?: string;
  /** Special values, e.g. [{ open: -32768 }] when no sensor is connected. */
  state?: { [name: string]: number }[];
  gatewayId?: string;
}

export interface TokenInfo {
  token_id: string;
  client_name: string;
  created_at: number;
}

/** What the pairing page sends when the user presses Connect. */
export interface PairInput {
  host: string;
  login: string;
  password: string;
}

/** Saved in the app settings under "gateways", keyed by gateway ID. */
export interface SavedGateway {
  host: string;
  login: string;
  token: string;
}

/** A module found on the network. */
export interface DiscoveredModule {
  id: string;
  name: string;
  address: string;
  apiVersion: string | null;
}

/** Shown on the pairing page after a successful connection. */
export interface GatewayInfo {
  gatewayId: string;
  brand: string | null;
  firmware: string;
  hardware: string | null;
  /** The version the module announces on the network, if Homey found it. */
  apiVersion: string | null;
  systemType: string | null;
  heatPumpType: string | null;
  productName: string | null;
  metricsFound: string[];
  metricsMissing: string[];
}
