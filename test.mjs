import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOUR, distanceKm, drift, makeLand, move, newBoat, sail } from "./sim.js";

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

console.log("All tests passed.");
