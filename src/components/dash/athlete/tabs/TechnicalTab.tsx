import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useComparePlayerStats } from "@/hooks/useComparePlayerStats";
import { Bar, Seg, fmt, scoreColor } from "../../ui";
import { NoData, Radar, Sh, dLong, isGoalkeeper } from "../shared";
import { useAttributes } from "../AthleteProfile";
import type { Athlete } from "../types";

/* ---------- Técnico ---------- */
const ATTR_K = ["ATA", "TEC", "TAT", "DEF", "CRI"];
const NAMES: Record<string, string> = { ATA: "Ataque", TEC: "Técnica", TAT: "Tática", DEF: "Defesa", CRI: "Criatividade" };
const KEYS = ["matches", "goals", "assists", "shots", "shots_on_target", "penalties_won", "key_passes", "chances_created", "accurate_passes", "total_passes",
  "long_passes_accurate", "long_passes_total", "successful_dribbles", "steals", "tackles", "interceptions", "recoveries", "saves", "clean_sheets",
  "penalties_saved", "aerial_duels_won", "aerial_duels_total", "yellow_cards", "red_cards", "fouls_committed"] as const;
type Agg = Record<(typeof KEYS)[number], number> & { season_year: number };

/* metas da temporada por fase (mesmas do site público) */
const phasesFor = (s: Agg, gk: boolean): [string, [string, number, number][]][] => gk ? [
  ["Defesas", [["Defesas", s.saves, 50], ["Clean sheets", s.clean_sheets, 15], ["Pênaltis defendidos", s.penalties_saved, 5]]],
  ["Jogo aéreo", [["Duelos aéreos ganhos", s.aerial_duels_won, 20], ["Duelos aéreos total", s.aerial_duels_total, 30]]],
  ["Reposição", [["Passes certos", s.accurate_passes, 300], ["Passes totais", s.total_passes, 400]]],
  ["Disciplina", [["Amarelos", s.yellow_cards, 10], ["Vermelhos", s.red_cards, 3], ["Faltas cometidas", s.fouls_committed, 20]]],
] : [
  ["Ataque", [["Gols", s.goals, 20], ["Chutes", s.shots, 50], ["Chutes no gol", s.shots_on_target, 30], ["Pênaltis sofridos", s.penalties_won, 5]]],
  ["Criatividade", [["Assistências", s.assists, 15], ["Passes decisivos", s.key_passes, 40], ["Chances criadas", s.chances_created, 30]]],
  ["Passe", [["Passes certos", s.accurate_passes, 500], ["Passe longo certo", s.long_passes_accurate, 150], ["Passe longo total", s.long_passes_total, 200], ["Dribles certos", s.successful_dribbles, 30]]],
  ["Defesa", [["Roubadas de bola", s.steals, 30], ["Desarmes", s.tackles, 40], ["Interceptações", s.interceptions, 30], ["Recuperações", s.recoveries, 50]]],
];

export function TechnicalTab({ p }: { p: Athlete }) {
  const { years, forYear } = useAttributes(p.id);
  const [ty, setTy] = useState("");
  const year = ty ? Number(ty) : years[0] ?? null;
  const at = forYear(year);
  const rank = at ? at.map((v, i) => [ATTR_K[i], v] as [string, number]).sort((a, b) => b[1] - a[1]) : [];
  const gk = isGoalkeeper(p.position);

  const { rows } = useComparePlayerStats({ playerId: p.id, seasonFilter: "all", competitionFilter: "all" });
  const seasons = useMemo(() => {
    const acc: Record<number, Agg> = {};
    for (const r of rows as unknown as (Agg & Record<string, number>)[]) {
      const a = (acc[r.season_year] ||= { season_year: r.season_year, ...Object.fromEntries(KEYS.map((k) => [k, 0])) } as Agg);
      KEYS.forEach((k) => { a[k] += Number(r[k] ?? 0); });
    }
    return Object.values(acc).sort((a, b) => b.season_year - a.season_year);
  }, [rows]);
  const cur = seasons.find((s) => s.season_year === year) ?? seasons[0];

  const { data: reports = [] } = useQuery({
    queryKey: ["scouting-reports-tech", p.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("scouting_reports")
        .select("id, match_date, rating, final_score, technical_score, technical_notes, scout_id, competition:competitions(name)")
        .eq("player_id", p.id).order("match_date", { ascending: false }).limit(30);
      if (error) throw error;
      return (data ?? []) as unknown as { id: string; match_date: string; rating: number | null; final_score: number | null; technical_score: number | null; technical_notes: string | null; scout_id: string; competition: { name: string } | null }[];
    },
  });
  const scoutIds = [...new Set(reports.map((r) => r.scout_id).filter(Boolean))];
  const { data: scouts = [] } = useQuery({
    queryKey: ["scout-profiles-tech", scoutIds.join(",")],
    enabled: scoutIds.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("user_id, full_name").in("user_id", scoutIds);
      return (data ?? []) as { user_id: string; full_name: string | null }[];
    },
  });
  const scoutName = Object.fromEntries(scouts.map((s) => [s.user_id, s.full_name ?? "Scout"]));

  return (
    <>
      <Sh n={1} t="Mapa de atributos">
        {years.length > 1 && <Seg items={years.slice(0, 4).map((y) => ({ v: String(y), label: String(y) }))} value={String(year)} onPick={setTy} label="Temporada" />}
      </Sh>
      <div className="card pad pf-g2 at">
        {at ? (
          <>
            <div><Radar vals={at} labels={ATTR_K} c="#FF453A" aria={`Mapa de atributos ${year}`} /></div>
            <ol className="atl">
              {rank.map(([k, v], i) => (
                <li key={k} style={{ ["--k" as string]: i }}>
                  <em>0{i + 1}</em><span><b>{k}</b><small>{NAMES[k]}</small></span>
                  <Bar w={v / 100} c={i === 0 ? "var(--red)" : "var(--l2)"} d={i * 0.06} /><strong className="tab">{v}</strong>
                </li>
              ))}
            </ol>
          </>
        ) : <NoData t="Sem avaliação de atributos" sub="Os atributos são calculados a partir das estatísticas da temporada." />}
      </div>

      <Sh n={2} t="Desempenho por fase"><span className="pf-sub">realizado / meta da temporada{cur ? ` · ${cur.season_year}` : ""}</span></Sh>
      {cur ? (
        <div className="pf-g2">
          {phasesFor(cur, gk).map(([g, items], gi) => {
            const pct = items.reduce((s, [, v, m]) => s + Math.min(1, v / m), 0) / items.length;
            return (
              <div className="card pad phz" key={g}>
                <div className="ch"><h2>{g}</h2><b className="ph-pc" style={{ color: scoreColor(pct * 100 + 30) }}>{Math.round(pct * 100)}%</b></div>
                {items.map(([l, v, m], k) => (
                  <div className="ph-r" key={l}><span>{l}</span><b className="tab">{v}<small> / {m}</small></b><Bar w={v / m} c="var(--red)" d={k * 0.05} /></div>
                ))}
                <small className="ph-k">Fase 0{gi + 1}</small>
              </div>
            );
          })}
        </div>
      ) : <NoData t="Sem estatísticas para medir as fases" />}

      <Sh n={3} t="Histórico técnico" />
      <div className="card pad">
        <ol className="tl">
          {at && rank.length > 0 && (
            <li><span className="tl-d">{year}</span><div><b>Avaliação de atributos</b>
              <p>Média {fmt(at.reduce((s, v) => s + v, 0) / at.length, 1)} · ponto forte {rank[0][0]} ({rank[0][1]}) · a desenvolver {rank[rank.length - 1][0]} ({rank[rank.length - 1][1]})</p></div></li>
          )}
          {reports.map((r) => (
            <li key={r.id}>
              <span className="tl-d">{r.match_date.slice(0, 4)}</span>
              <div>
                <b><Link to={`/dashboard/relatorios/${r.id}`} style={{ color: "inherit", textDecoration: "none" }}>Relatório · {r.competition?.name ?? "Jogo"}</Link></b>
                <p>
                  {dLong(r.match_date)} · {scoutName[r.scout_id] ?? "Scout"}
                  {r.technical_score != null && <> · técnica <b style={{ color: scoreColor(r.technical_score * 10) }}>{fmt(r.technical_score, 1)}</b></>}
                  {r.final_score != null && <> · nota <b style={{ color: scoreColor(r.final_score) }}>{fmt(r.final_score, 1)}</b></>}
                </p>
                {r.technical_notes && <p>{r.technical_notes}</p>}
              </div>
            </li>
          ))}
          {!at && !reports.length && <li><div><p>Sem histórico técnico.</p></div></li>}
        </ol>
      </div>
    </>
  );
}
