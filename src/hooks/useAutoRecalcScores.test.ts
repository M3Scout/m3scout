import { describe, expect, it } from "vitest";
import { findStaleSeasons } from "./useAutoRecalcScores";

describe("findStaleSeasons", () => {
  it("temporada sem nota salva é recalculada", () => {
    expect(findStaleSeasons([{ season_year: 2026, changed_at: "2026-12-02T20:00:00Z" }], [])).toEqual([2026]);
  });

  it("estatística mudou depois da nota → desatualizada", () => {
    const stale = findStaleSeasons(
      [{ season_year: 2026, changed_at: "2026-12-02T20:34:00Z" }],
      [{ season_year: 2026, updated_at: "2026-12-01T10:00:00Z" }]
    );
    expect(stale).toEqual([2026]);
  });

  it("nota mais nova que as estatísticas → nada a fazer", () => {
    const stale = findStaleSeasons(
      [{ season_year: 2025, changed_at: "2025-11-01T00:00:00Z" }, { season_year: 2025, changed_at: "2025-10-01T00:00:00Z" }],
      [{ season_year: 2025, updated_at: "2025-11-02T00:00:00Z" }]
    );
    expect(stale).toEqual([]);
  });

  it("ignora temporada inválida e ordena da mais recente", () => {
    const stale = findStaleSeasons(
      [{ season_year: 0, changed_at: "2026-01-01" }, { season_year: 2025, changed_at: "2025-01-01" }, { season_year: 2026, changed_at: "2026-01-01" }],
      []
    );
    expect(stale).toEqual([2026, 2025]);
  });
});
