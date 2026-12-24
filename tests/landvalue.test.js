import test from 'node:test';
import assert from 'node:assert/strict';

import { TOOLS, TERRAIN, LAND_VALUE_THRESHOLDS } from '../src/constants.js';
import {
  createCity,
  applyTool,
  stepSimulation,
  serializeCity,
  deserializeCity,
  getTile,
  recomputeSimulationFields,
  getLandValueTier,
} from '../src/sim.js';

function makeFlatStrip(city, y = 3, x1 = 1, x2 = 10) {
  for (let x = x1; x <= x2; x++) {
    const t = getTile(city, x, y);
    t.terrain = TERRAIN.GRASS;
    applyTool(city, x, y, TOOLS.ROAD);
  }
}

test('land value increases from roads, riverfront, parks, power, and clinic, and drops from smog', () => {
  const city = createCity({ seed: 2026, starter: false });
  city.funds = 5000;

  // Pick a remote inland meadow tile away from river
  const remote = getTile(city, 2, 10);
  remote.terrain = TERRAIN.GRASS;
  recomputeSimulationFields(city);
  const baseValue = remote.landValue;

  // Water tile has 0 landValue
  let waterTile = null;
  let shoreTile = null;
  for (let y = 2; y < city.height - 2; y++) {
    for (let x = 2; x < city.width - 2; x++) {
      const t = getTile(city, x, y);
      if (t.terrain === TERRAIN.WATER && !waterTile) waterTile = t;
      if (t.terrain !== TERRAIN.WATER && getTile(city, x - 1, y)?.terrain === TERRAIN.WATER && !shoreTile) {
        shoreTile = t;
      }
    }
  }
  assert.ok(waterTile && shoreTile, 'Map must have water and waterfront tiles');
  assert.equal(waterTile.landValue, 0);
  assert.ok(shoreTile.landValue > baseValue, `Riverfront (${shoreTile.landValue}) > inland (${baseValue})`);

  // Road increases land value
  getTile(city, 2, 11).terrain = TERRAIN.GRASS;
  getTile(city, 3, 11).terrain = TERRAIN.GRASS;
  getTile(city, 4, 11).terrain = TERRAIN.GRASS;
  applyTool(city, 2, 11, TOOLS.ROAD);
  applyTool(city, 3, 11, TOOLS.ROAD);
  applyTool(city, 4, 11, TOOLS.ROAD);
  assert.ok(remote.landValue > baseValue, 'Road adjacency raises land value');
  const roadValue = remote.landValue;

  // Power (connected to road at 4,11) increases land value
  getTile(city, 4, 10).terrain = TERRAIN.GRASS;
  applyTool(city, 4, 10, TOOLS.POWER);
  assert.ok(remote.landValue > roadValue, 'Power coverage raises land value');
  const poweredValue = remote.landValue;

  // Clinic (connected to road at 4,11) increases land value
  getTile(city, 4, 12).terrain = TERRAIN.GRASS;
  applyTool(city, 4, 12, TOOLS.CLINIC);
  assert.ok(remote.landValue > poweredValue, 'Clinic coverage raises land value');
  const clinicValue = remote.landValue;

  // Park increases land value
  getTile(city, 1, 10).terrain = TERRAIN.GRASS;
  applyTool(city, 1, 10, TOOLS.PARK);
  assert.ok(remote.landValue > clinicValue, 'Park raises land value');
  const parkValue = remote.landValue;

  // Industrial smog lowers nearby land value
  getTile(city, 2, 9).terrain = TERRAIN.GRASS;
  applyTool(city, 2, 9, TOOLS.INDUSTRIAL);
  getTile(city, 2, 9).level = 2;
  recomputeSimulationFields(city);
  assert.ok(remote.landValue < parkValue, `Smog (${remote.landValue}) should lower land value (< ${parkValue})`);
});

test('residential and commercial Lv.2 and Lv.3 upgrades are gated by land value', () => {
  const city = createCity({ seed: 2026, starter: false });
  city.funds = 5000;
  makeFlatStrip(city, 3, 1, 8);

  // Place wind turbine and residential + commercial away from river
  const turbine = getTile(city, 7, 2);
  turbine.terrain = TERRAIN.GRASS;
  applyTool(city, 7, 2, TOOLS.POWER);

  const home = getTile(city, 3, 2);
  home.terrain = TERRAIN.GRASS;
  applyTool(city, 3, 2, TOOLS.RESIDENTIAL);
  home.level = 1;
  home.growth = 95;

  const shop = getTile(city, 5, 2);
  shop.terrain = TERRAIN.GRASS;
  applyTool(city, 5, 2, TOOLS.COMMERCIAL);
  shop.level = 1;
  shop.growth = 95;

  recomputeSimulationFields(city);
  assert.ok(
    home.landValue >= LAND_VALUE_THRESHOLDS.LEVEL_2 && home.landValue < LAND_VALUE_THRESHOLDS.LEVEL_3,
    `Expected bare road+power home landValue in [40, 55], got ${home.landValue}`
  );

  // Step simulation: reaches Lv.2, but cannot reach Lv.3 without park/clinic/river
  for (let i = 0; i < 10; i++) {
    stepSimulation(city, () => 0.9);
    if (home.level === 2 && home.growth < 95) home.growth = 95;
    if (shop.level === 2 && shop.growth < 95) shop.growth = 95;
  }
  assert.equal(home.level, 2, 'Home should reach Lv.2 on road + power');
  assert.equal(shop.level, 2, 'Shop should reach Lv.2 on road + power');

  // Adding a Park raises landValue >= 56 and unlocks Lv.3
  const park = getTile(city, 4, 2);
  park.terrain = TERRAIN.GRASS;
  applyTool(city, 4, 2, TOOLS.PARK);
  assert.ok(home.landValue >= LAND_VALUE_THRESHOLDS.LEVEL_3, `Park should lift home landValue >= 56, got ${home.landValue}`);
  assert.ok(shop.landValue >= LAND_VALUE_THRESHOLDS.LEVEL_3, `Park should lift shop landValue >= 56, got ${shop.landValue}`);

  home.growth = 95;
  shop.growth = 95;
  for (let i = 0; i < 4; i++) stepSimulation(city, () => 0.9);
  assert.equal(home.level, 3, 'Home should reach Lv.3 after park boosts land value');
  assert.equal(shop.level, 3, 'Shop should reach Lv.3 after park boosts land value');
});

test('smog-choked residential zone below Lv.2 threshold cannot upgrade past Lv.1 even with power', () => {
  const city = createCity({ seed: 2026, starter: false });
  city.funds = 5000;
  makeFlatStrip(city, 4, 1, 8);

  const turbine = getTile(city, 7, 3);
  turbine.terrain = TERRAIN.GRASS;
  applyTool(city, 7, 3, TOOLS.POWER);

  const home = getTile(city, 3, 3);
  home.terrain = TERRAIN.GRASS;
  applyTool(city, 3, 3, TOOLS.RESIDENTIAL);
  home.level = 1;
  home.growth = 95;

  // Adjacent Lv.2 factory creates heavy smog
  const factory = getTile(city, 2, 3);
  factory.terrain = TERRAIN.GRASS;
  applyTool(city, 2, 3, TOOLS.INDUSTRIAL);
  factory.level = 2;

  recomputeSimulationFields(city);
  assert.equal(home.powered, true);
  assert.ok(
    home.landValue < LAND_VALUE_THRESHOLDS.LEVEL_2,
    `Expected polluted home landValue < 40, got ${home.landValue}`
  );

  for (let i = 0; i < 6; i++) stepSimulation(city, () => 0.9);
  assert.equal(home.level, 1, 'Low land value from smog blocks Lv.2 upgrade');
});

test('taxes scale upward with higher land value for identical zones', () => {
  function setupCity(withAmenities) {
    const city = createCity({ seed: 2026, starter: false });
    city.funds = 5000;
    makeFlatStrip(city, 4, 1, 8);

    const turbine = getTile(city, 7, 3);
    turbine.terrain = TERRAIN.GRASS;
    applyTool(city, 7, 3, TOOLS.POWER);

    const home = getTile(city, 3, 3);
    home.terrain = TERRAIN.GRASS;
    applyTool(city, 3, 3, TOOLS.RESIDENTIAL);
    home.level = 2;

    const shop = getTile(city, 5, 3);
    shop.terrain = TERRAIN.GRASS;
    applyTool(city, 5, 3, TOOLS.COMMERCIAL);
    shop.level = 2;

    if (withAmenities) {
      const park = getTile(city, 4, 3);
      park.terrain = TERRAIN.GRASS;
      applyTool(city, 4, 3, TOOLS.PARK);

      const clinic = getTile(city, 4, 5);
      clinic.terrain = TERRAIN.GRASS;
      applyTool(city, 4, 5, TOOLS.CLINIC);
    }

    recomputeSimulationFields(city);
    return city;
  }

  const basic = setupCity(false);
  const prime = setupCity(true);

  assert.equal(prime.metrics.population, basic.metrics.population);
  assert.equal(prime.metrics.commercialJobs, basic.metrics.commercialJobs);
  assert.ok(prime.metrics.avgLandValue > basic.metrics.avgLandValue);
  assert.ok(
    prime.budget.residentialTax > basic.budget.residentialTax,
    `Expected higher residential tax (${prime.budget.residentialTax} > ${basic.budget.residentialTax})`
  );
  assert.ok(
    prime.budget.commercialTax > basic.budget.commercialTax,
    `Expected higher commercial tax (${prime.budget.commercialTax} > ${basic.budget.commercialTax})`
  );
  assert.ok(prime.budget.totalRevenue > basic.budget.totalRevenue);
});

test('land value and avgLandValue are recomputed accurately on save/load', () => {
  const city = createCity({ seed: 2026, starter: true });
  assert.ok(city.metrics.avgLandValue > 0);
  const tier = getLandValueTier(city.metrics.avgLandValue);
  assert.ok(['Дешёвый', 'Обычный', 'Престижный', 'Элитный'].includes(tier));

  const restored = deserializeCity(serializeCity(city));
  assert.equal(restored.metrics.avgLandValue, city.metrics.avgLandValue);
  for (let y = 0; y < city.height; y++) {
    for (let x = 0; x < city.width; x++) {
      assert.equal(restored.grid[y][x].landValue, city.grid[y][x].landValue);
    }
  }
});
