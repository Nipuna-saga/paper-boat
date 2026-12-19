import { HOUR, distanceKm, makeLand, newBoat, sail } from "./sim.js";
import { PAST_DAYS, getConditions } from "./weather.js";
import { isNight, makeObserver, makePlaces, offshore } from "./places.js";
import { fromHash, toHash } from "./share.js";
import { idFromHash, isBoat, loadCloud } from "./cloud.js";
import { SUPABASE } from "./config.js";

const DAY = 24 * HOUR;
const KEY = "paper-boat";
const $ = (id) => document.getElementById(id);
const now = () => Math.floor(Date.now() / 1000);
const shared = fromHash(location.hash); // a launch packed into a link
const linkedId = idFromHash(location.hash); // a saved boat
let viewing = Boolean(shared); // looking at someone else's boat: never save it
const BOAT = `<svg class="boat" viewBox="0 0 40 32" aria-label="paper boat">
  <path d="M20 2 31 20H9Z" fill="#fff"/><path d="M20 2v18H9Z" fill="#ffe3a3"/>
  <path d="M1 18h38l-8 13H9Z" fill="#ff8a5c"/>
  <circle cx="15" cy="23" r="1.8" fill="#2b2440" stroke="none"/><circle cx="25" cy="23" r="1.8" fill="#2b2440" stroke="none"/>
  <path d="M17 26q3 3 6 0" fill="none"/></svg>`;

const map = L.map("map", { worldCopyJump: true }).setView([15, 60], 3);
const layer = L.layerGroup().addTo(map);

let land, describe, observe, boat, chosen, cloud, busy = false;

const say = (text) => ($("status").textContent = text);

function marker(point, emoji) {
  return L.marker(point, { icon: L.divIcon({ className: "pin", html: emoji, iconSize: [56, 45] }) });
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
  marker(point, BOAT).addTo(layer);
  map.setView(point, 8);
  $("launch").disabled = false;
  say(carriedKm > 1
    ? `Your boat will be carried ${Math.round(carriedKm)} km to the sea and launched here.`
    : "Your boat will be launched here.");
}

function draw() {
  layer.clearLayers();
  const path = unwrap([...boat.trail, [boat.lat, boat.lon]]);
  L.polyline(path, { color: "#2b2440", weight: 4, dashArray: "1 9" }).addTo(layer);
  marker(path[0], "📍").addTo(layer);
  const here = marker(path.at(-1), boat.status === "beached" ? "🏝️" : BOAT).addTo(layer);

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

// What others may see: everything except the secret that allows changes.
const publicState = ({ cloud: _, ...state }) => state;

async function saveOnline() {
  if (!cloud || !boat.cloud) return;
  try {
    await cloud.update(boat.cloud.id, publicState(boat));
  } catch {
    // It is safe in this browser; the next visit tries again.
  }
}

// A short link to the saved boat when signed in; otherwise a replay link.
async function boatLink() {
  const base = location.origin + location.pathname;
  const replay = (why) => ({ url: base + toHash(boat), why });
  if (!cloud) return replay("");
  try {
    if (!(await cloud.signedIn())) return replay("Sign in to save your boat and get a lasting link.");
    // Save the latest state. If the saved copy isn't there, or isn't ours, make a new one.
    if (boat.cloud && !(await cloud.update(boat.cloud.id, publicState(boat)))) delete boat.cloud;
    if (!boat.cloud) boat.cloud = { id: await cloud.create(publicState(boat)) };
    localStorage.setItem(KEY, JSON.stringify(boat));
    await showAccount();
    return { url: `${base}#b=${boat.cloud.id}`, why: "" };
  } catch (err) {
    return replay(err.message);
  }
}

// Sign-in buttons, or the list of saved boats.
async function showAccount() {
  if (!cloud) return;
  const signedIn = await cloud.signedIn();
  $("account").hidden = false;
  $("signed-out").hidden = signedIn;
  $("signed-in").hidden = !signedIn;
  if (!signedIn) return;
  const boats = await cloud.list().catch(() => []);
  $("saved").replaceChildren(...boats.map(({ id, name }) => {
    const li = document.createElement("li");
    const link = document.createElement("a");
    link.href = `#b=${id}`;
    link.textContent = name || "Little Boat";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "quiet";
    remove.textContent = "Delete";
    remove.onclick = async () => {
      if (!confirm(`Delete the saved copy of ${link.textContent}? Its link will stop working.`)) return;
      await cloud.remove(id).catch((err) => say(err.message));
      if (boat?.cloud?.id === id && !viewing) {
        delete boat.cloud;
        localStorage.setItem(KEY, JSON.stringify(boat));
      }
      await showAccount();
    };
    li.append(link, remove);
    return li;
  }));
}

for (const provider of ["google", "github"]) {
  $(provider).onclick = () =>
    cloud.signIn(provider, location.origin + location.pathname).catch((err) => say(err.message));
}

$("signout").onclick = async () => {
  await cloud.signOut();
  await showAccount();
};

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
    if (!viewing) {
      localStorage.setItem(KEY, JSON.stringify(boat));
      await saveOnline();
    }
    draw();
    await showNow(boat);
    say(boat.status === "beached"
      ? "Your boat has come ashore."
      : "Adrift. It moves in real time, so come back later.");
  } catch (err) {
    // fetch() reports network trouble as a TypeError with an unhelpful message.
    say(err instanceof TypeError ? "Couldn't reach the weather service. Reload to try again." : err.message);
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

// The welcome note opens on a first visit, and from "What's this?".
$("about-open").onclick = () => $("about").showModal();
$("about").onclose = () => localStorage.setItem("paper-boat-welcomed", "yes");
if (!localStorage.getItem("paper-boat-welcomed")) $("about").showModal();

// Hiding the panel gives the whole screen to the map.
$("menu").onclick = () => {
  const hidden = ($("panel").hidden = !$("panel").hidden);
  $("menu").textContent = hidden ? "Show menu" : "Hide menu";
  $("menu").setAttribute("aria-expanded", String(!hidden));
  map.invalidateSize();
};

$("locate").onclick = () => {
  say("Finding you…");
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => choose(coords.latitude, coords.longitude),
    () => say("Couldn't get your location. Click the map where you want to launch."),
    { timeout: 10000 },
  );
};

map.on("click", ({ latlng }) => land && choose(latlng.lat, latlng.lng));

// Plays the folding animation over the map.
async function fold() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  $("fold").hidden = false;
  await new Promise((done) => setTimeout(done, 2600));
  $("fold").hidden = true;
}

$("launch-form").onsubmit = async (e) => {
  e.preventDefault();
  if (!chosen) return;
  $("launch").disabled = true;
  await fold();
  const daysAgo = Number($("when").value);
  boat = newBoat({
    name: $("name").value.trim() || "Little Boat",
    note: $("message").value.trim(),
    point: chosen,
    time: now() - daysAgo * DAY,
  });
  showBoat();
  await follow();
};

async function follow() {
  await update();
  map.fitBounds(L.latLngBounds(draw().path), { maxZoom: 8, padding: [40, 40] });
  setInterval(update, 10 * 60 * 1000);
}

$("share").onclick = async () => {
  const { url, why } = await boatLink();
  try {
    await navigator.clipboard.writeText(url);
    say(`Link copied. Anyone with it can see your note and launch point. ${why}`);
  } catch {
    prompt(`Copy this link. ${why}`, url);
  }
};

// Opening another boat link in the same tab starts over.
addEventListener("hashchange", () => location.reload());

$("peek").onclick = async () => {
  if (busy) return;
  busy = true;
  try {
    say("Reading the forecast…");
    const future = await sail(boat, boat.time + 7 * DAY, getConditions, land);
    const { here } = draw();
    const path = unwrap([[boat.lat, boat.lon], ...future.trail.filter((p) => p[2] > boat.time), [future.lat, future.lon]]);
    const shift = here.getLatLng().lng - path[0][1];
    const line = L.polyline(path.map(([a, o]) => [a, o + shift]), { color: "#e8457a", weight: 4, dashArray: "8 10" }).addTo(layer);
    map.fitBounds(line.getBounds(), { maxZoom: 9, padding: [60, 60] });
    say(future.status === "beached"
      ? "The forecast has it washing ashore within a week."
      : "Dashed line: a guess at the next 7 days.");
  } catch (err) {
    // fetch() reports network trouble as a TypeError with an unhelpful message.
    say(err instanceof TypeError ? "Couldn't reach the weather service. Reload to try again." : err.message);
  } finally {
    busy = false;
  }
};

$("reset").onclick = () => {
  if (viewing) return location.assign(location.pathname);
  if (!confirm(`Let ${boat.name} go for good and fold a new boat?`)) return;
  localStorage.removeItem(KEY);
  location.reload();
};

try {
  const res = await fetch("data/land.geojson");
  if (!res.ok) throw new Error();
  const coast = await res.json();
  land = makeLand(coast);
  // A flat cartoon map drawn from the same coastline the boat sails by.
  L.geoJSON(coast, {
    interactive: false,
    attribution: "Natural Earth",
    style: { color: "#2b2440", weight: 2.5, fillColor: "#a8db6b", fillOpacity: 1 },
  }).addTo(map).bringToBack();
  try {
    const places = await fetch("data/places.json");
    describe = makePlaces(await places.json());
    observe = makeObserver(describe);
  } catch {
    // The boat still sails without place names.
  }
  let mine = null;
  try {
    mine = JSON.parse(localStorage.getItem(KEY));
  } catch {
    // Nothing usable saved.
  }
  boat = shared ? null : mine;
  cloud = await loadCloud(SUPABASE).catch(() => null); // boats still sail without it
  await showAccount().catch(() => {});
  let missing = false;
  if (linkedId && mine?.cloud?.id !== linkedId) {
    const found = await cloud?.get(linkedId).catch(() => null);
    missing = !isBoat(found);
    boat = missing ? null : found;
    // Your own saved boat on a new device becomes this browser's boat.
    const own = boat && !mine && (await cloud.list().catch(() => [])).some((b) => b.id === linkedId);
    if (own) boat.cloud = { id: linkedId };
    viewing = !own;
  }
  const tooOld = shared && now() - shared.time > (PAST_DAYS - 1) * DAY;
  if (shared && !tooOld) boat = newBoat(shared);
  if (viewing && boat) {
    $("share").hidden = true;
    $("reset").textContent = "Back to my own boat";
  }
  if (boat) {
    showBoat();
    await follow();
  } else if (missing) {
    $("setup").hidden = true;
    say("That boat couldn't be found. Remove the end of the link, from # on, to launch your own.");
  } else if (tooOld) {
    $("setup").hidden = true;
    say("This boat set sail too long ago to replay. Remove the end of the link, from # on, to launch your own.");
  } else {
    $("locate").disabled = false;
    say("Use your location, or click the map.");
  }
} catch {
  say("Couldn't load the coastline data. Start the page with the command in README.md.");
}
