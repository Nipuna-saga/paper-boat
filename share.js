// A boat's launch, packed into a link. No server: whoever opens it replays the voyage.
export function toHash({ name, note, start, launchTime }) {
  return "#" + new URLSearchParams({
    name, note,
    lat: start[0].toFixed(4),
    lon: start[1].toFixed(4),
    t: String(launchTime),
  });
}

// Returns null unless the link describes a believable launch.
export function fromHash(hash) {
  const q = new URLSearchParams(hash.slice(1));
  if (!["lat", "lon", "t"].every((k) => q.get(k))) return null;
  const [lat, lon, time] = ["lat", "lon", "t"].map((k) => Number(q.get(k)));
  if (!(Math.abs(lat) <= 89 && Math.abs(lon) <= 180 && time > 0 && time <= Date.now() / 1000)) return null;
  return {
    name: (q.get("name") || "Little Boat").slice(0, 30),
    note: (q.get("note") || "").slice(0, 200),
    point: [lat, lon],
    time,
  };
}
