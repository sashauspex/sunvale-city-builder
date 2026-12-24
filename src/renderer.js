import { TERRAIN, TILE_TYPE, TOOLS, TOOL_META, OVERLAYS, ROAD_CAPACITY, LAND_VALUE_THRESHOLDS } from './constants.js';
import { isRoadLike, canPlaceTool, getTile } from './sim.js';

const BASE_TILE = 44;

const GRASS_SHADES = [
  '#56c750',
  '#4ebe4b',
  '#62cf55',
  '#47b547',
  '#6bd459',
  '#52c24d',
  '#5cc953',
  '#4ab848',
];
const WATER_SHADES = ['#18c4c7', '#14bac4', '#1fcbd0', '#12b1c1'];

const ROOF_PALETTE = [
  // Bright red / coral-red
  { main: '#ef4444', dark: '#b91c1c', light: '#ff7b7b', ridge: '#ffe4e4' },
  // Vivid royal / sky blue
  { main: '#3b82f6', dark: '#1d4ed8', light: '#60a5fa', ridge: '#dbeafe' },
  // Vibrant violet / purple
  { main: '#8b5cf6', dark: '#6d28d9', light: '#a78bfa', ridge: '#ede9fe' },
  // Bright turquoise / teal
  { main: '#14b8a6', dark: '#0f766e', light: '#2dd4bf', ridge: '#ccfbf1' },
];

const SUNSET_SHADOW_SOFT = 'rgba(54, 22, 62, 0.16)';
const SUNSET_SHADOW_DEEP = 'rgba(38, 16, 48, 0.28)';

function tileHash(x, y, salt = 0) {
  let h = ((x + 11) * 374761393 + (y + 17) * 668265263 + (salt + 1) * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0);
}

export class CityRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.cars = [];
    this.lastTime = 0;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * this.dpr);
    this.canvas.height = Math.round(rect.height * this.dpr);
  }

  fitToCity(city) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const worldW = city.width * BASE_TILE;
    const worldH = city.height * BASE_TILE;
    const padding = 48;
    const zoomX = (rect.width - padding * 2) / worldW;
    const zoomY = (rect.height - padding * 2) / worldH;
    const zoom = Math.max(0.55, Math.min(1.5, Math.min(zoomX, zoomY)));
    this.camera.zoom = zoom;
    this.camera.x = (rect.width - worldW * zoom) / 2;
    this.camera.y = (rect.height - worldH * zoom) / 2;
  }

  screenToTile(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = (sx - this.camera.x) / this.camera.zoom;
    const wy = (sy - this.camera.y) / this.camera.zoom;
    return {
      x: Math.floor(wx / BASE_TILE),
      y: Math.floor(wy / BASE_TILE),
    };
  }

  zoomAt(clientX, clientY, factor) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const oldZoom = this.camera.zoom;
    const newZoom = Math.max(0.45, Math.min(2.4, oldZoom * factor));
    const ratio = newZoom / oldZoom;
    this.camera.x = sx - (sx - this.camera.x) * ratio;
    this.camera.y = sy - (sy - this.camera.y) * ratio;
    this.camera.zoom = newZoom;
  }

  syncCars(city, dt, paused) {
    // Collect all road tiles
    const roads = [];
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        const t = city.grid[y][x];
        if (isRoadLike(t)) roads.push(t);
      }
    }

    if (roads.length === 0) {
      this.cars = [];
      return;
    }

    const desiredCars = Math.min(
      65,
      Math.max(roads.length > 0 ? 2 : 0, Math.round(city.metrics.population / 7) + Math.floor(roads.length / 4))
    );

    while (this.cars.length < desiredCars) {
      const road = roads[Math.floor(Math.random() * roads.length)];
      const neighbors = this.getRoadNeighbors(city, road.x, road.y);
      const target = neighbors.length > 0 ? neighbors[Math.floor(Math.random() * neighbors.length)] : road;
      const palette = ['#fff7ed', '#ef4444', '#facc15', '#38bdf8', '#f97316', '#a855f7', '#2dd4bf'];
      this.cars.push({
        x: road.x,
        y: road.y,
        tx: target.x,
        ty: target.y,
        progress: Math.random(),
        color: palette[Math.floor(Math.random() * palette.length)],
        speed: 0.9 + Math.random() * 0.6,
      });
    }
    if (this.cars.length > desiredCars) {
      this.cars.length = desiredCars;
    }

    if (paused) return;

    for (const car of this.cars) {
      const tile = getTile(city, car.x, car.y);
      if (!isRoadLike(tile)) {
        const r = roads[Math.floor(Math.random() * roads.length)];
        car.x = r.x;
        car.y = r.y;
        car.tx = r.x;
        car.ty = r.y;
        car.progress = 0;
        continue;
      }

      const ratio = tile.traffic / ROAD_CAPACITY;
      const congestionSlowdown = ratio > 0.9 ? 0.35 : ratio > 0.55 ? 0.65 : 1.0;
      car.progress += dt * car.speed * congestionSlowdown * 1.45;

      if (car.progress >= 1) {
        const prevX = car.x;
        const prevY = car.y;
        car.x = car.tx;
        car.y = car.ty;
        car.progress = 0;

        const neighbors = this.getRoadNeighbors(city, car.x, car.y);
        if (neighbors.length === 0) {
          car.tx = car.x;
          car.ty = car.y;
        } else {
          const forward = neighbors.filter((n) => n.x !== prevX || n.y !== prevY);
          const pool = forward.length > 0 ? forward : neighbors;
          const next = pool[Math.floor(Math.random() * pool.length)];
          car.tx = next.x;
          car.ty = next.y;
        }
      }
    }
  }

  getRoadNeighbors(city, x, y) {
    const out = [];
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    for (const [dx, dy] of dirs) {
      const nb = getTile(city, x + dx, y + dy);
      if (isRoadLike(nb)) out.push(nb);
    }
    return out;
  }

  render(city, state, nowMs = performance.now()) {
    const dt = this.lastTime ? Math.min(0.05, (nowMs - this.lastTime) / 1000) : 0.016;
    this.lastTime = nowMs;
    this.syncCars(city, dt, state.speed === 0);

    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    if (!width || !height) return;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const viewW = width / this.dpr;
    const viewH = height / this.dpr;

    // Warm golden-hour sunset backdrop framing the diorama
    const bgGrad = ctx.createLinearGradient(0, 0, viewW, viewH);
    bgGrad.addColorStop(0, '#f8d3a4');
    bgGrad.addColorStop(0.5, '#eeb698');
    bgGrad.addColorStop(1, '#d69796');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    // Warm solar glow from upper-left
    const sunHalo = ctx.createRadialGradient(
      viewW * 0.14,
      viewH * 0.08,
      12,
      viewW * 0.14,
      viewH * 0.08,
      Math.max(viewW, viewH) * 0.68
    );
    sunHalo.addColorStop(0, 'rgba(255, 232, 152, 0.62)');
    sunHalo.addColorStop(0.42, 'rgba(255, 192, 118, 0.24)');
    sunHalo.addColorStop(1, 'rgba(255, 160, 118, 0)');
    ctx.fillStyle = sunHalo;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.translate(this.camera.x, this.camera.y);
    ctx.scale(this.camera.zoom, this.camera.zoom);

    const worldW = city.width * BASE_TILE;
    const worldH = city.height * BASE_TILE;

    // Layered volumetric diorama drop shadow
    ctx.fillStyle = 'rgba(72, 28, 56, 0.16)';
    ctx.fillRect(11, 14, worldW, worldH);
    ctx.fillStyle = 'rgba(46, 18, 44, 0.24)';
    ctx.fillRect(5, 7, worldW, worldH);

    const timeSec = nowMs / 1000;

    // 1. Base terrain & soft surveyor grid
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        const tile = city.grid[y][x];
        const px = x * BASE_TILE;
        const py = y * BASE_TILE;

        if (tile.terrain === TERRAIN.WATER) {
          this.drawWaterTile(ctx, city, tile, px, py, timeSec);
        } else {
          this.drawGrassTile(ctx, tile, px, py);
        }

        // Delicate surveyor grid line (keeps land buildable & clear without breaking water flow)
        if (tile.terrain !== TERRAIN.WATER) {
          ctx.strokeStyle = 'rgba(18, 66, 28, 0.055)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px, py, BASE_TILE, BASE_TILE);
        }

        if (tile.terrain === TERRAIN.FOREST && tile.type === TILE_TYPE.EMPTY) {
          this.drawForest(ctx, px, py, tile.variant, x, y);
        }
      }
    }

    // 2. Roads & Bridges
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        const tile = city.grid[y][x];
        if (isRoadLike(tile)) {
          this.drawRoad(ctx, city, tile, state.overlay);
        }
      }
    }

    // 3. Moving vehicles with warm sunset headlight cones
    for (const car of this.cars) {
      const cx = (car.x + (car.tx - car.x) * car.progress + 0.5) * BASE_TILE;
      const cy = (car.y + (car.ty - car.y) * car.progress + 0.5) * BASE_TILE;
      const dx = car.tx - car.x;
      const dy = car.ty - car.y;
      const ox = dy !== 0 ? -dy * 3.8 : 0;
      const oy = dx !== 0 ? dx * 3.8 : 0;
      const vx = cx + ox;
      const vy = cy + oy;
      const angle = dx === 0 && dy === 0 ? 0 : Math.atan2(dy, dx);

      ctx.save();
      ctx.translate(vx, vy);
      ctx.rotate(angle);

      // Soft warm headlight glow
      ctx.fillStyle = 'rgba(255, 236, 150, 0.42)';
      ctx.beginPath();
      ctx.ellipse(5.0, 0, 3.6, 2.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cast shadow
      ctx.fillStyle = 'rgba(34, 16, 44, 0.34)';
      ctx.fillRect(-3.0, -1.2, 7.0, 4.5);

      // Car body
      ctx.fillStyle = car.color;
      ctx.fillRect(-3.6, -2.2, 7.2, 4.4);

      // Windshield + roof highlight
      ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
      ctx.fillRect(0.4, -1.6, 1.8, 3.2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
      ctx.fillRect(-2.4, -1.5, 2.3, 1.4);

      ctx.restore();
    }

    // 4. Buildings & Parks
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        const tile = city.grid[y][x];
        if (tile.type === TILE_TYPE.EMPTY || isRoadLike(tile)) continue;
        const px = x * BASE_TILE;
        const py = y * BASE_TILE;

        if (tile.type === TILE_TYPE.PARK) {
          this.drawPark(ctx, px, py, timeSec, tile);
        } else if (tile.type === TILE_TYPE.POWER) {
          this.drawPower(ctx, px, py, timeSec, tile);
        } else if (tile.type === TILE_TYPE.CLINIC) {
          this.drawClinic(ctx, px, py, tile);
        } else if (tile.type === TILE_TYPE.RESIDENTIAL) {
          this.drawResidential(ctx, px, py, tile, timeSec);
        } else if (tile.type === TILE_TYPE.COMMERCIAL) {
          this.drawCommercial(ctx, px, py, tile, timeSec);
        } else if (tile.type === TILE_TYPE.INDUSTRIAL) {
          this.drawIndustrial(ctx, px, py, tile, timeSec);
        }
      }
    }

    // 4b. Warm golden-hour sunset lighting wash (kept beneath overlays & status badges)
    const sunWash = ctx.createLinearGradient(0, 0, worldW, worldH);
    sunWash.addColorStop(0, 'rgba(255, 206, 110, 0.19)');
    sunWash.addColorStop(0.48, 'rgba(255, 168, 96, 0.06)');
    sunWash.addColorStop(1, 'rgba(116, 44, 96, 0.12)');
    ctx.fillStyle = sunWash;
    ctx.fillRect(0, 0, worldW, worldH);

    // Subtle sunlit warm corner bloom on upper-left of the map
    const mapSun = ctx.createRadialGradient(0, 0, 10, 0, 0, worldW * 0.52);
    mapSun.addColorStop(0, 'rgba(255, 232, 148, 0.18)');
    mapSun.addColorStop(1, 'rgba(255, 200, 120, 0)');
    ctx.fillStyle = mapSun;
    ctx.fillRect(0, 0, worldW, worldH);

    // Subtle smog hint on heavily polluted tiles even in default map mode
    if (state.overlay === OVERLAYS.NONE) {
      for (let y = 0; y < city.height; y++) {
        for (let x = 0; x < city.width; x++) {
          const tile = city.grid[y][x];
          if (tile.pollution >= 9) {
            const alpha = Math.min(0.26, (tile.pollution - 8) / 44);
            ctx.fillStyle = `rgba(118, 72, 36, ${alpha.toFixed(2)})`;
            ctx.fillRect(x * BASE_TILE, y * BASE_TILE, BASE_TILE, BASE_TILE);
          }
        }
      }
    }

    // 4c. Status badges & Happiness overlay on zones (drawn above lighting wash for maximum clarity)
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        const tile = city.grid[y][x];
        if (tile.type === TILE_TYPE.EMPTY || isRoadLike(tile)) continue;
        const px = x * BASE_TILE;
        const py = y * BASE_TILE;

        // No-power / brownout badge for zones
        if (
          (tile.type === TILE_TYPE.RESIDENTIAL ||
            tile.type === TILE_TYPE.COMMERCIAL ||
            tile.type === TILE_TYPE.INDUSTRIAL) &&
          !tile.powered &&
          tile.level > 0
        ) {
          this.drawStatusBadge(
            ctx,
            px + 9.5,
            py + 9.5,
            tile.powerOverload ? '#7f1d1d' : '#1e293b',
            tile.powerOverload ? '#f87171' : '#fde047',
            tile.powerOverload ? '#fecaca' : '#fde047',
            '⚡'
          );
        }

        // Service overload badge on power plant or clinic
        if (
          (tile.type === TILE_TYPE.POWER || tile.type === TILE_TYPE.CLINIC) &&
          tile.connected &&
          tile.serviceOverloaded
        ) {
          this.drawStatusBadge(ctx, px + BASE_TILE - 9.5, py + 9.5, '#dc2626', '#ffffff', '#ffffff', '!');
        }

        // Disconnected warning badge
        if (!tile.connected) {
          this.drawStatusBadge(ctx, px + BASE_TILE - 9.5, py + 9.5, '#f59e0b', '#ffffff', '#1e293b', '!');
        }

        // Happiness overlay on zones
        if (
          state.overlay === OVERLAYS.HAPPINESS &&
          tile.type !== TILE_TYPE.PARK &&
          tile.type !== TILE_TYPE.POWER &&
          tile.type !== TILE_TYPE.CLINIC
        ) {
          const h = tile.happiness;
          const color =
            h >= 75
              ? 'rgba(34, 197, 94, 0.44)'
              : h >= 50
                ? 'rgba(234, 179, 8, 0.44)'
                : 'rgba(239, 68, 68, 0.5)';
          ctx.fillStyle = color;
          ctx.fillRect(px + 2, py + 2, BASE_TILE - 4, BASE_TILE - 4);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
          ctx.fillRect(px + 8, py + BASE_TILE - 16, BASE_TILE - 16, 12);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 9.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${h}%`, px + BASE_TILE / 2, py + BASE_TILE - 10);
        }
      }
    }

    // 5. Pollution overlay across all tiles
    if (state.overlay === OVERLAYS.POLLUTION) {
      for (let y = 0; y < city.height; y++) {
        for (let x = 0; x < city.width; x++) {
          const tile = city.grid[y][x];
          if (tile.pollution <= 0.5) continue;
          const alpha = Math.min(0.68, tile.pollution / 28);
          ctx.fillStyle = `rgba(116, 63, 24, ${alpha.toFixed(2)})`;
          ctx.fillRect(x * BASE_TILE, y * BASE_TILE, BASE_TILE, BASE_TILE);
          if (tile.pollution >= 6) {
            ctx.strokeStyle = 'rgba(217, 119, 6, 0.45)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x * BASE_TILE + 1.5, y * BASE_TILE + 1.5, BASE_TILE - 3, BASE_TILE - 3);
          }
        }
      }
    }

    // 5b. Services overlay: powered green, overload amber, out-of-range red, clinic borders, service load
    if (state.overlay === OVERLAYS.SERVICES) {
      for (let y = 0; y < city.height; y++) {
        for (let x = 0; x < city.width; x++) {
          const tile = city.grid[y][x];
          const isZone =
            tile.type === TILE_TYPE.RESIDENTIAL ||
            tile.type === TILE_TYPE.COMMERCIAL ||
            tile.type === TILE_TYPE.INDUSTRIAL;
          if (isZone) {
            ctx.fillStyle = tile.powered
              ? 'rgba(34,197,94,0.40)'
              : tile.powerOverload
                ? 'rgba(245,158,11,0.56)'
                : 'rgba(239,68,68,0.48)';
            ctx.fillRect(x * BASE_TILE + 2, y * BASE_TILE + 2, BASE_TILE - 4, BASE_TILE - 4);
          }
          if (tile.type === TILE_TYPE.RESIDENTIAL && tile.clinicCovered) {
            ctx.strokeStyle = 'rgba(2,132,199,0.92)';
            ctx.lineWidth = 2;
            ctx.strokeRect(x * BASE_TILE + 4, y * BASE_TILE + 4, BASE_TILE - 8, BASE_TILE - 8);
          } else if (tile.type === TILE_TYPE.RESIDENTIAL && tile.clinicOverload) {
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = 'rgba(225,29,72,0.95)';
            ctx.lineWidth = 2;
            ctx.strokeRect(x * BASE_TILE + 4, y * BASE_TILE + 4, BASE_TILE - 8, BASE_TILE - 8);
            ctx.restore();
          }
        }
      }

      // Service radii & load pills
      for (let y = 0; y < city.height; y++) {
        for (let x = 0; x < city.width; x++) {
          const tile = city.grid[y][x];
          if ((tile.type !== TILE_TYPE.POWER && tile.type !== TILE_TYPE.CLINIC) || !tile.connected) continue;
          const isPower = tile.type === TILE_TYPE.POWER;
          const r = isPower ? TOOL_META[TOOLS.POWER].radius : TOOL_META[TOOLS.CLINIC].radius;
          const cx = (x + 0.5) * BASE_TILE;
          const cy = (y + 0.5) * BASE_TILE;

          ctx.save();
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = isPower ? 'rgba(202,138,4,0.82)' : 'rgba(2,132,199,0.82)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cx, cy, (r + 0.3) * BASE_TILE, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          const px = x * BASE_TILE;
          const py = y * BASE_TILE;
          ctx.fillStyle = tile.serviceOverloaded ? 'rgba(185,28,28,0.94)' : 'rgba(15,23,42,0.88)';
          ctx.fillRect(px + 3, py + BASE_TILE - 14, BASE_TILE - 6, 11);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 8.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${tile.serviceLoad}/${tile.serviceCapacity}`, cx, py + BASE_TILE - 8.5);
        }
      }
    }

    // 5c. Land Value & Districts overlay: red (<40), amber (40..55), emerald (56..74), purple+gold (75+)
    if (state.overlay === OVERLAYS.LAND_VALUE) {
      for (let y = 0; y < city.height; y++) {
        for (let x = 0; x < city.width; x++) {
          const tile = city.grid[y][x];
          if (tile.terrain === TERRAIN.WATER) continue;
          const lv = tile.landValue ?? 0;
          const px = x * BASE_TILE;
          const py = y * BASE_TILE;

          let fill = 'rgba(239, 68, 68, 0.34)';
          if (lv >= LAND_VALUE_THRESHOLDS.PRIME) fill = 'rgba(139, 92, 246, 0.48)';
          else if (lv >= LAND_VALUE_THRESHOLDS.LEVEL_3) fill = 'rgba(16, 185, 129, 0.42)';
          else if (lv >= LAND_VALUE_THRESHOLDS.LEVEL_2) fill = 'rgba(234, 179, 8, 0.38)';

          ctx.fillStyle = fill;
          ctx.fillRect(px + 1.5, py + 1.5, BASE_TILE - 3, BASE_TILE - 3);

          if (lv >= LAND_VALUE_THRESHOLDS.PRIME) {
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.88)';
            ctx.lineWidth = 1.6;
            ctx.strokeRect(px + 2.5, py + 2.5, BASE_TILE - 5, BASE_TILE - 5);
          }

          const isZone =
            tile.type === TILE_TYPE.RESIDENTIAL ||
            tile.type === TILE_TYPE.COMMERCIAL ||
            tile.type === TILE_TYPE.INDUSTRIAL;
          if (isZone) {
            ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
            ctx.fillRect(px + 8, py + BASE_TILE - 16, BASE_TILE - 16, 12);
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 9.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`${lv}`, px + BASE_TILE / 2, py + BASE_TILE - 10);
          } else if (!isRoadLike(tile)) {
            ctx.font = 'bold 9.5px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
            ctx.fillText(`${lv}`, px + BASE_TILE / 2 + 0.7, py + BASE_TILE / 2 + 0.7);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
            ctx.fillText(`${lv}`, px + BASE_TILE / 2, py + BASE_TILE / 2);
          }
        }
      }
    }

    // 6. Placement preview (single tile or drag line) & service/park/smog radius preview
    if (state.previewTiles && state.previewTiles.length > 0) {
      for (const pt of state.previewTiles) {
        const check = canPlaceTool(city, pt.x, pt.y, state.tool);
        const px = pt.x * BASE_TILE;
        const py = pt.y * BASE_TILE;
        ctx.fillStyle = check.ok ? 'rgba(16, 185, 129, 0.36)' : 'rgba(239, 68, 68, 0.40)';
        ctx.fillRect(px + 1, py + 1, BASE_TILE - 2, BASE_TILE - 2);
        ctx.strokeStyle = check.ok ? '#059669' : '#dc2626';
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 1, py + 1, BASE_TILE - 2, BASE_TILE - 2);
      }
    } else if (
      state.hoverTile &&
      state.hoverTile.x >= 0 &&
      state.hoverTile.x < city.width &&
      state.hoverTile.y >= 0 &&
      state.hoverTile.y < city.height
    ) {
      const px = state.hoverTile.x * BASE_TILE;
      const py = state.hoverTile.y * BASE_TILE;
      const check = canPlaceTool(city, state.hoverTile.x, state.hoverTile.y, state.tool);
      const isInspect = state.tool === 'inspect';
      ctx.strokeStyle = isInspect ? '#2563eb' : check.ok ? '#059669' : '#dc2626';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(px + 1.5, py + 1.5, BASE_TILE - 3, BASE_TILE - 3);

      const previewRadius =
        state.tool === TOOLS.POWER
          ? { r: TOOL_META[TOOLS.POWER].radius + 0.3, stroke: 'rgba(202, 138, 4, 0.9)', fill: 'rgba(250, 204, 21, 0.14)' }
          : state.tool === TOOLS.CLINIC
            ? { r: TOOL_META[TOOLS.CLINIC].radius + 0.3, stroke: 'rgba(2, 132, 199, 0.9)', fill: 'rgba(56, 189, 248, 0.14)' }
            : state.tool === TOOLS.PARK
              ? { r: 3.1, stroke: 'rgba(236, 72, 153, 0.85)', fill: 'rgba(244, 114, 182, 0.12)' }
              : state.tool === TOOLS.INDUSTRIAL
                ? { r: 3.1, stroke: 'rgba(180, 83, 9, 0.8)', fill: 'rgba(217, 119, 6, 0.12)' }
                : null;
      if (previewRadius) {
        const cx = (state.hoverTile.x + 0.5) * BASE_TILE;
        const cy = (state.hoverTile.y + 0.5) * BASE_TILE;
        ctx.save();
        ctx.fillStyle = previewRadius.fill;
        ctx.beginPath();
        ctx.arc(cx, cy, previewRadius.r * BASE_TILE, 0, Math.PI * 2);
        ctx.fill();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = previewRadius.stroke;
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. Selected tile highlight
    if (state.selectedTile) {
      const px = state.selectedTile.x * BASE_TILE;
      const py = state.selectedTile.y * BASE_TILE;
      ctx.strokeStyle = '#1e1b4b';
      ctx.lineWidth = 2.6;
      ctx.strokeRect(px + 2, py + 2, BASE_TILE - 4, BASE_TILE - 4);
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(px + 4, py + 4, BASE_TILE - 8, BASE_TILE - 8);
    }

    // Warm sunlit outer map border
    ctx.strokeStyle = 'rgba(255, 244, 222, 0.76)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-1.5, -1.5, worldW + 3, worldH + 3);
    ctx.strokeStyle = 'rgba(66, 36, 52, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, worldW, worldH);

    ctx.restore();
  }

  drawStatusBadge(ctx, cx, cy, fill, stroke, textFill, symbol) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
    ctx.beginPath();
    ctx.arc(cx + 0.8, cy + 1.2, 7.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, 6.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = textFill;
    ctx.font = 'bold 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, cx, cy + 0.5);
    ctx.restore();
  }

  drawGrassTile(ctx, tile, px, py) {
    const h = tileHash(tile.x, tile.y, tile.variant);
    // Smooth spatial rolling-meadow warmth blended with gentle per-tile variation
    const wave = Math.sin(tile.x * 0.42 + tile.y * 0.31) * 0.5 + Math.cos(tile.x * 0.23 - tile.y * 0.47) * 0.5;
    const baseIdx = Math.max(0, Math.min(GRASS_SHADES.length - 1, Math.floor(((wave + 1) * 0.5) * 4) + (h % 4)));
    ctx.fillStyle = GRASS_SHADES[baseIdx];
    ctx.fillRect(px, py, BASE_TILE + 0.6, BASE_TILE + 0.6);

    // Subtle sunlit warm meadow glow on sunlit hill patches
    if (wave > 0.18) {
      ctx.fillStyle = `rgba(176, 240, 96, ${((wave - 0.18) * 0.22).toFixed(2)})`;
      ctx.fillRect(px, py, BASE_TILE + 0.6, BASE_TILE + 0.6);
    } else if (wave < -0.22) {
      ctx.fillStyle = `rgba(24, 108, 46, ${((-wave - 0.22) * 0.16).toFixed(2)})`;
      ctx.fillRect(px, py, BASE_TILE + 0.6, BASE_TILE + 0.6);
    }

    // Painterly grass blades & delicate wildflowers on open meadow tiles
    if (tile.type === TILE_TYPE.EMPTY && tile.terrain === TERRAIN.GRASS) {
      const tuftCount = 2 + (h % 2);
      ctx.strokeStyle = 'rgba(26, 98, 38, 0.34)';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < tuftCount; i++) {
        const th = tileHash(tile.x, tile.y, 10 + i);
        const gx = px + 6 + (th % 32);
        const gy = py + 10 + ((th >>> 6) % 28);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx - 2.0, gy - 3.6);
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + 1.9, gy - 3.3);
        ctx.stroke();
      }

      // Delicate warm wildflowers on ~35% of empty grass tiles
      if ((h >>> 9) % 3 === 0) {
        const flowerColors = ['#fef08a', '#fda4af', '#fffbeb', '#f9a8d4'];
        const fc = flowerColors[(h >>> 12) % flowerColors.length];
        const fx = px + 9 + ((h >>> 14) % 26);
        const fy = py + 9 + ((h >>> 19) % 26);
        ctx.fillStyle = fc;
        ctx.beginPath();
        ctx.arc(fx, fy, 1.55, 0, Math.PI * 2);
        ctx.arc(fx + 4.4, fy + 2.4, 1.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawWaterTile(ctx, city, tile, px, py, timeSec) {
    const h = tileHash(tile.x, tile.y, tile.variant);
    const nLand = getTile(city, tile.x, tile.y - 1)?.terrain !== TERRAIN.WATER;
    const sLand = getTile(city, tile.x, tile.y + 1)?.terrain !== TERRAIN.WATER;
    const wLand = getTile(city, tile.x - 1, tile.y)?.terrain !== TERRAIN.WATER;
    const eLand = getTile(city, tile.x + 1, tile.y)?.terrain !== TERRAIN.WATER;

    // Seamless turquoise river tone (no boxy tile-to-tile gradient seams)
    const isShore = nLand || sLand || wLand || eLand;
    ctx.fillStyle = isShore ? '#1ac8ca' : WATER_SHADES[h % WATER_SHADES.length];
    ctx.fillRect(px, py, BASE_TILE + 0.8, BASE_TILE + 0.8);

    // Soft deeper turquoise river current strip in center
    ctx.fillStyle = 'rgba(10, 148, 178, 0.24)';
    ctx.fillRect(px + (wLand ? 8 : 0), py + (nLand ? 8 : 0), BASE_TILE - (wLand ? 8 : 0) - (eLand ? 8 : 0) + 0.8, BASE_TILE - (nLand ? 8 : 0) - (sLand ? 8 : 0) + 0.8);

    // Warm sandy-golden riverbanks & shimmering pale-aqua shallows along land borders
    const foamPulse = 0.5 + 0.5 * Math.sin(timeSec * 2.2 + tile.x * 0.8 + tile.y * 0.7);
    const sandColor = '#ebd09a';
    const shallowColor = 'rgba(94, 245, 240, 0.34)';
    const foamColor = `rgba(228, 255, 253, ${(0.42 + foamPulse * 0.22).toFixed(2)})`;

    if (nLand) {
      ctx.fillStyle = sandColor;
      ctx.fillRect(px, py, BASE_TILE + 0.8, 3.0);
      ctx.fillStyle = foamColor;
      ctx.fillRect(px, py + 3.0, BASE_TILE + 0.8, 2.0);
      ctx.fillStyle = shallowColor;
      ctx.fillRect(px, py + 5.0, BASE_TILE + 0.8, 3.5);
    }
    if (sLand) {
      ctx.fillStyle = sandColor;
      ctx.fillRect(px, py + BASE_TILE - 3.0, BASE_TILE + 0.8, 3.0);
      ctx.fillStyle = foamColor;
      ctx.fillRect(px, py + BASE_TILE - 5.0, BASE_TILE + 0.8, 2.0);
      ctx.fillStyle = shallowColor;
      ctx.fillRect(px, py + BASE_TILE - 8.5, BASE_TILE + 0.8, 3.5);
    }
    if (wLand) {
      ctx.fillStyle = sandColor;
      ctx.fillRect(px, py, 3.0, BASE_TILE + 0.8);
      ctx.fillStyle = foamColor;
      ctx.fillRect(px + 3.0, py, 2.0, BASE_TILE + 0.8);
      ctx.fillStyle = shallowColor;
      ctx.fillRect(px + 5.0, py, 3.5, BASE_TILE + 0.8);
    }
    if (eLand) {
      ctx.fillStyle = sandColor;
      ctx.fillRect(px + BASE_TILE - 3.0, py, 3.0, BASE_TILE + 0.8);
      ctx.fillStyle = foamColor;
      ctx.fillRect(px + BASE_TILE - 5.0, py, 2.0, BASE_TILE + 0.8);
      ctx.fillStyle = shallowColor;
      ctx.fillRect(px + BASE_TILE - 8.5, py, 3.5, BASE_TILE + 0.8);
    }

    // Animated flowing turquoise wave ribbons
    const wave1 = Math.sin(timeSec * 1.9 + tile.x * 0.85 + tile.y * 0.95) * 3.2;
    const wave2 = Math.cos(timeSec * 1.5 + tile.x * 1.1 - tile.y * 0.7) * 2.8;
    ctx.strokeStyle = 'rgba(198, 255, 252, 0.56)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(px + 8 + wave1, py + 13.5);
    ctx.quadraticCurveTo(px + 15 + wave1, py + 11.4, px + 22 + wave1, py + 13.5);
    ctx.moveTo(px + 17 - wave2, py + 30.5);
    ctx.quadraticCurveTo(px + 25 - wave2, py + 28.6, px + 33 - wave2, py + 30.5);
    ctx.stroke();

    // Sparkling warm golden sunset glints on the river
    const glint = Math.pow(0.5 + 0.5 * Math.sin(timeSec * 2.7 + tile.x * 1.9 + tile.y * 1.3), 2.4);
    if (glint > 0.2) {
      const gx = px + 11 + (h % 22);
      const gy = py + 11 + ((h >>> 4) % 22);
      ctx.fillStyle = `rgba(255, 238, 168, ${(glint * 0.88).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(gx, gy, 3.8 * glint + 1.2, 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 255, ${(glint * 0.85).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(gx, gy, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawForest(ctx, px, py, variant, x, y) {
    const spots = [
      [12, 14, 7.6],
      [30, 13, 8.4],
      [21, 28, 9.0],
      [33, 31, 7.0],
    ];
    for (let i = 0; i < 3; i++) {
      const [ox, oy, r] = spots[(i + variant) % spots.length];
      const cx = px + ox;
      const cy = py + oy;

      // Elongated warm-plum volumetric tree shadow
      ctx.fillStyle = SUNSET_SHADOW_DEEP;
      ctx.beginPath();
      ctx.ellipse(cx + 3.6, cy + 4.2, r * 1.0, r * 0.82, 0.35, 0, Math.PI * 2);
      ctx.fill();

      // Bark trunk
      ctx.fillStyle = '#6b4226';
      ctx.fillRect(cx - 1.3, cy + r * 0.45, 2.6, 3.6);

      // Deep emerald canopy base
      ctx.fillStyle = i % 2 === 0 ? '#1c8444' : '#239149';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Rich sunlit foliage puff
      ctx.fillStyle = i % 2 === 0 ? '#36bc57' : '#45c85e';
      ctx.beginPath();
      ctx.arc(cx - 1.2, cy - 1.4, r * 0.78, 0, Math.PI * 2);
      ctx.fill();

      // Golden-lime sunset rim highlight on top-left
      ctx.fillStyle = 'rgba(190, 248, 118, 0.78)';
      ctx.beginPath();
      ctx.arc(cx - r * 0.3, cy - r * 0.32, r * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }

    if ((tileHash(x, y, 77) % 5) === 0) {
      ctx.fillStyle = '#f9a8d4';
      ctx.beginPath();
      ctx.arc(px + 22, py + 25, 1.5, 0, Math.PI * 2);
      ctx.arc(px + 25, py + 27, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawRoad(ctx, city, tile, overlay) {
    const px = tile.x * BASE_TILE;
    const py = tile.y * BASE_TILE;
    const cx = px + BASE_TILE / 2;
    const cy = py + BASE_TILE / 2;

    const n = isRoadLike(getTile(city, tile.x, tile.y - 1));
    const e = isRoadLike(getTile(city, tile.x + 1, tile.y));
    const s = isRoadLike(getTile(city, tile.x, tile.y + 1));
    const w = isRoadLike(getTile(city, tile.x - 1, tile.y));

    const isBridge = tile.type === TILE_TYPE.BRIDGE;
    const roadW = 24;
    const curbW = 28;
    const half = roadW / 2;
    const curbHalf = curbW / 2;

    if (isBridge) {
      // Volumetric bridge shadow cast onto turquoise water
      ctx.fillStyle = 'rgba(12, 46, 68, 0.36)';
      ctx.fillRect(px + 6, py + 8, BASE_TILE - 6, BASE_TILE - 6);

      // Warm sandstone/timber bridge deck
      ctx.fillStyle = '#d6b489';
      ctx.fillRect(px + 2, py + 3, BASE_TILE - 4, BASE_TILE - 6);
      ctx.fillStyle = '#f2dab8';
      ctx.fillRect(px + 3, py + 4, BASE_TILE - 6, 3);
    } else {
      // Warm stone sidewalk curbs
      ctx.fillStyle = '#e7dbc6';
      ctx.fillRect(cx - curbHalf, cy - curbHalf, curbW, curbW);
      if (n) ctx.fillRect(cx - curbHalf, py, curbW, BASE_TILE / 2);
      if (s) ctx.fillRect(cx - curbHalf, cy, curbW, BASE_TILE / 2);
      if (w) ctx.fillRect(px, cy - curbHalf, BASE_TILE / 2, curbW);
      if (e) ctx.fillRect(cx, cy - curbHalf, BASE_TILE / 2, curbW);
    }

    // Warm twilight-slate asphalt
    ctx.fillStyle = isBridge ? '#4c5368' : '#3d4456';
    ctx.fillRect(cx - half, cy - half, roadW, roadW);
    if (n) ctx.fillRect(cx - half, py, roadW, BASE_TILE / 2);
    if (s) ctx.fillRect(cx - half, cy, roadW, BASE_TILE / 2);
    if (w) ctx.fillRect(px, cy - half, BASE_TILE / 2, roadW);
    if (e) ctx.fillRect(cx, cy - half, BASE_TILE / 2, roadW);

    // Bridge guardrails with sunlit cream highlight
    if (isBridge) {
      ctx.strokeStyle = '#fff5e2';
      ctx.lineWidth = 2.2;
      if (!n) {
        ctx.beginPath();
        ctx.moveTo(px + 3, cy - half - 1);
        ctx.lineTo(px + BASE_TILE - 3, cy - half - 1);
        ctx.stroke();
      }
      if (!s) {
        ctx.beginPath();
        ctx.moveTo(px + 3, cy + half + 1);
        ctx.lineTo(px + BASE_TILE - 3, cy + half + 1);
        ctx.stroke();
      }
      if (!w && (n || s)) {
        ctx.beginPath();
        ctx.moveTo(cx - half - 1, py + 3);
        ctx.lineTo(cx - half - 1, py + BASE_TILE - 3);
        ctx.stroke();
      }
      if (!e && (n || s)) {
        ctx.beginPath();
        ctx.moveTo(cx + half + 1, py + 3);
        ctx.lineTo(cx + half + 1, py + BASE_TILE - 3);
        ctx.stroke();
      }
    }

    // Warm golden dashed centerlines
    ctx.strokeStyle = 'rgba(254, 226, 126, 0.88)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    if (n) {
      ctx.moveTo(cx, py + 2);
      ctx.lineTo(cx, cy);
    }
    if (s) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, py + BASE_TILE - 2);
    }
    if (w) {
      ctx.moveTo(px + 2, cy);
      ctx.lineTo(cx, cy);
    }
    if (e) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(px + BASE_TILE - 2, cy);
    }
    if (!n && !s && !w && !e) {
      ctx.moveTo(cx - 5, cy);
      ctx.lineTo(cx + 5, cy);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Traffic overlay ribbon
    if (overlay === OVERLAYS.TRAFFIC) {
      const ratio = tile.traffic / ROAD_CAPACITY;
      let color = 'rgba(34, 197, 94, 0.70)';
      if (ratio >= 0.9) color = 'rgba(239, 68, 68, 0.84)';
      else if (ratio >= 0.55) color = 'rgba(245, 158, 11, 0.82)';
      ctx.fillStyle = color;
      ctx.fillRect(px + 5, py + 5, BASE_TILE - 10, BASE_TILE - 10);

      if (tile.traffic > 0) {
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${tile.traffic}`, cx, cy);
      }
    }
  }

  drawPark(ctx, px, py, timeSec, tile) {
    // Rich emerald manicured park lawn
    ctx.fillStyle = '#47c455';
    ctx.fillRect(px + 2.5, py + 2.5, BASE_TILE - 5, BASE_TILE - 5);
    ctx.strokeStyle = 'rgba(255, 245, 200, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);

    // Warm sunlit sandstone cross paths
    ctx.fillStyle = '#f3e5cc';
    ctx.fillRect(px + BASE_TILE / 2 - 2.6, py + 4, 5.2, BASE_TILE - 8);
    ctx.fillRect(px + 4, py + BASE_TILE / 2 - 2.6, BASE_TILE - 8, 5.2);

    // Central plaza & shimmering turquoise fountain
    const cx = px + BASE_TILE / 2;
    const cy = py + BASE_TILE / 2;
    ctx.fillStyle = SUNSET_SHADOW_SOFT;
    ctx.beginPath();
    ctx.arc(cx + 2.0, cy + 2.4, 8.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f6ebd7';
    ctx.beginPath();
    ctx.arc(cx, cy, 8.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d6c3a5';
    ctx.lineWidth = 1;
    ctx.stroke();

    const fg = ctx.createRadialGradient(cx - 1.5, cy - 1.5, 1, cx, cy, 5.8);
    fg.addColorStop(0, '#67e8f9');
    fg.addColorStop(0.65, '#06b6d4');
    fg.addColorStop(1, '#0e7490');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(cx, cy, 5.8, 0, Math.PI * 2);
    ctx.fill();

    // Animated water sparkle & spray ring
    const ripple = (timeSec * 1.4 + (tile.x + tile.y) * 0.3) % 1;
    ctx.strokeStyle = `rgba(255, 255, 255, ${((1 - ripple) * 0.72).toFixed(2)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy, 1.5 + ripple * 3.8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - 0.6, cy - 0.6, 1.6, 0, Math.PI * 2);
    ctx.fill();

    // Four lush pink cherry-blossom / blooming trees in corners
    const corners = [
      [10.5, 10.5, 5.5],
      [33.5, 10.5, 5.7],
      [10.5, 33.5, 5.6],
      [33.5, 33.5, 5.4],
    ];
    for (let i = 0; i < corners.length; i++) {
      const [ox, oy, r] = corners[i];
      const tx = px + ox;
      const ty = py + oy;

      // Volumetric sunset shadow
      ctx.fillStyle = SUNSET_SHADOW_DEEP;
      ctx.beginPath();
      ctx.ellipse(tx + 2.8, ty + 3.2, r * 0.96, r * 0.82, 0.35, 0, Math.PI * 2);
      ctx.fill();

      // Deep sakura rose base
      ctx.fillStyle = i % 2 === 0 ? '#db2777' : '#ec4899';
      ctx.beginPath();
      ctx.arc(tx, ty, r, 0, Math.PI * 2);
      ctx.fill();

      // Bright fluffy cotton-candy pink blossom puffs
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.arc(tx - 1.2, ty - 1.0, r * 0.76, 0, Math.PI * 2);
      ctx.arc(tx + 1.4, ty - 0.5, r * 0.62, 0, Math.PI * 2);
      ctx.fill();

      // Sunlit pastel blush crown highlight
      ctx.fillStyle = '#fbcfe8';
      ctx.beginPath();
      ctx.arc(tx - 1.5, ty - 1.8, r * 0.46, 0, Math.PI * 2);
      ctx.fill();

      // Warm cream-pink specular tip
      ctx.fillStyle = 'rgba(255, 245, 250, 0.88)';
      ctx.beginPath();
      ctx.arc(tx - 2.1, ty - 2.3, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gentle drifting sakura petals
    const drift = (timeSec * 0.55 + tile.x * 0.4 + tile.y * 0.7) % 1;
    ctx.fillStyle = 'rgba(252, 207, 232, 0.88)';
    ctx.beginPath();
    ctx.ellipse(px + 12 + drift * 18, py + 14 + Math.sin(timeSec * 2 + tile.x) * 3, 1.5, 0.9, drift * 4, 0, Math.PI * 2);
    ctx.ellipse(px + 30 - drift * 14, py + 29 + Math.cos(timeSec * 1.8 + tile.y) * 3, 1.4, 0.85, -drift * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  drawGlowingWindow(ctx, x, y, w, h, powered, pulse = 1) {
    if (powered) {
      // Soft warm amber-gold halo radiating around lit window
      ctx.fillStyle = `rgba(255, 184, 48, ${(0.45 * pulse).toFixed(2)})`;
      ctx.fillRect(x - 1.4, y - 1.4, w + 2.8, h + 2.8);
      // Warm candlelit golden window pane
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(x - 0.3, y - 0.3, w + 0.6, h + 0.6);
      ctx.fillStyle = '#fde047';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#fffbeb';
      ctx.fillRect(x + 0.4, y + 0.4, Math.max(1, w * 0.55), Math.max(1, h * 0.55));
    } else {
      // Dark unlit window when unpowered
      ctx.fillStyle = '#334155';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#475569';
      ctx.fillRect(x + 0.3, y + 0.3, Math.max(1, w * 0.45), Math.max(1, h * 0.45));
    }
  }

  drawResidential(ctx, px, py, tile, timeSec) {
    const { level, x, y, variant, powered } = tile;
    // Lush residential garden yard
    ctx.fillStyle = '#56c754';
    ctx.fillRect(px + 2.5, py + 2.5, BASE_TILE - 5, BASE_TILE - 5);

    if (level === 0) {
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(px + 6, py + 6, BASE_TILE - 12, BASE_TILE - 12);
      ctx.setLineDash([]);
      ctx.fillStyle = '#14532d';
      ctx.font = 'bold 10.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('R', px + BASE_TILE / 2, py + BASE_TILE / 2 + 0.5);
      return;
    }

    const pulse = 0.9 + 0.1 * Math.sin(timeSec * 2.2 + x * 1.1 + y * 0.7);
    const h0 = tileHash(x, y, variant);
    const roof1 = ROOF_PALETTE[h0 % ROOF_PALETTE.length];
    const roof2 = ROOF_PALETTE[(h0 + 1 + (h0 % 2)) % ROOF_PALETTE.length];
    const roof3 = ROOF_PALETTE[(h0 + 2) % ROOF_PALETTE.length];

    // Little garden walkway & yard bush
    ctx.fillStyle = 'rgba(244, 232, 206, 0.78)';
    ctx.fillRect(px + 19, py + 31, 6, 8);
    ctx.fillStyle = '#269443';
    ctx.beginPath();
    ctx.arc(px + 8.5, py + 34.5, 3.3, 0, Math.PI * 2);
    ctx.fill();

    if (level === 1) {
      this.drawHouse(ctx, px + 6, py + 7, 16.5, 16, roof1, powered, pulse);
      this.drawHouse(ctx, px + 21.5, py + 19.5, 16.5, 16, roof2, powered, pulse);
    } else if (level === 2) {
      this.drawHouse(ctx, px + 5, py + 6, 16.5, 16, roof1, powered, pulse);
      this.drawHouse(ctx, px + 22.5, py + 6, 16.5, 16, roof2, powered, pulse);
      this.drawHouse(ctx, px + 9.5, py + 22.5, 25, 15.5, roof3, powered, pulse);
    } else {
      // Lv 3 vibrant colorful apartment residence with pitched hip roof, glowing windows & rooftop garden
      ctx.fillStyle = SUNSET_SHADOW_SOFT;
      ctx.fillRect(px + 11.5, py + 12.5, 29, 28);
      ctx.fillStyle = SUNSET_SHADOW_DEEP;
      ctx.fillRect(px + 8.5, py + 9.5, 29, 28);

      // Sunlit warm ivory walls + shaded right edge
      ctx.fillStyle = '#fff6e6';
      ctx.fillRect(px + 6, py + 11, 29, 25);
      ctx.fillStyle = '#e7d2b5';
      ctx.fillRect(px + 30.5, py + 11, 4.5, 25);

      // Beveled colorful pitched/hip roof (red / blue / purple / turquoise)
      ctx.fillStyle = roof1.dark;
      ctx.beginPath();
      ctx.moveTo(px + 4.5, py + 16);
      ctx.lineTo(px + 10, py + 4.5);
      ctx.lineTo(px + 31, py + 4.5);
      ctx.lineTo(px + 36.5, py + 16);
      ctx.closePath();
      ctx.fill();

      // Sunlit upper-left roof face
      ctx.fillStyle = roof1.main;
      ctx.beginPath();
      ctx.moveTo(px + 4.5, py + 16);
      ctx.lineTo(px + 10, py + 4.5);
      ctx.lineTo(px + 25, py + 4.5);
      ctx.lineTo(px + 23, py + 16);
      ctx.closePath();
      ctx.fill();

      // Crisp roof ridge & sunlit eaves rim
      ctx.fillStyle = roof1.ridge;
      ctx.fillRect(px + 10, py + 4.5, 21, 1.8);
      ctx.fillStyle = roof1.light;
      ctx.fillRect(px + 6.5, py + 14.2, 28, 1.5);

      // Rooftop terrace planter + pink blossom accent
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(px + 13.5, py + 7.5, 14, 5.2);
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.arc(px + 17, py + 10, 2.0, 0, Math.PI * 2);
      ctx.arc(px + 24, py + 10.2, 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Warm glowing apartment windows (2 rows x 4 panes)
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          this.drawGlowingWindow(ctx, px + 9 + col * 5.6, py + 19.2 + row * 7.2, 3.6, 3.8, powered, pulse);
        }
      }
    }
  }

  drawHouse(ctx, x, y, w, h, roof, powered, pulse) {
    const roofH = h * 0.52;
    const wallY = y + roofH - 1;
    const wallH = h - roofH + 1;

    // Layered volumetric sunset cast shadow
    ctx.fillStyle = SUNSET_SHADOW_SOFT;
    ctx.fillRect(x + 3.6, y + 4.2, w, h);
    ctx.fillStyle = SUNSET_SHADOW_DEEP;
    ctx.fillRect(x + 2.0, y + 2.4, w, h);

    // Warm cream sunlit wall + shaded right facade
    ctx.fillStyle = '#fff7e8';
    ctx.fillRect(x + 0.8, wallY, w - 1.6, wallH);
    ctx.fillStyle = '#e7d2b4';
    ctx.fillRect(x + w - 3.6, wallY, 2.8, wallH);

    // Pitched gabled/hip roof silhouette (unmistakably a cozy miniature house!)
    const peakInset = Math.min(4.2, w * 0.22);
    ctx.fillStyle = roof.dark;
    ctx.beginPath();
    ctx.moveTo(x - 1.2, wallY + 0.8);
    ctx.lineTo(x + peakInset, y);
    ctx.lineTo(x + w - peakInset, y);
    ctx.lineTo(x + w + 1.2, wallY + 0.8);
    ctx.closePath();
    ctx.fill();

    // Sunlit left/front roof slope
    ctx.fillStyle = roof.main;
    ctx.beginPath();
    ctx.moveTo(x - 1.2, wallY + 0.8);
    ctx.lineTo(x + peakInset, y);
    ctx.lineTo(x + w * 0.64, y);
    ctx.lineTo(x + w * 0.56, wallY + 0.8);
    ctx.closePath();
    ctx.fill();

    // Sunlit roof ridge highlight & crisp top edge
    ctx.fillStyle = roof.ridge;
    ctx.fillRect(x + peakInset, y, w - peakInset * 2, 1.5);
    ctx.fillStyle = roof.light;
    ctx.fillRect(x + 0.2, wallY - 1.0, w - 0.4, 1.3);

    // Tiny cozy chimney
    ctx.fillStyle = '#7c2d12';
    ctx.fillRect(x + w - peakInset - 2.2, y - 0.6, 2.4, 3.4);

    // Glowing warm windows on front wall
    const winY = wallY + 2.1;
    const winH = Math.max(3.2, wallH * 0.48);
    if (w >= 21) {
      this.drawGlowingWindow(ctx, x + 3.2, winY, 4.0, winH, powered, pulse);
      this.drawGlowingWindow(ctx, x + 10.4, winY, 4.0, winH, powered, pulse);
      this.drawGlowingWindow(ctx, x + 17.6, winY, 4.0, winH, powered, pulse);
    } else {
      this.drawGlowingWindow(ctx, x + 2.8, winY, 3.8, winH, powered, pulse);
      this.drawGlowingWindow(ctx, x + w - 7.8, winY, 3.8, winH, powered, pulse);
    }
  }

  drawCommercial(ctx, px, py, tile, timeSec) {
    const { level, x, y, powered } = tile;
    // Crisp urban stone plaza pad
    ctx.fillStyle = '#d8e0e9';
    ctx.fillRect(px + 2.5, py + 2.5, BASE_TILE - 5, BASE_TILE - 5);

    if (level === 0) {
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(px + 6, py + 6, BASE_TILE - 12, BASE_TILE - 12);
      ctx.setLineDash([]);
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 10.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('C', px + BASE_TILE / 2, py + BASE_TILE / 2 + 0.5);
      return;
    }

    const pulse = 0.92 + 0.08 * Math.sin(timeSec * 2.0 + x + y);
    const awningColors = ['#0ea5e9', '#14b8a6', '#f43f5e', '#6366f1'];
    const awning = awningColors[tileHash(x, y, 5) % awningColors.length];

    if (level === 1) {
      ctx.fillStyle = SUNSET_SHADOW_SOFT;
      ctx.fillRect(px + 11.5, py + 12.5, 26, 24);
      ctx.fillStyle = SUNSET_SHADOW_DEEP;
      ctx.fillRect(px + 9.5, py + 10.5, 26, 24);

      ctx.fillStyle = '#fffbf2';
      ctx.fillRect(px + 7.5, py + 8, 26, 25);
      ctx.fillStyle = '#dbe4ee';
      ctx.fillRect(px + 29.5, py + 8, 4, 25);

      ctx.fillStyle = '#0284c7';
      ctx.fillRect(px + 7.5, py + 8, 26, 8);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(px + 8.5, py + 9, 24, 2.5);
      ctx.fillStyle = awning;
      ctx.fillRect(px + 7.5, py + 16, 26, 4.2);
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(px + 9.5 + i * 6.2, py + 16, 2.6, 4.2);
      }

      this.drawGlowingWindow(ctx, px + 10.5, py + 23, 8.2, 6.8, powered, pulse);
      this.drawGlowingWindow(ctx, px + 21.5, py + 23, 8.2, 6.8, powered, pulse);
    } else if (level === 2) {
      ctx.fillStyle = SUNSET_SHADOW_SOFT;
      ctx.fillRect(px + 11.5, py + 11.5, 29, 28);
      ctx.fillStyle = SUNSET_SHADOW_DEEP;
      ctx.fillRect(px + 8.5, py + 9, 29, 28);

      ctx.fillStyle = '#0284c7';
      ctx.fillRect(px + 6.5, py + 6.5, 29, 29);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(px + 8.5, py + 8.5, 25, 13);
      ctx.fillStyle = 'rgba(255, 232, 166, 0.52)';
      ctx.fillRect(px + 9.5, py + 9.5, 11, 4);

      ctx.fillStyle = '#0369a1';
      ctx.fillRect(px + 13.5, py + 12, 14, 7);

      for (let col = 0; col < 4; col++) {
        this.drawGlowingWindow(ctx, px + 9.5 + col * 5.8, py + 23.5, 3.8, 3.4, powered, pulse);
        this.drawGlowingWindow(ctx, px + 9.5 + col * 5.8, py + 29.2, 3.8, 3.4, powered, pulse);
      }
    } else {
      ctx.fillStyle = SUNSET_SHADOW_SOFT;
      ctx.fillRect(px + 12, py + 12, 30, 30);
      ctx.fillStyle = SUNSET_SHADOW_DEEP;
      ctx.fillRect(px + 8.5, py + 8.5, 30, 30);

      const tg = ctx.createLinearGradient(px + 5.5, py + 5.5, px + 36, py + 36);
      tg.addColorStop(0, '#38bdf8');
      tg.addColorStop(0.5, '#0284c7');
      tg.addColorStop(1, '#1e3a8a');
      ctx.fillStyle = tg;
      ctx.fillRect(px + 5.5, py + 5.5, 30.5, 31);

      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(px + 9.5, py + 8.5, 22.5, 11);
      ctx.fillStyle = 'rgba(254, 240, 138, 0.6)';
      ctx.fillRect(px + 10.5, py + 9.5, 12, 4);
      ctx.fillStyle = '#0369a1';
      ctx.fillRect(px + 14.5, py + 11.5, 12.5, 6);

      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 4; col++) {
          this.drawGlowingWindow(ctx, px + 9 + col * 6.0, py + 22.5 + row * 5.8, 4.0, 3.5, powered, pulse);
        }
      }
    }
  }

  drawIndustrial(ctx, px, py, tile, timeSec) {
    const { level, x, y, powered } = tile;
    ctx.fillStyle = '#b4ab9c';
    ctx.fillRect(px + 2.5, py + 2.5, BASE_TILE - 5, BASE_TILE - 5);

    if (level === 0) {
      ctx.strokeStyle = '#c2410c';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(px + 6, py + 6, BASE_TILE - 12, BASE_TILE - 12);
      ctx.setLineDash([]);
      ctx.fillStyle = '#9a3412';
      ctx.font = 'bold 10.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('I', px + BASE_TILE / 2, py + BASE_TILE / 2 + 0.5);
      return;
    }

    const pulse = 0.9 + 0.1 * Math.sin(timeSec * 2.5 + x * 0.9);

    ctx.fillStyle = SUNSET_SHADOW_SOFT;
    ctx.fillRect(px + 11, py + 13, 28, 25);
    ctx.fillStyle = SUNSET_SHADOW_DEEP;
    ctx.fillRect(px + 8.5, py + 10.5, 28, 25);

    ctx.fillStyle = level >= 2 ? '#6b655e' : '#8c857b';
    ctx.fillRect(px + 6.5, py + 8.5, 28.5, 26);

    // Sawtooth corrugated orange/terracotta roof bays
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(px + 8, py + 10, 11.5, 16);
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(px + 8, py + 10, 11.5, 3.5);

    if (level >= 2) {
      ctx.fillStyle = '#c2410c';
      ctx.fillRect(px + 21.5, py + 10, 11.5, 16);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(px + 21.5, py + 10, 11.5, 3.5);
    } else {
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(px + 27.5, py + 23.5, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(px + 26.5, py + 22.5, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let col = 0; col < 3; col++) {
      this.drawGlowingWindow(ctx, px + 9.5 + col * 7.5, py + 28.5, 4.8, 3.4, powered, pulse);
    }

    const stackX = px + 30.5;
    const stackY = py + 13;
    ctx.fillStyle = SUNSET_SHADOW_DEEP;
    ctx.beginPath();
    ctx.arc(stackX + 1.8, stackY + 2.0, 4.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#44403c';
    ctx.beginPath();
    ctx.arc(stackX, stackY, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#1c1917';
    ctx.beginPath();
    ctx.arc(stackX, stackY, 2.0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 2; i++) {
      const puff = (timeSec * 0.65 + i * 0.5 + (x + y) * 0.13) % 1;
      const alpha = (1 - puff) * (level >= 3 ? 0.55 : 0.44);
      const sx = stackX + puff * 8.5;
      const sy = stackY - puff * 10.5;
      const sr = 2.4 + puff * 4.2;
      ctx.fillStyle = `rgba(148, 134, 126, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 218, 178, ${(alpha * 0.52).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx - sr * 0.25, sy - sr * 0.25, sr * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawPower(ctx, px, py, timeSec, tile) {
    const cx = px + BASE_TILE / 2;
    const baseY = py + BASE_TILE - 7;
    const hubY = py + 14;
    const speed = tile && !tile.connected ? 0.25 : 2.0;
    const a = timeSec * speed + (tile ? (tile.x + tile.y) * 0.7 : 0);

    // Lush sunlit meadow pad + crisp circular foundation
    ctx.fillStyle = '#5ad057';
    ctx.fillRect(px + 2.5, py + 2.5, BASE_TILE - 5, BASE_TILE - 5);

    ctx.fillStyle = '#eef2f6';
    ctx.beginPath();
    ctx.arc(cx, baseY, 8.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Long volumetric sunset cast shadow of tower + spinning rotor on grass
    ctx.save();
    ctx.strokeStyle = SUNSET_SHADOW_SOFT;
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + 1, baseY + 1);
    ctx.lineTo(cx + 13, hubY + 14.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(46, 20, 56, 0.14)';
    ctx.lineWidth = 2.3;
    for (let i = 0; i < 3; i++) {
      const ang = a + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(cx + 13, hubY + 14.5);
      ctx.lineTo(cx + 13 + Math.cos(ang) * 10, hubY + 14.5 + Math.sin(ang) * 6.8);
      ctx.stroke();
    }
    ctx.restore();

    // Sleek tapered pure-white wind turbine mast
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(cx - 2.8, baseY);
    ctx.lineTo(cx + 2.8, baseY);
    ctx.lineTo(cx + 1.6, hubY);
    ctx.lineTo(cx - 1.6, hubY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx - 2.8, baseY);
    ctx.lineTo(cx + 0.5, baseY);
    ctx.lineTo(cx + 0.3, hubY);
    ctx.lineTo(cx - 1.6, hubY);
    ctx.closePath();
    ctx.fill();

    // Sculptural 3-blade aerodynamic rotor with crisp silhouette
    for (let i = 0; i < 3; i++) {
      const ang = a + (i * Math.PI * 2) / 3;
      ctx.save();
      ctx.translate(cx, hubY);
      ctx.rotate(ang);

      ctx.fillStyle = 'rgba(30, 41, 59, 0.28)';
      ctx.beginPath();
      ctx.moveTo(0, -1.4);
      ctx.quadraticCurveTo(6.8, -3.3, 16.4, -0.4);
      ctx.lineTo(16.4, 1.5);
      ctx.quadraticCurveTo(6.2, 2.4, 0, 1.6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -1.7);
      ctx.quadraticCurveTo(6.8, -3.4, 16.0, -0.5);
      ctx.lineTo(16.0, 0.8);
      ctx.quadraticCurveTo(6.2, 1.8, 0, 1.3);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(12.2, -0.9, 2.6, 1.6);

      ctx.restore();
    }

    // Central rotor hub & status beacon
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(cx, hubY, 4.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = tile && tile.serviceOverloaded ? '#ef4444' : '#facc15';
    ctx.beginPath();
    ctx.arc(cx, hubY, 2.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(cx - 0.8, hubY - 0.8, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  drawClinic(ctx, px, py, tile) {
    // Crisp bright civic plaza pad
    ctx.fillStyle = '#ddf3ff';
    ctx.fillRect(px + 2.5, py + 2.5, BASE_TILE - 5, BASE_TILE - 5);
    ctx.strokeStyle = 'rgba(14, 165, 233, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);

    // Ornamental bushes
    ctx.fillStyle = '#34c759';
    ctx.beginPath();
    ctx.arc(px + 7.5, py + 36, 2.8, 0, Math.PI * 2);
    ctx.arc(px + 36.5, py + 36, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Volumetric sunset cast shadow
    ctx.fillStyle = SUNSET_SHADOW_SOFT;
    ctx.fillRect(px + 11, py + 12, 29, 27);
    ctx.fillStyle = SUNSET_SHADOW_DEEP;
    ctx.fillRect(px + 8.5, py + 9.5, 29, 27);

    // Modern crisp white hospital building with 2.5D depth
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px + 6.5, py + 6.5, 29, 28);
    ctx.fillStyle = '#dbeafe';
    ctx.fillRect(px + 31.5, py + 6.5, 4, 28);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(px + 6.5, py + 27.5, 29, 7);

    // Turquoise-sky hospital roof fascia strip
    ctx.fillStyle = '#0284c7';
    ctx.fillRect(px + 6.5, py + 6.5, 29, 5.2);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(px + 7.5, py + 7.3, 27, 2.2);

    // Warm glowing clinic windows + bright cyan entrance
    const lit = !tile || tile.connected;
    this.drawGlowingWindow(ctx, px + 9.5, py + 29, 4.4, 3.6, lit, 1);
    this.drawGlowingWindow(ctx, px + 28, py + 29, 4.4, 3.6, lit, 1);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(px + 18, py + 29.2, 6.2, 5.3);

    // Prominent rooftop medical cross emblem on crisp circular pad
    const cx = px + BASE_TILE / 2 - 1;
    const cy = py + 19.5;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    ctx.beginPath();
    ctx.arc(cx + 0.8, cy + 1.0, 8.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = tile && tile.serviceOverloaded ? '#ef4444' : '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // High-contrast red cross
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(cx - 2.3, cy - 5.4, 5.2, 11.4);
    ctx.fillRect(cx - 5.4, cy - 2.3, 11.4, 5.2);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(cx - 2.6, cy - 5.8, 5.2, 11.2);
    ctx.fillRect(cx - 5.8, cy - 2.6, 11.2, 5.2);
  }
}
