/* eslint-disable @typescript-eslint/no-explicit-any -- agregação copiada do código anterior, que já usava any */
import { useMemo } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { usePlayerMatchRatings } from "@/hooks/usePlayerMatchRatings";
import { usePlayerMatchStatsBySeasonCompetition, type SeasonCompetitionStats } from "@/hooks/usePlayerMatchStats";
import { useManualPlayerStats } from "@/hooks/useManualPlayerStats";
import { mergeSeasonRows, type SeasonSource } from "@/lib/mergeSeasonStats";
import { fromManualStatsRow, fromPlayerStatsRow } from "@/lib/statFormulas";

/* =====================================================================
   Dados de estatísticas do atleta (LIVE + manual_player_stats + player_stats)
   — mesma lógica que existia em players/detail/StatsTab
   ===================================================================== */

interface PlayerStatRow {
  id: string; player_id: string; season_year: number; competition_id: string | null;
  competition: { id: string; name: string; display_name: string | null } | null;
  matches: number; minutes: number; goals: number; assists: number; yellow_cards: number; red_cards: number;
  shots: number; shots_on_target: number; shots_blocked: number; offsides: number;
  accurate_passes: number; total_passes: number; key_passes: number; chances_created: number;
  crosses_success: number; crosses_failed: number; successful_dribbles: number; total_dribbles: number;
  penalties_won: number; steals: number; tackles: number; interceptions: number; recoveries: number;
  clearances: number; times_dribbled_past: number; long_passes_accurate: number; long_passes_total: number;
  duels_won: number; total_duels: number; aerial_duels_won: number; aerial_duels_total: number;
  ground_duels_won: number; ground_duels_total: number; fouls_committed: number; fouls_drawn: number;
  possession_lost: number; saves: number; goals_conceded: number; clean_sheets: number; penalties_saved: number;
  is_live_correction?: boolean | null;
}
export type SeasonRowData = SeasonCompetitionStats & { source: SeasonSource };

export function useAthleteStats(playerId: string, playerPosition?: string) {
  const { matches: ratedMatches, averageRating, bestMatch, recentTrend, isLoading: ratingsLoading } =
    usePlayerMatchRatings({ playerId, playerPosition, enabled: !!playerId });
  const { stats: seasonStats, bySeason, seasons, matchesByKey, isLoading: statsLoading } =
    usePlayerMatchStatsBySeasonCompetition({ playerId, enabled: !!playerId });
  const { manualStats, isLoading: manualLoading } = useManualPlayerStats({ playerId, enabled: !!playerId });
  const { data: playerStats = [], isLoading: psLoading } = useQuery<PlayerStatRow[]>({
    queryKey: ["player-stats", playerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("player_stats")
        .select("*, competition:competitions(id, name, display_name)")
        .eq("player_id", playerId)
        .order("season_year", { ascending: false });
      if (error) throw error;
      return (data ?? []) as PlayerStatRow[];
    },
    enabled: !!playerId,
  });
  const isLoading = ratingsLoading || statsLoading || manualLoading || psLoading;

  const mergedBySeason = useMemo((): Record<number, SeasonRowData[]> => {
    const merged: Record<number, SeasonRowData[]> = {};
    seasons.forEach(yr => {
      merged[yr] = (bySeason[yr] ?? []).map(s => ({ ...s, source: "live" as const }));
    });
    manualStats.forEach(ms => {
      const yr = ms.season_year;
      if (!merged[yr]) merged[yr] = [];
      const comp = ms.competition;
      merged[yr].push({
        id: `manual_${ms.id}`,
        season_year: yr,
        competition_id: ms.competition_id,
        competition_name: comp?.display_name || comp?.name || null,
        source: "manual" as const,
        stats: fromManualStatsRow(ms),
      });
    });
    playerStats.forEach(ps => {
      const yr = ps.season_year;
      if (!merged[yr]) merged[yr] = [];
      const comp = ps.competition;
      merged[yr].push({
        id: `ps_${ps.id}`,
        season_year: yr,
        competition_id: ps.competition_id,
        competition_name: comp?.display_name || comp?.name || null,
        source: (ps.is_live_correction ? "live_correction" : "player_stats") as SeasonSource,
        stats: fromPlayerStatsRow(ps),
      });
    });
    return merged;
  }, [bySeason, seasons, manualStats, playerStats]);

  const allSeasons = useMemo(() => {
    const manualYears = manualStats.map(ms => ms.season_year);
    const psYears = playerStats.map(ps => ps.season_year);
    return Array.from(new Set([...seasons, ...manualYears, ...psYears])).sort((a, b) => b - a);
  }, [seasons, manualStats, playerStats]);

  const ratingChartData = useMemo(() => {
    return [...ratedMatches]
      .filter((m) => m.rating.hasRating)
      .sort((a, b) => new Date(a.match_date).getTime() - new Date(b.match_date).getTime())
      .map((m) => ({
        date: format(new Date(m.match_date), "dd MMM", { locale: ptBR }),
        rating: m.rating.rating ?? 0,
        opponent: m.opponent_name,
      }));
  }, [ratedMatches]);

  // Career totals — derived from the same merged rows the table displays so
  // live_correction overrides are not double-counted with the original live data.
  const careerTotals = useMemo(() => {
    const t = { matches: 0, minutes: 0, goals: 0, assists: 0, shots: 0, key_passes: 0, chances_created: 0, tackles: 0, yellow_cards: 0 };
    allSeasons.forEach(yr => {
      mergeSeasonRows(mergedBySeason[yr] ?? []).forEach(row => {
        t.matches     += row.stats.matches;
        t.minutes     += row.stats.minutes;
        t.goals       += row.stats.goals;
        t.assists     += row.stats.assists;
        t.shots       += row.stats.shots;
        t.key_passes  += row.stats.key_passes;
        t.chances_created += row.stats.chances_created;
        t.tackles     += row.stats.tackles;
        t.yellow_cards += row.stats.yellow_cards;
      });
    });
    return t;
  }, [allSeasons, mergedBySeason]);

  // Bar chart: one entry per season, live + manual_player_stats + player_stats aggregated

  /** linhas por temporada já agrupadas (LIVE + MANUAL somados, correções substituem LIVE) */
  const rowsBySeason = useMemo(() => {
    const out: Record<number, SeasonRowData[]> = {};
    allSeasons.forEach((yr) => { out[yr] = mergeSeasonRows(mergedBySeason[yr] ?? []) as SeasonRowData[]; });
    return out;
  }, [allSeasons, mergedBySeason]);

  /** totais por temporada (para gráficos e minutagem) */
  const seasonTotals = useMemo(() => allSeasons.map((yr) => {
    const t = { year: yr, matches: 0, minutes: 0, goals: 0, assists: 0, shots: 0, shots_on_target: 0, tackles: 0, interceptions: 0 };
    (rowsBySeason[yr] ?? []).forEach(({ stats: s }) => {
      t.matches += s.matches; t.minutes += s.minutes; t.goals += s.goals; t.assists += s.assists;
      t.shots += s.shots; t.shots_on_target += s.shots_on_target; t.tackles += s.tackles; t.interceptions += s.interceptions;
    });
    return t;
  }), [allSeasons, rowsBySeason]);

  const competitionCount = seasonStats.length + manualStats.length + playerStats.length;

  return {
    isLoading, ratedMatches, averageRating, bestMatch, recentTrend, ratingChartData,
    allSeasons, mergedBySeason, rowsBySeason, seasonTotals, careerTotals, matchesByKey, competitionCount,
  };
}
