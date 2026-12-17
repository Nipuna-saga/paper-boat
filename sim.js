// Drift simulation: no DOM or network here, so it can be tested with Node.

export const HOUR = 3600;
const DAY = 24 * HOUR;
const KM_PER_DEG = 111.32;
const WIND_LEEWAY = 0.03; // a small floating thing moves at about 3% of wind speed
const SHELTER_HOURS = 7 * 24; // a new boat is helped away from the coast for its first week
const NUDGE_KM = 1.5; // extra push out to sea per hour during that week
const NUDGE_WITHIN_KM = 80;
const rad = (d) => (d * Math.PI) / 180;
const wrapLon = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

export function distanceKm([lat1, lon1], [lat2, lon2]) {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Bearing is in degrees clockwise from north.
export function move(lat, lon, km, bearing) {
  const newLat = Math.max(-89, Math.min(89, lat + (km * Math.cos(rad(bearing))) / KM_PER_DEG));
  const newLon = lon + (km * Math.sin(rad(bearing))) / (KM_PER_DEG * Math.cos(rad(lat)));
  return [newLat, wrapLon(newLon)];
}

export function makeLand(geojson) {
  const polygons = [];
  for (const { geometry } of geojson.features) {
    const list = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const rings of list) {
      const lons = rings[0].map((p) => p[0]);
      const lats = rings[0].map((p) => p[1]);
      polygons.push({
        rings,
        box: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
      });
    }
  }

  function inRing(lon, lat, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function isLand(lat, lon) {
    return polygons.some(
      ({ rings, box }) =>
        lon >= box[0] && lat >= box[1] && lon <= box[2] && lat <= box[3] &&
        inRing(lon, lat, rings[0]) &&
        !rings.slice(1).some((hole) => inRing(lon, lat, hole)),
    );
  }

  function nearestCoast(lat, lon) {
    const k = Math.cos(rad(lat));
    let best = null;
    let bestD = Infinity;
    for (const { rings } of polygons) {
      for (const ring of rings) {
        for (let i = 1; i < ring.length; i++) {
          const [a, b] = [ring[i - 1], ring[i]];
          // Skip the artificial edges where the map is cut at the date line.
          if (Math.abs(a[0]) > 179.99 && Math.abs(b[0]) > 179.99) continue;
          const ax = wrapLon(a[0] - lon) * k, ay = a[1] - lat;
          const dx = wrapLon(b[0] - a[0]) * k, dy = b[1] - a[1];
          const len = dx * dx + dy * dy;
          const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
          const x = ax + t * dx, y = ay + t * dy;
          if (x * x + y * y < bestD) {
            bestD = x * x + y * y;
            best = [lat + y, wrapLon(lon + x / k)];
          }
        }
      }
    }
    return best;
  }

  // The closest stretch of open water to a place, a little way off the coast.
  function launchPoint(lat, lon) {
    const onLand = isLand(lat, lon);
    const coast = nearestCoast(lat, lon);
    // Already at sea and well clear of the shore: launch right there.
    if (!onLand && distanceKm([lat, lon], coast) > 12) return { point: [lat, lon], carriedKm: 0 };
    for (const offshore of [15, 10, 6, 3, 1]) {
      let best = null;
      let bestClear = 0;
      for (let bearing = 0; bearing < 360; bearing += 15) {
        const p = move(coast[0], coast[1], offshore, bearing);
        if (isLand(...p)) continue;
        const clear = distanceKm(p, nearestCoast(...p));
        if (clear > bestClear) [best, bestClear] = [p, clear];
      }
      if (best) return { point: best, carriedKm: onLand ? distanceKm([lat, lon], coast) : 0 };
    }
    return { point: coast, carriedKm: onLand ? distanceKm([lat, lon], coast) : 0 };
  }

  return { isLand, nearestCoast, launchPoint };
}

export function newBoat({ name, note, point, time }) {
  return {
    name,
    note,
    start: point,
    lat: point[0],
    lon: point[1],
    launchTime: time,
    time,
    distanceKm: 0,
    status: "adrift",
    trail: [[point[0], point[1], time]],
    log: [{ time, text: `${name} was set on the water.` }],
    milestone: 0,
    lastStorm: 0,
  };
}

// Where one hour of current plus wind would take the boat: [km, bearing].
// Current direction is where the water flows to; wind direction is where it blows from.
export function drift({ current = 0, currentDir = 0, wind = 0, windDir = 0 }) {
  const to = rad(windDir + 180);
  const east = current * Math.sin(rad(currentDir)) + WIND_LEEWAY * wind * Math.sin(to);
  const north = current * Math.cos(rad(currentDir)) + WIND_LEEWAY * wind * Math.cos(to);
  return [Math.hypot(east, north), (Math.atan2(east, north) * 180) / Math.PI];
}

// Advance a boat hour by hour. getConditions(lat, lon, time) returns speeds in km/h.
export async function sail(boat, until, getConditions, land, observe) {
  const b = structuredClone(boat);
  const note = (text) => b.log.push({ time: b.time, text });

  while (b.status === "adrift" && b.time + HOUR <= until) {
    const c = await getConditions(b.lat, b.lon, b.time);
    const [km, bearing] = drift(c);
    let next = move(b.lat, b.lon, km, bearing);
    b.time += HOUR;

    const coast = b.time - b.launchTime <= SHELTER_HOURS * HOUR && land.nearestCoast?.(b.lat, b.lon);
    if (coast && distanceKm(coast, [b.lat, b.lon]) < NUDGE_WITHIN_KM) {
      const toSea = (Math.atan2((b.lon - coast[1]) * Math.cos(rad(b.lat)), b.lat - coast[0]) * 180) / Math.PI;
      next = move(...next, NUDGE_KM, toSea);
    }

    if (land.isLand(...next)) {
      if (b.time - b.launchTime <= SHELTER_HOURS * HOUR) {
        next = [45, -45, 90, -90, 135, -135, 180]
          .map((turn) => move(b.lat, b.lon, Math.max(km, 1), bearing + turn))
          .find((p) => !land.isLand(...p)) ?? [b.lat, b.lon];
      } else {
        b.status = "beached";
        note(`${b.name} washed ashore after ${Math.round((b.time - b.launchTime) / DAY)} days.`);
        b.trail.push([b.lat, b.lon, b.time]);
        observe?.(b, note);
        break;
      }
    }

    const moved = distanceKm([b.lat, b.lon], next);
    if (b.lat !== 0 && Math.sign(next[0]) !== Math.sign(b.lat)) note(`${b.name} crossed the equator.`);
    b.distanceKm += moved;
    [b.lat, b.lon] = next;

    const milestone = [2000, 1000, 500, 250, 100, 25].find((m) => b.distanceKm >= m) ?? 0;
    if (milestone > b.milestone) {
      b.milestone = milestone;
      note(`${milestone} km travelled.`);
    } else if (b.distanceKm >= b.milestone + 2000 && b.milestone >= 2000) {
      b.milestone += 1000;
      note(`${b.milestone} km travelled.`);
    }
    if (c.wind >= 45 && b.time - b.lastStorm > 2 * DAY) {
      b.lastStorm = b.time;
      note(`Rough weather: wind of ${Math.round(c.wind)} km/h.`);
    }
    if ((b.time - b.launchTime) % (6 * HOUR) === 0) {
      b.trail.push([b.lat, b.lon, b.time]);
      observe?.(b, note);
    }
  }
  return b;
}
