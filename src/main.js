import {
  TOOLS,
  TOOL_META,
  OVERLAYS,
  TILE_TYPE,
  TERRAIN,
  ROAD_CAPACITY,
  SAVE_STORAGE_KEY,
  LAND_VALUE_THRESHOLDS,
} from './constants.js';
import {
  createCity,
  applyTool,
  stepSimulation,
  setTaxRate,
  formatCalendar,
  getTile,
  isRoadLike,
  serializeCity,
  deserializeCity,
  getPendingEvent,
  resolveEvent,
  getGoalProgress,
  getLandValueTier,
  getLandValueTaxFactor,
} from './sim.js';
import { CityRenderer } from './renderer.js';
import { sound } from './audio.js';

const canvas = document.getElementById('city-canvas');
const renderer = new CityRenderer(canvas);

const state = {
  city: loadInitialCity(),
  tool: TOOLS.INSPECT,
  overlay: OVERLAYS.NONE,
  speed: 1, // 0, 1, 2, 4
  hoverTile: null,
  selectedTile: null,
  previewTiles: [],
  dragStart: null,
  isPainting: false,
  isPanning: false,
  panLast: null,
  simAccumulatorMs: 0,
  autoSaveAccumulatorMs: 0,
  knownMilestones: 0,
  speedBeforeEvent: null,
};

function loadInitialCity() {
  try {
    const saved = localStorage.getItem(SAVE_STORAGE_KEY);
    if (saved) {
      return deserializeCity(saved);
    }
  } catch (err) {
    console.warn('Could not load saved city:', err);
  }
  return createCity({ seed: 2026, starter: true });
}

function saveToStorage(silent = true) {
  try {
    localStorage.setItem(SAVE_STORAGE_KEY, serializeCity(state.city));
    const statusEl = document.getElementById('save-status');
    if (statusEl) {
      statusEl.textContent = `Сохранено в ${new Date().toLocaleTimeString()}`;
    }
    if (!silent) {
      showToast('Город сохранён в браузере.');
    }
    return true;
  } catch (err) {
    if (!silent) showToast('Не удалось сохранить город.', true);
    return false;
  }
}

let toastTimer = null;
function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 2600);
}

function setDemandBar(id, value) {
  const el = document.getElementById(id);
  if (!el) return;
  const pct = Math.min(50, Math.abs(value) * 0.5);
  if (value >= 0) {
    el.style.top = 'auto';
    el.style.bottom = '50%';
    el.style.height = `${pct}%`;
  } else {
    el.style.bottom = 'auto';
    el.style.top = '50%';
    el.style.height = `${pct}%`;
  }
}

function updateUI() {
  const { city } = state;
  const { metrics, budget, demand } = city;

  document.getElementById('hud-calendar').textContent = formatCalendar(city.tick);
  document.getElementById('metric-pop').textContent = metrics.population.toLocaleString();
  document.getElementById('metric-jobs').textContent = `${metrics.totalJobs.toLocaleString()} рабочих мест`;

  document.getElementById('metric-funds').textContent = `$${city.funds.toLocaleString()}`;
  const netEl = document.getElementById('metric-net');
  const sign = budget.netIncome >= 0 ? '+' : '';
  netEl.textContent = `${sign}$${budget.netIncome}/mo`;
  netEl.className = `metric-sub ${budget.netIncome >= 0 ? 'text-pos' : 'text-neg'}`;

  const happyEl = document.getElementById('metric-happy');
  happyEl.textContent = `${metrics.happiness}%`;
  const happyNote = document.getElementById('metric-happy-note');
  if (metrics.happiness >= 75) {
    happyNote.textContent = 'Процветает';
    happyNote.className = 'metric-sub text-pos';
  } else if (metrics.happiness >= 50) {
    happyNote.textContent = 'Стабильно';
    happyNote.className = 'metric-sub';
  } else {
    happyNote.textContent = 'Несчастны';
    happyNote.className = 'metric-sub text-neg';
  }

  document.getElementById('metric-traffic').textContent = `${metrics.trafficLoad}%`;
  const trafficNote = document.getElementById('metric-traffic-note');
  if (metrics.congestedRoads > 0) {
    trafficNote.textContent = `${metrics.congestedRoads} в пробках`;
    trafficNote.className = 'metric-sub text-warn';
  } else {
    trafficNote.textContent = 'Свободно';
    trafficNote.className = 'metric-sub text-pos';
  }

  document.getElementById('metric-services').textContent =
    `${metrics.powerCoverage}% / ${metrics.clinicCoverage}%`;
  const servicesNote = document.getElementById('metric-services-note');
  const hasPowerOverload = metrics.powerDemand > metrics.powerCapacity || metrics.powerOverloadedZones > 0;
  const hasClinicOverload = metrics.clinicOverloadedZones > 0;
  if (hasPowerOverload) {
    servicesNote.textContent = `ПЕРЕГРУЗКА ⚡ ${metrics.powerCapacity}/${metrics.powerDemand} · безраб. ${metrics.unemployment}%`;
    servicesNote.className = 'metric-sub text-neg';
  } else if (hasClinicOverload) {
    servicesNote.textContent = `Клиники переполнены ✚ · мощность ${metrics.powerCapacity}/${metrics.powerDemand}`;
    servicesNote.className = 'metric-sub text-warn';
  } else {
    servicesNote.textContent = `безработица ${metrics.unemployment}% · мощность ${metrics.powerCapacity}/${metrics.powerDemand}`;
    servicesNote.className = 'metric-sub';
  }

  const goal = getGoalProgress(city);
  document.getElementById('goal-title').textContent = goal.currentTitle;
  document.getElementById('goal-next').textContent = goal.next ? `→ ${goal.next.title}` : 'максимум';
  document.getElementById('goal-fill').style.width = `${Math.round(goal.progress * 100)}%`;
  document.getElementById('goal-note').textContent = goal.next
    ? `Цель: население ${goal.next.population} (сейчас ${goal.population}) — грант $${goal.next.grant}`
    : 'Все статусы достигнуты. Sunvale — мегаполис!';
  const eventLogEl = document.getElementById('event-log');
  eventLogEl.innerHTML = '';
  for (const e of (city.eventLog || []).slice(-3).reverse()) {
    const row = document.createElement('div');
    row.textContent = e.text;
    eventLogEl.appendChild(row);
  }

  setDemandBar('demand-r-bar', demand.residential);
  setDemandBar('demand-c-bar', demand.commercial);
  setDemandBar('demand-i-bar', demand.industrial);

  // Budget modal values
  document.getElementById('tax-slider').value = String(city.taxRate);
  document.getElementById('tax-rate-value').textContent = `${city.taxRate}%`;
  document.getElementById('bud-res').textContent = `$${budget.residentialTax}`;
  document.getElementById('bud-com').textContent = `$${budget.commercialTax}`;
  document.getElementById('bud-ind').textContent = `$${budget.industrialTax}`;
  const budLandEl = document.getElementById('bud-land-value');
  if (budLandEl) {
    budLandEl.textContent = `${metrics.avgLandValue} (${getLandValueTier(metrics.avgLandValue)})`;
  }
  document.getElementById('bud-rev').textContent = `$${budget.totalRevenue}`;
  document.getElementById('bud-road').textContent = `$${budget.roadUpkeep}`;
  document.getElementById('bud-park').textContent = `$${budget.parkUpkeep}`;
  document.getElementById('bud-services').textContent = `$${budget.serviceUpkeep}`;
  document.getElementById('bud-debt').textContent = `$${budget.debtInterest}`;
  document.getElementById('bud-upkeep').textContent = `$${budget.totalUpkeep}`;
  const budNetEl = document.getElementById('bud-net');
  budNetEl.textContent = `${sign}$${budget.netIncome}/mo`;
  budNetEl.className = budget.netIncome >= 0 ? 'text-pos' : 'text-neg';

  updateInspector();
}

function formatTileName(tile) {
  if (tile.type === TILE_TYPE.EMPTY) {
    if (tile.terrain === TERRAIN.WATER) return 'Река';
    if (tile.terrain === TERRAIN.FOREST) return 'Лес';
    return 'Луг';
  }
  const names = {
    [TILE_TYPE.ROAD]: 'Дорога',
    [TILE_TYPE.BRIDGE]: 'Мост',
    [TILE_TYPE.RESIDENTIAL]: `Жильё (ур. ${tile.level})`,
    [TILE_TYPE.COMMERCIAL]: `Коммерция (ур. ${tile.level})`,
    [TILE_TYPE.INDUSTRIAL]: `Завод (ур. ${tile.level})`,
    [TILE_TYPE.PARK]: 'Парк',
    [TILE_TYPE.POWER]: 'Ветрогенератор ⚡',
    [TILE_TYPE.CLINIC]: 'Клиника ✚',
  };
  return names[tile.type] || tile.type;
}

function updateInspector() {
  const titleEl = document.getElementById('insp-title');
  const coordsEl = document.getElementById('insp-coords');
  const bodyEl = document.getElementById('insp-body');

  const target = state.selectedTile
    ? getTile(state.city, state.selectedTile.x, state.selectedTile.y)
    : state.hoverTile
      ? getTile(state.city, state.hoverTile.x, state.hoverTile.y)
      : null;

  if (!target) {
    titleEl.textContent = 'Выберите клетку';
    coordsEl.textContent = '—';
    bodyEl.innerHTML =
      'Кликните клетку инструментом <strong>Осмотр</strong> или ведите мышью с <strong>Дорогой / Зоной</strong>. Правая кнопка — панорама.';
    return;
  }

  titleEl.textContent = formatTileName(target);
  coordsEl.textContent = `(${target.x}, ${target.y})`;

  const formatZoneGrowth = (t) => {
    if (t.level >= 3) return 'Макс. уровень';
    if (!t.powered && t.level >= 1) return 'Нужна энергия ⚡';
    if (t.type === TILE_TYPE.RESIDENTIAL || t.type === TILE_TYPE.COMMERCIAL) {
      if (t.level === 1 && t.landValue < LAND_VALUE_THRESHOLDS.LEVEL_2) {
        return `Нужна земля ${LAND_VALUE_THRESHOLDS.LEVEL_2}+`;
      }
      if (t.level === 2 && t.landValue < LAND_VALUE_THRESHOLDS.LEVEL_3) {
        return `Нужна земля ${LAND_VALUE_THRESHOLDS.LEVEL_3}+`;
      }
    }
    return `${t.growth}%`;
  };

  const rows = [];
  if (isRoadLike(target)) {
    const pct = Math.round((target.traffic / ROAD_CAPACITY) * 100);
    rows.push(['Загрузка', `${target.traffic} / ${ROAD_CAPACITY} (${pct}%)`]);
    rows.push(['Содержание', target.type === TILE_TYPE.BRIDGE ? '$3/мес' : '$1/мес']);
    if (target.terrain !== TERRAIN.WATER) {
      rows.push(['Ценность земли', `${target.landValue} (${getLandValueTier(target.landValue)})`]);
    }
  } else if (target.type !== TILE_TYPE.EMPTY) {
    rows.push(['Дорога', target.connected ? 'Есть' : 'Нет дороги!']);
    if (target.type === TILE_TYPE.RESIDENTIAL) {
      rows.push(['Жителей', `${target.population}`]);
      rows.push(['Счастье', `${target.happiness}%`]);
      rows.push(['Рост', formatZoneGrowth(target)]);
    } else if (target.type === TILE_TYPE.COMMERCIAL || target.type === TILE_TYPE.INDUSTRIAL) {
      rows.push(['Рабочих мест', `${target.jobs}`]);
      rows.push(['Счастье', `${target.happiness}%`]);
      rows.push(['Рост', formatZoneGrowth(target)]);
    } else if (target.type === TILE_TYPE.PARK) {
      rows.push(['Содержание', '$3/мес']);
      rows.push(['Эффект', 'Счастье и земля рядом']);
    }
    if (target.type === TILE_TYPE.POWER) {
      const cap = target.serviceCapacity || 240;
      const load = target.serviceLoad || 0;
      rows.push(['Нагрузка', `${load} / ${cap}${target.serviceOverloaded ? ' (перегружен!)' : ''}`]);
      rows.push(['Радиус', '5 клеток']);
      rows.push(['Содержание', '$14/мес']);
      rows.push(['Работает', target.connected ? 'Да' : 'Нет дороги рядом!']);
    } else if (target.type === TILE_TYPE.CLINIC) {
      const cap = target.serviceCapacity || 300;
      const load = target.serviceLoad || 0;
      rows.push(['Пациенты', `${load} / ${cap}${target.serviceOverloaded ? ' (переполнена!)' : ''}`]);
      rows.push(['Радиус', '4 клетки']);
      rows.push(['Содержание', '$18/мес']);
      rows.push(['Работает', target.connected ? 'Да' : 'Нет дороги рядом!']);
    } else {
      rows.push([
        'Электричество ⚡',
        target.powered
          ? 'Есть'
          : target.powerOverload
            ? 'Перегрузка сети — нужен ветряк'
            : 'Нет — рост ограничен',
      ]);
      if (target.type === TILE_TYPE.RESIDENTIAL) {
        rows.push([
          'Клиника ✚',
          target.clinicCovered
            ? 'В радиусе'
            : target.clinicOverload
              ? 'Переполнена (нет мест)'
              : 'Далеко',
        ]);
      }
    }
    rows.push(['Ценность земли', `${target.landValue} (${getLandValueTier(target.landValue)})`]);
    if (
      target.type === TILE_TYPE.RESIDENTIAL ||
      target.type === TILE_TYPE.COMMERCIAL ||
      target.type === TILE_TYPE.INDUSTRIAL
    ) {
      rows.push(['Налог (земля)', `×${getLandValueTaxFactor(target).toFixed(2)}`]);
    }
    rows.push(['Загрязнение', `${Math.round(target.pollution)}`]);
    rows.push(['Бонус парка', `+${Math.round(target.parkBonus)}`]);
  } else {
    const terrainNames = {
      [TERRAIN.GRASS]: 'Луг',
      [TERRAIN.WATER]: 'Река',
      [TERRAIN.FOREST]: 'Лес',
    };
    rows.push(['Местность', terrainNames[target.terrain] || target.terrain]);
    if (target.terrain !== TERRAIN.WATER) {
      rows.push(['Ценность земли', `${target.landValue} (${getLandValueTier(target.landValue)})`]);
    }
    rows.push(['Загрязнение', `${Math.round(target.pollution)}`]);
    rows.push(['Привлекательность', `+${Math.round(target.parkBonus)}`]);
  }

  bodyEl.innerHTML = `<div class="insp-stats">${rows
    .map(([k, v]) => `<span class="k">${k}</span><span class="v">${v}</span>`)
    .join('')}</div>`;
}

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });
  const meta = TOOL_META[tool];
  document.getElementById('tool-hint').textContent = meta ? meta.description : '';
}

function setOverlay(overlay) {
  state.overlay = overlay;
  document.querySelectorAll('.overlay-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.overlay === overlay);
  });
}

function setSpeed(speed) {
  state.speed = speed;
  document.querySelectorAll('.speed-group [data-speed]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.speed) === speed);
  });
}

function getLineTiles(start, end) {
  const tiles = [];
  const dx = Math.abs(end.x - start.x);
  const dy = Math.abs(end.y - start.y);
  let cx = start.x;
  let cy = start.y;
  tiles.push({ x: cx, y: cy });

  if (dx >= dy) {
    const sx = end.x >= start.x ? 1 : -1;
    while (cx !== end.x) {
      cx += sx;
      tiles.push({ x: cx, y: cy });
    }
    const sy = end.y >= start.y ? 1 : -1;
    while (cy !== end.y) {
      cy += sy;
      tiles.push({ x: cx, y: cy });
    }
  } else {
    const sy = end.y >= start.y ? 1 : -1;
    while (cy !== end.y) {
      cy += sy;
      tiles.push({ x: cx, y: cy });
    }
    const sx = end.x >= start.x ? 1 : -1;
    while (cx !== end.x) {
      cx += sx;
      tiles.push({ x: cx, y: cy });
    }
  }
  return tiles;
}

function getRectTiles(start, end) {
  const minX = Math.max(0, Math.min(start.x, end.x));
  const maxX = Math.min(state.city.width - 1, Math.max(start.x, end.x));
  const minY = Math.max(0, Math.min(start.y, end.y));
  const maxY = Math.min(state.city.height - 1, Math.max(start.y, end.y));
  const tiles = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      tiles.push({ x, y });
    }
  }
  return tiles;
}

function computeDragTiles(start, end) {
  if (!start || !end) return [];
  if (state.tool === TOOLS.ROAD) {
    return getLineTiles(start, end).filter(
      (p) => p.x >= 0 && p.x < state.city.width && p.y >= 0 && p.y < state.city.height
    );
  }
  if (state.tool === TOOLS.INSPECT) {
    return [];
  }
  return getRectTiles(start, end);
}

function commitTiles(tileCoords) {
  if (!tileCoords.length) return;
  let builtCount = 0;
  let lastFailReason = '';

  for (const pt of tileCoords) {
    const res = applyTool(state.city, pt.x, pt.y, state.tool);
    if (res.ok && res.action !== 'inspect') {
      builtCount++;
    } else if (!res.ok) {
      lastFailReason = res.reason;
    }
  }

  if (builtCount > 0) {
    if (state.tool === TOOLS.BULLDOZE) sound.playBulldoze();
    else sound.playBuild();
    updateUI();
  } else if (lastFailReason && tileCoords.length === 1) {
    sound.playError();
    showToast(lastFailReason, true);
  }
}

// City events & milestone celebrations
function maybeShowEvent() {
  const ev = getPendingEvent(state.city);
  const modal = document.getElementById('modal-event');
  if (!ev) {
    modal.classList.add('hidden');
    return;
  }
  if (!modal.classList.contains('hidden')) return;
  if (state.speedBeforeEvent === null) {
    state.speedBeforeEvent = state.speed;
    setSpeed(0);
  }
  document.getElementById('event-heading').textContent = ev.title;
  document.getElementById('event-text').textContent = ev.text;
  const box = document.getElementById('event-choices');
  box.innerHTML = '';
  ev.choices.forEach((choice, i) => {
    const btn = document.createElement('button');
    btn.className = 'event-choice';
    btn.textContent = choice.label;
    btn.addEventListener('click', () => {
      const res = resolveEvent(state.city, i);
      modal.classList.add('hidden');
      if (state.speedBeforeEvent !== null) {
        setSpeed(state.speedBeforeEvent);
        state.speedBeforeEvent = null;
      }
      if (res.ok) showToast(res.choice.result);
      updateUI();
      saveToStorage(true);
    });
    box.appendChild(btn);
  });
  modal.classList.remove('hidden');
}

function checkMilestoneToast() {
  const count = state.city.completedMilestones.length;
  if (count > state.knownMilestones) {
    const last = state.city.eventLog[state.city.eventLog.length - 1];
    if (last && last.text.startsWith('Статус')) showToast(`🏆 ${last.text}`);
  }
  state.knownMilestones = count;
}

function afterStep() {
  updateUI();
  checkMilestoneToast();
  maybeShowEvent();
}

// Pointer Events on Canvas
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const tilePos = renderer.screenToTile(e.clientX, e.clientY);

  if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
    state.isPanning = true;
    state.panLast = { x: e.clientX, y: e.clientY };
    canvas.style.cursor = 'grabbing';
    return;
  }

  if (e.button !== 0) return;

  if (state.tool === TOOLS.INSPECT) {
    if (getTile(state.city, tilePos.x, tilePos.y)) {
      state.selectedTile = tilePos;
      updateInspector();
    }
    return;
  }

  state.isPainting = true;
  state.dragStart = tilePos;
  state.previewTiles = computeDragTiles(tilePos, tilePos);
});

canvas.addEventListener('pointermove', (e) => {
  if (state.isPanning && state.panLast) {
    const dx = e.clientX - state.panLast.x;
    const dy = e.clientY - state.panLast.y;
    renderer.camera.x += dx;
    renderer.camera.y += dy;
    state.panLast = { x: e.clientX, y: e.clientY };
    return;
  }

  const tilePos = renderer.screenToTile(e.clientX, e.clientY);
  state.hoverTile = tilePos;

  if (state.isPainting && state.dragStart) {
    state.previewTiles = computeDragTiles(state.dragStart, tilePos);
  } else if (!state.selectedTile) {
    updateInspector();
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (state.isPanning) {
    state.isPanning = false;
    state.panLast = null;
    canvas.style.cursor = 'crosshair';
    return;
  }

  if (state.isPainting) {
    const tiles = state.previewTiles.slice();
    state.isPainting = false;
    state.dragStart = null;
    state.previewTiles = [];
    commitTiles(tiles);
  }
});

canvas.addEventListener('pointerleave', () => {
  state.hoverTile = null;
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    renderer.zoomAt(e.clientX, e.clientY, factor);
  },
  { passive: false }
);

// Toolbar & UI Controls
document.querySelectorAll('.tool-btn').forEach((btn) => {
  btn.addEventListener('click', () => setTool(btn.dataset.tool));
});

document.querySelectorAll('.overlay-btn').forEach((btn) => {
  btn.addEventListener('click', () => setOverlay(btn.dataset.overlay));
});

document.querySelectorAll('.speed-group [data-speed]').forEach((btn) => {
  btn.addEventListener('click', () => setSpeed(Number(btn.dataset.speed)));
});

document.getElementById('btn-step').addEventListener('click', () => {
  if (getPendingEvent(state.city)) {
    maybeShowEvent();
    return;
  }
  stepSimulation(state.city);
  afterStep();
});

document.getElementById('zoom-in').addEventListener('click', () => {
  const rect = canvas.getBoundingClientRect();
  renderer.zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 1.2);
});

document.getElementById('zoom-out').addEventListener('click', () => {
  const rect = canvas.getBoundingClientRect();
  renderer.zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 0.83);
});

document.getElementById('zoom-fit').addEventListener('click', () => {
  renderer.fitToCity(state.city);
});

document.getElementById('tax-slider').addEventListener('input', (e) => {
  setTaxRate(state.city, Number(e.target.value));
  updateUI();
});

// Modals
function openModal(id) {
  document.getElementById(id)?.classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
}

document.getElementById('btn-budget').addEventListener('click', () => openModal('modal-budget'));
document.getElementById('btn-save-modal').addEventListener('click', () => openModal('modal-save'));
document.getElementById('btn-help').addEventListener('click', () => openModal('modal-help'));

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });
});

document.getElementById('btn-mute').addEventListener('click', (e) => {
  sound.muted = !sound.muted;
  e.currentTarget.textContent = sound.muted ? '🔇' : '🔊';
});

// Save / Load / Export / Reset
document.getElementById('btn-save-now').addEventListener('click', () => {
  saveToStorage(false);
});

document.getElementById('btn-load-now').addEventListener('click', () => {
  try {
    const saved = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!saved) {
      showToast('Сохранённого города пока нет.', true);
      return;
    }
    state.city = deserializeCity(saved);
    state.selectedTile = null;
    state.knownMilestones = state.city.completedMilestones.length;
    renderer.fitToCity(state.city);
    updateUI();
    closeModal('modal-save');
    showToast('Сохранённый город загружен.');
  } catch (err) {
    showToast('Не удалось загрузить город.', true);
  }
});

document.getElementById('btn-export-json').addEventListener('click', () => {
  const blob = new Blob([serializeCity(state.city)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sunvale-save-${state.city.tick}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('JSON города экспортирован.');
});

document.getElementById('input-import-json').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    state.city = deserializeCity(text);
    state.selectedTile = null;
    state.knownMilestones = state.city.completedMilestones.length;
    renderer.fitToCity(state.city);
    updateUI();
    saveToStorage(true);
    closeModal('modal-save');
    showToast('Сохранение импортировано.');
  } catch {
    showToast('Некорректный JSON-файл города.', true);
  } finally {
    e.target.value = '';
  }
});

document.getElementById('btn-new-starter').addEventListener('click', () => {
  state.city = createCity({ seed: 2026, starter: true });
  state.selectedTile = null;
  state.knownMilestones = state.city.completedMilestones.length;
  state.speedBeforeEvent = null;
  renderer.fitToCity(state.city);
  updateUI();
  maybeShowEvent();
  saveToStorage(true);
  closeModal('modal-save');
  showToast('Сброшено к стартовому городу.');
});

document.getElementById('btn-new-random').addEventListener('click', () => {
  const seed = Math.floor(Math.random() * 900000) + 1000;
  state.city = createCity({ seed, starter: true });
  state.selectedTile = null;
  state.knownMilestones = state.city.completedMilestones.length;
  state.speedBeforeEvent = null;
  renderer.fitToCity(state.city);
  updateUI();
  maybeShowEvent();
  saveToStorage(true);
  closeModal('modal-save');
  showToast(`Новая карта (#${seed}).`);
});

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase();

  if (k === '1') setTool(TOOLS.INSPECT);
  else if (k === '2') setTool(TOOLS.ROAD);
  else if (k === '3') setTool(TOOLS.RESIDENTIAL);
  else if (k === '4') setTool(TOOLS.COMMERCIAL);
  else if (k === '5') setTool(TOOLS.INDUSTRIAL);
  else if (k === '6') setTool(TOOLS.PARK);
  else if (k === '7') setTool(TOOLS.POWER);
  else if (k === '8') setTool(TOOLS.CLINIC);
  else if (k === '9' || k === 'x') setTool(TOOLS.BULLDOZE);
  else if (k === ' ') {
    e.preventDefault();
    setSpeed(state.speed === 0 ? 1 : 0);
  } else if (k === 't') {
    setOverlay(state.overlay === OVERLAYS.TRAFFIC ? OVERLAYS.NONE : OVERLAYS.TRAFFIC);
  } else if (k === 'h') {
    setOverlay(state.overlay === OVERLAYS.HAPPINESS ? OVERLAYS.NONE : OVERLAYS.HAPPINESS);
  } else if (k === 'p') {
    setOverlay(state.overlay === OVERLAYS.POLLUTION ? OVERLAYS.NONE : OVERLAYS.POLLUTION);
  } else if (k === 's') {
    setOverlay(state.overlay === OVERLAYS.SERVICES ? OVERLAYS.NONE : OVERLAYS.SERVICES);
  } else if (k === 'l') {
    setOverlay(state.overlay === OVERLAYS.LAND_VALUE ? OVERLAYS.NONE : OVERLAYS.LAND_VALUE);
  } else if (k === '?') {
    openModal('modal-help');
  } else if (k === 'escape') {
    document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
    setTool(TOOLS.INSPECT);
  }
});

// Resize & Main Loop
window.addEventListener('resize', () => {
  renderer.resize();
});

let lastFrame = performance.now();
function loop(now) {
  const dt = Math.min(100, now - lastFrame);
  lastFrame = now;

  if (state.speed > 0) {
    const stepInterval = 3600 / state.speed;
    state.simAccumulatorMs += dt;
    while (state.simAccumulatorMs >= stepInterval) {
      state.simAccumulatorMs -= stepInterval;
      if (getPendingEvent(state.city)) {
        maybeShowEvent();
        break;
      }
      stepSimulation(state.city);
      afterStep();
    }
  }

  state.autoSaveAccumulatorMs += dt;
  if (state.autoSaveAccumulatorMs >= 15000) {
    state.autoSaveAccumulatorMs = 0;
    saveToStorage(true);
  }

  renderer.render(state.city, state, now);
  requestAnimationFrame(loop);
}

// Init
renderer.resize();
renderer.fitToCity(state.city);
setTool(TOOLS.INSPECT);
state.knownMilestones = state.city.completedMilestones.length;
updateUI();
maybeShowEvent();
requestAnimationFrame(loop);
