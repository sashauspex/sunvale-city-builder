import { TERRAIN, TILE_TYPE, TOOLS, TOOL_META, OVERLAYS, ROAD_CAPACITY } from './constants.js';
import { isRoadLike, canPlaceTool, getTile } from './sim.js';

const BASE_TILE = 44;

const GRASS_SHADES = ['#8dc175', '#87bc6f', '#92c57a', '#83b76b'];
const WATER_SHADES = ['#4d93c4', '#488dbd', '#5298c9', '#4a90c1'];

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
      const palette = ['#f5f7fa', '#e5534b', '#eab308', '#3b82f6', '#f97316', '#cbd5e1'];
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

    // Warm drafting desk background around map
    ctx.fillStyle = '#dde4dc';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.translate(this.camera.x, this.camera.y);
    ctx.scale(this.camera.zoom, this.camera.zoom);

    const worldW = city.width * BASE_TILE;
    const worldH = city.height * BASE_TILE;

    // Subtle map drop shadow
    ctx.fillStyle = 'rgba(26, 35, 32, 0.14)';
    ctx.fillRect(6, 8, worldW, worldH);

    const timeSec = nowMs / 1000;

    // 1. Base terrain & grid
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        const tile = city.grid[y][x];
        const px = x * BASE_TILE;
        const py = y * BASE_TILE;

        if (tile.terrain === TERRAIN.WATER) {
          ctx.fillStyle = WATER_SHADES[tile.variant % WATER_SHADES.length];
          ctx.fillRect(px, py, BASE_TILE + 0.5, BASE_TILE + 0.5);

          // Water wave shimmer
          const waveOffset = Math.sin(timeSec * 1.8 + x * 0.7 + y * 0.9) * 3;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(px + 8 + waveOffset, py + 14);
          ctx.lineTo(px + 22 + waveOffset, py + 14);
          ctx.moveTo(px + 18 - waveOffset, py + 31);
          ctx.lineTo(px + 33 - waveOffset, py + 31);
          ctx.stroke();
        } else {
          ctx.fillStyle = GRASS_SHADES[tile.variant % GRASS_SHADES.length];
          ctx.fillRect(px, py, BASE_TILE + 0.5, BASE_TILE + 0.5);
        }

        // Subtle surveyor grid line
        ctx.strokeStyle = 'rgba(30, 50, 35, 0.08)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px, py, BASE_TILE, BASE_TILE);

        if (tile.terrain === TERRAIN.FOREST && tile.type === TILE_TYPE.EMPTY) {
          this.drawForest(ctx, px, py, tile.variant);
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

    // 3. Moving vehicles
    for (const car of this.cars) {
      const cx = (car.x + (car.tx - car.x) * car.progress + 0.5) * BASE_TILE;
      const cy = (car.y + (car.ty - car.y) * car.progress + 0.5) * BASE_TILE;
      const dx = car.tx - car.x;
      const dy = car.ty - car.y;
      // Right-hand lane offset
      const ox = dy !== 0 ? -dy * 3.5 : 0;
      const oy = dx !== 0 ? dx * 3.5 : 0;

      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.arc(cx + ox + 1, cy + oy + 1.5, 2.7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Buildings & Parks
    for (let y = 0; y < city.height; y++) {
      for (let x = 0; x < city.width; x++) {
        const tile = city.grid[y][x];
        if (tile.type === TILE_TYPE.EMPTY || isRoadLike(tile)) continue;
        const px = x * BASE_TILE;
        const py = y * BASE_TILE;

        if (tile.type === TILE_TYPE.PARK) {
          this.drawPark(ctx, px, py, timeSec);
        } else if (tile.type === TILE_TYPE.POWER) {
          this.drawPower(ctx, px, py, timeSec);
        } else if (tile.type === TILE_TYPE.CLINIC) {
          this.drawClinic(ctx, px, py);
        } else if (tile.type === TILE_TYPE.RESIDENTIAL) {
          this.drawResidential(ctx, px, py, tile.level);
        } else if (tile.type === TILE_TYPE.COMMERCIAL) {
          this.drawCommercial(ctx, px, py, tile.level);
        } else if (tile.type === TILE_TYPE.INDUSTRIAL) {
          this.drawIndustrial(ctx, px, py, tile.level, timeSec);
        }

        // No-power / overload badge for zones
        if (
          (tile.type === TILE_TYPE.RESIDENTIAL ||
            tile.type === TILE_TYPE.COMMERCIAL ||
            tile.type === TILE_TYPE.INDUSTRIAL) &&
          !tile.powered &&
          tile.level > 0
        ) {
          ctx.fillStyle = tile.powerOverload ? '#7f1d1d' : '#334155';
          ctx.strokeStyle = tile.powerOverload ? '#ef4444' : '#facc15';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px + 9, py + 9, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = tile.powerOverload ? '#fca5a5' : '#facc15';
          ctx.font = 'bold 9px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚡', px + 9, py + 9.5);
        }

        // Service overload badge on power plant or clinic
        if (
          (tile.type === TILE_TYPE.POWER || tile.type === TILE_TYPE.CLINIC) &&
          tile.connected &&
          tile.serviceOverloaded
        ) {
          ctx.fillStyle = '#dc2626';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px + BASE_TILE - 9, py + 9, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 9px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', px + BASE_TILE - 9, py + 9.5);
        }

        // Disconnected warning badge
        if (!tile.connected) {
          ctx.fillStyle = '#f59e0b';
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px + BASE_TILE - 9, py + 9, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#1f2937';
          ctx.font = 'bold 9px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', px + BASE_TILE - 9, py + 9.5);
        }

        // Overlays on zones
        if (state.overlay === OVERLAYS.HAPPINESS && tile.type !== TILE_TYPE.PARK && tile.type !== TILE_TYPE.POWER && tile.type !== TILE_TYPE.CLINIC) {
          const h = tile.happiness;
          const color =
            h >= 75
              ? 'rgba(34, 197, 94, 0.42)'
              : h >= 50
                ? 'rgba(234, 179, 8, 0.42)'
                : 'rgba(239, 68, 68, 0.48)';
          ctx.fillStyle = color;
          ctx.fillRect(px + 2, py + 2, BASE_TILE - 4, BASE_TILE - 4);
          ctx.fillStyle = '#111827';
          ctx.font = 'bold 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${h}%`, px + BASE_TILE / 2, py + BASE_TILE - 7);
        }
      }
    }

    // 5. Pollution overlay across all tiles
    if (state.overlay === OVERLAYS.POLLUTION) {
      for (let y = 0; y < city.height; y++) {
        for (let x = 0; x < city.width; x++) {
          const tile = city.grid[y][x];
          if (tile.pollution <= 0.5) continue;
          const alpha = Math.min(0.62, tile.pollution / 32);
          ctx.fillStyle = `rgba(120, 74, 34, ${alpha.toFixed(2)})`;
          ctx.fillRect(x * BASE_TILE, y * BASE_TILE, BASE_TILE, BASE_TILE);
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
              ? 'rgba(34,197,94,0.38)'
              : tile.powerOverload
                ? 'rgba(245,158,11,0.52)'
                : 'rgba(239,68,68,0.45)';
            ctx.fillRect(x * BASE_TILE + 2, y * BASE_TILE + 2, BASE_TILE - 4, BASE_TILE - 4);
          }
          if (tile.type === TILE_TYPE.RESIDENTIAL && tile.clinicCovered) {
            ctx.strokeStyle = 'rgba(2,132,199,0.9)';
            ctx.lineWidth = 2;
            ctx.strokeRect(x * BASE_TILE + 4, y * BASE_TILE + 4, BASE_TILE - 8, BASE_TILE - 8);
          } else if (tile.type === TILE_TYPE.RESIDENTIAL && tile.clinicOverload) {
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = 'rgba(225,29,72,0.9)';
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
          ctx.strokeStyle = isPower ? 'rgba(202,138,4,0.65)' : 'rgba(2,132,199,0.65)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(cx, cy, (r + 0.3) * BASE_TILE, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          const px = x * BASE_TILE;
          const py = y * BASE_TILE;
          ctx.fillStyle = tile.serviceOverloaded ? 'rgba(185,28,28,0.9)' : 'rgba(15,23,42,0.82)';
          ctx.fillRect(px + 3, py + BASE_TILE - 14, BASE_TILE - 6, 11);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 8.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${tile.serviceLoad}/${tile.serviceCapacity}`, cx, py + BASE_TILE - 8.5);
        }
      }
    }

    // 6. Placement preview (single tile or drag line) & service/park/smog radius preview
    if (state.previewTiles && state.previewTiles.length > 0) {
      for (const pt of state.previewTiles) {
        const check = canPlaceTool(city, pt.x, pt.y, state.tool);
        const px = pt.x * BASE_TILE;
        const py = pt.y * BASE_TILE;
        ctx.fillStyle = check.ok ? 'rgba(16, 185, 129, 0.34)' : 'rgba(239, 68, 68, 0.38)';
        ctx.fillRect(px + 1, py + 1, BASE_TILE - 2, BASE_TILE - 2);
        ctx.strokeStyle = check.ok ? '#059669' : '#dc2626';
        ctx.lineWidth = 2;
        ctx.strokeRect(px + 1, py + 1, BASE_TILE - 2, BASE_TILE - 2);
      }
    } else if (state.hoverTile && state.hoverTile.x >= 0 && state.hoverTile.x < city.width && state.hoverTile.y >= 0 && state.hoverTile.y < city.height) {
      const px = state.hoverTile.x * BASE_TILE;
      const py = state.hoverTile.y * BASE_TILE;
      const check = canPlaceTool(city, state.hoverTile.x, state.hoverTile.y, state.tool);
      const isInspect = state.tool === 'inspect';
      ctx.strokeStyle = isInspect ? '#2563eb' : check.ok ? '#059669' : '#dc2626';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1.5, py + 1.5, BASE_TILE - 3, BASE_TILE - 3);

      const previewRadius =
        state.tool === TOOLS.POWER
          ? { r: TOOL_META[TOOLS.POWER].radius + 0.3, stroke: 'rgba(202, 138, 4, 0.85)', fill: 'rgba(250, 204, 21, 0.12)' }
          : state.tool === TOOLS.CLINIC
            ? { r: TOOL_META[TOOLS.CLINIC].radius + 0.3, stroke: 'rgba(2, 132, 199, 0.85)', fill: 'rgba(56, 189, 248, 0.12)' }
            : state.tool === TOOLS.PARK
              ? { r: 3.1, stroke: 'rgba(22, 163, 74, 0.78)', fill: 'rgba(34, 197, 94, 0.1)' }
              : state.tool === TOOLS.INDUSTRIAL
                ? { r: 3.1, stroke: 'rgba(180, 83, 9, 0.75)', fill: 'rgba(217, 119, 6, 0.1)' }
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
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 7. Selected tile highlight
    if (state.selectedTile) {
      const px = state.selectedTile.x * BASE_TILE;
      const py = state.selectedTile.y * BASE_TILE;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(px + 2, py + 2, BASE_TILE - 4, BASE_TILE - 4);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(px + 4, py + 4, BASE_TILE - 8, BASE_TILE - 8);
    }

    // Outer map border
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, worldW, worldH);

    ctx.restore();
  }

  drawForest(ctx, px, py, variant) {
    const spots = [
      [13, 15, 7],
      [29, 13, 8],
      [21, 29, 8.5],
      [33, 31, 6.5],
    ];
    for (let i = 0; i < 3; i++) {
      const [ox, oy, r] = spots[(i + variant) % spots.length];
      ctx.fillStyle = 'rgba(20, 45, 25, 0.22)';
      ctx.beginPath();
      ctx.arc(px + ox + 2, py + oy + 2.5, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = i % 2 === 0 ? '#3f7d44' : '#4d8e50';
      ctx.beginPath();
      ctx.arc(px + ox, py + oy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#62a460';
      ctx.beginPath();
      ctx.arc(px + ox - 1.5, py + oy - 1.5, r * 0.55, 0, Math.PI * 2);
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
    const half = roadW / 2;

    // Bridge deck border
    if (isBridge) {
      ctx.fillStyle = '#b49a78';
      ctx.fillRect(px + 4, py + 4, BASE_TILE - 8, BASE_TILE - 8);
    }

    // Asphalt base
    ctx.fillStyle = isBridge ? '#4a525d' : '#3a414b';
    ctx.fillRect(cx - half, cy - half, roadW, roadW);
    if (n) ctx.fillRect(cx - half, py, roadW, BASE_TILE / 2);
    if (s) ctx.fillRect(cx - half, cy, roadW, BASE_TILE / 2);
    if (w) ctx.fillRect(px, cy - half, BASE_TILE / 2, roadW);
    if (e) ctx.fillRect(cx, cy - half, BASE_TILE / 2, roadW);

    // Bridge safety rails
    if (isBridge) {
      ctx.strokeStyle = '#e2d7c5';
      ctx.lineWidth = 2;
      if (!n) {
        ctx.beginPath();
        ctx.moveTo(cx - half, cy - half);
        ctx.lineTo(cx + half, cy - half);
        ctx.stroke();
      }
      if (!s) {
        ctx.beginPath();
        ctx.moveTo(cx - half, cy + half);
        ctx.lineTo(cx + half, cy + half);
        ctx.stroke();
      }
    }

    // Center dashed markings
    ctx.strokeStyle = 'rgba(243, 210, 118, 0.72)';
    ctx.lineWidth = 1.4;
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
      let color = 'rgba(34, 197, 94, 0.65)';
      if (ratio >= 0.9) color = 'rgba(239, 68, 68, 0.8)';
      else if (ratio >= 0.55) color = 'rgba(245, 158, 11, 0.78)';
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

  drawPark(ctx, px, py, timeSec) {
    ctx.fillStyle = '#6db560';
    ctx.fillRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);

    // Cross paths
    ctx.fillStyle = '#dfd8c8';
    ctx.fillRect(px + BASE_TILE / 2 - 2.5, py + 5, 5, BASE_TILE - 10);
    ctx.fillRect(px + 5, py + BASE_TILE / 2 - 2.5, BASE_TILE - 10, 5);

    // Central fountain
    const cx = px + BASE_TILE / 2;
    const cy = py + BASE_TILE / 2;
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255,255,255,${0.4 + 0.3 * Math.sin(timeSec * 3)})`;
    ctx.beginPath();
    ctx.arc(cx - 1, cy - 1, 2, 0, Math.PI * 2);
    ctx.fill();

    // Corner trees
    const corners = [
      [11, 11],
      [33, 11],
      [11, 33],
      [33, 33],
    ];
    for (const [ox, oy] of corners) {
      ctx.fillStyle = '#3b7c42';
      ctx.beginPath();
      ctx.arc(px + ox, py + oy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawResidential(ctx, px, py, level) {
    // Zone pad
    ctx.fillStyle = '#7bb364';
    ctx.fillRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);

    if (level === 0) {
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(px + 6, py + 6, BASE_TILE - 12, BASE_TILE - 12);
      ctx.setLineDash([]);
      ctx.fillStyle = '#166534';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('R', px + BASE_TILE / 2, py + BASE_TILE / 2 + 3.5);
      return;
    }

    if (level === 1) {
      this.drawHouse(ctx, px + 8, py + 9, 14, 13, '#d96b43');
      this.drawHouse(ctx, px + 23, py + 21, 13, 12, '#c85a32');
    } else if (level === 2) {
      this.drawHouse(ctx, px + 6, py + 7, 16, 14, '#d97742');
      this.drawHouse(ctx, px + 22, py + 7, 15, 14, '#b45309');
      this.drawHouse(ctx, px + 11, py + 23, 21, 13, '#c2410c');
    } else {
      // Lv 3 apartment block with rooftop garden
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(px + 9, py + 10, 29, 28);
      ctx.fillStyle = '#f3ece1';
      ctx.fillRect(px + 7, py + 7, 29, 28);
      ctx.fillStyle = '#b45309';
      ctx.fillRect(px + 9, py + 9, 25, 24);
      ctx.fillStyle = '#65a30d';
      ctx.fillRect(px + 13, py + 13, 17, 16);
      ctx.fillStyle = '#e7e5e4';
      ctx.fillRect(px + 17, py + 16, 9, 9);
    }
  }

  drawHouse(ctx, x, y, w, h, roofColor) {
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.fillRect(x + 2, y + 2.5, w, h);
    ctx.fillStyle = '#f7f1e5';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = roofColor;
    ctx.fillRect(x + 1, y + 1, w - 2, h * 0.55);
  }

  drawCommercial(ctx, px, py, level) {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);

    if (level === 0) {
      ctx.strokeStyle = '#0369a1';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(px + 6, py + 6, BASE_TILE - 12, BASE_TILE - 12);
      ctx.setLineDash([]);
      ctx.fillStyle = '#0369a1';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('C', px + BASE_TILE / 2, py + BASE_TILE / 2 + 3.5);
      return;
    }

    if (level === 1) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(px + 10, py + 11, 26, 24);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(px + 8, py + 8, 26, 24);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(px + 8, py + 8, 26, 9);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(px + 11, py + 20, 9, 8);
      ctx.fillRect(px + 22, py + 20, 9, 8);
    } else if (level === 2) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(px + 9, py + 9, 29, 28);
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(px + 7, py + 7, 29, 28);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(px + 10, py + 10, 23, 22);
      ctx.fillStyle = '#0369a1';
      ctx.fillRect(px + 14, py + 14, 15, 14);
    } else {
      // Lv 3 glass plaza
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(px + 8, py + 8, 31, 31);
      ctx.fillStyle = '#1e3a8a';
      ctx.fillRect(px + 6, py + 6, 30, 30);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(px + 9, py + 9, 24, 24);
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(px + 13, py + 13, 16, 16);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(px + 18, py + 18, 6, 6);
    }
  }

  drawIndustrial(ctx, px, py, level, timeSec) {
    ctx.fillStyle = '#b7b1a3';
    ctx.fillRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);

    if (level === 0) {
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(px + 6, py + 6, BASE_TILE - 12, BASE_TILE - 12);
      ctx.setLineDash([]);
      ctx.fillStyle = '#92400e';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('I', px + BASE_TILE / 2, py + BASE_TILE / 2 + 3.5);
      return;
    }

    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(px + 9, py + 11, 28, 25);

    // Main warehouse body
    ctx.fillStyle = level >= 2 ? '#78716c' : '#a8a29e';
    ctx.fillRect(px + 7, py + 9, 28, 25);

    // Sawtooth / industrial roof accents
    ctx.fillStyle = '#d97706';
    ctx.fillRect(px + 9, py + 11, 11, 21);
    if (level >= 2) {
      ctx.fillStyle = '#b45309';
      ctx.fillRect(px + 22, py + 11, 11, 21);
    }

    // Smokestack + subtle animated puff
    const stackX = px + 30;
    const stackY = py + 13;
    ctx.fillStyle = '#44403c';
    ctx.beginPath();
    ctx.arc(stackX, stackY, 3.8, 0, Math.PI * 2);
    ctx.fill();

    const puff = (timeSec * 0.7) % 1;
    ctx.fillStyle = `rgba(120, 113, 108, ${(1 - puff) * 0.45})`;
    ctx.beginPath();
    ctx.arc(stackX + puff * 6, stackY - puff * 8, 2.5 + puff * 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

// (draw methods are attached below via prototype extension to keep diff small)
CityRenderer.prototype.drawPower = function (ctx, px, py, timeSec) {
  ctx.fillStyle = '#d9e8d0';
  ctx.fillRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);
  const cx = px + BASE_TILE / 2;
  const cy = py + 16;
  // mast
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx, py + BASE_TILE - 6);
  ctx.stroke();
  // rotating blades
  const a = timeSec * 1.6;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const ang = a + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(ang) * 13, cy + Math.sin(ang) * 13);
    ctx.stroke();
  }
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
  ctx.fill();
};

CityRenderer.prototype.drawClinic = function (ctx, px, py) {
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(px + 3, py + 3, BASE_TILE - 6, BASE_TILE - 6);
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(px + 9, py + 11, 27, 25);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(px + 7, py + 8, 27, 25);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(px + 7, py + 8, 27, 6);
  // red cross
  const cx = px + BASE_TILE / 2;
  const cy = py + 24;
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(cx - 2.5, cy - 7, 5, 14);
  ctx.fillRect(cx - 7, cy - 2.5, 14, 5);
};
