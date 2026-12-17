import { HOUR, distanceKm, makeLand, newBoat, sail } from "./sim.js";
import { PAST_DAYS, getConditions } from "./weather.js";
import { isNight, makeObserver, makePlaces, offshore } from "./places.js";

const DAY = 24 * HOUR;
const KEY = "paper-boat";
const $ = (id) => document.getElementById(id);
const now = () => Math.floor(Date.now() / 1000);

const map = L.map("map", { worldCopyJump: true }).setView([15, 60], 3);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 18,
  attribution: "&copy; OpenStreetMap contributors",
}).addTo(map);
const layer = L.layerGroup().addTo(map);

let land, describe, observe, boat, chosen, busy = false;

const say = (text) => ($("status").textContent = text);

function marker(point, emoji) {
  return L.marker(point, { icon: L.divIcon({ className: "pin", html: emoji, iconSize: [32, 32] }) });
}

// Keep lines from jumping across the whole map at the date line.
function unwrap(points) {
  let prev;
  return points.map(([lat, lon]) => {
    if (prev !== undefined) lon += Math.round((prev - lon) / 360) * 360;
    prev = lon;
    return [lat, lon];
  });
}

function choose(lat, lon) {
  if (boat) return;
  const { point, carriedKm } = land.launchPoint(lat, L.latLng(lat, lon).wrap().lng);
  chosen = point;
  layer.clearLayers();
  marker(point, "⛵").addTo(layer);
  map.setView(point, 8);
  $("launch").disabled = false;
  say(carriedKm > 1
    ? `Your boat will be carried ${Math.round(carriedKm)} km to the sea and launched here.`
    : "Your boat will be launched here.");
}

function draw() {
  layer.clearLayers();
  const path = unwrap([...boat.trail, [boat.lat, boat.lon]]);
  L.polyline(path, { color: "#1d5c8f", weight: 3 }).addTo(layer);
  marker(path[0], "📍").addTo(layer);
  const here = marker(path.at(-1), boat.status === "beached" ? "🏝️" : "⛵").addTo(layer);

  const days = Math.floor((boat.time - boat.launchTime) / DAY);
  $("title").textContent = boat.name;
  $("note").textContent = boat.note;
  $("day").textContent = days;
  $("travelled").textContent = `${Math.round(boat.distanceKm)} km`;
  $("from").textContent = `${Math.round(distanceKm(boat.start, [boat.lat, boat.lon]))} km`;
  $("log").replaceChildren(...[...boat.log].reverse().map(({ time, text }) => {
    const li = document.createElement("li");
    li.textContent = `Day ${Math.floor((time - boat.launchTime) / DAY)}: ${text}`;
    return li;
  }));
  $("peek").hidden = boat.status !== "adrift";
  return { path, here };
}

// A line about where the boat is and what it feels like there right now.
async function showNow(b) {
  if (!describe) return;
  const place = describe(b.lat, b.lon);
  const where = `In ${place.sea === "open water" ? "open water" : `the ${place.sea}`}, ${offshore(place)}.`;
  $("now").textContent = where;
  if (b.status !== "adrift") return;
  const c = await getConditions(b.lat, b.lon, now());
  $("now").textContent = `${where} It is ${isNight(now(), b.lon) ? "night" : "day"} there, ` +
    `wind ${Math.round(c.wind)} km/h, current ${c.current.toFixed(1)} km/h.`;
}

async function update() {
  if (busy || !boat) return;
  busy = true;
  try {
    say("Catching up with your boat…");
    const current = boat;
    // Data only goes back so far; after a very long absence, skip the gap.
    const oldest = now() - (PAST_DAYS - 1) * DAY;
    const from = current.time < oldest
      ? { ...current, time: current.time + Math.ceil((oldest - current.time) / DAY) * DAY }
      : current;
    const result = await sail(from, now(), getConditions, land, observe);
    if (boat !== current) return; // the boat was replaced while we waited
    boat = result;
    localStorage.setItem(KEY, JSON.stringify(boat));
    draw();
    await showNow(boat);
    say(boat.status === "beached"
      ? "Your boat has come ashore."
      : "Adrift. It moves in real time, so come back later.");
  } catch (err) {
    say(err.message);
  } finally {
    busy = false;
  }
}

function showBoat() {
  $("setup").hidden = true;
  $("voyage").hidden = false;
  const { path } = draw();
  map.fitBounds(L.latLngBounds(path), { maxZoom: 8, padding: [40, 40] });
}

$("locate").onclick = () => {
  say("Finding you…");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => choose(coords.latitude, coords.longitude),
    () => say("Couldn't get your location. Click the map where you want to launch."),
    { timeout: 10000 },
  );
};

map.on("click", ({ latlng }) => land && choose(latlng.lat, latlng.lng));

$("launch-form").onsubmit = async (e) => {
  e.preventDefault();
  if (!chosen) return;
  const daysAgo = Number($("when").value);
  boat = newBoat({
    name: $("name").value.trim() || "Little Boat",
    note: $("message").value.trim(),
    point: chosen,
    time: now() - daysAgo * DAY,
  });
  showBoat();
  await update();
  map.fitBounds(L.latLngBounds(draw().path), { maxZoom: 8, padding: [40, 40] });
};

$("peek").onclick = async () => {
  if (busy) return;
  busy = true;
  try {
    say("Reading the forecast…");
    const future = await sail(boat, boat.time + 7 * DAY, getConditions, land);
    const { here } = draw();
    const path = unwrap([[boat.lat, boat.lon], ...future.trail.filter((p) => p[2] > boat.time), [future.lat, future.lon]]);
    const shift = here.getLatLng().lng - path[0][1];
    const line = L.polyline(path.map(([a, o]) => [a, o + shift]), { color: "#d9622b", dashArray: "6 8" }).addTo(layer);
    map.fitBounds(line.getBounds(), { maxZoom: 9, padding: [60, 60] });
    say(future.status === "beached"
      ? "The forecast has it washing ashore within a week."
      : "Dashed line: a guess at the next 7 days.");
  } catch (err) {
    say(err.message);
  } finally {
    busy = false;
  }
};

$("reset").onclick = () => {
  if (!confirm(`Let ${boat.name} go for good and fold a new boat?`)) return;
  localStorage.removeItem(KEY);
  location.reload();
};

try {
  const res = await fetch("data/land.geojson");
  if (!res.ok) throw new Error();
  land = makeLand(await res.json());
  try {
    const places = await fetch("data/places.json");
    describe = makePlaces(await places.json());
    observe = makeObserver(describe);
  } catch {
    // The boat still sails without place names.
  }
  try {
    boat = JSON.parse(localStorage.getItem(KEY));
  } catch {
    boat = null;
  }
  if (boat) {
    showBoat();
    await update();
    map.fitBounds(L.latLngBounds(draw().path), { maxZoom: 8, padding: [40, 40] });
    setInterval(update, 10 * 60 * 1000);
  } else {
    $("locate").disabled = false;
    say("Use your location, or click the map.");
  }
} catch {
  say("Couldn't load the coastline data. Start the page with the command in README.md.");
}
