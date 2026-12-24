import {
  GRID_WIDTH,
  GRID_HEIGHT,
  TERRAIN,
  TILE_TYPE,
  TOOLS,
  TOOL_META,
  LEVEL_POPULATION,
  LEVEL_JOBS_C,
  LEVEL_JOBS_I,
  ROAD_CAPACITY,
  MAX_COMMUTE_STEPS,
  INITIAL_FUNDS,
  DEFAULT_TAX_RATE,
  MILESTONES,
  LAND_VALUE_THRESHOLDS,
} from './constants.js';
import { generateTerrain } from './mapgen.js';

const DIRS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function getLandValueTier(landValue) {
  if (landValue >= LAND_VALUE_THRESHOLDS.PRIME) return 'Элитный';
  if (landValue >= LAND_VALUE_THRESHOLDS.LEVEL_3) return 'Престижный';
  if (landValue >= LAND_VALUE_THRESHOLDS.LEVEL_2) return 'Обычный';
  return 'Дешёвый';
}

export function getLandValueTaxFactor(tile) {
  const lv = clamp(tile?.landValue ?? 0, 0, 100);
  if (tile?.type === TILE_TYPE.INDUSTRIAL) {
    return 0.75 + (lv / 100) * 0.5;
  }
  return 0.65 + (lv / 100) * 0.85;
}

export function getMaxZoneLevel(tile) {
  if (!tile || !tile.powered) return 1;
  if (tile.type === TILE_TYPE.INDUSTRIAL) return 3;
  if (tile.type === TILE_TYPE.RESIDENTIAL || tile.type === TILE_TYPE.COMMERCIAL) {
    if (tile.landValue >= LAND_VALUE_THRESHOLDS.LEVEL_3) return 3;
    if (tile.landValue >= LAND_VALUE_THRESHOLDS.LEVEL_2) return 2;
    return 1;
  }
  return 3;
}

export function isRoadLike(tile) {
  return tile && (tile.type === TILE_TYPE.ROAD || tile.type === TILE_TYPE.BRIDGE);
}

export function inBounds(city, x, y) {
  return x >= 0 && y >= 0 && x < city.width && y < city.height;
}

export function getTile(city, x, y) {
  if (!inBounds(city, x, y)) return null;
  return city.grid[y][x];
}

function updateTileCapacity(tile) {
  const lvl = clamp(tile.level, 0, 3);
  if (tile.type === TILE_TYPE.RESIDENTIAL) {
    tile.population = LEVEL_POPULATION[lvl];
    tile.jobs = 0;
  } else if (tile.type === TILE_TYPE.COMMERCIAL) {
    tile.population = 0;
    tile.jobs = LEVEL_JOBS_C[lvl];
  } else if (tile.type === TILE_TYPE.INDUSTRIAL) {
    tile.population = 0;
    tile.jobs = LEVEL_JOBS_I[lvl];
  } else {
    tile.population = 0;
    tile.jobs = 0;
  }
}

export function createCity({
  seed = 2026,
  width = GRID_WIDTH,
  height = GRID_HEIGHT,
  starter = true,
  name = 'Sunvale',
} = {}) {
  const city = {
    version: 1,
    name,
    seed,
    width,
    height,
    tick: 0,
    funds: INITIAL_FUNDS,
    taxRate: DEFAULT_TAX_RATE,
    grid: generateTerrain(seed, width, height),
    demand: { residential: 50, commercial: 25, industrial: 30 },
    metrics: {
      population: 0,
      commercialJobs: 0,
      industrialJobs: 0,
      totalJobs: 0,
      happiness: 70,
      trafficLoad: 0,
      congestedRoads: 0,
      roadCount: 0,
      bridgeCount: 0,
      parkCount: 0,
      unconnectedZones: 0,
      powerCoverage: 0,
      clinicCoverage: 0,
      powerCapacity: 0,
      powerDemand: 0,
      powerOverloadedZones: 0,
      clinicOverloadedZones: 0,
      unemployment: 0,
      avgLandValue: 0,
    },
    budget: {
      residentialTax: 0,
      commercialTax: 0,
      industrialTax: 0,
      totalRevenue: 0,
      roadUpkeep: 0,
      parkUpkeep: 0,
      serviceUpkeep: 0,
      debtInterest: 0,
      totalUpkeep: 0,
      netIncome: 0,
    },
    history: [],
    // Mayor's Mandate: milestones, events, temporary modifiers
    completedMilestones: [],
    pendingEvent: null,
    nextEventTick: 6,
    eventCount: 0,
    modifiers: [], // { label, happiness, monthsLeft }
    eventLog: [],
  };

  if (starter) {
    seedStarterHamlet(city);
  }

  recomputeSimulationFields(city);
  return city;
}

function seedStarterHamlet(city) {
  const cx = Math.floor(city.width * 0.28);
  const cy = Math.floor(city.height * 0.5);

  // Small starter main street (only on non-water tiles)
  for (let dx = -2; dx <= 3; dx++) {
    const t = getTile(city, cx + dx, cy);
    if (t && t.terrain !== TERRAIN.WATER) {
      t.terrain = TERRAIN.GRASS;
      t.type = TILE_TYPE.ROAD;
    }
  }

  const starterBuildings = [
    { x: cx - 1, y: cy - 1, type: TILE_TYPE.RESIDENTIAL, level: 1 },
    { x: cx, y: cy - 1, type: TILE_TYPE.RESIDENTIAL, level: 1 },
    { x: cx + 1, y: cy + 1, type: TILE_TYPE.COMMERCIAL, level: 1 },
    { x: cx - 2, y: cy + 1, type: TILE_TYPE.PARK, level: 0 },
    { x: cx + 3, y: cy - 1, type: TILE_TYPE.POWER, level: 0 },
  ];

  for (const b of starterBuildings) {
    const t = getTile(city, b.x, b.y);
    if (t && t.terrain !== TERRAIN.WATER && t.type === TILE_TYPE.EMPTY) {
      t.terrain = TERRAIN.GRASS;
      t.type = b.type;
      t.level = b.level;
      t.growth = 20;
      updateTileCapacity(t);
    }
  }
}

export function getToolCost(tile, tool) {
  if (!tile) return 0;
  if (tool === TOOLS.ROAD && tile.terrain === TERRAIN.WATER) {
    return TOOL_META[TOOLS.ROAD].bridgeCost;
  }
  return TOOL_META[tool]?.cost ?? 0;
}

export function canPlaceTool(city, x, y, tool) {
  const tile = getTile(city, x, y);
  if (!tile) return { ok: false, reason: 'За пределами карты', cost: 0 };

  if (tool === TOOLS.INSPECT) {
    return { ok: true, reason: '', cost: 0 };
  }

  if (tool === TOOLS.BULLDOZE) {
    const cost = TOOL_META[TOOLS.BULLDOZE].cost;
    if (tile.type === TILE_TYPE.EMPTY && tile.terrain !== TERRAIN.FOREST) {
      return { ok: false, reason: 'Сносить нечего', cost: 0 };
    }
    if (city.funds < cost) {
      return { ok: false, reason: 'Не хватает денег в казне', cost };
    }
    return { ok: true, reason: '', cost };
  }

  const cost = getToolCost(tile, tool);

  if (tool === TOOLS.ROAD) {
    if (isRoadLike(tile)) {
      return { ok: false, reason: 'Здесь уже есть дорога', cost: 0 };
    }
    if (tile.type !== TILE_TYPE.EMPTY) {
      return { ok: false, reason: 'Сначала снесите здание', cost: 0 };
    }
    if (city.funds < cost) {
      return { ok: false, reason: 'Не хватает денег в казне', cost };
    }
    return { ok: true, reason: '', cost };
  }

  // Zoning / Park
  if (tile.terrain === TERRAIN.WATER) {
    return { ok: false, reason: 'На воде строить нельзя (только мост)', cost: 0 };
  }
  if (tile.type !== TILE_TYPE.EMPTY) {
    return { ok: false, reason: 'Клетка уже занята', cost: 0 };
  }
  if (city.funds < cost) {
    return { ok: false, reason: 'Не хватает денег в казне', cost };
  }
  return { ok: true, reason: '', cost };
}

export function applyTool(city, x, y, tool) {
  const check = canPlaceTool(city, x, y, tool);
  const tile = getTile(city, x, y);

  if (!check.ok) {
    return { ...check, tile };
  }

  if (tool === TOOLS.INSPECT) {
    return { ok: true, action: 'inspect', cost: 0, tile };
  }

  city.funds -= check.cost;

  if (tool === TOOLS.BULLDOZE) {
    if (tile.type !== TILE_TYPE.EMPTY) {
      tile.type = TILE_TYPE.EMPTY;
      tile.level = 0;
      tile.growth = 0;
      tile.population = 0;
      tile.jobs = 0;
      tile.connected = false;
      tile.traffic = 0;
    } else if (tile.terrain === TERRAIN.FOREST) {
      tile.terrain = TERRAIN.GRASS;
    }
    recomputeSimulationFields(city);
    return { ok: true, action: 'bulldoze', cost: check.cost, tile };
  }

  if (tool === TOOLS.ROAD) {
    if (tile.terrain === TERRAIN.WATER) {
      tile.type = TILE_TYPE.BRIDGE;
    } else {
      if (tile.terrain === TERRAIN.FOREST) tile.terrain = TERRAIN.GRASS;
      tile.type = TILE_TYPE.ROAD;
    }
    tile.level = 0;
    tile.growth = 0;
    tile.population = 0;
    tile.jobs = 0;
    recomputeSimulationFields(city);
    return { ok: true, action: 'build', cost: check.cost, tile };
  }

  // Zoning / Park
  if (tile.terrain === TERRAIN.FOREST) {
    tile.terrain = TERRAIN.GRASS;
  }
  tile.type = tool; // values match TILE_TYPE for R/C/I/PARK
  tile.level = 0;
  tile.growth = 0;
  updateTileCapacity(tile);
  recomputeSimulationFields(city);
  return { ok: true, action: 'build', cost: check.cost, tile };
}

export function setTaxRate(city, rate) {
  city.taxRate = clamp(Math.round(rate), 3, 18);
  recomputeSimulationFields(city);
}

/**
 * Finds shortest road path from adjacent roads of (startX, startY) to nearest workplace (C or I).
 * Returns { found: boolean, path: Array<Tile> }
 */
function findCommutePath(city, startTile) {
  const startRoads = [];
  for (const [dx, dy] of DIRS) {
    const nb = getTile(city, startTile.x + dx, startTile.y + dy);
    if (isRoadLike(nb)) startRoads.push(nb);
  }
  if (startRoads.length === 0) return { found: false, path: [] };

  const total = city.width * city.height;
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const dist = new Int32Array(total).fill(0);
  const queue = [];

  for (const r of startRoads) {
    const idx = r.y * city.width + r.x;
    visited[idx] = 1;
    queue.push(idx);
  }

  let head = 0;
  while (head < queue.length) {
    const currIdx = queue[head++];
    const cx = currIdx % city.width;
    const cy = Math.floor(currIdx / city.width);

    // Check adjacent tiles for a workplace (Commercial or Industrial)
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      const nb = getTile(city, nx, ny);
      if (!nb) continue;
      if (nb.type === TILE_TYPE.COMMERCIAL || nb.type === TILE_TYPE.INDUSTRIAL) {
        // Reconstruct road path from currIdx back to a starting road
        const path = [];
        let p = currIdx;
        while (p !== -1) {
          const px = p % city.width;
          const py = Math.floor(p / city.width);
          path.push(city.grid[py][px]);
          p = parent[p];
        }
        return { found: true, path };
      }
    }

    if (dist[currIdx] >= MAX_COMMUTE_STEPS) continue;

    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      const nb = getTile(city, nx, ny);
      if (!isRoadLike(nb)) continue;
      const nIdx = ny * city.width + nx;
      if (visited[nIdx]) continue;
      visited[nIdx] = 1;
      parent[nIdx] = currIdx;
      dist[nIdx] = dist[currIdx] + 1;
      queue.push(nIdx);
    }
  }

  return { found: false, path: [] };
}

export function recomputeSimulationFields(city) {
  const { width, height, grid } = city;
  const parks = [];
  const industries = [];
  const residentials = [];
  const commercials = [];
  const powerPlants = [];
  const clinics = [];

  let roadCount = 0;
  let bridgeCount = 0;
  let parkCount = 0;

  // Pass 1: reset transient fields & collect entities
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = grid[y][x];
      tile.traffic = 0;
      tile.pollution = 0;
      tile.parkBonus = 0;
      tile.landValue = 0;
      tile.powered = false;
      tile.powerOverload = false;
      tile.clinicCovered = false;
      tile.clinicOverload = false;
      tile.serviceLoad = 0;
      tile.serviceCapacity = 0;
      tile.serviceOverloaded = false;

      if (tile.type === TILE_TYPE.ROAD) {
        roadCount++;
        tile.connected = true;
      } else if (tile.type === TILE_TYPE.BRIDGE) {
        bridgeCount++;
        tile.connected = true;
      } else if (tile.type !== TILE_TYPE.EMPTY) {
        let hasRoad = false;
        for (const [dx, dy] of DIRS) {
          const nb = getTile(city, x + dx, y + dy);
          if (isRoadLike(nb)) {
            hasRoad = true;
            break;
          }
        }
        tile.connected = hasRoad;

        if (tile.type === TILE_TYPE.PARK) {
          parkCount++;
          parks.push(tile);
        } else if (tile.type === TILE_TYPE.POWER) {
          powerPlants.push(tile);
        } else if (tile.type === TILE_TYPE.CLINIC) {
          clinics.push(tile);
        } else if (tile.type === TILE_TYPE.INDUSTRIAL) {
          updateTileCapacity(tile);
          industries.push(tile);
        } else if (tile.type === TILE_TYPE.RESIDENTIAL) {
          updateTileCapacity(tile);
          residentials.push(tile);
        } else if (tile.type === TILE_TYPE.COMMERCIAL) {
          updateTileCapacity(tile);
          commercials.push(tile);
        }
      } else {
        tile.connected = false;
      }
    }
  }

  // Pass 2: Pollution from Industrial & Park Bonus from Parks (radius 3)
  for (const ind of industries) {
    const strength = 10 + ind.level * 8;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > 3.2) continue;
        const t = getTile(city, ind.x + dx, ind.y + dy);
        if (!t) continue;
        t.pollution += strength * (1 - d / 3.6);
      }
    }
  }

  for (const park of parks) {
    const strength = 15;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > 3.2) continue;
        const t = getTile(city, park.x + dx, park.y + dy);
        if (!t) continue;
        const falloff = 1 - d / 3.6;
        t.parkBonus += strength * falloff;
        t.pollution = Math.max(0, t.pollution - 5 * falloff);
      }
    }
  }

  // Pass 2b: Civic services coverage with real capacity enforcement (plant/clinic must touch a road)
  const zones = [...residentials, ...commercials, ...industries];
  const powerRadius = TOOL_META[TOOLS.POWER].radius;
  const powerPlantCap = TOOL_META[TOOLS.POWER].capacity;
  const activePlants = [];
  let powerCapacity = 0;

  for (const plant of powerPlants) {
    if (!plant.connected) continue;
    plant.serviceCapacity = powerPlantCap;
    powerCapacity += powerPlantCap;
    activePlants.push({ tile: plant, remaining: powerPlantCap });
    for (let dy = -powerRadius; dy <= powerRadius; dy++) {
      for (let dx = -powerRadius; dx <= powerRadius; dx++) {
        if (Math.hypot(dx, dy) > powerRadius + 0.4) continue;
        const t = getTile(city, plant.x + dx, plant.y + dy);
        if (
          t &&
          t.type !== TILE_TYPE.RESIDENTIAL &&
          t.type !== TILE_TYPE.COMMERCIAL &&
          t.type !== TILE_TYPE.INDUSTRIAL
        ) {
          t.powered = true;
        }
      }
    }
  }

  const powerCandidates = [];
  for (const z of zones) {
    const covering = [];
    for (const p of activePlants) {
      const d = Math.hypot(z.x - p.tile.x, z.y - p.tile.y);
      if (d <= powerRadius + 0.4) {
        covering.push({ plant: p, dist: d });
      }
    }
    if (covering.length > 0) {
      covering.sort((a, b) => a.dist - b.dist);
      powerCandidates.push({ tile: z, covering, minDist: covering[0].dist });
    }
  }

  powerCandidates.sort((a, b) => {
    if (a.tile.connected !== b.tile.connected) return a.tile.connected ? -1 : 1;
    if (Math.abs(a.minDist - b.minDist) > 1e-6) return a.minDist - b.minDist;
    if (a.tile.level !== b.tile.level) return b.tile.level - a.tile.level;
    if (a.tile.y !== b.tile.y) return a.tile.y - b.tile.y;
    return a.tile.x - b.tile.x;
  });

  let powerOverloadedZones = 0;
  for (const item of powerCandidates) {
    const z = item.tile;
    const need = z.population + z.jobs;
    const avail = item.covering.reduce((sum, entry) => sum + entry.plant.remaining, 0);
    if (avail >= need) {
      z.powered = true;
      z.powerOverload = false;
      let left = need;
      for (const entry of item.covering) {
        if (left <= 0) break;
        const take = Math.min(entry.plant.remaining, left);
        entry.plant.remaining -= take;
        entry.plant.tile.serviceLoad += take;
        left -= take;
      }
    } else {
      z.powered = false;
      z.powerOverload = true;
      powerOverloadedZones++;
      for (const entry of item.covering) {
        entry.plant.tile.serviceOverloaded = true;
      }
    }
  }

  const clinicRadius = TOOL_META[TOOLS.CLINIC].radius;
  const clinicUnitCap = TOOL_META[TOOLS.CLINIC].capacity;
  const activeClinics = [];

  for (const clinic of clinics) {
    if (!clinic.connected) continue;
    clinic.serviceCapacity = clinicUnitCap;
    activeClinics.push({ tile: clinic, remaining: clinicUnitCap });
    for (let dy = -clinicRadius; dy <= clinicRadius; dy++) {
      for (let dx = -clinicRadius; dx <= clinicRadius; dx++) {
        if (Math.hypot(dx, dy) > clinicRadius + 0.4) continue;
        const t = getTile(city, clinic.x + dx, clinic.y + dy);
        if (t && t.type !== TILE_TYPE.RESIDENTIAL) {
          t.clinicCovered = true;
        }
      }
    }
  }

  const clinicCandidates = [];
  for (const res of residentials) {
    const covering = [];
    for (const c of activeClinics) {
      const d = Math.hypot(res.x - c.tile.x, res.y - c.tile.y);
      if (d <= clinicRadius + 0.4) {
        covering.push({ clinic: c, dist: d });
      }
    }
    if (covering.length > 0) {
      covering.sort((a, b) => a.dist - b.dist);
      clinicCandidates.push({ tile: res, covering, minDist: covering[0].dist });
    }
  }

  clinicCandidates.sort((a, b) => {
    if (a.tile.connected !== b.tile.connected) return a.tile.connected ? -1 : 1;
    if (Math.abs(a.minDist - b.minDist) > 1e-6) return a.minDist - b.minDist;
    if (a.tile.level !== b.tile.level) return b.tile.level - a.tile.level;
    if (a.tile.y !== b.tile.y) return a.tile.y - b.tile.y;
    return a.tile.x - b.tile.x;
  });

  let clinicOverloadedZones = 0;
  for (const item of clinicCandidates) {
    const res = item.tile;
    const need = res.population;
    const avail = item.covering.reduce((sum, entry) => sum + entry.clinic.remaining, 0);
    if (avail >= need) {
      res.clinicCovered = true;
      res.clinicOverload = false;
      let left = need;
      for (const entry of item.covering) {
        if (left <= 0) break;
        const take = Math.min(entry.clinic.remaining, left);
        entry.clinic.remaining -= take;
        entry.clinic.tile.serviceLoad += take;
        left -= take;
      }
    } else {
      res.clinicCovered = false;
      res.clinicOverload = true;
      clinicOverloadedZones++;
      for (const entry of item.covering) {
        entry.clinic.tile.serviceOverloaded = true;
      }
    }
  }

  // Pass 2c: Land Value (0..100) from roads, riverfront, parks, power, clinic, and smog
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = grid[y][x];
      if (tile.terrain === TERRAIN.WATER) {
        tile.landValue = 0;
        continue;
      }

      let roadScore = 0;
      if (isRoadLike(tile)) {
        roadScore = 14;
      } else {
        let minRoadDist = Infinity;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nb = getTile(city, x + dx, y + dy);
            if (isRoadLike(nb)) {
              const d = Math.hypot(dx, dy);
              if (d < minRoadDist) minRoadDist = d;
            }
          }
        }
        if (minRoadDist <= 1.05) roadScore = 14;
        else if (minRoadDist <= 2.3) roadScore = 6;
      }

      let minWaterDist = Infinity;
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const nb = getTile(city, x + dx, y + dy);
          if (nb && nb.terrain === TERRAIN.WATER) {
            const d = Math.hypot(dx, dy);
            if (d < minWaterDist) minWaterDist = d;
          }
        }
      }
      const riverScore =
        minWaterDist <= 1.5 ? 18 : minWaterDist <= 2.5 ? 10 : minWaterDist <= 3.2 ? 4 : 0;

      const parkScore = Math.min(26, tile.parkBonus * 2.2);
      const powerScore = tile.powered ? 12 : 0;
      const clinicScore = tile.clinicCovered ? 10 : 0;
      const smogPenalty = Math.min(38, tile.pollution * 1.8);

      tile.landValue = clamp(
        Math.round(24 + roadScore + riverScore + parkScore + powerScore + clinicScore - smogPenalty),
        0,
        100
      );
    }
  }

  const modifierHappiness = (city.modifiers || []).reduce((sum, m) => sum + m.happiness, 0);
  const debtPenalty = city.funds < 0 ? -12 : 0;

  // Pass 3: Traffic Simulation (commuters from R along roads to nearest C/I)
  const resJobAccess = new Map();
  for (const res of residentials) {
    if (!res.connected) {
      resJobAccess.set(res, false);
      continue;
    }
    const commute = findCommutePath(city, res);
    resJobAccess.set(res, commute.found);
    if (commute.found && commute.path.length > 0) {
      const load = Math.max(2, Math.round(res.population * 0.65));
      for (const roadTile of commute.path) {
        roadTile.traffic += load;
      }
    } else {
      // Even without a workplace, local errands put minor traffic on adjacent road
      for (const [dx, dy] of DIRS) {
        const nb = getTile(city, res.x + dx, res.y + dy);
        if (isRoadLike(nb)) {
          nb.traffic += Math.max(1, Math.round(res.population * 0.2));
        }
      }
    }
  }

  // Commercial delivery/shopper traffic
  for (const com of commercials) {
    if (!com.connected) continue;
    for (const [dx, dy] of DIRS) {
      const nb = getTile(city, com.x + dx, com.y + dy);
      if (isRoadLike(nb)) {
        nb.traffic += Math.max(1, Math.round(com.jobs * 0.25));
      }
    }
  }

  // Pass 4: Happiness & aggregates
  let population = 0;
  let commercialJobs = 0;
  let industrialJobs = 0;
  let weightedHappinessSum = 0;
  let unconnectedZones = 0;

  const taxEffect = (DEFAULT_TAX_RATE - city.taxRate) * 2.5;

  for (const res of residentials) {
    updateTileCapacity(res);
    population += res.population;
    if (!res.connected) unconnectedZones++;

    let maxAdjCongestion = 0;
    for (const [dx, dy] of DIRS) {
      const nb = getTile(city, res.x + dx, res.y + dy);
      if (isRoadLike(nb)) {
        maxAdjCongestion = Math.max(maxAdjCongestion, nb.traffic / ROAD_CAPACITY);
      }
    }

    const roadPenalty = res.connected ? 0 : -28;
    const jobEffect = !res.connected ? 0 : resJobAccess.get(res) ? 7 : -14;
    const powerEffect = res.powered ? 4 : -11;
    const clinicEffect = res.clinicCovered ? 8 : 0;
    const trafficPenalty = -Math.min(25, Math.max(0, (maxAdjCongestion - 0.55) * 32));
    const pollutionPenalty = -Math.min(34, res.pollution * 1.45);
    const parkEffect = Math.min(22, res.parkBonus * 1.3);

    res.happiness = clamp(
      Math.round(64 + taxEffect + roadPenalty + jobEffect + powerEffect + clinicEffect + modifierHappiness + debtPenalty + trafficPenalty + pollutionPenalty + parkEffect),
      5,
      100
    );
    weightedHappinessSum += res.happiness * res.population;
  }

  for (const com of commercials) {
    updateTileCapacity(com);
    commercialJobs += com.jobs;
    if (!com.connected) unconnectedZones++;
    let maxAdjCongestion = 0;
    for (const [dx, dy] of DIRS) {
      const nb = getTile(city, com.x + dx, com.y + dy);
      if (isRoadLike(nb)) {
        maxAdjCongestion = Math.max(maxAdjCongestion, nb.traffic / ROAD_CAPACITY);
      }
    }
    com.happiness = clamp(
      Math.round(66 + taxEffect + (com.connected ? 5 : -25) + (com.powered ? 0 : -10) - Math.min(20, Math.max(0, (maxAdjCongestion - 0.7) * 28))),
      10,
      100
    );
  }

  for (const ind of industries) {
    updateTileCapacity(ind);
    industrialJobs += ind.jobs;
    if (!ind.connected) unconnectedZones++;
    ind.happiness = clamp(
      Math.round(68 + taxEffect + (ind.connected ? 5 : -25) + (ind.powered ? 0 : -10)),
      10,
      100
    );
  }

  let totalTrafficRatio = 0;
  let congestedRoads = 0;
  const totalRoads = roadCount + bridgeCount;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = grid[y][x];
      if (isRoadLike(t)) {
        const ratio = t.traffic / ROAD_CAPACITY;
        totalTrafficRatio += ratio;
        if (ratio >= 0.85) congestedRoads++;
      }
    }
  }

  const totalJobs = commercialJobs + industrialJobs;
  const poweredPop = residentials.filter((r) => r.powered).reduce((a, r) => a + r.population, 0);
  const clinicPop = residentials.filter((r) => r.clinicCovered).reduce((a, r) => a + r.population, 0);
  const powerCoverage = population > 0 ? Math.round((poweredPop / population) * 100) : 100;
  const clinicCoverage = population > 0 ? Math.round((clinicPop / population) * 100) : 0;
  const powerDemand = population + totalJobs;
  const workforce = Math.round(population * 0.62);
  const unemployment =
    workforce > 0 ? Math.round(clamp(((workforce - totalJobs) / workforce) * 100, 0, 100)) : 0;
  const avgHappiness = population > 0 ? Math.round(weightedHappinessSum / population) : 70;
  const avgTrafficPercent = totalRoads > 0 ? Math.round((totalTrafficRatio / totalRoads) * 100) : 0;

  // Pass 5: RCI Demand (-100 .. +100)
  const taxDemandShift = (DEFAULT_TAX_RATE - city.taxRate) * 4;
  const serviceShift = (powerCoverage - 70) * 0.25 + (clinicCoverage - 40) * 0.12;
  const unemploymentShift = unemployment > 18 ? -(unemployment - 18) * 0.9 : 0;
  const happinessShift = (avgHappiness - 60) * 0.6;
  const jobBalance = totalJobs - population * 0.62;

  const resDemand = clamp(
    Math.round(35 + jobBalance * 1.4 + happinessShift + taxDemandShift + serviceShift + unemploymentShift),
    -100,
    100
  );
  const comDemand = clamp(
    Math.round(18 + (population * 0.36 - commercialJobs) * 2.1 - avgTrafficPercent * 0.15 + taxDemandShift),
    -100,
    100
  );
  const indDemand = clamp(
    Math.round(22 + (population * 0.32 + commercialJobs * 0.25 - industrialJobs) * 1.9 + taxDemandShift),
    -100,
    100
  );

  // Pass 6: Budget (taxes scale per-tile by power and landValue)
  const taxFactor = city.taxRate / DEFAULT_TAX_RATE;
  const residentialTax = Math.round(
    residentials.reduce(
      (sum, r) => sum + r.population * 1.6 * taxFactor * (r.powered ? 1 : 0.55) * getLandValueTaxFactor(r),
      0
    )
  );
  const commercialTax = Math.round(
    commercials.reduce(
      (sum, c) => sum + c.jobs * 2.2 * taxFactor * (c.powered ? 1 : 0.55) * getLandValueTaxFactor(c),
      0
    )
  );
  const industrialTax = Math.round(
    industries.reduce(
      (sum, ind) => sum + ind.jobs * 2.4 * taxFactor * (ind.powered ? 1 : 0.55) * getLandValueTaxFactor(ind),
      0
    )
  );
  const totalRevenue = residentialTax + commercialTax + industrialTax;

  let avgLandValue = 0;
  if (zones.length > 0) {
    avgLandValue = Math.round(zones.reduce((sum, z) => sum + z.landValue, 0) / zones.length);
  } else {
    let landCount = 0;
    let landSum = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (grid[y][x].terrain !== TERRAIN.WATER) {
          landCount++;
          landSum += grid[y][x].landValue;
        }
      }
    }
    avgLandValue = landCount > 0 ? Math.round(landSum / landCount) : 0;
  }

  const roadUpkeep = roadCount * TOOL_META[TOOLS.ROAD].upkeep + bridgeCount * TOOL_META[TOOLS.ROAD].bridgeUpkeep;
  const parkUpkeep = parkCount * TOOL_META[TOOLS.PARK].upkeep;
  const serviceUpkeep =
    powerPlants.length * TOOL_META[TOOLS.POWER].upkeep +
    clinics.length * TOOL_META[TOOLS.CLINIC].upkeep;
  const debtInterest = city.funds < 0 ? Math.ceil(Math.abs(city.funds) * 0.02) : 0;
  const totalUpkeep = roadUpkeep + parkUpkeep + serviceUpkeep + debtInterest;
  const netIncome = totalRevenue - totalUpkeep;

  city.demand = {
    residential: resDemand,
    commercial: comDemand,
    industrial: indDemand,
  };

  city.metrics = {
    population,
    commercialJobs,
    industrialJobs,
    totalJobs,
    happiness: avgHappiness,
    trafficLoad: avgTrafficPercent,
    congestedRoads,
    roadCount,
    bridgeCount,
    parkCount,
    unconnectedZones,
    powerCoverage,
    clinicCoverage,
    powerCapacity,
    powerDemand,
    powerOverloadedZones,
    clinicOverloadedZones,
    unemployment,
    avgLandValue,
  };

  city.budget = {
    residentialTax,
    commercialTax,
    industrialTax,
    totalRevenue,
    roadUpkeep,
    parkUpkeep,
    serviceUpkeep,
    debtInterest,
    totalUpkeep,
    netIncome,
  };
}

export function stepSimulation(city, rng = Math.random) {
  city.tick += 1;
  recomputeSimulationFields(city);

  const { grid, width, height, demand } = city;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tile = grid[y][x];
      if (
        tile.type !== TILE_TYPE.RESIDENTIAL &&
        tile.type !== TILE_TYPE.COMMERCIAL &&
        tile.type !== TILE_TYPE.INDUSTRIAL
      ) {
        continue;
      }

      const localDemand =
        tile.type === TILE_TYPE.RESIDENTIAL
          ? demand.residential
          : tile.type === TILE_TYPE.COMMERCIAL
            ? demand.commercial
            : demand.industrial;

      if (!tile.connected) {
        tile.growth = Math.max(0, tile.growth - 12);
        if (tile.level > 0 && tile.growth === 0 && rng() < 0.25) {
          tile.level = Math.max(0, tile.level - 1);
          updateTileCapacity(tile);
        }
        continue;
      }

      // Check local road gridlock
      let maxAdjCongestion = 0;
      for (const [dx, dy] of DIRS) {
        const nb = getTile(city, x + dx, y + dy);
        if (isRoadLike(nb)) {
          maxAdjCongestion = Math.max(maxAdjCongestion, nb.traffic / ROAD_CAPACITY);
        }
      }

      const maxAllowedLevel = getMaxZoneLevel(tile);

      if (tile.happiness < 28 || localDemand < -45) {
        tile.growth = Math.max(0, tile.growth - 18);
        if (tile.level > 0 && tile.growth === 0 && rng() < 0.3) {
          tile.level -= 1;
          updateTileCapacity(tile);
        }
      } else if (
        localDemand > -10 &&
        tile.happiness >= 38 &&
        maxAdjCongestion < 1.85 &&
        city.funds >= 0 &&
        tile.level < maxAllowedLevel
      ) {
        const speedBonus = (tile.happiness - 35) * 0.45 + Math.max(0, localDemand) * 0.28;
        const congestionDrag = Math.max(0, (maxAdjCongestion - 0.8) * 18);
        const delta = Math.max(4, Math.round((14 + speedBonus - congestionDrag) * (0.75 + rng() * 0.5)));
        tile.growth += delta;

        if (tile.growth >= 100 && tile.level < maxAllowedLevel) {
          tile.level += 1;
          tile.growth = 0;
          updateTileCapacity(tile);
        }
      }
    }
  }

  // Apply monthly budget
  city.funds += city.budget.netIncome;

  // Temporary modifiers tick down
  for (const m of city.modifiers) m.monthsLeft -= 1;
  city.modifiers = city.modifiers.filter((m) => m.monthsLeft > 0);

  // Milestones: population thresholds pay a state grant once
  recomputeSimulationFields(city);
  for (const ms of MILESTONES) {
    if (!city.completedMilestones.includes(ms.id) && city.metrics.population >= ms.population) {
      city.completedMilestones.push(ms.id);
      city.funds += ms.grant;
      city.eventLog.push({
        tick: city.tick,
        text: `Статус «${ms.title}»: население ${city.metrics.population}, грант штата +$${ms.grant}.`,
      });
    }
  }

  // City events: a choice with consequences every ~6 months
  if (!city.pendingEvent && city.tick >= city.nextEventTick && city.metrics.population >= 30) {
    city.pendingEvent = pickEvent(city);
  }

  // Recompute after growth & budget
  recomputeSimulationFields(city);

  city.history.push({
    tick: city.tick,
    population: city.metrics.population,
    funds: city.funds,
    happiness: city.metrics.happiness,
  });
  if (city.history.length > 36) {
    city.history.shift();
  }

  return city;
}

export function formatCalendar(tick) {
  const startYear = 2026;
  const monthNames = ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'];
  const month = monthNames[tick % 12];
  const year = startYear + Math.floor(tick / 12);
  return `${month} ${year}`;
}

export function serializeCity(city) {
  const compactGrid = city.grid.map((row) =>
    row.map((t) => ({
      x: t.x,
      y: t.y,
      terrain: t.terrain,
      variant: t.variant,
      type: t.type,
      level: t.level,
      growth: t.growth,
    }))
  );

  return JSON.stringify({
    version: city.version,
    name: city.name,
    seed: city.seed,
    width: city.width,
    height: city.height,
    tick: city.tick,
    funds: city.funds,
    taxRate: city.taxRate,
    grid: compactGrid,
    history: city.history || [],
    completedMilestones: city.completedMilestones || [],
    pendingEvent: city.pendingEvent || null,
    nextEventTick: city.nextEventTick ?? 6,
    eventCount: city.eventCount || 0,
    modifiers: city.modifiers || [],
    eventLog: (city.eventLog || []).slice(-12),
  });
}

export function deserializeCity(jsonStr) {
  const raw = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
  if (!raw || !Array.isArray(raw.grid) || !raw.width || !raw.height) {
    throw new Error('Invalid city save format');
  }

  const city = createCity({
    seed: raw.seed ?? 2026,
    width: raw.width,
    height: raw.height,
    starter: false,
    name: raw.name || 'Sunvale',
  });

  city.tick = Number(raw.tick) || 0;
  city.funds = Number(raw.funds ?? INITIAL_FUNDS);
  city.taxRate = clamp(Number(raw.taxRate ?? DEFAULT_TAX_RATE), 3, 18);
  city.history = Array.isArray(raw.history) ? raw.history.slice(-36) : [];
  city.completedMilestones = Array.isArray(raw.completedMilestones) ? raw.completedMilestones : [];
  city.pendingEvent = raw.pendingEvent || null;
  city.nextEventTick = Number(raw.nextEventTick ?? 6);
  city.eventCount = Number(raw.eventCount || 0);
  city.modifiers = Array.isArray(raw.modifiers) ? raw.modifiers : [];
  city.eventLog = Array.isArray(raw.eventLog) ? raw.eventLog.slice(-12) : [];

  for (let y = 0; y < city.height; y++) {
    for (let x = 0; x < city.width; x++) {
      const src = raw.grid[y]?.[x];
      const dst = city.grid[y][x];
      if (!src) continue;
      dst.terrain = src.terrain || TERRAIN.GRASS;
      dst.variant = Number(src.variant) || 0;
      dst.type = src.type || TILE_TYPE.EMPTY;
      dst.level = clamp(Number(src.level) || 0, 0, 3);
      dst.growth = clamp(Number(src.growth) || 0, 0, 100);
      updateTileCapacity(dst);
    }
  }

  recomputeSimulationFields(city);
  return city;
}

// ---------------------------------------------------------------------------
// Mayor's Mandate: goals & city events with trade-off choices
// ---------------------------------------------------------------------------

export const CITY_EVENTS = [
  {
    id: 'festival',
    title: 'Городской фестиваль',
    text: 'Жители просят устроить летний фестиваль на главной улице. Это дорого, но город оживёт.',
    choices: [
      { label: 'Провести фестиваль (−$150)', funds: -150, happiness: 8, months: 6, result: 'Фестиваль удался: +8 к счастью на 6 месяцев.' },
      { label: 'Отклонить, экономим', funds: 0, happiness: -3, months: 3, result: 'Жители разочарованы: −3 к счастью на 3 месяца.' },
    ],
  },
  {
    id: 'investor',
    title: 'Инвестор с заводом',
    text: 'Инвестор предлагает субсидию на развитие промышленности, но предупреждает о шуме и выбросах рядом с жильём.',
    choices: [
      { label: 'Принять субсидию (+$400)', funds: 400, happiness: -5, months: 6, result: 'Деньги в казне, но жители жалуются: −5 к счастью на 6 месяцев.' },
      { label: 'Отказать ради экологии', funds: 0, happiness: 4, months: 4, result: 'Чистый воздух оценён: +4 к счастью на 4 месяца.' },
    ],
  },
  {
    id: 'storm',
    title: 'Шторм над рекой',
    text: 'Шторм повредил дороги и крыши. Ремонт сейчас стоит денег, откладывание — нервов жителей.',
    choices: [
      { label: 'Ремонтировать сразу (−$200)', funds: -200, happiness: 2, months: 2, result: 'Город быстро восстановился: +2 к счастью.' },
      { label: 'Отложить ремонт', funds: 0, happiness: -7, months: 4, result: 'Ямы и протечки раздражают: −7 к счастью на 4 месяца.' },
    ],
  },
  {
    id: 'flu',
    title: 'Вспышка гриппа',
    text: 'Врачи предупреждают о вспышке гриппа. Профилактика и выездные бригады стоят денег.',
    choices: [
      { label: 'Финансировать профилактику (−$120)', funds: -120, happiness: 3, months: 3, result: 'Вспышка сдержана: +3 к счастью.' },
      { label: 'Надеяться на лучшее', funds: 0, happiness: -8, months: 3, result: 'Болеет полгорода: −8 к счастью на 3 месяца.' },
    ],
  },
  {
    id: 'grant',
    title: 'Грант на благоустройство',
    text: 'Штат предлагает грант на парки и клиники, но требует софинансирования из городского бюджета.',
    choices: [
      { label: 'Софинансировать (−$100, грант +$350)', funds: 250, happiness: 4, months: 4, result: 'Грант получен: казна +$250, +4 к счастью.' },
      { label: 'Пропустить программу', funds: 0, happiness: 0, months: 0, result: 'Грант ушёл соседнему городу.' },
    ],
  },
  {
    id: 'market',
    title: 'Ярмарка и туристы',
    text: 'Региональная ярмарка может пройти в Sunvale. Подготовка стоит денег, но принесёт выручку и известность.',
    choices: [
      { label: 'Принять ярмарку (−$100)', funds: 180, happiness: 5, months: 3, result: 'Ярмарка окупилась: казна +$180, +5 к счастью.' },
      { label: 'Отказаться от суеты', funds: 0, happiness: -2, months: 2, result: 'Тихо, но скучно: −2 к счастью.' },
    ],
  },
];

function pickEvent(city) {
  const idx = Math.abs(city.seed + (city.eventCount || 0) * 5 + city.tick) % CITY_EVENTS.length;
  const ev = CITY_EVENTS[idx];
  return { id: ev.id, tick: city.tick };
}

export function getPendingEvent(city) {
  if (!city.pendingEvent) return null;
  return CITY_EVENTS.find((e) => e.id === city.pendingEvent.id) || null;
}

export function resolveEvent(city, choiceIndex) {
  const ev = getPendingEvent(city);
  if (!ev) return { ok: false, reason: 'Нет активного события' };
  const choice = ev.choices[clamp(choiceIndex, 0, ev.choices.length - 1)];
  city.funds += choice.funds;
  if (choice.happiness !== 0 && choice.months > 0) {
    city.modifiers.push({ label: ev.title, happiness: choice.happiness, monthsLeft: choice.months });
  }
  city.eventLog.push({ tick: city.tick, text: `${ev.title}: ${choice.result}` });
  if (city.eventLog.length > 12) city.eventLog.shift();
  city.pendingEvent = null;
  city.eventCount = (city.eventCount || 0) + 1;
  city.nextEventTick = city.tick + 6;
  recomputeSimulationFields(city);
  return { ok: true, event: ev, choice };
}

export function getGoalProgress(city) {
  const next = MILESTONES.find((m) => !city.completedMilestones.includes(m.id)) || null;
  const currentTitle =
    [...MILESTONES].reverse().find((m) => city.completedMilestones.includes(m.id))?.title || 'Хутор';
  return {
    currentTitle,
    next,
    population: city.metrics.population,
    progress: next ? clamp(city.metrics.population / next.population, 0, 1) : 1,
  };
}
