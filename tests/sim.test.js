import test from 'node:test';
import assert from 'node:assert/strict';

import { TOOLS, TILE_TYPE, TERRAIN, INITIAL_FUNDS } from '../src/constants.js';
import {
  createCity,
  applyTool,
  stepSimulation,
  setTaxRate,
  serializeCity,
  deserializeCity,
  getTile,
} from '../src/sim.js';

test('createCity initializes starter hamlet with positive population and budget', () => {
  const city = createCity({ seed: 2026, starter: true });
  assert.equal(city.width, 24);
  assert.equal(city.height, 18);
  assert.equal(city.funds, INITIAL_FUNDS);
  assert.ok(city.metrics.population > 0, 'Starter city should have population');
  assert.ok(city.metrics.commercialJobs > 0, 'Starter city should have jobs');
  assert.ok(city.metrics.roadCount >= 4, 'Starter city should have roads');
});

test('road placement, bridge over water, and bulldoze rules work properly', () => {
  const city = createCity({ seed: 2026, starter: false });

  // Find a water tile and a grass tile
  let waterTile = null;
  let grassTile = null;
  for (let y = 0; y < city.height; y++) {
    for (let x = 0; x < city.width; x++) {
      const t = getTile(city, x, y);
      if (t.terrain === TERRAIN.WATER && !waterTile) waterTile = t;
      if (t.terrain === TERRAIN.GRASS && !grassTile) grassTile = t;
    }
  }

  assert.ok(waterTile, 'Map should contain river water tiles');
  assert.ok(grassTile, 'Map should contain grass tiles');

  // Cannot zone residential on water
  const badZone = applyTool(city, waterTile.x, waterTile.y, TOOLS.RESIDENTIAL);
  assert.equal(badZone.ok, false);

  // Road on water builds a bridge ($60)
  const fundsBefore = city.funds;
  const bridge = applyTool(city, waterTile.x, waterTile.y, TOOLS.ROAD);
  assert.equal(bridge.ok, true);
  assert.equal(waterTile.type, TILE_TYPE.BRIDGE);
  assert.equal(city.funds, fundsBefore - 60);

  // Road on grass builds a road ($15)
  const road = applyTool(city, grassTile.x, grassTile.y, TOOLS.ROAD);
  assert.equal(road.ok, true);
  assert.equal(grassTile.type, TILE_TYPE.ROAD);

  // Bulldoze clears road ($5)
  const doz = applyTool(city, grassTile.x, grassTile.y, TOOLS.BULLDOZE);
  assert.equal(doz.ok, true);
  assert.equal(grassTile.type, TILE_TYPE.EMPTY);
});

test('traffic flows along connected road from residential to workplace', () => {
  const city = createCity({ seed: 2026, starter: false });
  // Make a clean horizontal strip of grass at y = 2, x = 1..5
  for (let x = 1; x <= 5; x++) {
    const t = getTile(city, x, 2);
    t.terrain = TERRAIN.GRASS;
    applyTool(city, x, 2, TOOLS.ROAD);
  }
  const rTile = getTile(city, 1, 1);
  rTile.terrain = TERRAIN.GRASS;
  applyTool(city, 1, 1, TOOLS.RESIDENTIAL);
  rTile.level = 1;

  const iTile = getTile(city, 5, 1);
  iTile.terrain = TERRAIN.GRASS;
  applyTool(city, 5, 1, TOOLS.INDUSTRIAL);
  iTile.level = 1;

  // Step once to recompute fields
  stepSimulation(city, () => 0.5);

  const midRoad = getTile(city, 3, 2);
  assert.ok(midRoad.traffic > 0, `Expected commute traffic on mid road, got ${midRoad.traffic}`);
  assert.equal(rTile.connected, true);
  assert.equal(iTile.connected, true);
});

test('pollution lowers nearby residential happiness while parks improve it', () => {
  const city = createCity({ seed: 2026, starter: false });
  for (let x = 1; x <= 5; x++) {
    getTile(city, x, 4).terrain = TERRAIN.GRASS;
    applyTool(city, x, 4, TOOLS.ROAD);
  }
  const home = getTile(city, 2, 3);
  home.terrain = TERRAIN.GRASS;
  applyTool(city, 2, 3, TOOLS.RESIDENTIAL);
  home.level = 1;

  stepSimulation(city, () => 0.5);
  const baseHappy = home.happiness;

  // Place industrial next door
  const factory = getTile(city, 3, 3);
  factory.terrain = TERRAIN.GRASS;
  applyTool(city, 3, 3, TOOLS.INDUSTRIAL);
  factory.level = 2;
  stepSimulation(city, () => 0.5);
  const pollutedHappy = home.happiness;
  assert.ok(pollutedHappy < baseHappy, `Expected pollution to reduce happiness (${pollutedHappy} < ${baseHappy})`);

  // Place park nearby to mitigate
  const park = getTile(city, 1, 3);
  park.terrain = TERRAIN.GRASS;
  applyTool(city, 1, 3, TOOLS.PARK);
  stepSimulation(city, () => 0.5);
  assert.ok(home.happiness > pollutedHappy, 'Expected park to improve happiness');
});

test('taxes, budget net income, and zone growth work across ticks', () => {
  const city = createCity({ seed: 2026, starter: true });
  const initialFunds = city.funds;
  const initialTick = city.tick;

  // Lower taxes should increase happiness/demand
  setTaxRate(city, 5);
  const lowTaxRevenue = city.budget.totalRevenue;
  setTaxRate(city, 15);
  const highTaxRevenue = city.budget.totalRevenue;
  assert.ok(highTaxRevenue > lowTaxRevenue, 'Higher tax rate should produce higher revenue');

  setTaxRate(city, 9);
  for (let i = 0; i < 10; i++) {
    stepSimulation(city, () => 0.5);
  }

  assert.equal(city.tick, initialTick + 10);
  assert.notEqual(city.funds, initialFunds);
  assert.ok(city.metrics.population >= 24, 'Connected starter zones should grow or maintain population');
});

test('serialization and deserialization preserve city state accurately', () => {
  const city = createCity({ seed: 999, starter: true });
  setTaxRate(city, 11);
  stepSimulation(city, () => 0.5);
  stepSimulation(city, () => 0.5);

  const json = serializeCity(city);
  const restored = deserializeCity(json);

  assert.equal(restored.seed, city.seed);
  assert.equal(restored.tick, city.tick);
  assert.equal(restored.funds, city.funds);
  assert.equal(restored.taxRate, 11);
  assert.equal(restored.metrics.population, city.metrics.population);
  assert.equal(restored.budget.netIncome, city.budget.netIncome);
});
