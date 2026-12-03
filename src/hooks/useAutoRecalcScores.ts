/**
 * useAutoRecalcScores
 *
 * Mantém as notas de atributos (player_attribute_scores) em dia sem depender
 * de alguém salvar pela tela. Ao abrir o perfil do atleta, compara, por
 * temporada, a data da última mudança nas estatísticas (player_stats e jogos
 * ao vivo aplicados/finalizados) com a data da nota salva. Se a nota estiver
 * desatualizada ou não existir, recalcula em segundo plano e atualiza a tela.
 *
 * Cobre estatísticas lançadas por SQL, importação ou outra tela.
 * Só roda para admin/scout (únicos com permissão de gravar notas no RLS).
 */
import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/authContext";
import { recalculatePlayerScores } from "@/lib/recalculatePlayerScores";

/** temporadas cuja nota está desatualizada ou ausente */
export function findStaleSeasons(
  sources: { season_year: number | null | undefined; changed_at: string | null | undefined }[],
  scores: { season_year: number; updated_at: string | null }[]
): number[] {
  const lastChange = new Map<number, number>();
  for (const s of sources) {
    const y = Number(s.season_year);
    if (!Number.isFinite(y) || y <= 0) continue;
    const t = s.changed_at ? Date.parse(s.changed_at) : 0;
    lastChange.set(y, Math.max(lastChange.get(y) ?? 0, Number.isFinite(t) ? t : 0));
  }
  const scoredAt = new Map<number, number>();
  for (const r of scores) {
    const t = Date.parse(r.updated_at ?? "");
    scoredAt.set(r.season_year, Number.isFinite(t) ? t : 0);
  }
  return [...lastChange.entries()]
    .filter(([y, changed]) => !scoredAt.has(y) || changed > (scoredAt.get(y) ?? 0))
    .map(([y]) => y)
    .sort((a, b) => b - a);
}

export function useAutoRecalcScores(playerId: string | null | undefined) {
  const { isAdmin, isScout } = useAuth();
  const qc = useQueryClient();
  const done = useRef<string | null>(null);

  useEffect(() => {
    if (!playerId || !(isAdmin || isScout) || done.current === playerId) return;
    done.current = playerId;
    let cancelled = false;

    (async () => {
      try {
        const [ps, live, sc] = await Promise.all([
          supabase.from("player_stats").select("season_year, updated_at").eq("player_id", playerId),
          supabase.from("match_players")
            .select("match:matches!inner(season_year, updated_at, status)")
            .eq("player_id", playerId)
            .neq("is_removed", true)
            .in("match.status", ["finished", "applied"]),
          supabase.from("player_attribute_scores")
            .select("season_year, updated_at")
            .eq("player_id", playerId)
            .is("competition_id", null),
        ]);
        if (ps.error || live.error || sc.error || cancelled) return;

        const sources = [
          ...(ps.data ?? []).map((r) => ({ season_year: r.season_year, changed_at: r.updated_at })),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ...((live.data ?? []) as any[]).map((r) => ({ season_year: r.match?.season_year, changed_at: r.match?.updated_at })),
        ];
        const stale = findStaleSeasons(sources, sc.data ?? []);
        if (!stale.length || cancelled) return;

        const results = await Promise.all(stale.map((y) => recalculatePlayerScores(playerId, y)));
        if (!cancelled && results.some((r) => r.success)) {
          qc.invalidateQueries({ queryKey: ["public-attribute-scores", playerId] });
        }
      } catch (e) {
        console.warn("[useAutoRecalcScores]", e);
      }
    })();

    return () => { cancelled = true; };
  }, [playerId, isAdmin, isScout, qc]);
}
