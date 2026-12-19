import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOUR, distanceKm, drift, makeLand, move, newBoat, sail } from "./sim.js";
import { isNight, makeObserver, makePlaces } from "./places.js";
import { fromHash, toHash } from "./share.js";
import { idFromHash, isBoat, makeCloud } from "./cloud.js";

const land = makeLand(JSON.parse(readFileSync(new URL("./data/land.geojson", import.meta.url))));
const calm = { isLand: () => false };

// Wind from the north pushes south; current flows toward its direction.
let [km, bearing] = drift({ wind: 100, windDir: 0 });
assert.ok(Math.abs(km - 3) < 1e-9 && Math.abs(Math.abs(bearing) - 180) < 1e-9);
[km, bearing] = drift({ current: 2, currentDir: 90 });
assert.ok(Math.abs(km - 2) < 1e-9 && Math.abs(bearing - 90) < 1e-9);

assert.ok(move(0, 179.99, 10, 90)[1] < -179, "wraps at the date line");

assert.ok(land.isLand(51.0, 10.0), "central Germany is land");
assert.ok(!land.isLand(0, -30), "mid Atlantic is water");

// An inland place is carried to open water near the nearest coast.
const { point, carriedKm } = land.launchPoint(46.8, 2.5);
assert.ok(!land.isLand(...point) && carriedKm > 100);

const east = async () => ({ current: 2, currentDir: 90 });
const boat = newBoat({ name: "T", note: "", point: [0, -30], time: 0 });
const sailed = await sail(boat, 48 * HOUR, east, calm);
assert.equal(sailed.time, 48 * HOUR);
assert.ok(Math.abs(distanceKm([0, -30], [sailed.lat, sailed.lon]) - 96) < 1);
assert.equal(boat.time, 0, "the original is not changed");

// Sailing in two visits gives the same result as one.
const twice = await sail(await sail(boat, 20 * HOUR, east, calm), 48 * HOUR, east, calm);
assert.deepEqual(twice, sailed);

// A new boat is kept off the coast; an older one washes ashore.
const wall = { isLand: (lat, lon) => lon > -29.9 };
assert.equal((await sail(boat, 168 * HOUR, east, wall)).status, "adrift");
assert.equal((await sail(boat, 200 * HOUR, east, wall)).status, "beached");

const describe = makePlaces(JSON.parse(readFileSync(new URL("./data/places.json", import.meta.url))));
const mid = describe(15, 65);
assert.equal(mid.sea, "Arabian Sea");
assert.ok(mid.country && mid.km > 100);
assert.ok(isNight(0, 0) && !isNight(12 * HOUR, 0));

const observe = makeObserver(describe);
const start = newBoat({ name: "T", note: "", point: [15, 65], time: 0 });
const open = { isLand: () => false };
const once = await sail(start, 240 * HOUR, east, open, observe);
const texts = once.log.map((l) => l.text);
assert.equal(texts.filter((t) => t.startsWith("Drifting in the Arabian Sea")).length, 1);
assert.ok(texts.includes("Out of sight of land for the first time."));
assert.ok(texts.some((t) => t.startsWith("Still in the")), "weekly report");
const split = await sail(await sail(start, 100 * HOUR, east, open, observe), 240 * HOUR, east, open, observe);
assert.deepEqual(split, once);

const sent = { name: "A & B", note: "hi #1\nbye", start: [-12.3456, 45.6789], launchTime: 1000 };
assert.deepEqual(fromHash(toHash(sent)), { name: sent.name, note: sent.note, point: sent.start, time: 1000 });
for (const bad of ["", "#lat=1", "#lat=x&lon=1&t=5", "#lat=1&lon=999&t=5", "#lat=1&lon=1&t=9999999999"]) {
  assert.equal(fromHash(bad), null, bad);
}

assert.equal(idFromHash("#b=123e4567-e89b-12d3-a456-426614174000"), "123e4567-e89b-12d3-a456-426614174000");
assert.equal(idFromHash("#b=nope"), null);
assert.ok(isBoat(sailed));
assert.ok(!isBoat(null) && !isBoat({ ...sailed, lat: "1" }) && !isBoat({ ...sailed, log: [null] }));
const failing = makeCloud({ rpc: async () => ({ error: { message: "user_limit" } }) });
await assert.rejects(failing.create({}), /already have 5/);

console.log("All tests passed.");
