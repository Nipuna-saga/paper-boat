// Which sea a boat is in, what land is nearest, and what is worth writing in the log.
import { HOUR, distanceKm, makeLand } from "./sim.js";

const FAR_FROM_SHORE_KM = 40;
const HOME_MARKS = [2000, 1000, 500, 250, 100];

export function makePlaces({ seas, countries }) {
  const shape = (f) => ({ name: f.name, ...makeLand({ features: [f] }) });
  const seaShapes = seas.map(shape);
  const countryShapes = countries.map(shape);

  return function describe(lat, lon) {
    const sea = seaShapes.find((s) => s.isLand(lat, lon))?.name ?? "open water";
    let country = null;
    let km = Infinity;
    for (const c of countryShapes) {
      const d = distanceKm([lat, lon], c.nearestCoast(lat, lon));
      if (d < km) [country, km] = [c.name, d];
    }
    return { sea, country, km };
  };
}

// Rough local time from longitude alone.
export function isNight(time, lon) {
  const hour = (((time / HOUR + lon / 15) % 24) + 24) % 24;
  return hour < 6 || hour >= 19;
}

export function offshore({ country, km }) {
  if (km > 1500) return "nothing but water for more than 1,500 km";
  return `${Math.round(km)} km off ${country}`;
}

// Returns an observer for sail(). What has been seen is kept on the boat.
export function makeObserver(describe) {
  return function observe(boat, note) {
    const place = describe(boat.lat, boat.lon);
    boat.seas ??= [];
    boat.countries ??= [];
    boat.homeMark ??= 0;
    boat.lastReport ??= boat.launchTime;

    if (boat.status === "beached") {
      note(`Came to rest in or near ${place.country}.`);
      return;
    }
    let reported = false;
    if (!boat.seas.includes(place.sea) && place.sea !== "open water") {
      boat.seas.push(place.sea);
      note(`Drifting in the ${place.sea}, ${offshore(place)}.`);
      reported = true;
    }
    if (place.km <= 1500 && !boat.countries.includes(place.country)) {
      boat.countries.push(place.country);
      if (!reported) note(`Passing ${place.country}, ${Math.round(place.km)} km away.`);
      reported = true;
    }
    if (!boat.farFromShore && place.km > FAR_FROM_SHORE_KM) {
      boat.farFromShore = true;
      note("Out of sight of land for the first time.");
    }
    if (boat.farFromShore && !boat.firstNight && isNight(boat.time, boat.lon)) {
      boat.firstNight = true;
      note("First night alone on the open sea.");
    }
    const fromHome = distanceKm(boat.start, [boat.lat, boat.lon]);
    const mark = HOME_MARKS.find((m) => fromHome >= m) ?? 0;
    if (mark > boat.homeMark) {
      boat.homeMark = mark;
      note(`Now more than ${mark} km from home.`);
    }
    // A weekly postcard when nothing new has turned up.
    if (reported) boat.lastReport = boat.time;
    else if (boat.time - boat.lastReport >= 7 * 24 * HOUR) {
      boat.lastReport = boat.time;
      note(`Still in the ${place.sea}, ${offshore(place)}.`);
    }
  };
}
