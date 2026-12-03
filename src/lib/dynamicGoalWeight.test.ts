/**
 * Peso do gol na nota da partida.
 *
 * Desde o Rating Engine v3.0 o peso do gol é FIXO em 1.20 — o antigo peso
 * dinâmico (0.80–1.00 conforme minutos, ações com bola e passes) foi
 * removido. computeGoalWeight ficou só por compatibilidade.
 */
import { describe, it, expect } from "vitest";
import { computeGoalWeight, WEIGHTS, type GoalWeightContext } from "./matchRatingEngine";

const ctx = (minutesPlayed: number, actionsWithBall: number, totalPassesAttempted: number): GoalWeightContext =>
  ({ minutesPlayed, actionsWithBall, totalPassesAttempted });

describe("computeGoalWeight (v3.0: peso fixo)", () => {
  it("é 1.20 independentemente da participação", () => {
    for (const c of [ctx(0, 0, 0), ctx(90, 30, 25), ctx(60, 0, 0), ctx(10, 15, 20)]) {
      expect(computeGoalWeight(c)).toBeCloseTo(1.2, 5);
    }
  });

  it("é o mesmo peso de gol usado pelo motor", () => {
    expect(computeGoalWeight(ctx(45, 10, 10))).toBe(WEIGHTS.goal.weight);
  });
});
