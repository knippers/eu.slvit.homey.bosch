import { Counters, cop } from "./daily-cop";
import { Resource } from "./types";

type Value = number | string | boolean | null;
export type Values = { [capability: string]: Value };

export interface Metric {
  /** Name used on the pairing page and in logs. */
  id: string;
  /** Path in Bosch's API reference (K 40 RF | MX400 Open Local API v16.00.01). */
  path: string;
  capabilities: string[];
  read(resource: Resource): Values;
}

/**
 * A number, or null when the gateway reports a special state instead, such as
 * -32768 for a missing sensor. Some resources report that code divided by 10.
 */
export function readNumber(resource: Resource): number | null {
  const value = Number(resource.value);
  if (typeof resource.value !== "number" || !Number.isFinite(value)) return null;
  const special = (resource.state ?? []).some((state) =>
    Object.values(state).some((code) => value === code || value === code / 10)
  );
  return special ? null : value;
}

function readTemperature(resource: Resource): number | null {
  const value = readNumber(resource);
  // The reference shows special codes that its own state list spells wrong.
  return value !== null && value > -100 && value < 200 ? value : null;
}

/** Turns [{ compressor: 14 }, { eheater: 2 }] into one object. */
function readCounters(resource: Resource): { [name: string]: number } {
  const counters: { [name: string]: number } = {};
  for (const item of resource.values ?? []) {
    if (!item || typeof item !== "object") continue;
    for (const [name, value] of Object.entries(item)) {
      if (typeof value === "number") counters[name] = value;
    }
  }
  return counters;
}

/** Electricity used: compressor and electric heater together, in kWh. */
function readUsed(resource: Resource): number | null {
  const { compressor, eheater, electricity } = readCounters(resource);
  if (compressor === undefined && eheater === undefined) {
    return electricity ?? null;
  }
  return (compressor ?? 0) + (eheater ?? 0);
}

function temperature(id: string, path: string, capability: string): Metric {
  return {
    id,
    path,
    capabilities: [capability],
    read: (resource) => ({ [capability]: readTemperature(resource) }),
  };
}

function number(
  id: string,
  path: string,
  capability: string
): Metric {
  return {
    id,
    path,
    capabilities: [capability],
    read: (resource) => ({ [capability]: readNumber(resource) }),
  };
}

/** Heat and electricity since installation, or null when one is missing. */
export function readEnergy(resource: Resource): Counters | null {
  const heat = readCounters(resource).outputProduced;
  const used = readUsed(resource);
  return heat === undefined || used === null ? null : { heat, used };
}

function readCop(resource: Resource): number | null {
  const energy = readEnergy(resource);
  return energy && cop(energy);
}

export const METRICS: Metric[] = [
  // The gateway has no total, so addTotalPower() adds the electric heater.
  number("compressor_power", "/heatSources/compressor/powerElecActual", "measure_power"),
  {
    id: "energy_total",
    path: "/heatSources/emon/totalConsumption",
    capabilities: ["meter_power", "bosch_heat_produced"],
    read: (resource) => ({
      meter_power: readUsed(resource),
      bosch_heat_produced: readCounters(resource).outputProduced ?? null,
    }),
  },
  temperature("outdoor_temperature", "/system/sensors/temperatures/outdoor_t1", "measure_temperature.outdoor"),
  temperature("room_temperature", "/heatingCircuits/hc1/roomtemperature", "measure_temperature"),
  temperature("room_setpoint", "/heatingCircuits/hc1/currentRoomSetpoint", "target_temperature"),
  temperature("hot_water_temperature", "/dhwCircuits/dhw1/actualTemp", "measure_temperature.hot_water"),
  temperature("hot_water_setpoint", "/dhwCircuits/dhw1/currentSetpoint", "target_temperature.hot_water"),
  {
    id: "operating_mode",
    path: "/heatSources/hs1/refrigerant/status",
    capabilities: ["bosch_operating_mode"],
    read: ({ value }) => ({
      bosch_operating_mode: typeof value === "string" && value ? value : null,
    }),
  },
  number("compressor_speed", "/heatSources/hs1/refrigerant/compressorActualSpeed", "bosch_compressor_speed"),
  number("heater_power", "/heatSources/eHeater/powerElecActual", "measure_power.heater"),
  // /heatSources/actualSupplyTemperature read colder than the return water.
  temperature("flow_temperature", "/heatSources/hs1/supplyFlowCondenserTemp", "measure_temperature.flow"),
  temperature("flow_setpoint", "/heatSources/currentSupplySetpoint", "measure_temperature.flow_setpoint"),
  temperature("return_temperature", "/heatSources/returnTemperature", "measure_temperature.return"),
  number("system_pressure", "/heatSources/systemPressure", "bosch_system_pressure"),
  {
    id: "faults",
    path: "/notifications",
    capabilities: ["alarm_generic"],
    read: ({ values }) => ({ alarm_generic: (values ?? []).length > 0 }),
  },
  {
    // The device calculates the COP of today, which needs the start of the day.
    id: "energy_heating",
    path: "/heatSources/emon/chConsumption",
    capabilities: ["bosch_cop.today", "bosch_cop.heating"],
    read: (resource) => ({ "bosch_cop.heating": readCop(resource) }),
  },
];

/** Adds the electric heater to the compressor power, for Homey Energy. */
export function addTotalPower(values: Values) {
  const heater = values["measure_power.heater"];
  if (typeof values.measure_power === "number" && typeof heater === "number") {
    values.measure_power += heater;
  }
}

/** Capabilities for the metrics that an appliance offers, in driver order. */
export function capabilitiesFor(metricIds: string[], all: string[]): string[] {
  const offered = METRICS.filter(({ id }) => metricIds.includes(id)).flatMap(
    (metric) => metric.capabilities
  );
  return all.filter((capability) => offered.includes(capability));
}
