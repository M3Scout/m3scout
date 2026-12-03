import { describe, expect, it } from "vitest";
import {
  accuracyPct,
  count,
  fromLiveStatsRow,
  fromManualStatsRow,
  fromPlayerStatsRow,
  pairTotal,
  percentOf,
  sumStats,
} from "./statFormulas";

describe("helpers", () => {
  it("count: null, NaN e negativos viram 0", () => {
    expect(count(null)).toBe(0);
    expect(count(undefined)).toBe(0);
    expect(count("abc")).toBe(0);
    expect(count(-3)).toBe(0);
    expect(count("7")).toBe(7);
  });

  it("percentOf: arredonda, limita a 100 e trata total zero", () => {
    expect(percentOf(44, 58)).toBe(76);
    expect(percentOf(5, 0)).toBe(0);
    expect(percentOf(12, 10)).toBe(100);
  });

  it("pairTotal e accuracyPct", () => {
    expect(pairTotal(44, 14)).toBe(58);
    expect(accuracyPct(10, 1)).toBe(91);
    expect(accuracyPct(0, 0)).toBe(0);
  });
});

describe("fromPlayerStatsRow (player_stats)", () => {
  // Corona — Copa MS: 44 passes certos, 14 errados, 12 progressivos
  const corona = fromPlayerStatsRow({
    matches: 4, minutes: 253,
    shots: 9, shots_on_target: 2, shots_blocked: 3,
    accurate_passes: 44, total_passes: 14, progressive_passes: 12,
    successful_dribbles: 10, total_dribbles: 3,
    long_passes_accurate: 0, long_passes_total: 3,
    crosses_success: 5, crosses_failed: 8,
  });

  it("progressivos NÃO entram no total de passes", () => {
    expect(corona.passes_total).toBe(58);
    expect(percentOf(corona.passes_completed, corona.passes_total)).toBe(76);
    expect(corona.progressive_passes).toBe(12);
  });

  it("colunas *_total guardam os erros", () => {
    expect(corona.passes_failed).toBe(14);
    expect(corona.dribbles_failed).toBe(3);
    expect(corona.dribbles_total).toBe(13);
    expect(corona.long_passes_failed).toBe(3);
    expect(corona.long_passes_total).toBe(3);
  });

  it("finalizações para fora = total − no gol − bloqueadas", () => {
    expect(corona.shots).toBe(9);
    expect(corona.shots_off_target).toBe(4);
  });

  // Hilton — Copa MS: duelos chão 2 ganhos / 1 perdido, aéreos 3 / 0
  it("total_duels guarda os PERDIDOS: total = ganhos + perdidos", () => {
    const hilton = fromPlayerStatsRow({
      duels_won: 5, total_duels: 1,
      ground_duels_won: 2, ground_duels_total: 1,
      aerial_duels_won: 3, aerial_duels_total: 0,
    });
    expect(hilton.duels_total).toBe(6);
    expect(hilton.ground_duels_total).toBe(3);
    expect(hilton.aerial_duels_total).toBe(3);
  });

  it("linha vazia ou nula não quebra", () => {
    expect(fromPlayerStatsRow(null).passes_total).toBe(0);
    expect(fromPlayerStatsRow({}).shots_off_target).toBe(0);
  });
});

describe("fromLiveStatsRow (match_player_stats)", () => {
  const live = fromLiveStatsRow({
    shots: 2, shots_on_target: 1, shots_blocked: 1, shots_on_post: 1,
    passes_completed: 20, passes_total: 5, progressive_passes: 4,
    dribbles_success: 3, dribbles_total: 2,
    duels_won: 6, duels_total: 4, aerial_duels_won: 2, aerial_duels_total: 1,
  }, 90);

  it("shots no ao vivo = para fora; total soma tudo", () => {
    expect(live.shots_off_target).toBe(2);
    expect(live.shots).toBe(5);
  });

  it("totais = certos + erros, sem progressivos", () => {
    expect(live.passes_total).toBe(25);
    expect(live.dribbles_total).toBe(5);
  });

  it("duelos no chão = total − aéreos", () => {
    expect(live.duels_total).toBe(10);
    expect(live.aerial_duels_total).toBe(3);
    expect(live.ground_duels_won).toBe(4);
    expect(live.ground_duels_total).toBe(7);
  });

  it("uma partida e os minutos informados", () => {
    expect(live.matches).toBe(1);
    expect(live.minutes).toBe(90);
  });
});

describe("fromManualStatsRow (manual_player_stats)", () => {
  it("usa games como partidas e colunas *_failed / *_lost", () => {
    const m = fromManualStatsRow({
      games: 3, passes_completed: 30, passes_failed: 10,
      duels_won: 4, duels_lost: 2, aerial_duels_won: 1, aerial_duels_lost: 1,
    });
    expect(m.matches).toBe(3);
    expect(m.passes_total).toBe(40);
    expect(m.duels_total).toBe(6);
    expect(m.ground_duels_total).toBe(4);
  });
});

describe("sumStats", () => {
  it("soma linhas convertidas mantendo os totais coerentes", () => {
    const a = fromPlayerStatsRow({ matches: 2, minutes: 180, accurate_passes: 30, total_passes: 10, duels_won: 3, total_duels: 2 });
    const b = fromPlayerStatsRow({ matches: 1, minutes: 70, accurate_passes: 6, total_passes: 0, duels_won: 2, total_duels: 0 });
    const t = sumStats([a, b]);
    expect(t.matches).toBe(3);
    expect(t.minutes).toBe(250);
    expect(t.passes_total).toBe(46);
    expect(t.duels_total).toBe(7);
  });
});
