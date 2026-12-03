/**
 * recalculatePlayerScores
 *
 * Pipeline TypeScript para recalcular player_attribute_scores.
 * Substitui a lógica SQL (calculate_player_attribute_scores / recalculate_all_attribute_scores).
 *
 * Fluxo:
 *  1. Busca live stats (match_player_stats + player_field_presence)
 *  2. Busca player_stats (manual / live_correction)
 *  3. Converte ambos para PublicSeasonRow[] com a mesma normalização do StatsTab
 *  4. mergeSeasonRows() → deduplica e resolve live_correction vs live
 *  5. Soma todas as competições do ano → MatchDerivedStats total
 *  6. calculateAttributeScores() → ATA/CRI/TEC/DEF/TAT
 *  7. UPSERT em player_attribute_scores
 */

import { supabase } from "@/integrations/supabase/client";
import type { MatchDerivedStats, SeasonCompetitionStats } from "@/hooks/usePlayerMatchStats";
import { mergeSeasonRows, type PublicSeasonRow } from "@/lib/mergeSeasonStats";
import { calculateAttributeScores } from "@/lib/calculateAttributeScores";
import { getRegulationGameMinute } from "@/lib/formatters";
import { fromLiveStatsRow, fromPlayerStatsRow } from "@/lib/statFormulas";

const STANDARD_MATCH_DURATION = 90;
const END_OF_HALF_SECONDS = 45 * 60;

// ─── Presence minutes (capped correctly per half and per match) ───────────────

function computePresenceMinutes(
  rows: { match_id: string; period: number; entered_at_seconds: number; exited_at_seconds: number | null }[]
): Record<string, number> {
  const byMatch: Record<string, number> = {};
  for (const r of rows) {
    const period = r.period ?? 1;
    const entryMin = getRegulationGameMinute(r.entered_at_seconds ?? 0, period);
    const exitSec  = Math.min(r.exited_at_seconds ?? END_OF_HALF_SECONDS, END_OF_HALF_SECONDS);
    const exitMin  = getRegulationGameMinute(exitSec, period);
    byMatch[r.match_id] = (byMatch[r.match_id] ?? 0) + Math.max(0, exitMin - entryMin);
  }
  for (const k of Object.keys(byMatch)) {
    byMatch[k] = Math.min(byMatch[k], STANDARD_MATCH_DURATION);
  }
  return byMatch;
}

// ─── Normalize match_player_stats raw row → MatchDerivedStats ─────────────────
// Convenções das colunas documentadas em src/lib/statFormulas.ts

function normalizeLiveStat(raw: Record<string, any>, minutes: number): MatchDerivedStats {
  return fromLiveStatsRow(raw, minutes);
}

// ─── Normalize player_stats row → MatchDerivedStats ───────────────────────────
// Convenções das colunas documentadas em src/lib/statFormulas.ts
// (total_duels também guarda os PERDIDOS, como os demais *_total).

function normalizePlayerStat(ps: Record<string, any>): MatchDerivedStats {
  return fromPlayerStatsRow(ps);
}

// ─── Empty MatchDerivedStats ───────────────────────────────────────────────────

function emptyStats(): MatchDerivedStats {
  return {
    matches: 0, minutes: 0, goals: 0, assists: 0,
    shots: 0, shots_on_target: 0, shots_off_target: 0, shots_blocked: 0,
    shots_on_post: 0, offsides: 0,
    passes_completed: 0, passes_failed: 0, progressive_passes: 0, passes_total: 0,
    key_passes: 0, chances_created: 0, crosses_success: 0, crosses_failed: 0,
    ball_actions: 0,
    dribbles_success: 0, dribbles_failed: 0, dribbles_total: 0,
    penalties_won: 0, steals: 0,
    tackles: 0, interceptions: 0, recoveries: 0, clearances: 0,
    blocked_shots: 0, was_dribbled: 0,
    duels_won: 0, duels_total: 0,
    aerial_duels_won: 0, aerial_duels_total: 0,
    ground_duels_won: 0, ground_duels_total: 0,
    yellow_cards: 0, red_cards: 0,
    fouls_committed: 0, fouls_suffered: 0, possession_lost: 0,
    saves: 0, goals_conceded: 0, clean_sheets: 0, penalties_saved: 0,
    long_passes_accurate: 0, long_passes_failed: 0, long_passes_total: 0,
  };
}

function sumMatchDerivedStats(a: MatchDerivedStats, b: MatchDerivedStats): MatchDerivedStats {
  const keys = Object.keys(a) as (keyof MatchDerivedStats)[];
  const result = { ...a };
  for (const k of keys) {
    (result as any)[k] = ((a as any)[k] ?? 0) + ((b as any)[k] ?? 0);
  }
  return result;
}

// ─── Fetch live rows for a player ─────────────────────────────────────────────

async function fetchLiveSeasonRows(playerId: string, seasonYear?: number): Promise<PublicSeasonRow[]> {
  let mpQuery = supabase
    .from("match_players")
    .select(`
      match_id, started, entered_minute, exited_minute, minutes_played,
      match:matches!inner (
        id, match_date, competition_id, season_year,
        added_time_first_half, added_time_second_half, status,
        competition:competitions (id, name, display_name)
      )
    `)
    .eq("player_id", playerId)
    .neq("is_removed", true)
    .in("match.status", ["finished", "applied"]);

  if (seasonYear) mpQuery = mpQuery.eq("match.season_year", seasonYear);

  const { data: mpRows, error: mpErr } = await mpQuery;
  if (mpErr) throw mpErr;

  const matchIds = [...new Set((mpRows ?? []).filter(mp => mp.match).map(mp => mp.match_id))];
  if (matchIds.length === 0) return [];

  const [{ data: statsData }, { data: presenceData }] = await Promise.all([
    supabase.from("match_player_stats").select("*").eq("player_id", playerId).in("match_id", matchIds),
    supabase.from("player_field_presence")
      .select("match_id, period, entered_at_seconds, exited_at_seconds")
      .eq("player_id", playerId).in("match_id", matchIds),
  ]);

  const statsMap: Record<string, Record<string, any>> = {};
  for (const s of statsData ?? []) {
    statsMap[s.match_id as string] = s as Record<string, any>;
  }

  const presenceByMatch = computePresenceMinutes(
    (presenceData ?? []) as { match_id: string; period: number; entered_at_seconds: number; exited_at_seconds: number | null }[]
  );

  // Group by season_year × competition_id
  const buckets: Record<string, SeasonCompetitionStats & { source: "live" }> = {};
  const seen = new Set<string>();

  for (const mp of (mpRows ?? []) as any[]) {
    if (!mp.match || seen.has(mp.match_id)) continue;
    seen.add(mp.match_id);

    const match = mp.match;
    const minutes = presenceByMatch[mp.match_id] ?? Math.min(mp.minutes_played ?? 0, STANDARD_MATCH_DURATION);
    if (minutes <= 0) continue;

    const raw = statsMap[mp.match_id] ?? {};
    const derivedStats = normalizeLiveStat(raw, minutes);

    const key = `${match.season_year}_${match.competition_id ?? "__none__"}`;
    if (!buckets[key]) {
      const comp = match.competition;
      buckets[key] = {
        id: key,
        season_year: match.season_year,
        competition_id: match.competition_id,
        competition_name: comp?.display_name || comp?.name || null,
        source: "live",
        stats: emptyStats(),
      };
    }
    buckets[key].stats = sumMatchDerivedStats(buckets[key].stats, derivedStats);
  }

  return Object.values(buckets) as PublicSeasonRow[];
}

// ─── Fetch player_stats rows ───────────────────────────────────────────────────

async function fetchPlayerStatsRows(playerId: string, seasonYear?: number): Promise<PublicSeasonRow[]> {
  let query = supabase
    .from("player_stats")
    .select("*, competition:competitions(id, name, display_name)")
    .eq("player_id", playerId);

  if (seasonYear) query = query.eq("season_year", seasonYear);

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).map((ps: any) => {
    const comp = ps.competition;
    return {
      id: `ps_${ps.id}`,
      season_year: ps.season_year,
      competition_id: ps.competition_id,
      competition_name: comp?.display_name || comp?.name || null,
      source: (ps.is_live_correction ? "live_correction" : "player_stats") as PublicSeasonRow["source"],
      stats: normalizePlayerStat(ps),
    } satisfies PublicSeasonRow;
  });
}

// ─── Public API ────────────────────────────────────────────────────────────────

export interface RecalculateResult {
  success: boolean;
  playerId: string;
  seasonYear: number;
  ata: number; cri: number; tec: number; def: number; tat: number;
  matches: number; minutes: number;
  error?: string;
}

/**
 * Recalcula e persiste os scores de atributos de um jogador para uma temporada.
 * Usa mergeSeasonRows como única fonte de verdade para o merge.
 */
export async function recalculatePlayerScores(
  playerId: string,
  seasonYear: number
): Promise<RecalculateResult> {
  try {
    const [liveRows, psRows] = await Promise.all([
      fetchLiveSeasonRows(playerId, seasonYear),
      fetchPlayerStatsRows(playerId, seasonYear),
    ]);

    const merged = mergeSeasonRows([...liveRows, ...psRows] as PublicSeasonRow[]);

    const totalStats = merged.reduce(
      (acc, row) => sumMatchDerivedStats(acc, row.stats),
      emptyStats()
    );

    const output = calculateAttributeScores(totalStats, totalStats.minutes);

    if (output.minutes <= 0) {
      return { success: false, playerId, seasonYear, ata: 0, cri: 0, tec: 0, def: 0, tat: 0,
               matches: 0, minutes: 0, error: "No minutes played" };
    }

    const row = {
      ata_score_100:  output.ata,
      tec_score_100:  output.tec,
      def_score_100:  output.def,
      tat_score_100:  output.tat,
      cri_score_100:  output.cri,
      attr_confidence: output.confidence,
      details: ({
        minutes:        output.minutes,
        matches:        output.matches,
        per90:          output.per90,
        final_scores:   { ata: output.ata, cri: output.cri, tec: output.tec, def: output.def, tat: output.tat },
        raw_stats:      totalStats,
        engine_version: "v25-ts",
        data_source:    "mergeSeasonRows(live + player_stats)",
      } as any),
      updated_at: new Date().toISOString(),
    };

    // Atualiza a linha agregada (competition_id NULL) ou cria se não existir.
    // Antes era "apagar + inserir": pelo RLS só admin pode apagar, então para
    // scouts o apagar era ignorado e o inserir batia no índice único
    // uq_pas_aggregate — a nota nunca era atualizada.
    const { data: existing, error: findErr } = await supabase
      .from("player_attribute_scores")
      .select("id")
      .eq("player_id", playerId)
      .eq("season_year", seasonYear)
      .is("competition_id", null)
      .limit(1);
    if (findErr) throw findErr;

    if (existing && existing.length > 0) {
      const { error: updateErr } = await supabase
        .from("player_attribute_scores")
        .update(row)
        .eq("id", existing[0].id);
      if (updateErr) throw updateErr;
    } else {
      const { error: insertErr } = await supabase
        .from("player_attribute_scores")
        .insert([{ player_id: playerId, competition_id: null as any, season_year: seasonYear, ...row }]);
      if (insertErr) throw insertErr;
    }

    // Linhas antigas por competição (motor SQL) ficam obsoletas; só admin pode
    // apagar pelo RLS — para os demais isto não faz nada.
    await supabase
      .from("player_attribute_scores")
      .delete()
      .eq("player_id", playerId)
      .eq("season_year", seasonYear)
      .not("competition_id", "is", null);

    return {
      success: true, playerId, seasonYear,
      ata: output.ata, cri: output.cri, tec: output.tec, def: output.def, tat: output.tat,
      matches: output.matches, minutes: output.minutes,
    };
  } catch (e) {
    console.error("[recalculatePlayerScores] error", e);
    return { success: false, playerId, seasonYear, ata: 0, cri: 0, tec: 0, def: 0, tat: 0,
             matches: 0, minutes: 0, error: String(e) };
  }
}

/**
 * Recalcula todos os jogadores em lotes para não estourar memória/timeout.
 * Retorna progresso via callback onProgress(done, total).
 */
export async function recalculateAllPlayerScores(
  onProgress?: (done: number, total: number) => void
): Promise<{ success: boolean; results: RecalculateResult[]; error?: string }> {
  try {
    // Coleta todos (player_id, season_year) distintos com jogos
    const [{ data: liveSeasons }, { data: psSeasons }] = await Promise.all([
      supabase.from("match_players").select(`
        player_id,
        match:matches!inner (season_year)
      `).neq("is_removed", true).in("match.status", ["finished", "applied"]),
      supabase.from("player_stats").select("player_id, season_year"),
    ]);

    const combos = new Map<string, { playerId: string; seasonYear: number }>();
    for (const row of (liveSeasons ?? []) as any[]) {
      if (!row.match) continue;
      const key = `${row.player_id}_${row.match.season_year}`;
      combos.set(key, { playerId: row.player_id, seasonYear: row.match.season_year });
    }
    for (const row of (psSeasons ?? []) as any[]) {
      const key = `${row.player_id}_${row.season_year}`;
      combos.set(key, { playerId: row.player_id, seasonYear: row.season_year });
    }

    const entries = Array.from(combos.values());
    const total = entries.length;
    const CHUNK = 5;
    const results: RecalculateResult[] = [];

    for (let i = 0; i < entries.length; i += CHUNK) {
      const chunk = entries.slice(i, i + CHUNK);
      const chunkResults = await Promise.all(
        chunk.map(({ playerId, seasonYear }) => recalculatePlayerScores(playerId, seasonYear))
      );
      results.push(...chunkResults);
      onProgress?.(Math.min(i + CHUNK, total), total);
    }

    return { success: true, results };
  } catch (e) {
    console.error("[recalculateAllPlayerScores] error", e);
    return { success: false, results: [], error: String(e) };
  }
}

/**
 * Returns the fully merged MatchDerivedStats totals for a player + season
 * without persisting anything. Used for read-only displays like EliteInsights.
 * Applies the exact same merge pipeline as recalculatePlayerScores:
 *   live + player_stats (manual / live_correction) → mergeSeasonRows → sum all competitions
 */
export async function getMergedSeasonTotals(
  playerId: string,
  seasonYear: number
): Promise<MatchDerivedStats> {
  const merged = await getMergedSeasonByCompetition(playerId, seasonYear);
  return merged.reduce(
    (acc, row) => sumMatchDerivedStats(acc, row.stats),
    emptyStats()
  );
}

/**
 * Same merge pipeline as getMergedSeasonTotals, but keeps the per-competition
 * breakdown instead of collapsing to one season total — needed by anything
 * that has to weight by competition (e.g. Market Score's Contexto pillar,
 * which needs each competition's real coefficient, not just the season sum).
 */
export async function getMergedSeasonByCompetition(
  playerId: string,
  seasonYear: number
): Promise<PublicSeasonRow[]> {
  const [liveRows, psRows] = await Promise.all([
    fetchLiveSeasonRows(playerId, seasonYear),
    fetchPlayerStatsRows(playerId, seasonYear),
  ]);
  return mergeSeasonRows([...liveRows, ...psRows] as PublicSeasonRow[]);
}
