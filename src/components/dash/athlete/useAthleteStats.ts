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
        stats: {
          matches: ms.games,
          minutes: ms.minutes,
          goals: ms.goals,
          assists: ms.assists,
          shots: ms.shots,
          shots_on_target: ms.shots_on_target,
          shots_off_target: Math.max(0, ms.shots - ms.shots_on_target),
          shots_blocked: 0,
          shots_on_post: 0,
          offsides: 0,
          passes_completed: ms.passes_completed,
          passes_failed: ms.passes_failed,
          progressive_passes: 0,
          passes_total: ms.passes_completed + ms.passes_failed,
          key_passes: ms.key_passes,
          chances_created: ms.chances_created,
          crosses_success: 0,
          crosses_failed: 0,
          ball_actions: 0,
          dribbles_success: ms.dribbles_success,
          dribbles_failed: ms.dribbles_failed,
          dribbles_total: ms.dribbles_success + ms.dribbles_failed,
          penalties_won: 0,
          steals: 0,
          tackles: ms.tackles,
          interceptions: ms.interceptions,
          recoveries: ms.recoveries,
          clearances: ms.clearances,
          blocked_shots: 0,
          was_dribbled: 0,
          duels_won: ms.duels_won,
          duels_total: ms.duels_won + ms.duels_lost,
          aerial_duels_won: ms.aerial_duels_won,
          aerial_duels_total: ms.aerial_duels_won + ms.aerial_duels_lost,
          ground_duels_won: ms.duels_won - ms.aerial_duels_won,
          ground_duels_total: (ms.duels_won + ms.duels_lost) - (ms.aerial_duels_won + ms.aerial_duels_lost),
          yellow_cards: ms.yellow_cards,
          red_cards: ms.red_cards,
          fouls_committed: ms.fouls_committed,
          fouls_suffered: ms.fouls_suffered,
          possession_lost: 0,
          long_passes_accurate: 0,
          long_passes_failed: 0,
          long_passes_total: 0,
          saves: ms.saves,
          goals_conceded: ms.goals_conceded,
          clean_sheets: ms.clean_sheets,
          penalties_saved: ms.penalties_saved,
        },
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
        stats: {
          matches: ps.matches,
          minutes: ps.minutes,
          goals: ps.goals,
          assists: ps.assists,
          shots: ps.shots,
          shots_on_target: ps.shots_on_target,
          shots_off_target: Math.max(0, ps.shots - ps.shots_on_target - ps.shots_blocked),
          shots_blocked: ps.shots_blocked,
          shots_on_post: (ps as any).shots_on_post ?? 0,
          offsides: ps.offsides,
          passes_completed: ps.accurate_passes,
          passes_failed: ps.total_passes,
          progressive_passes: (ps as any).progressive_passes ?? 0,
          passes_total: ps.accurate_passes + ps.total_passes + ((ps as any).progressive_passes ?? 0),
          key_passes: ps.key_passes,
          chances_created: ps.chances_created,
          crosses_success: ps.crosses_success,
          crosses_failed: ps.crosses_failed,
          ball_actions: 0,
          dribbles_success: ps.successful_dribbles,
          // total_dribbles stores FAILED count
          dribbles_failed: ps.total_dribbles,
          dribbles_total: ps.successful_dribbles + ps.total_dribbles,
          penalties_won: (ps as any).penalties_won ?? 0,
          steals: (ps as any).steals ?? 0,
          tackles: ps.tackles,
          interceptions: ps.interceptions,
          recoveries: ps.recoveries,
          clearances: ps.clearances,
          blocked_shots: ps.shots_blocked,
          was_dribbled: ps.times_dribbled_past,
          duels_won: ps.duels_won,
          duels_total: ps.total_duels,
          aerial_duels_won: ps.aerial_duels_won,
          // aerial/ground _total store FAILED counts — derive real total
          aerial_duels_total: ps.aerial_duels_won + ps.aerial_duels_total,
          ground_duels_won: ps.ground_duels_won,
          ground_duels_total: ps.ground_duels_won + ps.ground_duels_total,
          yellow_cards: ps.yellow_cards,
          red_cards: ps.red_cards,
          fouls_committed: ps.fouls_committed,
          fouls_suffered: ps.fouls_drawn,
          possession_lost: ps.possession_lost,
          long_passes_accurate: ps.long_passes_accurate,
          long_passes_failed: ps.long_passes_total,
          long_passes_total: ps.long_passes_accurate + ps.long_passes_total,
          saves: ps.saves,
          goals_conceded: ps.goals_conceded,
          clean_sheets: ps.clean_sheets,
          penalties_saved: ps.penalties_saved,
        },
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
