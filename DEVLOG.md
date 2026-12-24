# Sunvale City Builder — Development Log & Project State

## Project Overview
- **Title:** Sunvale — City Builder Simulator
- **Location:** `/home/antigravity`
- **Tech Stack:** Plain HTML5, Vanilla CSS, ES Modules (`src/*.js`), HTML5 2D Canvas, Web Audio API (synthesized UI feedback). Zero runtime build dependencies.
- **Current Version:** `0.1.0` (Playable First Prototype)

## Architecture & Files
- `index.html` — Semantic UI shell (HUD, demand meter, speed controls, canvas viewport, overlay bar, tile inspector, tool dock, Budget/Save/Help modals).
- `styles.css` — Responsive architectural diorama styling with tabular numerals and modal/dock layout.
- `src/constants.js` — Grid dimensions (`24x18`), terrain/tile/tool definitions, build costs, upkeep, capacity, and storage keys.
- `src/mapgen.js` — Seeded deterministic PRNG (`Mulberry32`) terrain generator with meadow, winding river, and forest groves.
- `src/sim.js` — Pure simulation engine (DOM-free): placement & bridge rules, road connectivity, BFS commute traffic propagation, industrial pollution & park buffering, weighted happiness calculation, R/C/I demand, tax/upkeep budget ledger, zone leveling (`Lv.0`–`Lv.3`), and JSON serialization.
- `src/renderer.js` — Canvas 2D renderer with DPR scaling, pan/zoom camera, auto-connecting roads & river bridges, animated water & commuter cars, multi-level R/C/I sprites, placement previews, and `Map` / `Traffic` / `Happiness` / `Pollution` overlays.
- `src/audio.js` — Optional synthesized sound effects with mute toggle.
- `src/main.js` — Browser controller: L-shaped road drag-painting, rectangular zone drag-painting, camera pan/zoom, keyboard shortcuts (`1–7`, `Space`, `T/H/P`, `?`, `Esc`), `localStorage` auto-save (15s) + manual Save/Load/JSON Export/Import.
- `tests/sim.test.js` — 6 Node.js unit tests covering city init, road/bridge/bulldoze, traffic BFS, pollution/parks, taxes/growth, and serialization.
- `tests/e2e.py` — Headless Chromium Playwright E2E test verifying startup, HUD, road/zone painting, simulation step, tax slider, overlays, inspector, and save/load persistence.

## Run History

### Run 1 — 2026-12-20 (Initial Playable Prototype)
- **Built:** Full playable prototype of Sunvale City Builder with 24×18 map, winding river (crossable via Bridges), forest terrain, auto-tiling roads, R/C/I zoning (Lv.0–Lv.3), parks, bulldozer, BFS commute traffic simulation with animated vehicles, happiness/pollution/park radius simulation, dynamic RCI demand, adjustable tax rate (3%–18%) & monthly upkeep budget, speed controls (`Pause`, `1x`, `2x`, `4x`, `+1 Mo`), tile inspector, 3 data overlays, in-game Mayor's Guide, and `localStorage` + JSON save/load.
- **Tested:**
  - `npm test` (`node --test tests/*.test.js`): 6/6 passed.
  - `npm run test:e2e` (`python3 tests/e2e.py` with headless Chromium): passed with 0 console/page errors (also caught and fixed missing `/favicon.ico` via inline SVG favicon).
- **Known Issues / Limitations:**
  - No municipal services yet (e.g., Power / Water / Fire or Civic landmarks) — zones only require road connectivity and demand/happiness.
  - Single-lane visual traffic uses random-walk cars scaled by population/congestion rather than rendering exact commuter origin-destination trips.
  - No undo/redo stack for accidental drag-builds (only Bulldoze tool).
- **Next Recommended Step:**
  - Add a **Power / Utility & Civic Service layer** (e.g., Wind Turbine / Solar Plant / Clinic or School) or **City Milestones & Treasury Trend Chart** (using the existing `city.history` array) plus an **Undo last action** button so players have richer strategic progression and safety against misclicks.

### Run 2 — 2026-12-23 (Mayor's Mandate: services, goals, events) — v0.2.0
- **Audit first:** v0.1.0 played well (roads/bridges, R/C/I Lv.0–3, BFS commute traffic, pollution/parks, demand, taxes, save/load; 6/6 unit tests) but had no goals, no events, no civic services, no failure pressure (debt was free), and an English UI. Growth was unbounded and decision-free — the "empty game" risk.
- **Built (one milestone, no rewrite):**
  - **Civic services:** Wind Turbine ⚡ ($220, $14/mo, radius 5, capacity 240) and Clinic ✚ ($260, $18/mo, radius 4, capacity 300), tools `7`/`8` (bulldoze moved to `9`/`X`). Unpowered zones cap at Lv.1, pay ~half taxes, lose happiness, and show a ⚡ badge; clinic coverage raises residential happiness. Starter hamlet now includes a turbine. New `Services` overlay (`S`): powered green / unpowered red, clinic ring.
  - **Mayor's Mandate goals:** population milestones Посёлок 60 → Деревня 160 → Городок 360 → Город 700 → Мегаполис 1200, each paying a one-time state grant ($250–$2400). Goal card with progress bar + event log in the HUD; milestone toast on unlock.
  - **City events with choices:** every ~6 months (pop ≥ 30) one of 6 events (festival, factory investor, storm, flu, благоустройство grant, market fair) pauses time and forces a trade-off choice — money vs happiness modifiers lasting 2–6 months. Deterministic rotation, no repeats in a row; log kept in goal card.
  - **Economy pressure:** unemployment metric (workforce = 62% of pop) hits happiness/demand; negative treasury charges 2%/mo debt interest, −12 happiness, and freezes zone growth until solvent.
  - **Russian localization** of the full UI (HUD, dock, inspector, modals, help, calendar, toasts, placement reasons).
  - Save format extended (milestones/event/modifiers/log); v0.1 saves still load with defaults.
  - `scripts/build-playable.py` regenerates single-file `sunvale-playable.html` / `sunvale-widget.html` (no build deps).
- **Tested:**
  - `npm test`: **13/13 passed** (6 original + 7 new in `tests/mandate.test.js`: starter power, Lv.1 cap without power, clinic happiness, milestone grant, event consequences, debt interest/growth freeze, save/load + legacy save).
  - Bundle syntax check `node --check` on the inlined single-file JS: OK. Balance sanity: idle starter 36 months → pop 104, solvent, events rotate through all 6.
  - `tests/e2e.py` updated for RU UI + goal card/services/event choice, but **not run**: no Playwright/Chrome in this environment.
- **Known issues / Limitations:**
  - Events are text choices only; no spatial disasters (fire/flood tiles) yet.
  - No undo; single-lane visual traffic unchanged from v0.1.
- **Next Recommended Step:**
  - **Districts & land value** (desirability heatmap driving Lv.3 upgrades and rent/tax tiers) or **spatial incidents** (fire spreading from unpowered/industrial tiles, fire station service) — both deepen placement trade-offs. Then a Steam-readiness pass: Godot/Electron packaging decision, store page assets, AI-content disclosure.

### Run 3 — 2026-12-24 (Service Capacity Enforcement, Brownouts & Radius Preview)
- **What was done:**
  - **Real power & clinic capacity enforcement (`src/sim.js`):** fixed the v0.2.0 limitation where `powerCapacity` (240 per Wind Turbine) and `clinicCapacity` (300 per Clinic) were displayed in HUD/metrics but not enforced per tile. Connected turbines and clinics now allocate capacity to covered zones in deterministic priority order (connected first, closer distance, higher level) with load-sharing across overlapping services.
  - **Consequences of overload:** zones exceeding local turbine capacity suffer brownouts (`powerOverload = true`, `powered = false`), are capped at Lv.1, lose happiness (now including commercial `-10` and industrial `-10`), and reduce tax yield. Residential tiles exceeding clinic capacity (`clinicOverload = true`) lose the `+8` clinic happiness bonus.
  - **Spatial decision feedback (`src/renderer.js`, `src/main.js`):**
    - Hovering with `Ветряк ⚡` (r=5), `Клиника ✚` (r=4), `Парк` (r=3), or `Заводы` (smog r=3) renders the area-of-effect radius ring before placement.
    - Canvas badges distinguish brownouts (red-rimmed `⚡`), out-of-range unpowered zones (yellow `⚡`), and overloaded turbines/clinics (`!`).
    - `Службы` (`S`) overlay shows amber for browned-out zones, dashed rose border for overcrowded clinics, coverage rings, and live `load/capacity` pills on each service building.
    - HUD (`#metric-services-note`) and Tile Inspector display overload warnings, exact service load, and Russian terrain names.
  - **Bugfixes (`index.html`, `src/main.js`):** removed a stray `</div>` in `#modal-help` that closed `.modal-body` prematurely, and reset `knownMilestones` / `speedBeforeEvent` when starting a starter or random city.
- **Tested:**
  - `npm test`: **15/15 passed** (13 existing + 2 new tests in `tests/mandate.test.js` covering power overload brownouts / multi-turbine load sharing and clinic capacity overcrowding).
  - `npm run build:playable` + `node --check` on the inlined single-file bundle: OK (`sunvale-playable.html` 126,187 bytes, clean syntax).
- **What's next:**
  - Add **spatial incidents (fire risk & fire station)** — e.g., overloaded/industrial zones carry fire risk that can spread unless covered by a Fire Station — or **Land Value / Districts** so high-value neighborhoods unlock Lv.3 density and higher tax tiers.

### Run 4 — 2026-12-24 (Golden-Hour Sunset Visual Renderer Upgrade)
- **What was done:**
  - **Warm golden-hour sunset palette & lighting (`src/renderer.js`, `styles.css`):** replaced the cool flat backdrop with a warm peach-gold-to-rose sunset canvas gradient, soft top-left solar bloom, layered diorama drop shadow, diagonal golden-hour light wash over the world, and harmonized warm UI surfaces/swatches/progress gradient.
  - **Lush meadow terrain & seamless turquoise river (`src/renderer.js`):** upgraded grass to rich multi-tone sunlit emerald variations driven by smooth rolling meadow noise with painterly grass blades and wildflowers; upgraded river water to vibrant seamless turquoise with warm sandy riverbanks, animated pale-aqua shallows/foam, flowing wave ribbons, and sparkling golden sunset glints.
  - **Colorful pitched roofs & glowing warm windows (`src/renderer.js`):** redesigned Lv.1–Lv.3 residential houses and apartments with pitched/hip roofs in bright red, blue, purple, and turquoise plus warm amber-gold glowing windows (which dim automatically when unpowered for instant visual feedback); upgraded commercial shops/towers, sawtooth orange-terracotta factories with sunset-lit smoke puffs, warm sandstone-curbed roads, river bridges, and oriented vehicles with soft headlight beams.
  - **Blooming parks, crisp wind turbines & clinic (`src/renderer.js`):** added sakura-pink blooming corner trees with drifting petals and an animated turquoise fountain in parks; upgraded wind turbines with tapered white masts, sculptural 3-blade rotors, and animated ground shadows; upgraded clinics with crisp 2.5D white-and-sky architecture and a high-contrast rooftop red cross emblem.
  - **Clarity of gameplay states & overlays (`src/renderer.js`):** kept status badges (`⚡` no power / red-rimmed brownout, `!` service overload / disconnected) and `Трафик` / `Счастье` / `Смог` / `Службы` overlays drawn above the sunset lighting pass with dark pill backdrops for contrast, plus a subtle ambient smog hint on heavily polluted tiles. Zero gameplay, simulation, or save-format changes.
- **Tested:**
  - `npm test`: **15/15 passed**.
  - `python3 scripts/build-playable.py` + `node --check` on inlined bundle: OK (`152,359` bytes, clean syntax).
  - Visual browser verification (1280×800, 0 console/page errors): verified starter hamlet, grown Lv.1–Lv.3 houses, clinics, blooming parks, wind turbine, factories, bridge over river, unpowered `⚡` badge + dark windows, and `Службы` / `Смог` overlays.

### Run 5 — 2026-12-24 (Land Value, Districts & Tax Scaling — Issue #1)
- **What was done:**
  - **Land value simulation (`src/sim.js`, `src/mapgen.js`, `src/constants.js`):** implemented per-tile `landValue` (`0–100`) driven by roads (`+14` adjacent / `+6` within 2 tiles), riverfront (`+18`/`+10`/`+4`), parks (`+2.2× parkBonus`, up to `+26`), active power (`+12`), clinic coverage (`+10`), and industrial smog penalty (`-1.8× pollution`, up to `-38`). Added `avgLandValue` city metric and district tiers (`Дешёвый` `<40`, `Обычный` `40–55`, `Престижный` `56–74`, `Элитный` `75+`).
  - **Growth gating & tax scaling (`src/sim.js`):** Residential and Commercial upgrades now require `landValue >= 40` for `Lv.2` and `landValue >= 56` for `Lv.3` (in addition to power). Per-tile tax revenue scales by land value (`0.65×–1.50×` for R/C, `0.75×–1.25×` for I), making parks, waterfront planning, clinics, and smog isolation directly pay off economically.
  - **`Земля` overlay, Inspector & Budget UI (`src/renderer.js`, `src/main.js`, `index.html`):** added the `Земля` map overlay (`L` shortcut) with tier heatmap and numeric tile values, updated Tile Inspector to show land value, district tier, tax multiplier, and growth-lock reasons (`Нужна земля 40+`/`56+`), and added average land value + tax scaling notes in the Budget and Help modals.
- **Tested:**
  - `npm test`: **20/20 passed** (15 existing + 5 new tests in `tests/landvalue.test.js` covering all 6 land-value factors, Lv.2/Lv.3 gating, smog blocking Lv.2, tax scaling, and save/load recomputation).
  - `npm run test:e2e`: passed with 0 console/page errors (including `Земля` overlay toggle).
  - `python3 scripts/build-playable.py` + `node --check` on inlined bundle: OK (`159,718` bytes, clean syntax).
- **What's next:**
  - **Issue #2 (`v0.3: Пожары и пожарная служба`):** add spatial fire risk from industrial zones and power overloads, a Fire Station service with coverage radius and upkeep, and real fire/damage consequences for unprotected districts.
