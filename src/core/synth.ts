// Orchestrator: schematic -> design -> (place, route, score), and the
// recursively self-improving loop that ratchets the score down across iterations.

import { parseSchematic } from "./schematic";
import { buildDesign } from "./classify";
import { seedPlacement, anneal } from "./place";
import { routeCritical } from "./route";
import { scoreLayout, DEFAULT_WEIGHTS } from "./score";
import { RNG } from "./rng";
import {
  cloneRuleset, defaultRuleset, promoteRule, synthesizeFromFeedback,
  synthesizeFromHotspots, hasSimilarRule,
} from "./rules";
import {
  BoardSpec, Design, ImproveResult, IterationRecord, Layout, Rule, Ruleset, Score,
} from "./types";

export const DEFAULT_BOARD: Omit<BoardSpec, "name"> = {
  width: 50, height: 40, layers: 2, mountingHoles: [],
  defaultTraceW: 0.25, clearance: 0.2, powerTraceW: 0.8, highCurrentTraceW: 1.5,
  viaDrill: 0.3, viaDia: 0.6, diffPairs: [],
};

export function designFromSchematic(schText: string, board?: Partial<BoardSpec>): Design {
  const raw = parseSchematic(schText);
  const spec: BoardSpec = {
    name: board?.name || "board",
    ...DEFAULT_BOARD,
    ...board,
  };
  // auto-size board if not provided
  if (!board?.width || !board?.height) {
    const n = raw.components.length;
    const area = Math.max(900, n * 45);
    const w = Math.round(Math.sqrt(area * 1.4) / 5) * 5;
    const h = Math.round((area / w) / 5) * 5;
    spec.width = board?.width || Math.max(35, w);
    spec.height = board?.height || Math.max(28, h);
  }
  // default mounting holes in the corners
  if (!spec.mountingHoles.length) {
    const m = 3.5;
    spec.mountingHoles = [
      { x: m, y: m, drill: 3.2, keepout: 4 },
      { x: spec.width - m, y: m, drill: 3.2, keepout: 4 },
      { x: m, y: spec.height - m, drill: 3.2, keepout: 4 },
      { x: spec.width - m, y: spec.height - m, drill: 3.2, keepout: 4 },
    ];
  }
  return buildDesign(raw, spec);
}

// One synthesis pass: seed -> anneal -> route -> score.
export interface SynthOpts { annealIters?: number; startFrom?: Layout; }
export function synthOnce(design: Design, ruleset: Ruleset, rng: RNG, opts: SynthOpts = {}): { layout: Layout; score: Score } {
  let seed = opts.startFrom
    ? { placements: JSON.parse(JSON.stringify(opts.startFrom.placements)), routes: [], vias: [], keepouts: [] } as Layout
    : seedPlacement(design, ruleset, rng);
  const placed = anneal(design, ruleset, rng, seed, {
    iterations: opts.annealIters ?? 1500,
    startTemp: 1.0, endTemp: 0.02,
  });
  routeCritical(design, placed, rng);
  // The ruleset's weights only *guide* the annealer (above). Success is always
  // measured against a fixed canonical yardstick so scores stay comparable
  // across rulesets — this is what makes the ratchet and rule transfer valid.
  const score = scoreLayout(design, placed, DEFAULT_WEIGHTS);
  return { layout: placed, score };
}

export interface ImproveOpts {
  iterations?: number;
  seed?: number;
  ruleset?: Ruleset;
  feedback?: string;
  onIteration?: (rec: IterationRecord, best: { layout: Layout; score: Score }) => void;
}

// The recursively self-improving loop. Best score is monotonically non-increasing
// (ratchet): a synthesized rule is only kept if it improves the global best.
export function improve(design: Design, opts: ImproveOpts = {}): ImproveResult {
  const iterations = opts.iterations ?? 8;
  const baseSeed = opts.seed ?? 1337;
  let ruleset = opts.ruleset ? cloneRuleset(opts.ruleset) : defaultRuleset();

  // Seed the learner with any human feedback up front.
  if (opts.feedback) {
    for (const r of synthesizeFromFeedback(opts.feedback, design, 0)) {
      if (!hasSimilarRule(ruleset, r)) ruleset = promoteRule(ruleset, r);
    }
  }

  const history: IterationRecord[] = [];
  let best: { layout: Layout; score: Score } | null = null;

  for (let iter = 0; iter < iterations; iter++) {
    const rng = new RNG(baseSeed + iter * 101);
    const effort = 600 + iter * 350; // search harder over time
    const trial = synthOnce(design, ruleset, rng, {
      annealIters: effort,
      startFrom: best && iter > 0 && rng.next() < 0.7 ? best.layout : undefined,
    });

    const promoted: string[] = [];
    if (!best || trial.score.total < best.score.total) best = trial;

    // Learn: propose rules from this layout's hotspots, keep only improving ones.
    const candidates = synthesizeFromHotspots(trial.score.hotspots, design, iter);
    for (const cand of candidates) {
      if (hasSimilarRule(ruleset, cand)) continue;
      const trialRules = promoteRule(ruleset, cand);
      const rng2 = new RNG(baseSeed + iter * 101 + 53);
      const test = synthOnce(design, trialRules, rng2, {
        annealIters: effort, startFrom: best.layout,
      });
      if (test.score.total < best.score.total - 1e-6) {
        ruleset = trialRules;
        best = test;
        promoted.push(cand.name);
      }
    }

    const rec: IterationRecord = {
      iter,
      rawScore: round2(trial.score.total),
      bestScore: round2(best.score.total),
      terms: best.score.terms,
      drcErrors: best.score.drcErrors,
      switchLoopArea: round2(best.score.switchLoopArea),
      coupling: round2(best.score.field.coupling),
      routeCompletion: round2(best.score.routeCompletion),
      rulesActive: ruleset.rules.filter((r) => r.status === "promoted").length,
      promoted,
      note: promoted.length ? `learned: ${promoted.join(", ")}` : "refined placement",
    };
    history.push(rec);
    opts.onIteration?.(rec, best);
  }

  return { design, best: best!, history, ruleset };
}

function round2(n: number): number { return Math.round(n * 100) / 100; }
