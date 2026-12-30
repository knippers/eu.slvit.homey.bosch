import type Homey from "homey/lib/Homey";
import { SavedGateway } from "./types";

const KEY = "gateways";

type Gateways = { [gatewayId: string]: SavedGateway };

function all(homey: Homey): Gateways {
  return { ...(homey.settings.get(KEY) as Gateways | null) };
}

export function getGateway(homey: Homey, id: string): SavedGateway | null {
  return all(homey)[id] ?? null;
}

export function saveGateway(homey: Homey, id: string, gateway: SavedGateway) {
  homey.settings.set(KEY, { ...all(homey), [id]: gateway });
}

export function removeGateway(homey: Homey, id: string) {
  const gateways = all(homey);
  delete gateways[id];
  homey.settings.set(KEY, gateways);
}
