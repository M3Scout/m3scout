import { describe, expect, it } from "vitest";
import { calculateAttributeScores, calculateAttributeScoresFromPlayerStats } from "./calculateAttributeScores";
import { fromPlayerStatsRow, sumStats } from "./statFormulas";

const rows = [
  { matches: 4, minutes: 253, goals: 0, assists: 1, shots: 9, shots_on_target: 2, shots_blocked: 3,
    accurate_passes: 44, total_passes: 14, progressive_passes: 12, key_passes: 1, chances_created: 1,
    crosses_success: 5, crosses_failed: 8, long_passes_total: 3, successful_dribbles: 10, total_dribbles: 3,
    fouls_drawn: 5, possession_lost: 13, steals: 2, interceptions: 1 },
  { matches: 2, minutes: 120, accurate_passes: 10, total_passes: 2, tackles: 3 },
];

describe("calculateAttributeScoresFromPlayerStats", () => {
  it("dá o mesmo resultado que o motor das notas salvas", () => {
    const total = sumStats(rows.map((r) => fromPlayerStatsRow(r)));
    const expected = calculateAttributeScores(total, total.minutes);
    const got = calculateAttributeScoresFromPlayerStats(rows);
    expect(got).toEqual(expected);
    expect(got.minutes).toBe(373);
  });

  it("sem minutos devolve zeros", () => {
    expect(calculateAttributeScoresFromPlayerStats([]).minutes).toBe(0);
  });
});
