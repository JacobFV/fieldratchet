# fieldratchet

**A recursively self-improving AI for PCB design.** Feed it a KiCad schematic
(`.kicad_sch`); it parses, classifies, places, routes, and scores a real
KiCad board (`.kicad_pcb`) — and gets **measurably** better on every iteration.
It ships as both an **Electron desktop app** (with clickable example boards) and
a **CLI** (batch mode), and it runs **fully offline**: no `kicad-cli`, no network,
no API keys.

The core idea is a **ratchet**. Each iteration synthesizes a candidate layout
rule, re-optimizes, and *only keeps the rule if the score improves*. Because
promotion is gated on the objective, the best score is **monotonically
non-increasing** across iterations — the design can only get better or stay flat,
never regress. And it is not vibes: the objective is a concrete **geometric +
field-risk score** — ratsnest length, courtyard/DRC violations, buck switch-loop
area, noisy↔sensitive coupling, antenna keepout, and thermal density. Lower is
better, and that single number is the thing the loop drives down.

---

## How it works

The pipeline runs in this order, all in TypeScript, all offline:

1. **Parse `.kicad_sch`** (`core/schematic.ts`) — an S-expression reader for the
   raw symbol/wire/label tree.
2. **Offline netlister** (`core/schematic.ts`) — recovers connectivity with
   **union-find** over wire endpoints, coincident symbol-pin positions, and label
   names (matching KiCad single-sheet behavior). Power symbols contribute a global
   label equal to their value. No `kicad-cli` required.
3. **Role / topology classifier** (`core/classify.ts`) — assigns each component a
   *role* (mcu, regulator, inductor, imu, adc, motor_driver, rf, antenna, decap,
   input/output cap, usb, crystal, …), classifies each net (`ground`, `power`,
   `high_current`, `noisy`, `usb`, `clock`/`sensitive`, …), and groups parts into
   functional **clusters** (`buck_converter`, `usb`, `rf`, `sensor`, `motor`).
4. **Procedural footprint geometry** (`core/footprints.ts`) — synthesizes real pad
   geometry from footprint ids (no KiCad libraries assumed present), with pad
   numbers that match schematic pins so nets bind correctly in the output board.
5. **Simulated-annealing placement** (`core/place.ts`) — anchored seeding (USB/
   connectors and antenna to edges, buck clusters kept tight) then SA over
   position + 90° rotations, with a constraint model (`edge anchors`, `push-away`,
   `tight clusters`) derived from the active ruleset.
6. **Grid A\* critical-net router** (`core/route.ts`) — routes the top-priority
   non-ground nets over a coarse two-layer (F.Cu/B.Cu) occupancy grid with via
   costs; everything else is intentionally left as ratsnest for the scorer to
   penalize.
7. **Field-proxy scoring + hotspots** (`core/score.ts`) — computes the canonical
   objective and emits ranked **hotspots** (e.g. *"buck hot loop area 130mm²"*,
   *"SW within 2.4mm of sensitive IMU_SCL"*) with suggested actions.
8. **Rule synthesis** (`core/rules.ts`) — turns hotspots (and any human feedback
   text) into candidate layout rules.
9. **Promotion-gated ratchet** (`core/synth.ts`) — re-optimizes with each candidate
   rule and keeps it only if the global best improves.

### Why scores stay comparable (and why transfer is valid)

A ruleset carries **weight deltas** that bias the annealer's search. But success is
**always measured against a fixed canonical yardstick** (`DEFAULT_WEIGHTS`), not
the ruleset's own weights:

```ts
// core/synth.ts — synthOnce()
const placed = anneal(design, ruleset, rng, seed, …); // ruleset GUIDES the search
const score  = scoreLayout(design, placed, DEFAULT_WEIGHTS); // but is JUDGED canonically
```

Because every layout — under every ruleset, on every board — is graded on the same
objective, scores are directly comparable across iterations and across boards. That
is exactly what makes the ratchet sound and what makes a rule learned on one board
**transferable** to another.

### The score (what "better" means)

The objective is a weighted sum of geometric and field-risk terms (lower = better):

| Term | What it penalizes |
| --- | --- |
| `ratsnest` | Total MST wire length of unrouted nets |
| `crossings` | Ratsnest edges of different nets crossing |
| `courtyard` | Component courtyard overlaps |
| `offboard` | Geometry pushed outside the board outline |
| `decap` | Decoupling caps far from the IC they bypass |
| `switchLoop` | Buck input-cap→regulator→inductor hot-loop area |
| `noisySensitive` | Proximity of noisy/high-current nets to sensitive nets |
| `usbPair` | USB diff-pair length and skew |
| `antenna` | Objects inside antenna keepout / antenna off the board edge |
| `highCurrent` | Length × current of high-current paths |
| `thermal` | Heat-source (regulator/driver/MOSFET) density |
| `returnPath` | Sensitive nets routed across noisy clusters |
| `drc` | Proxy DRC errors (overlap + off-board) |

The report also exposes normalized **field scores** (`coupling`, `returnPath`,
`switching`, `antenna`, `thermal`) in `[0,1]`.

---

## Quick start

```bash
npm install
npm run build          # tsc → dist/
npm run gen-examples   # synthesize the bundled example schematics
npm start              # launch the Electron desktop app
```

Or do it all in one shot:

```bash
npm run app    # build + gen-examples + launch the desktop app
npm run demo   # build + gen-examples + run the CLI demo across all boards
```

`npm run demo` runs the self-improvement loop on all three example boards and then
runs the **transfer demo** (learn a rule on the buck board, apply it to a brand-new
motor board with zero new feedback). All artifacts land in `build/`.

---

## CLI reference

```text
fieldratchet inspect <board.kicad_sch>
fieldratchet synth   <board.kicad_sch> [--out out.kicad_pcb] [--iterations N]
                                       [--rules rules.json] [--feedback "..."] [--config cfg.json]
fieldratchet learn   <board.kicad_sch> --feedback "keep buck away from imu" [--out rules.json]
fieldratchet batch   <dir|file>        [--iterations N] [--out build/]
fieldratchet demo                       [--iterations N]
```

Invoke via `npm run cli -- <args>` or directly with `node dist/cli.js <args>`.

| Command | Purpose |
| --- | --- |
| `inspect` | Parse a schematic and print components, detected roles, clusters, and nets — no placement. |
| `synth` | Run the full improve loop on one board; write the board, SVGs, report, and learned rules. |
| `learn` | Compile human `--feedback` into reusable layout rules (a short 4-iteration run) and save them to JSON. |
| `batch` | Run `synth` over every `.kicad_sch` under a directory (or a single file) and write a `batch-summary.json`. |
| `demo` | Run all bundled examples plus the learn→transfer demonstration. |

### Flags

| Flag | Applies to | Meaning |
| --- | --- | --- |
| `--out <path>` | synth / learn / batch | Output board path (synth), rules file (learn), or output root dir (batch). |
| `--iterations <N>` | synth / batch / demo | Number of ratchet iterations (default 8). |
| `--rules <file>` | synth / learn | Load a previously learned ruleset to start from. |
| `--feedback "<text>"` | synth / learn | Natural-language guidance compiled into rules (e.g. *"keep the buck hot loop tight and away from the imu"*). |
| `--config <file>` | synth / learn | Board config (`width`/`height`/`diffPairs`); auto-detected as `fieldratchet.json` next to the schematic. |
| `--seed <N>` | synth | Deterministic RNG seed (default 1337). |

### Examples

```bash
# Inspect topology only
node dist/cli.js inspect examples/buck_imu/buck_imu.kicad_sch

# Full self-improvement run, writing a board out
node dist/cli.js synth examples/buck_imu/buck_imu.kicad_sch \
  --iterations 10 --out build/buck_imu.kicad_pcb

# Learn a transferable rule from feedback
node dist/cli.js learn examples/buck_imu/buck_imu.kicad_sch \
  --feedback "keep the buck hot loop tight and away from the imu" \
  --out build/emi.rules.json

# Apply learned rules to a different board
node dist/cli.js synth examples/motor_driver/motor_driver.kicad_sch \
  --rules build/emi.rules.json --out build/motor.kicad_pcb

# Batch every schematic in a tree
node dist/cli.js batch examples --out build
```

### Output files (per board)

| File | Contents |
| --- | --- |
| `<name>.kicad_pcb` | Placed & routed KiCad board (KiCad 7/8 style). |
| `<name>.board.svg` | Rendered board view. |
| `<name>.heatmap.svg` | Field-risk heatmap with hotspots. |
| `<name>.curve.svg` | Learning curve (score per iteration). |
| `<name>.report.json` | Scores, term breakdown, iteration history, learned rules, improvement %. |
| `<name>.rules.json` | The ruleset (promoted rules + weights) for reuse / transfer. |

`batch` additionally writes `batch-summary.json`.

---

## Example boards

Three mixed-signal boards are bundled (see `examples/index.json`). Each is a real
synthesized `.kicad_sch` with a `fieldratchet.json` board config.

| Name | Title | The layout tension |
| --- | --- | --- |
| `buck_imu` | Buck + ESP32 + IMU sensor board | ESP32-S3, TPS62160 buck, USB-C, ICM-42688 IMU, 40 MHz crystal — keep the buck switching node away from the sensitive IMU/USB nets. |
| `motor_driver` | BLDC motor driver board | STM32G0 + DRV8313 + buck + INA240 current sensor — keep high-current motor nets and the buck away from sense/logic. |
| `rf_sensor` | BLE RF sensor board | nRF52840 + chip antenna + buck + BME280 — give the antenna a clear board-edge keepout away from the switcher. |

### Learning and transfer

This is the headline behavior, exercised by `npm run demo`:

1. **Learn** on `buck_imu` with the feedback *"keep the buck hot loop tight and
   away from the imu"*. The learner compiles this into rules (`buck_hot_loop_compaction`,
   `noisy_away_from_sensitive`) — and the ratchet promotes only the ones that
   actually lower the canonical score.
2. **Transfer** those rules, unchanged, to the brand-new `motor_driver` board —
   **with zero new feedback**. The motor board is laid out once *without* the
   learned rules and once *with* them, same seed.
3. **Measure** the physical EMI/thermal risk
   (`switchLoopArea + coupling·100 + thermal·50`) in both cases. Because the buck-loop
   and noisy↔sensitive lessons generalize, the motor board's field risk **drops** —
   the rules learned on one board paid off on a different one.

This is the whole thesis in miniature: feedback becomes rules, rules are kept only
when they measurably help, and because everything is judged on one canonical
objective, the lessons **transfer**.

---

## Architecture / repo map

### `src/core/` — the engine

| Module | Responsibility |
| --- | --- |
| `sexpr.ts` | S-expression parse/serialize for KiCad files. |
| `schematic.ts` | `.kicad_sch` parser + offline union-find netlister. |
| `classify.ts` | Component roles, net classes, functional clusters → `Design` IR. |
| `footprints.ts` | Procedural footprint/pad geometry. |
| `geometry.ts` | 2D math (points, boxes, areas, segment intersection). |
| `layoututil.ts` | Shared pad/courtyard world-coordinate helpers. |
| `place.ts` | Anchored seeding + simulated-annealing placement. |
| `route.ts` | Grid A\* critical-net router (two-layer). |
| `score.ts` | Canonical objective + field-risk proxy + hotspot detection. |
| `rules.ts` | Rule synthesis from hotspots/feedback; promotion + weight deltas. |
| `synth.ts` | Orchestrator: `designFromSchematic`, `synthOnce`, and the `improve` ratchet loop. |
| `board.ts` | Emit `.kicad_pcb`. |
| `svg.ts` | Board / heatmap / learning-curve renderers. |
| `schemgen.ts` | Author valid `.kicad_sch` (used to build the examples). |
| `rng.ts` | Seeded deterministic RNG. |
| `types.ts` | Shared IR types. |

### Apps and assets

- **`src/cli.ts`** — the command-line front end (`inspect`/`synth`/`learn`/`batch`/`demo`).
- **`src/electron/`** — Electron `main.ts` (process bridge to the core) and `preload.ts`.
- **`app/`** — the renderer UI (`index.html`, `renderer.js`, `styles.css`) with the
  clickable example boards.
- **`src/scripts/gen-examples.ts`** — generates the bundled schematics into `examples/`.
- **`examples/`** — the three example boards + `index.json`.

---

## What it is / isn't

**It is** a fast, fully-offline *first-pass* layout engine plus a learning-review
loop for small **2-layer mixed-signal** boards. It produces a real, placed and
critically-routed `.kicad_pcb`, and it learns reusable EE layout heuristics that it
proves out against a measurable objective before keeping them.

**It isn't:**

- **A certified EMC tool.** The field check is a fast **geometric proxy** —
  switch-loop area, centroid coupling, keepout distances, thermal density. It is
  *interface-ready* for a real field solver (e.g. openEMS) to drop in behind the
  same scoring API, but it does not run one today.
- **A full autorouter.** Routing is **critical-nets-first**: it routes the top
  handful of high-priority nets and deliberately leaves the rest as ratsnest for
  the scorer to penalize and the placer to minimize.
- **A finishing tool.** Think of the output as an excellent, measurable *starting
  point* — not a fab-ready board.

---

## License

MIT.
