/**
 * statFormulas — fonte única das contas derivadas de estatísticas.
 *
 * Toda tela, hook ou cálculo que precise transformar uma linha do banco em
 * números de exibição (totais, precisão, finalizações para fora) deve usar
 * as funções daqui, em vez de repetir a conta.
 *
 * ── Convenção do banco (atenção: nomes enganosos) ─────────────────────────
 *
 *  player_stats (totais por temporada/competição)
 *    accurate_passes      = passes CERTOS (inclui os progressivos)
 *    total_passes         = passes ERRADOS
 *    progressive_passes   = subconjunto dos certos — NUNCA somar ao total
 *    successful_dribbles  = dribles certos
 *    total_dribbles       = dribles ERRADOS
 *    long_passes_accurate = passes longos certos
 *    long_passes_total    = passes longos ERRADOS
 *    duels_won            = duelos ganhos (chão + aéreo)
 *    total_duels          = duelos PERDIDOS (chão + aéreo)
 *    ground_duels_total   = duelos no chão PERDIDOS
 *    aerial_duels_total   = duelos aéreos PERDIDOS
 *    shots                = TOTAL de finalizações (no gol + fora + bloqueadas)
 *
 *  match_player_stats (scout ao vivo, por partida)
 *    passes_total         = passes ERRADOS
 *    dribbles_total       = dribles ERRADOS
 *    duels_total          = duelos PERDIDOS
 *    aerial_duels_total   = duelos aéreos PERDIDOS
 *    shots                = finalizações PARA FORA (o total é derivado)
 *
 *  manual_player_stats (tabela manual antiga)
 *    colunas *_failed / *_lost explícitas; games = partidas
 *
 * Todas as funções devolvem MatchDerivedStats, em que os campos *_total são
 * SEMPRE o total real (certos + errados / ganhos + perdidos).
 */
import type { MatchDerivedStats } from "@/hooks/usePlayerMatchStats";

/** qualquer linha do banco (tipada ou não); os campos são lidos por nome */
type Row = object | null | undefined;
const fields = (row: Row) => (row ?? {}) as Record<string, unknown>;

/** número inteiro não negativo (null, undefined, NaN e negativos viram 0) */
export function count(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** total real de um par certo/errado (ou ganho/perdido) */
export function pairTotal(success: unknown, failed: unknown): number {
  return count(success) + count(failed);
}

/** percentual inteiro de `part` sobre `total`, entre 0 e 100 */
export function percentOf(part: unknown, total: unknown): number {
  const t = count(total);
  if (t <= 0) return 0;
  return Math.min(100, Math.round((count(part) / t) * 100));
}

/** aproveitamento (%) a partir de certos e errados */
export function accuracyPct(success: unknown, failed: unknown): number {
  return percentOf(success, pairTotal(success, failed));
}

/** linha de player_stats → números de exibição */
export function fromPlayerStatsRow(ps: Row): MatchDerivedStats {
  const r = fields(ps);
  const shots = count(r.shots);
  const onTarget = count(r.shots_on_target);
  const blocked = count(r.shots_blocked);
  return {
    matches: count(r.matches),
    minutes: count(r.minutes),
    goals: count(r.goals),
    assists: count(r.assists),
    shots,
    shots_on_target: onTarget,
    shots_off_target: Math.max(0, shots - onTarget - blocked),
    shots_blocked: blocked,
    shots_on_post: count(r.shots_on_post),
    offsides: count(r.offsides),
    passes_completed: count(r.accurate_passes),
    passes_failed: count(r.total_passes),
    progressive_passes: count(r.progressive_passes),
    passes_total: pairTotal(r.accurate_passes, r.total_passes),
    key_passes: count(r.key_passes),
    chances_created: count(r.chances_created),
    crosses_success: count(r.crosses_success),
    crosses_failed: count(r.crosses_failed),
    ball_actions: 0,
    dribbles_success: count(r.successful_dribbles),
    dribbles_failed: count(r.total_dribbles),
    dribbles_total: pairTotal(r.successful_dribbles, r.total_dribbles),
    penalties_won: count(r.penalties_won),
    steals: count(r.steals),
    tackles: count(r.tackles),
    interceptions: count(r.interceptions),
    recoveries: count(r.recoveries),
    clearances: count(r.clearances),
    blocked_shots: blocked,
    was_dribbled: count(r.times_dribbled_past),
    duels_won: count(r.duels_won),
    duels_total: pairTotal(r.duels_won, r.total_duels),
    aerial_duels_won: count(r.aerial_duels_won),
    aerial_duels_total: pairTotal(r.aerial_duels_won, r.aerial_duels_total),
    ground_duels_won: count(r.ground_duels_won),
    ground_duels_total: pairTotal(r.ground_duels_won, r.ground_duels_total),
    yellow_cards: count(r.yellow_cards),
    red_cards: count(r.red_cards),
    fouls_committed: count(r.fouls_committed),
    fouls_suffered: count(r.fouls_drawn),
    possession_lost: count(r.possession_lost),
    long_passes_accurate: count(r.long_passes_accurate),
    long_passes_failed: count(r.long_passes_total),
    long_passes_total: pairTotal(r.long_passes_accurate, r.long_passes_total),
    saves: count(r.saves),
    goals_conceded: count(r.goals_conceded),
    clean_sheets: count(r.clean_sheets),
    penalties_saved: count(r.penalties_saved),
  };
}

/** linha de manual_player_stats → números de exibição */
export function fromManualStatsRow(ms: Row): MatchDerivedStats {
  const r = fields(ms);
  const duelsWon = count(r.duels_won);
  const duelsLost = count(r.duels_lost);
  const aerWon = count(r.aerial_duels_won);
  const aerLost = count(r.aerial_duels_lost);
  return {
    matches: count(r.games),
    minutes: count(r.minutes),
    goals: count(r.goals),
    assists: count(r.assists),
    shots: count(r.shots),
    shots_on_target: count(r.shots_on_target),
    shots_off_target: Math.max(0, count(r.shots) - count(r.shots_on_target)),
    shots_blocked: 0,
    shots_on_post: 0,
    offsides: 0,
    passes_completed: count(r.passes_completed),
    passes_failed: count(r.passes_failed),
    progressive_passes: 0,
    passes_total: pairTotal(r.passes_completed, r.passes_failed),
    key_passes: count(r.key_passes),
    chances_created: count(r.chances_created),
    crosses_success: 0,
    crosses_failed: 0,
    ball_actions: 0,
    dribbles_success: count(r.dribbles_success),
    dribbles_failed: count(r.dribbles_failed),
    dribbles_total: pairTotal(r.dribbles_success, r.dribbles_failed),
    penalties_won: 0,
    steals: 0,
    tackles: count(r.tackles),
    interceptions: count(r.interceptions),
    recoveries: count(r.recoveries),
    clearances: count(r.clearances),
    blocked_shots: 0,
    was_dribbled: 0,
    duels_won: duelsWon,
    duels_total: duelsWon + duelsLost,
    aerial_duels_won: aerWon,
    aerial_duels_total: aerWon + aerLost,
    ground_duels_won: Math.max(0, duelsWon - aerWon),
    ground_duels_total: Math.max(0, duelsWon + duelsLost - (aerWon + aerLost)),
    yellow_cards: count(r.yellow_cards),
    red_cards: count(r.red_cards),
    fouls_committed: count(r.fouls_committed),
    fouls_suffered: count(r.fouls_suffered),
    possession_lost: 0,
    long_passes_accurate: 0,
    long_passes_failed: 0,
    long_passes_total: 0,
    saves: count(r.saves),
    goals_conceded: count(r.goals_conceded),
    clean_sheets: count(r.clean_sheets),
    penalties_saved: count(r.penalties_saved),
  };
}

/**
 * linha de match_player_stats (uma partida do scout ao vivo) → números de exibição.
 * `ball_actions` vem 0: quem precisa do valor derivado calcula à parte
 * (ver derivedBallActions).
 */
export function fromLiveStatsRow(raw: Row, minutes: number): MatchDerivedStats {
  const r = fields(raw);
  const shotsOff = count(r.shots);
  const shotsOn = count(r.shots_on_target);
  const shotsBlk = count(r.shots_blocked);
  const shotsPost = count(r.shots_on_post);
  const duelsWon = count(r.duels_won);
  const duelsLost = count(r.duels_total);
  const aerWon = count(r.aerial_duels_won);
  const aerLost = count(r.aerial_duels_total);
  return {
    matches: 1,
    minutes: count(minutes),
    goals: count(r.goals),
    assists: count(r.assists),
    shots: shotsOff + shotsOn + shotsBlk + shotsPost,
    shots_on_target: shotsOn,
    shots_off_target: shotsOff,
    shots_blocked: shotsBlk,
    shots_on_post: shotsPost,
    offsides: count(r.offsides),
    passes_completed: count(r.passes_completed),
    passes_failed: count(r.passes_total),
    progressive_passes: count(r.progressive_passes),
    passes_total: pairTotal(r.passes_completed, r.passes_total),
    key_passes: count(r.key_passes),
    chances_created: count(r.chances_created),
    crosses_success: count(r.crosses_success),
    crosses_failed: count(r.crosses_failed),
    ball_actions: 0,
    dribbles_success: count(r.dribbles_success),
    dribbles_failed: count(r.dribbles_total),
    dribbles_total: pairTotal(r.dribbles_success, r.dribbles_total),
    penalties_won: count(r.penalties_won),
    steals: count(r.steals),
    tackles: count(r.tackles),
    interceptions: count(r.interceptions),
    recoveries: count(r.recoveries),
    clearances: count(r.clearances),
    blocked_shots: count(r.blocked_shots),
    was_dribbled: count(r.was_dribbled),
    duels_won: duelsWon,
    duels_total: duelsWon + duelsLost,
    aerial_duels_won: aerWon,
    aerial_duels_total: aerWon + aerLost,
    ground_duels_won: Math.max(0, duelsWon - aerWon),
    ground_duels_total: Math.max(0, duelsWon + duelsLost - (aerWon + aerLost)),
    yellow_cards: count(r.yellow_cards),
    red_cards: count(r.red_cards),
    fouls_committed: count(r.fouls_committed),
    fouls_suffered: count(r.fouls_suffered),
    possession_lost: count(r.possession_lost),
    long_passes_accurate: 0,
    long_passes_failed: 0,
    long_passes_total: 0,
    saves: count(r.saves),
    goals_conceded: count(r.goals_conceded),
    clean_sheets: 0,
    penalties_saved: 0,
  };
}

/** soma várias linhas já convertidas (todos os campos são contagens) */
export function sumStats(list: MatchDerivedStats[]): MatchDerivedStats {
  const out = fromPlayerStatsRow(null);
  const keys = Object.keys(out) as (keyof MatchDerivedStats)[];
  for (const s of list) for (const k of keys) out[k] += count(s?.[k]);
  return out;
}
