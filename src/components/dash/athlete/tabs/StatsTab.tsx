import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import type { MatchDerivedStats } from "@/hooks/usePlayerMatchStats";
import type { PublicSeasonRow } from "@/lib/mergeSeasonStats";
import { ExportSeasonReportModal } from "@/components/players/detail/ExportSeasonReportModal";
import { Ic } from "../../icons";
import { Od, Seg, fmt } from "../../ui";
import { NoData, Sh, isGoalkeeper, noteC } from "../shared";
import { useAthleteStats, type SeasonRowData } from "../useAthleteStats";
import type { Athlete } from "../types";
import { pairTotal, percentOf } from "@/lib/statFormulas";

/* ---------- Estatísticas ---------- */
const NOTE_LEG: [string, string][] = [["< 6", "#FF3B30"], ["6–6,4", "#FF9F0A"], ["6,5–6,9", "#FFD60A"], ["7–7,9", "#30D158"], ["8–8,9", "#64D2FF"], ["9+", "#5E5CE6"]];
const METRICS = {
  ga: { label: "Gols e assist.", rows: [["Gols", "#30D158", "goals"], ["Assist.", "#0A84FF", "assists"]] },
  fin: { label: "Finalizações", rows: [["Finalizações", "#FF9F0A", "shots"], ["No gol", "#FFD60A", "shots_on_target"]] },
  def: { label: "Defensivos", rows: [["Desarmes", "#64D2FF", "tackles"], ["Interceptações", "#BF5AF2", "interceptions"]] },
} as const;
type MetricK = keyof typeof METRICS;
const GCOL: Record<string, string> = { Ataque: "#FF453A", Passes: "#FF9F0A", "Dribles e posse": "#64D2FF", Defesa: "#0A84FF", Goleiro: "#BF5AF2" };
const SRC: Record<string, [string, string]> = {
  live: ["LIVE", "lv"], manual: ["MANUAL", "mn"], player_stats: ["MANUAL", "mn"], live_correction: ["LIVE corrigido", "mx"], mixed: ["LIVE + MANUAL", "mx"],
};
const pct = (a: number, t: number) => (t > 0 ? `${percentOf(a, t)}%` : undefined);

export function StatsTab({ p }: { p: Athlete }) {
  const st = useAthleteStats(p.id, p.position ?? undefined);
  const [metric, setMetric] = useState<MetricK>("ga");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [exportOpen, setExportOpen] = useState(false);
  const gk = isGoalkeeper(p.position);

  if (st.isLoading) return <><Sh n={1} t="Estatísticas" /><NoData t="Carregando estatísticas…" /></>;
  if (!st.allSeasons.length && !st.ratingChartData.length) {
    return (
      <>
        <Sh n={1} t="Estatísticas" />
        <NoData t="Sem estatísticas registradas" sub="Registre jogos ao vivo ou adicione os números da temporada na edição do atleta.">
          <Link className="btn g sm" to="/dashboard/aovivo"><Ic n="live" />Jogo ao vivo</Link>
        </NoData>
      </>
    );
  }

  const notes = st.ratingChartData;
  const avg = st.averageRating;
  const best = st.bestMatch?.rating.rating ?? null;
  const trend = st.recentTrend === "up" ? ["Subindo", "var(--green)", "up"] : st.recentTrend === "down" ? ["Caindo", "var(--red)", "down"] : ["Estável", "var(--l2)", null];
  const ct = st.careerTotals;
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <>
      <div className="pf-kpis k4">
        <div className="pf-k"><span className="tab" style={{ color: avg != null ? noteC(avg) : "var(--l3)" }}>{avg != null ? fmt(avg, 1) : "—"}</span><small>Média de nota</small></div>
        <div className="pf-k"><Od value={notes.length} /><small>Jogos avaliados</small></div>
        <div className="pf-k"><span className="tab" style={{ color: best != null ? noteC(best) : "var(--l3)" }}>{best != null ? fmt(best, 1) : "—"}</span><small>Melhor nota</small></div>
        <div className="pf-k"><span style={{ color: trend[1] as string, display: "flex", alignItems: "center", gap: 8, fontSize: "clamp(24px,2.2vw,32px)" }}>{trend[2] && <Ic n={trend[2]} />}{trend[0]}</span><small>Tendência</small></div>
      </div>

      <Sh n={1} t="Evolução das notas M3">
        <div className="nleg">{NOTE_LEG.map(([l, c]) => <span key={l}><i style={{ background: c }} />{l}</span>)}</div>
      </Sh>
      <div className="card pad">{notes.length ? <NoteBars notes={notes} avg={avg} /> : <NoData t="Sem partidas avaliadas" />}</div>

      <Sh n={2} t="Resumo de carreira">
        <span className="pf-sub">{st.allSeasons.length} {st.allSeasons.length === 1 ? "temporada" : "temporadas"} · {st.competitionCount} {st.competitionCount === 1 ? "competição" : "competições"}</span>
      </Sh>
      <div className="pf-kpis k8">
        {([["Jogos", ct.matches], ["Minutos", ct.minutes.toLocaleString("pt-BR")], ["Gols", ct.goals, 1], ["Assist.", ct.assists, 1], ["Chutes", ct.shots], ["Chances", ct.chances_created], ["Desarmes", ct.tackles], ["Amarelos", ct.yellow_cards]] as [string, number | string, number?][]).map(([l, v, hl], i) => (
          <div key={l} className={`pf-k ${hl ? "hl" : ""}`}><Od value={v} delay={i * 0.04} /><small>{l}</small><em>{String(i + 1).padStart(2, "0")}</em></div>
        ))}
      </div>
      <div className="pf-g2w mt">
        <div className="card pad">
          <div className="ch"><h2>Evolução por temporada</h2>
            <Seg items={(Object.keys(METRICS) as MetricK[]).map((k) => ({ v: k, label: METRICS[k].label }))} value={metric} onPick={(v) => setMetric(v as MetricK)} label="Métrica" />
          </div>
          <SeasonBars seasons={st.seasonTotals.slice(0, 3)} metric={metric} />
        </div>
        <div className="card pad"><div className="ch"><h2>Minutagem</h2><span className="pill">FIFPRO</span></div>
          <MinGauge mins={st.seasonTotals.slice(0, 2).map((s) => [s.year, s.minutes])} />
        </div>
      </div>

      <Sh n={3} t="Detalhes por temporada">
        <button className="btn g sm" type="button" onClick={() => setExportOpen(true)}><Ic n="download" />Exportar relatório</button>
      </Sh>
      <div className="card st-wrap">
        <div className="st" role="table">
          <div className="st-h" role="row">
            <span>Competição</span>
            {["J", "Min", "G", "A", "Fin", "No gol", "Passe %", "Am", "Ve", "Rob", "Des", "Int"].map((x) => <span key={x} title={x}>{x}</span>)}
            <span>Fonte</span>
          </div>
          {st.allSeasons.map((y) => {
            const rows = st.rowsBySeason[y] ?? [];
            const T = rows.reduce((a, { stats: s }) => {
              a.j += s.matches; a.min += s.minutes; a.g += s.goals; a.a += s.assists; a.fin += s.shots; a.nog += s.shots_on_target;
              a.pc += s.passes_completed ?? 0; a.pt += s.passes_total ?? 0; a.am += s.yellow_cards; a.ve += s.red_cards;
              a.rob += s.steals; a.des += s.tackles; a.int += s.interceptions; return a;
            }, { j: 0, min: 0, g: 0, a: 0, fin: 0, nog: 0, pc: 0, pt: 0, am: 0, ve: 0, rob: 0, des: 0, int: 0 });
            return (
              <Fragment key={y}>
                <div className="st-y">{y}</div>
                {rows.map((r) => {
                  const k = `${y}:${r.id}`, s = r.stats, isOpen = open.has(k);
                  const pp = s.passes_total > 0 ? (s.passes_completed / s.passes_total) * 100 : null;
                  const [sl, sc] = SRC[r.source] ?? ["MANUAL", "mn"];
                  return (
                    <Fragment key={k}>
                      <button type="button" className="st-r" role="row" aria-expanded={isOpen} onClick={() => toggle(k)}>
                        <span><Ic n="chev" />{r.competition_name ?? "—"}</span>
                        {[s.matches, s.minutes, s.goals, s.assists, s.shots, s.shots_on_target].map((v, i) => <span key={i} className={i === 2 || i === 3 ? (v ? "gd" : "zr") : ""}>{v}</span>)}
                        <span style={{ color: pp == null ? "var(--l3)" : pp >= 80 ? "var(--green)" : pp >= 60 ? "var(--orange)" : "var(--red)" }}>{pp == null ? "—" : fmt(pp, 1).replace(",0", "") + "%"}</span>
                        {[s.yellow_cards, s.red_cards, s.steals, s.tackles, s.interceptions].map((v, i) => <span key={i}>{v}</span>)}
                        <span><em className={`src ${sc}`}>{sl}</em></span>
                      </button>
                      {isOpen && (
                        <div className="st-d">
                          <div className="st-dg">
                            {Object.entries(detailFor(s, gk)).map(([g, items]) => (
                              <section key={g} style={{ ["--c" as string]: GCOL[g] }}>
                                <h4>{g}</h4>
                                <div>{items.map(([l, v, pc]) => <div className="sd" key={l}><small>{l}</small><b className="tab">{v}</b>{pc && <em>{pc}</em>}</div>)}</div>
                              </section>
                            ))}
                          </div>
                          <MatchList matches={r.source === "live" ? st.matchesByKey[r.id] : undefined} />
                        </div>
                      )}
                    </Fragment>
                  );
                })}
                {rows.length > 1 && (
                  <div className="st-t" role="row">
                    <span>Total {y}</span>
                    {[T.j, T.min.toLocaleString("pt-BR"), T.g, T.a, T.fin, T.nog, T.pt ? fmt((T.pc / T.pt) * 100, 1) + "%" : "—", T.am, T.ve, T.rob, T.des, T.int].map((v, i) => <span key={i}>{v}</span>)}
                    <span />
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      </div>

      <ExportSeasonReportModal open={exportOpen} onClose={() => setExportOpen(false)} playerName={p.full_name} playerPosition={p.position ?? undefined}
        allSeasons={st.allSeasons} mergedBySeason={st.mergedBySeason as Record<number, PublicSeasonRow[]>} />
    </>
  );
}

function detailFor(s: MatchDerivedStats, gk: boolean): Record<string, [string, number, string?][]> {
  const out: Record<string, [string, number, string?][]> = {
    Ataque: [["Gols", s.goals], ["Final. no gol", s.shots_on_target, pct(s.shots_on_target, s.shots)], ["Final. fora", s.shots_off_target], ["Final. bloq.", s.shots_blocked],
      ["Na trave", s.shots_on_post ?? 0], ["Final. total", s.shots], ["Impedim.", s.offsides ?? 0], ["Pên. sofrido", s.penalties_won ?? 0]],
    Passes: [["Assist.", s.assists], ["Passes dec.", s.key_passes], ["Chances", s.chances_created], ["Passes ✓", s.passes_completed, pct(s.passes_completed, s.passes_total)],
      ["Passes ✗", s.passes_failed], ["Pass. prog.", s.progressive_passes ?? 0], ["Passes tot.", s.passes_total],
      ["Cruzam. ✓", s.crosses_success, pct(s.crosses_success, pairTotal(s.crosses_success, s.crosses_failed))], ["Cruzam. ✗", s.crosses_failed],
      ["Passe longo ✓", s.long_passes_accurate, pct(s.long_passes_accurate, s.long_passes_total)], ["Passe longo ✗", s.long_passes_failed], ["Passe longo tot.", s.long_passes_total]],
    "Dribles e posse": [["Dribles ✓", s.dribbles_success, pct(s.dribbles_success, s.dribbles_total)], ["Dribles ✗", s.dribbles_failed], ["Dribles tot.", s.dribbles_total],
      ["Faltas sof.", s.fouls_suffered], ["Bolas perd.", s.possession_lost]],
    Defesa: [["Roubadas", s.steals], ["Desarmes", s.tackles], ["Interc.", s.interceptions], ["Cortes", s.clearances], ["Recup.", s.recoveries], ["Chute bloq.", s.blocked_shots],
      ["Dribles sofr.", s.was_dribbled], ["Duelo chão ✓", s.ground_duels_won, pct(s.ground_duels_won, s.ground_duels_total)], ["Duelo chão ✗", Math.max(0, s.ground_duels_total - s.ground_duels_won)],
      ["Duelo aéreo ✓", s.aerial_duels_won, pct(s.aerial_duels_won, s.aerial_duels_total)], ["Duelo aéreo ✗", Math.max(0, s.aerial_duels_total - s.aerial_duels_won)],
      ["Faltas com.", s.fouls_committed], ["Amarelos", s.yellow_cards], ["Vermelhos", s.red_cards]],
  };
  if (gk) out.Goleiro = [["Defesas", s.saves], ["Gols sof.", s.goals_conceded], ["Clean sheets", s.clean_sheets], ["Pên. defendidos", s.penalties_saved]];
  return out;
}

function MatchList({ matches }: { matches?: { match_id: string; match_date: string; opponent_name: string; minutes_played: number; goals: number; assists: number }[] }) {
  if (!matches?.length) return null;
  return (
    <ul className="rrec st-ml">
      {matches.map((m) => (
        <li key={m.match_id}>
          <span><b>vs {m.opponent_name}</b><small>{new Date(m.match_date).toLocaleDateString("pt-BR")} · {m.minutes_played} min</small></span>
          <em className="tab">{m.goals}G {m.assists}A</em>
        </li>
      ))}
    </ul>
  );
}

function NoteBars({ notes, avg }: { notes: { date: string; rating: number; opponent: string }[]; avg: number | null }) {
  const n = notes.slice(-16);
  const W = Math.max(760, n.length * 46), H = 240, bw = 34, gap = (W - 40) / n.length;
  const Y = (v: number) => 200 - ((Math.max(5, Math.min(10, v)) - 5) / 5) * 170;
  return (
    <div style={{ overflowX: "auto" }}>
      <svg className="nbars" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Notas por jogo" style={{ minWidth: Math.min(W, n.length * 46) }}>
        {[5, 6, 7, 8, 9, 10].map((v) => (
          <g key={v}><line className="gl" x1="30" x2={W} y1={Y(v)} y2={Y(v)} /><text className="ax" x="22" y={Y(v) + 4} textAnchor="end">{v}</text></g>
        ))}
        {avg != null && (
          <>
            <line x1="30" x2={W} y1={Y(avg)} y2={Y(avg)} stroke="#30D158" strokeDasharray="6 5" strokeWidth="1.5" />
            <text className="ax" x={W} y={Y(avg) - 6} textAnchor="end" fill="#30D158">média {fmt(avg, 1)}</text>
          </>
        )}
        {n.map(({ date, rating, opponent }, i) => {
          const x = 40 + gap * i + (gap - bw) / 2;
          return (
            <g key={i} className="nb" style={{ ["--k" as string]: i }}>
              <title>{`${fmt(rating, 1)} vs ${opponent}`}</title>
              <rect x={x} y={Y(rating)} width={bw} height={200 - Y(rating)} rx="9" fill={noteC(rating)} />
              <text x={x + bw / 2} y={Y(rating) - 8} textAnchor="middle" className="nv">{fmt(rating, 1)}</text>
              <text className="ax" x={x + bw / 2} y="226" textAnchor="middle">{date}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function SeasonBars({ seasons, metric }: { seasons: { year: number; goals: number; assists: number; shots: number; shots_on_target: number; tackles: number; interceptions: number }[]; metric: MetricK }) {
  if (!seasons.length) return <NoData t="Sem temporadas registradas" />;
  const rows = METRICS[metric].rows;
  const max = Math.max(1, ...seasons.flatMap((s) => rows.map(([, , k]) => s[k])));
  return (
    <div className="sb">
      {seasons.map((s, yi) => (
        <div className="sb-y" key={s.year}>
          <span className="sb-l">{s.year}</span>
          <div className="sb-b">
            {rows.map(([l, c, k], ki) => (
              <div className="sb-r" key={l}>
                <span>{l}</span>
                <span className="sb-t"><i style={{ ["--w" as string]: (s[k] / max).toFixed(3), background: c, ["--k" as string]: ki + yi * 2 }} /></span>
                <b className="tab">{s[k]}</b>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const ZONES: [number, number, string, string, string][] = [
  [0, 1200, "#FF375F", "Amostragem baixa", "Minutagem escassa: precisa de sequência para validar o desempenho."],
  [1200, 2500, "#FFD60A", "Jogador de elenco", "Reserva imediato ou titular que perdeu espaço por opção técnica, tática ou lesão."],
  [2500, 4200, "#30D158", "Protagonista", "Titular absoluto. Dados altamente confiáveis para análise de mercado."],
  [4200, 5000, "#FF3B30", "Zona de risco", "Atleta desgastado: alta propensão a queda de rendimento e lesões."],
];
function MinGauge({ mins }: { mins: [number, number][] }) {
  if (!mins.length) return <NoData t="Sem minutagem registrada" />;
  const MAX = 5000;
  const zoneOf = (m: number) => ZONES.find(([a, b]) => m >= a && m < b) ?? ZONES[3];
  return (
    <div className="mg">
      <div className="mg-bar">
        {ZONES.map(([a, b, c]) => <i key={a} style={{ flex: b - a, background: c }} />)}
        {mins.map(([y, m], k) => (
          <span key={y} className={`mg-m ${k ? "b" : ""}`} style={{ left: `${Math.min(100, (m / MAX) * 100).toFixed(1)}%` }}><b>{y}</b><em className="tab">{m.toLocaleString("pt-BR")}</em></span>
        ))}
      </div>
      <div className="mg-ax"><span>0</span><span style={{ left: "24%" }}>1.200</span><span style={{ left: "50%" }}>2.500</span><span style={{ left: "84%" }}>4.200</span></div>
      <ul className="mg-l">
        {mins.map(([y, m]) => {
          const z = zoneOf(m);
          return <li key={y}><span className="dot" style={{ background: z[2] }} /><b>{y} · {z[3]}</b><small>{m.toLocaleString("pt-BR")} min — {z[4]}</small></li>;
        })}
      </ul>
    </div>
  );
}

export type { SeasonRowData };
