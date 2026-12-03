/* eslint-disable @typescript-eslint/no-explicit-any -- agregação copiada do código anterior, que já usava any */
import { supabase } from "@/integrations/supabase/client";

/* =====================================================================
   Carga dos números para o editor de estatísticas
   (mesma agregação do PlayerStatsForm: player_stats + jogos ao vivo)
   ===================================================================== */

/** Stats aggregated from match_player_stats for one (season_year, competition_id) pair. */
export interface LiveStatGroup {
  source: "live";
  groupKey: string;
  season_year: number;
  competition_id: string | null;
  competition_name: string | null;
  /** match_player_stats IDs, used for bulk deletion of the stat rows. */
  matchPlayerStatIds: string[];
  /** Distinct match IDs in this group, used to clean up match_players entries. */
  matchIds: string[];
  matches: number;
  minutes: number;
  /** How many of the source matches have status "applied". */
  appliedCount: number;
  // All fields use player_stats column naming so ScoutCategoryStats renders them directly
  goals: number;
  assists: number;
  /** Total shots = off-target + on-target + blocked (player_stats semantics). */
  shots: number;
  shots_on_target: number;
  shots_blocked: number;
  offsides: number;
  accurate_passes: number;
  total_passes: number;
  key_passes: number;
  chances_created: number;
  crosses_success: number;
  crosses_failed: number;
  successful_dribbles: number;
  total_dribbles: number;
  fouls_committed: number;
  fouls_drawn: number;
  possession_lost: number;
  penalties_won: number;
  steals: number;
  tackles: number;
  interceptions: number;
  clearances: number;
  recoveries: number;
  times_dribbled_past: number;
  /** chutes do adversário bloqueados pelo jogador (ação defensiva) */
  blocked_shots: number;
  duels_won: number;
  total_duels: number;
  aerial_duels_won: number;
  aerial_duels_total: number;
  ground_duels_won: number;
  ground_duels_total: number;
  yellow_cards: number;
  red_cards: number;
  saves: number;
  goals_conceded: number;
}

/** Convert a LiveStatGroup to the flat StatValues map ScoutCategoryStats expects. */
export function liveStatToScoutValues(g: LiveStatGroup): Record<string, number> {
  return {
    goals: g.goals,
    assists: g.assists,
    shots: g.shots,
    shots_on_target: g.shots_on_target,
    shots_blocked: g.shots_blocked,
    offsides: g.offsides,
    accurate_passes: g.accurate_passes,
    total_passes: g.total_passes,
    key_passes: g.key_passes,
    chances_created: g.chances_created,
    crosses_success: g.crosses_success,
    crosses_failed: g.crosses_failed,
    successful_dribbles: g.successful_dribbles,
    total_dribbles: g.total_dribbles,
    fouls_committed: g.fouls_committed,
    fouls_drawn: g.fouls_drawn,
    possession_lost: g.possession_lost,
    penalties_won: g.penalties_won,
    steals: g.steals,
    tackles: g.tackles,
    interceptions: g.interceptions,
    clearances: g.clearances,
    recoveries: g.recoveries,
    times_dribbled_past: g.times_dribbled_past,
    blocked_shots: g.blocked_shots,
    duels_won: g.duels_won,
    total_duels: g.total_duels,
    aerial_duels_won: g.aerial_duels_won,
    aerial_duels_total: g.aerial_duels_total,
    ground_duels_won: g.ground_duels_won,
    ground_duels_total: g.ground_duels_total,
    yellow_cards: g.yellow_cards,
    red_cards: g.red_cards,
    saves: g.saves,
    goals_conceded: g.goals_conceded,
  };
}

export interface Competition { id: string; name: string; display_name: string | null; final_coefficient: number; tier: string | null; country: string | null }

export async function loadStatsEditorData(playerId: string) {
  const [statsRes, compRes, liveRes, minutesRes, livePlayersRes] = await Promise.all([
    supabase
      .from("player_stats")
      .select("*")
      .eq("player_id", playerId)
      .order("season_year", { ascending: false }),
    supabase
      .from("competitions")
      .select("id, name, display_name, final_coefficient, tier, country")
      .eq("is_active", true)
      .order("name"),
    // Fetch all match_player_stats for this player, joined with match metadata
    supabase
      .from("match_player_stats")
      .select(`
        id, player_id, match_id,
        goals, assists, shots, shots_on_target, shots_blocked, offsides,
        passes_completed, passes_total, key_passes, chances_created,
        crosses_success, crosses_failed,
        dribbles_success, dribbles_total,
        fouls_committed, fouls_suffered, possession_lost,
        tackles, interceptions, clearances, recoveries, was_dribbled, blocked_shots,
        duels_won, duels_total, aerial_duels_won, aerial_duels_total,
        yellow_cards, red_cards, saves, goals_conceded,
        matches!inner (
          id, season_year, competition_id, status,
          competitions ( id, name, display_name )
        )
      `)
      .eq("player_id", playerId),
    // Fetch minutes_played from match_players
    supabase
      .from("match_players")
      .select("match_id, minutes_played")
      .eq("player_id", playerId),
    // Fetch LIVE participation rows too. A player can still count in public stats
    // even after the match_player_stats row was deleted, because appearances/minutes
    // are derived from match_players.
    supabase
      .from("match_players")
      .select(`
        id, match_id, minutes_played, is_removed,
        matches!inner (
          id, season_year, competition_id, status,
          competitions ( id, name, display_name )
        )
      `)
      .eq("player_id", playerId)
      .neq("is_removed", true),
  ]);

  if (statsRes.error) throw statsRes.error;
  if (compRes.error) throw compRes.error;
  // Live stats errors are non-fatal — show what we have
  if (liveRes.error) console.warn("[PlayerStatsForm] live stats fetch error", liveRes.error);
  if (livePlayersRes.error) console.warn("[PlayerStatsForm] live players fetch error", livePlayersRes.error);

  const stats = (statsRes.data || []) as unknown as Record<string, unknown>[];
  const competitions = (compRes.data || []) as unknown as Competition[];

  // Build a minutes map: match_id → minutes_played (from match_players, static)
  const minutesMap: Record<string, number> = {};
  for (const mp of minutesRes.data || []) {
    minutesMap[mp.match_id] = mp.minutes_played ?? 0;
  }

  // Override with player_field_presence (authoritative actual minutes, same source
  // as usePlayerMatchStats). This fixes the case where match_players.minutes_played
  // is a stale initial value (e.g. 50 min) but actual presence was 62 min.
  const liveMatchIds = Array.from(new Set(
    (livePlayersRes.data || []).map((r: any) => r.match_id as string)
  ));
  if (liveMatchIds.length > 0) {
    const { data: presenceRows } = await supabase
      .from("player_field_presence")
      .select("match_id, period, entered_at_seconds, exited_at_seconds")
      .eq("player_id", playerId)
      .in("match_id", liveMatchIds);

    if (presenceRows && presenceRows.length > 0) {
      const END_HALF = 45 * 60;
      const presenceMap: Record<string, number> = {};
      for (const r of presenceRows as { match_id: string; period: number | null; entered_at_seconds: number | null; exited_at_seconds: number | null }[]) {
        const period = r.period ?? 1;
        const entryS = r.entered_at_seconds ?? 0;
        const exitS  = Math.min(r.exited_at_seconds ?? END_HALF, END_HALF);
        const entryMin = period === 1 ? Math.floor(entryS / 60) : 45 + Math.floor((entryS - END_HALF) / 60);
        const exitMin  = period === 1 ? Math.floor(exitS  / 60) : 45 + Math.floor((exitS  - END_HALF) / 60);
        presenceMap[r.match_id] = (presenceMap[r.match_id] ?? 0) + Math.max(0, exitMin - entryMin);
      }
      // Presence overrides static match_players.minutes_played
      Object.assign(minutesMap, presenceMap);
    }
  }

  const statsByMatchId: Record<string, any> = {};
  for (const row of (liveRes.data || []) as any[]) {
    statsByMatchId[row.match_id as string] = row;
  }

  // Aggregate LIVE rows by (season_year, competition_id). Use match_players as
  // the source of truth for visibility because appearances/minutes live there.
  const groupMap: Record<string, LiveStatGroup> = {};
  for (const row of (livePlayersRes.data || []) as any[]) {
    const match = row.matches as { id: string; season_year: number; competition_id: string | null; status: "draft" | "live" | "finished" | "applied"; competitions: { id: string; name: string; display_name: string | null } | null } | null;
    if (!match) continue;
    const statRow = (statsByMatchId[row.match_id as string] ?? {}) as any;
    const key = `${match.season_year}_${match.competition_id ?? "none"}`;
    if (!groupMap[key]) {
      const comp = match.competitions;
      groupMap[key] = {
        source: "live",
        groupKey: key,
        season_year: match.season_year,
        competition_id: match.competition_id,
        competition_name: comp ? (comp.display_name || comp.name) : null,
        matchPlayerStatIds: [],
        matchIds: [],
        matches: 0, minutes: 0, appliedCount: 0,
        goals: 0, assists: 0,
        shots: 0, shots_on_target: 0, shots_blocked: 0, offsides: 0,
        accurate_passes: 0, total_passes: 0, key_passes: 0, chances_created: 0,
        crosses_success: 0, crosses_failed: 0,
        successful_dribbles: 0, total_dribbles: 0,
        fouls_committed: 0, fouls_drawn: 0, possession_lost: 0,
        penalties_won: 0, steals: 0, tackles: 0, interceptions: 0, clearances: 0, recoveries: 0, times_dribbled_past: 0, blocked_shots: 0,
        duels_won: 0, total_duels: 0,
        aerial_duels_won: 0, aerial_duels_total: 0,
        ground_duels_won: 0, ground_duels_total: 0,
        yellow_cards: 0, red_cards: 0,
        saves: 0, goals_conceded: 0,
      };
    }
    const g = groupMap[key];
    if (statRow.id) g.matchPlayerStatIds.push(statRow.id as string);
    if (!g.matchIds.includes(row.match_id as string)) g.matchIds.push(row.match_id as string);
    if (match.status === "applied") g.appliedCount += 1;
    // minutesMap already has presence-based minutes if available (authoritative),
    // falling back to match_players.minutes_played for matches without presence data.
    const mins = minutesMap[row.match_id as string] ?? row.minutes_played ?? 0;
    if (mins > 0) g.matches += 1;
    g.minutes += mins;
    g.goals += statRow.goals ?? 0;
    g.assists += statRow.assists ?? 0;
    // shots in match_player_stats = off-target only; total = off + on_target + blocked
    const offTarget = statRow.shots ?? 0;
    const onTarget = statRow.shots_on_target ?? 0;
    const blocked = statRow.shots_blocked ?? 0;
    g.shots += offTarget + onTarget + blocked;
    g.shots_on_target += onTarget;
    g.shots_blocked += blocked;
    g.offsides += statRow.offsides ?? 0;
    g.accurate_passes += statRow.passes_completed ?? 0;
    g.total_passes += statRow.passes_total ?? 0;
    g.key_passes += statRow.key_passes ?? 0;
    g.chances_created += statRow.chances_created ?? 0;
    g.crosses_success += statRow.crosses_success ?? 0;
    g.crosses_failed += statRow.crosses_failed ?? 0;
    g.successful_dribbles += statRow.dribbles_success ?? 0;
    g.total_dribbles += statRow.dribbles_total ?? 0;
    g.fouls_committed += statRow.fouls_committed ?? 0;
    g.fouls_drawn += statRow.fouls_suffered ?? 0;
    g.possession_lost += statRow.possession_lost ?? 0;
    g.penalties_won += statRow.penalties_won ?? 0;
    g.steals += statRow.steals ?? 0;
    g.tackles += statRow.tackles ?? 0;
    g.interceptions += statRow.interceptions ?? 0;
    g.clearances += statRow.clearances ?? 0;
    g.recoveries += statRow.recoveries ?? 0;
    g.times_dribbled_past += statRow.was_dribbled ?? 0;
    g.blocked_shots += statRow.blocked_shots ?? 0;
    // duels_won/total in match_player_stats = all duels (ground + aerial combined)
    g.duels_won += statRow.duels_won ?? 0;
    g.total_duels += statRow.duels_total ?? 0;
    g.aerial_duels_won += statRow.aerial_duels_won ?? 0;
    g.aerial_duels_total += statRow.aerial_duels_total ?? 0;
    // Ground duels derived as total − aerial (best approximation available)
    g.ground_duels_won = Math.max(0, g.duels_won - g.aerial_duels_won);
    g.ground_duels_total = Math.max(0, g.total_duels - g.aerial_duels_total);
    g.yellow_cards += statRow.yellow_cards ?? 0;
    g.red_cards += statRow.red_cards ?? 0;
    g.saves += statRow.saves ?? 0;
    g.goals_conceded += statRow.goals_conceded ?? 0;
    g.penalties_won += statRow.penalties_won ?? 0;
  }

  const liveGroups = Object.values(groupMap).sort((a, b) => b.season_year - a.season_year);
  return { stats, competitions, liveGroups };
}
