import { GRID_WIDTH, GRID_HEIGHT, TERRAIN, TILE_TYPE } from './constants.js';

/**
 * Simple deterministic Mulberry32 PRNG for repeatable map generation.
 */
export function createRng(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createEmptyTile(x, y, terrain = TERRAIN.GRASS, variant = 0) {
  return {
    x,
    y,
    terrain,
    variant,
    type: TILE_TYPE.EMPTY,
    level: 0,
    growth: 0,
    connected: false,
    traffic: 0,
    pollution: 0,
    parkBonus: 0,
    landValue: 0,
    happiness: 65,
    population: 0,
    jobs: 0,
  };
}

/**
 * Generates a playable 24x18 terrain grid with a winding river and scattered groves.
 */
export function generateTerrain(seed = 2026, width = GRID_WIDTH, height = GRID_HEIGHT) {
  const rng = createRng(seed);
  const grid = [];

  // River runs roughly vertically with a gentle sine meander across x ~ 62% of map
  const riverCenterBase = Math.floor(width * 0.62) + (rng() * 2 - 1);
  const phase = rng() * Math.PI * 2;
  const freq = 0.34 + rng() * 0.1;

  for (let y = 0; y < height; y++) {
    const row = [];
    const riverCenter = riverCenterBase + Math.sin(y * freq + phase) * 2.1;

    for (let x = 0; x < width; x++) {
      const distToRiver = Math.abs(x - riverCenter);
      let terrain = TERRAIN.GRASS;

      if (distToRiver <= 0.95) {
        terrain = TERRAIN.WATER;
      } else if (distToRiver > 2.2) {
        // Place tree clusters away from the immediate starting central meadow
        const distFromStartHub = Math.hypot(x - Math.floor(width * 0.3), y - Math.floor(height * 0.5));
        const noise =
          Math.sin(x * 0.65 + seed) * Math.cos(y * 0.55 - seed * 0.5) +
          (rng() - 0.5) * 0.85;
        if (distFromStartHub > 3.8 && noise > 0.58) {
          terrain = TERRAIN.FOREST;
        }
      }

      row.push(createEmptyTile(x, y, terrain, Math.floor(rng() * 4)));
    }
    grid.push(row);
  }

  return grid;
}
