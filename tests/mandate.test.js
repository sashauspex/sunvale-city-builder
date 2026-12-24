import test from 'node:test';
import assert from 'node:assert/strict';

import { TOOLS, TILE_TYPE, TERRAIN } from '../src/constants.js';
import {
  createCity,
  applyTool,
  stepSimulation,
  serializeCity,
  deserializeCity,
  getTile,
  getPendingEvent,
  resolveEvent,
  getGoalProgress,
} from '../src/sim.js';

function strip(city, y = 2) {
  for (let x = 1; x <= 7; x++) {
    getTile(city, x, y).terrain = TERRAIN.GRASS;
    applyTool(city, x, y, TOOLS.ROAD);
  }
}

test('starter hamlet is powered by its wind turbine', () => {
  const city = createCity({ seed: 2026, starter: true });
  assert.equal(city.metrics.powerCoverage, 100);
  assert.ok(city.metrics.powerCapacity >= 240);
  assert.ok(city.budget.serviceUpkeep > 0, 'turbine upkeep is charged');
});

test('unpowered zones cannot grow past level 1, powered zones can', () => {
  const city = createCity({ seed: 2026, starter: false });
  strip(city);
  const home = getTile(city, 2, 1);
  home.terrain = TERRAIN.GRASS;
  applyTool(city, 2, 1, TOOLS.RESIDENTIAL);
  home.level = 1;
  home.growth = 95;
  const shop = getTile(city, 5, 1);
  shop.terrain = TERRAIN.GRASS;
  applyTool(city, 5, 1, TOOLS.COMMERCIAL);
  shop.level = 1;

  for (let i = 0; i < 6; i++) stepSimulation(city, () => 0.9);
  assert.equal(home.level, 1, 'no power -> capped at Lv.1');
  assert.equal(home.powered, false);

  const turbine = getTile(city, 3, 1);
  turbine.terrain = TERRAIN.GRASS;
  const res = applyTool(city, 3, 1, TOOLS.POWER);
  assert.equal(res.ok, true);
  assert.equal(turbine.type, TILE_TYPE.POWER);
  home.growth = 95;
  for (let i = 0; i < 4; i++) stepSimulation(city, () => 0.9);
  assert.equal(home.powered, true);
  assert.ok(home.level >= 2, `powered home should reach Lv.2, got ${home.level}`);
});

test('clinic coverage raises residential happiness', () => {
  const city = createCity({ seed: 2026, starter: false });
  strip(city);
  const home = getTile(city, 2, 1);
  home.terrain = TERRAIN.GRASS;
  applyTool(city, 2, 1, TOOLS.RESIDENTIAL);
  home.level = 1;
  const turbine = getTile(city, 6, 1);
  turbine.terrain = TERRAIN.GRASS;
  applyTool(city, 6, 1, TOOLS.POWER);
  stepSimulation(city, () => 0.5);
  const before = home.happiness;
  assert.equal(city.metrics.clinicCoverage, 0);

  const clinic = getTile(city, 3, 1);
  clinic.terrain = TERRAIN.GRASS;
  applyTool(city, 3, 1, TOOLS.CLINIC);
  stepSimulation(city, () => 0.5);
  assert.equal(home.clinicCovered, true);
  assert.ok(city.metrics.clinicCoverage > 0);
  assert.ok(home.happiness > before, `clinic should raise happiness ${before} -> ${home.happiness}`);
});

test('milestone pays a one-time grant and goal progress advances', () => {
  const city = createCity({ seed: 2026, starter: true });
  const goal0 = getGoalProgress(city);
  assert.equal(goal0.next.id, 'hamlet');

  let guard = 0;
  while (!city.completedMilestones.includes('hamlet') && guard++ < 24) {
    stepSimulation(city, () => 0.5);
    if (city.pendingEvent) resolveEvent(city, 1);
  }
  assert.ok(city.completedMilestones.includes('hamlet'), 'hamlet milestone reached');
  assert.ok(city.eventLog.some((e) => e.text.includes('Посёлок')));
  const goal1 = getGoalProgress(city);
  assert.equal(goal1.currentTitle, 'Посёлок');
  assert.equal(goal1.next.id, 'village');
});

test('city event appears, choice applies consequences, next event is scheduled', () => {
  const city = createCity({ seed: 2026, starter: true });
  let guard = 0;
  while (!city.pendingEvent && guard++ < 12) stepSimulation(city, () => 0.5);
  const ev = getPendingEvent(city);
  assert.ok(ev, 'event should be pending by month 6');
  assert.equal(ev.choices.length, 2);

  const fundsBefore = city.funds;
  const res = resolveEvent(city, 0);
  assert.equal(res.ok, true);
  assert.equal(city.pendingEvent, null);
  assert.equal(city.funds, fundsBefore + ev.choices[0].funds);
  assert.ok(city.nextEventTick > city.tick);
  if (ev.choices[0].happiness !== 0) {
    assert.ok(city.modifiers.some((m) => m.happiness === ev.choices[0].happiness));
  }
});

test('debt charges interest and halts zone growth', () => {
  const city = createCity({ seed: 2026, starter: true });
  city.funds = -1000;
  stepSimulation(city, () => 0.5);
  assert.ok(city.budget.debtInterest > 0, 'interest charged on debt');
  const growths = [];
  city.grid.flat().forEach((t) => {
    if (t.type === TILE_TYPE.RESIDENTIAL) growths.push(t.growth);
  });
  stepSimulation(city, () => 0.5);
  const after = [];
  city.grid.flat().forEach((t) => {
    if (t.type === TILE_TYPE.RESIDENTIAL) after.push(t.growth);
  });
  assert.deepEqual(after, growths, 'growth frozen while in debt');
});

test('mandate state survives save/load and old saves still load', () => {
  const city = createCity({ seed: 2026, starter: true });
  for (let i = 0; i < 7; i++) stepSimulation(city, () => 0.5);
  const restored = deserializeCity(serializeCity(city));
  assert.deepEqual(restored.completedMilestones, city.completedMilestones);
  assert.equal(restored.nextEventTick, city.nextEventTick);
  assert.deepEqual(restored.pendingEvent, city.pendingEvent);
  assert.equal(restored.metrics.powerCoverage, city.metrics.powerCoverage);

  // v0.1 save without mandate fields
  const raw = JSON.parse(serializeCity(city));
  delete raw.completedMilestones;
  delete raw.pendingEvent;
  delete raw.nextEventTick;
  delete raw.modifiers;
  delete raw.eventLog;
  const legacy = deserializeCity(JSON.stringify(raw));
  assert.deepEqual(legacy.completedMilestones, []);
  assert.equal(legacy.pendingEvent, null);
});

test('power overload browns out excess zones in range and second turbine restores power', () => {
  const city = createCity({ seed: 2026, starter: false });
  city.funds = 5000;
  for (let x = 1; x <= 10; x++) {
    getTile(city, x, 3).terrain = TERRAIN.GRASS;
    applyTool(city, x, 3, TOOLS.ROAD);
  }
  const turbine1 = getTile(city, 5, 2);
  turbine1.terrain = TERRAIN.GRASS;
  applyTool(city, 5, 2, TOOLS.POWER);

  // Place 6 Lv.3 + 1 Lv.2 residential zones (340 > 240 capacity) within radius 5 of turbine1
  const centerHouse = getTile(city, 5, 4);
  centerHouse.terrain = TERRAIN.GRASS;
  applyTool(city, 5, 4, TOOLS.RESIDENTIAL);
  centerHouse.level = 2;

  const houses = [centerHouse];
  for (const x of [2, 3, 4, 6, 7, 8]) {
    const h = getTile(city, x, 4);
    h.terrain = TERRAIN.GRASS;
    applyTool(city, x, 4, TOOLS.RESIDENTIAL);
    h.level = 3;
    houses.push(h);
  }

  // Also add an overloaded Lv.1 commercial tile at distance ~3.6 (beyond closer houses)
  const shop = getTile(city, 9, 4);
  shop.terrain = TERRAIN.GRASS;
  applyTool(city, 9, 4, TOOLS.COMMERCIAL);
  shop.level = 1;
  shop.growth = 95;

  stepSimulation(city, () => 0.5);

  assert.equal(turbine1.serviceCapacity, 240);
  assert.ok(turbine1.serviceLoad <= 240, `turbine load ${turbine1.serviceLoad} must not exceed 240`);
  assert.equal(turbine1.serviceOverloaded, true);
  assert.ok(city.metrics.powerOverloadedZones > 0, 'excess zones should experience brownout');
  assert.ok(city.metrics.powerCoverage < 100, 'powerCoverage should drop below 100% on overload');

  const brownoutHouses = houses.filter((h) => h.powerOverload);
  assert.ok(brownoutHouses.length >= 1, 'at least one Lv.3 house should brown out');
  assert.equal(shop.powerOverload, true);
  assert.equal(shop.powered, false);
  const shopHappyBrownout = shop.happiness;

  // Browned-out Lv.1 shop cannot upgrade to Lv.2
  stepSimulation(city, () => 0.9);
  assert.equal(shop.level, 1, 'browned-out zone must not grow past Lv.1');

  // Building a second turbine nearby shares load and restores power
  const turbine2 = getTile(city, 7, 2);
  turbine2.terrain = TERRAIN.GRASS;
  applyTool(city, 7, 2, TOOLS.POWER);
  stepSimulation(city, () => 0.5);

  assert.equal(city.metrics.powerOverloadedZones, 0, 'second turbine should clear overload');
  assert.equal(city.metrics.powerCoverage, 100);
  assert.equal(shop.powered, true);
  assert.ok(shop.happiness > shopHappyBrownout, 'restoring power should raise commercial happiness');
});

test('clinic capacity (300) stops serving excess residential tiles until a second clinic is built', () => {
  const city = createCity({ seed: 2026, starter: false });
  city.funds = 5000;
  for (let x = 1; x <= 10; x++) {
    getTile(city, x, 3).terrain = TERRAIN.GRASS;
    applyTool(city, x, 3, TOOLS.ROAD);
  }
  const turbine1 = getTile(city, 5, 2);
  turbine1.terrain = TERRAIN.GRASS;
  applyTool(city, 5, 2, TOOLS.POWER);
  const turbine2 = getTile(city, 6, 2);
  turbine2.terrain = TERRAIN.GRASS;
  applyTool(city, 6, 2, TOOLS.POWER);

  const clinic1 = getTile(city, 4, 2);
  clinic1.terrain = TERRAIN.GRASS;
  applyTool(city, 4, 2, TOOLS.CLINIC);

  // Place 7 Lv.3 residential zones (7 * 52 = 364 > 300 capacity) within radius 4 of clinic1
  const houses = [];
  for (const x of [2, 3, 4, 5, 6, 7, 8]) {
    const h = getTile(city, x, 4);
    h.terrain = TERRAIN.GRASS;
    applyTool(city, x, 4, TOOLS.RESIDENTIAL);
    h.level = 3;
    houses.push(h);
  }

  stepSimulation(city, () => 0.5);

  assert.equal(clinic1.serviceCapacity, 300);
  assert.ok(clinic1.serviceLoad <= 300, `clinic load ${clinic1.serviceLoad} must not exceed 300`);
  assert.equal(clinic1.serviceOverloaded, true);
  assert.ok(city.metrics.clinicOverloadedZones > 0);
  assert.ok(city.metrics.clinicCoverage < 100);

  const covered = houses.filter((h) => h.clinicCovered);
  const overcrowded = houses.filter((h) => h.clinicOverload);
  assert.ok(covered.length > 0 && overcrowded.length > 0);
  assert.ok(
    covered[0].happiness > overcrowded[0].happiness,
    'covered house should be happier than overcrowded house'
  );

  // Add second clinic nearby
  const clinic2 = getTile(city, 7, 2);
  clinic2.terrain = TERRAIN.GRASS;
  applyTool(city, 7, 2, TOOLS.CLINIC);
  stepSimulation(city, () => 0.5);

  assert.equal(city.metrics.clinicOverloadedZones, 0);
  assert.equal(city.metrics.clinicCoverage, 100);
});

