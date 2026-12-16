// Real ocean current and wind from Open-Meteo (free, no key).
import { HOUR, distanceKm } from "./sim.js";

export const PAST_DAYS = 92;
const MAX_AGE_MS = 30 * 60 * 1000;
const REUSE_KM = 50;
const cache = [];

async function getHourly(base, lat, lon, fields) {
  const url = `${base}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=${fields}` +
    `&past_days=${PAST_DAYS}&forecast_days=8&timeformat=unixtime`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`The weather service answered ${res.status}. Try again in a minute.`);
  return (await res.json()).hourly;
}

async function load(lat, lon) {
  const hit = cache.find((e) => Date.now() - e.at < MAX_AGE_MS && distanceKm(e.point, [lat, lon]) < REUSE_KM);
  if (hit) return hit;
  const [sea, air] = await Promise.all([
    getHourly("https://marine-api.open-meteo.com/v1/marine", lat, lon, "ocean_current_velocity,ocean_current_direction"),
    getHourly("https://api.open-meteo.com/v1/forecast", lat, lon, "wind_speed_10m,wind_direction_10m"),
  ]);
  const entry = { at: Date.now(), point: [lat, lon], sea, air };
  cache.push(entry);
  return entry;
}

function valueAt(hourly, field, time) {
  const i = Math.floor((time - hourly.time[0]) / HOUR);
  return hourly[field][Math.max(0, Math.min(hourly.time.length - 1, i))] ?? 0;
}

export async function getConditions(lat, lon, time) {
  const { sea, air } = await load(lat, lon);
  return {
    current: valueAt(sea, "ocean_current_velocity", time),
    currentDir: valueAt(sea, "ocean_current_direction", time),
    wind: valueAt(air, "wind_speed_10m", time),
    windDir: valueAt(air, "wind_direction_10m", time),
  };
}
