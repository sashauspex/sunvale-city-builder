export const GRID_WIDTH = 24;
export const GRID_HEIGHT = 18;

export const TERRAIN = {
  GRASS: 'grass',
  WATER: 'water',
  FOREST: 'forest',
};

export const TILE_TYPE = {
  EMPTY: 'empty',
  ROAD: 'road',
  BRIDGE: 'bridge',
  RESIDENTIAL: 'residential',
  COMMERCIAL: 'commercial',
  INDUSTRIAL: 'industrial',
  PARK: 'park',
  POWER: 'power',
  CLINIC: 'clinic',
};

export const TOOLS = {
  INSPECT: 'inspect',
  ROAD: 'road',
  RESIDENTIAL: 'residential',
  COMMERCIAL: 'commercial',
  INDUSTRIAL: 'industrial',
  PARK: 'park',
  POWER: 'power',
  CLINIC: 'clinic',
  BULLDOZE: 'bulldoze',
};

export const TOOL_META = {
  [TOOLS.INSPECT]: {
    id: TOOLS.INSPECT,
    label: 'Осмотр',
    shortcut: '1',
    cost: 0,
    description: 'Осмотр клетки: доступ к дороге, трафик, счастье, службы.',
  },
  [TOOLS.ROAD]: {
    id: TOOLS.ROAD,
    label: 'Дорога',
    shortcut: '2',
    cost: 15,
    bridgeCost: 60,
    upkeep: 1,
    bridgeUpkeep: 3,
    description: 'Соединяет зоны для поездок и роста. Через реку строится мост ($60).',
  },
  [TOOLS.RESIDENTIAL]: {
    id: TOOLS.RESIDENTIAL,
    label: 'Жильё',
    shortcut: '3',
    cost: 30,
    description: 'Дома жителей. Нужны дорога, работа и электричество для роста выше ур. 1.',
  },
  [TOOLS.COMMERCIAL]: {
    id: TOOLS.COMMERCIAL,
    label: 'Коммерция',
    shortcut: '4',
    cost: 40,
    description: 'Магазины и офисы. Рабочие места и сильные налоговые поступления.',
  },
  [TOOLS.INDUSTRIAL]: {
    id: TOOLS.INDUSTRIAL,
    label: 'Промышленность',
    shortcut: '5',
    cost: 45,
    description: 'Мастерские и заводы. Много рабочих мест и налогов, но загрязнение рядом.',
  },
  [TOOLS.PARK]: {
    id: TOOLS.PARK,
    label: 'Парк',
    shortcut: '6',
    cost: 35,
    upkeep: 3,
    description: 'Зелёный сквер: счастье, рост ценности земли (нужен для ур. 3) и буфер от смога.',
  },
  [TOOLS.POWER]: {
    id: TOOLS.POWER,
    label: 'Ветряк',
    shortcut: '7',
    cost: 220,
    upkeep: 14,
    radius: 5,
    capacity: 240,
    description: 'Ветрогенератор: электричество в радиусе 5, мощность 240. Без энергии зоны не растут выше ур. 1.',
  },
  [TOOLS.CLINIC]: {
    id: TOOLS.CLINIC,
    label: 'Клиника',
    shortcut: '8',
    cost: 260,
    upkeep: 18,
    radius: 4,
    capacity: 300,
    description: 'Клиника: +счастье жилью и ценность земли в радиусе 4, до 300 жителей. Нужна дорога рядом.',
  },
  [TOOLS.BULLDOZE]: {
    id: TOOLS.BULLDOZE,
    label: 'Снос',
    shortcut: '9',
    cost: 5,
    description: 'Снести здание, дорогу или расчистить лес.',
  },
};

export const OVERLAYS = {
  NONE: 'none',
  TRAFFIC: 'traffic',
  HAPPINESS: 'happiness',
  POLLUTION: 'pollution',
  SERVICES: 'services',
  LAND_VALUE: 'landValue',
};

export const LAND_VALUE_THRESHOLDS = {
  LEVEL_2: 40,
  LEVEL_3: 56,
  PRIME: 75,
};

export const LEVEL_POPULATION = [2, 12, 28, 52]; // Lv 0 (lot) .. Lv 3
export const LEVEL_JOBS_C = [1, 8, 20, 40];
export const LEVEL_JOBS_I = [2, 12, 26, 48];

export const ROAD_CAPACITY = 42;
export const MAX_COMMUTE_STEPS = 30;
export const INITIAL_FUNDS = 2500;
export const DEFAULT_TAX_RATE = 9; // percent (3..18)
export const SAVE_STORAGE_KEY = 'sunvale_city_builder_v1';

// City milestones ("Mayor's Mandate"): population thresholds with state grants.
export const MILESTONES = [
  { id: 'hamlet', title: 'Посёлок', population: 60, grant: 250 },
  { id: 'village', title: 'Деревня', population: 160, grant: 450 },
  { id: 'town', title: 'Городок', population: 360, grant: 800 },
  { id: 'city', title: 'Город', population: 700, grant: 1400 },
  { id: 'metropolis', title: 'Мегаполис', population: 1200, grant: 2400 },
];
