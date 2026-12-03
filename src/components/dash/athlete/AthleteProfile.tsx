import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/authContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useMarketScore } from "@/hooks/useMarketScore";
import { calculateBaseScore, getConfidenceExplanation } from "@/components/players/sections/MarketScoreCard";
import { MarketScoreDetailModal } from "@/components/players/MarketScoreDetailModal";
import { DeletePlayerDialog } from "@/components/players/DeletePlayerDialog";
import { RATING_SCALE_CUTOVER } from "@/lib/ratingScale";
import { getPlayStyle } from "@/lib/playStyles";
import { resolveCurrentContract } from "@/lib/currentContract";
import { getOptimizedImageUrl } from "@/lib/imageUtils";
import { safeArray } from "@/lib/utils";
import { Ic } from "../icons";
import { Bar, Od, Ring, Seg, View, fmt, scoreColor } from "../ui";
import {
  Kv, Line, NoData, PitchMini, Radar, Sh, Tabs, dBR, dLong, money, posC, posCode, posLabel, scoreLabel,
  type PosCode,
} from "./shared";
import { useAthleteStats } from "./useAthleteStats";
import { StatsTab } from "./tabs/StatsTab";
import { MarketTab } from "./tabs/MarketTab";
import { PhysicalTab } from "./tabs/PhysicalTab";
import { TechnicalTab } from "./tabs/TechnicalTab";
import { MedicalTab } from "./tabs/MedicalTab";
import { ContractTab } from "./tabs/ContractTab";
import type { Athlete } from "./types";
import { useAutoRecalcScores } from "@/hooks/useAutoRecalcScores";

/* =====================================================================
   Perfil completo do atleta (7 abas) — design "visualizar jogador"
   ===================================================================== */

const TABS = [
  { k: "geral", l: "Visão geral", i: "grid" },
  { k: "estatisticas", l: "Estatísticas", i: "chart" },
  { k: "mercado", l: "Valor de mercado", i: "euro" },
  { k: "fisico", l: "Físico", i: "run" },
  { k: "tecnico", l: "Técnico", i: "brain" },
  { k: "medico", l: "Médico", i: "medic" },
  { k: "contrato", l: "Contrato", i: "doc2" },
] as const;
type TabK = (typeof TABS)[number]["k"];
const CUR_YEAR = new Date().getFullYear();
const RECENT = 5;

export const STATUS_LABEL: Record<string, string> = {
  contracted: "Contratado", contratado: "Contratado", emprestado: "Emprestado", loan: "Emprestado",
  free: "Livre", livre: "Livre", negotiation: "Em negociação", negociacao: "Em negociação",
};
const footLabel = (f: string | null) => (!f ? null : /esq/i.test(f) ? "Canhoto" : /amb/i.test(f) ? "Ambidestro" : "Destro");

/* ---------- dados ---------- */
function useAthlete(id: string | undefined) {
  return useQuery({
    queryKey: ["athlete-profile", id],
    enabled: !!id,
    queryFn: async () => {
      const [{ data, error }, { data: contracts }] = await Promise.all([
        supabase.from("players").select("*").eq("id", id!).limit(1),
        supabase.from("player_contract_history")
          .select("id, club_name, contract_type, start_date, end_date, salary_info, notes, is_current, is_archived")
          .eq("player_id", id!).eq("is_archived", false),
      ]);
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : null;
      if (!row) return null;
      const r = resolveCurrentContract(contracts ?? []);
      return {
        player: { ...(row as unknown as Athlete), current_club: r.club ?? "Livre", contract_status: r.status } as Athlete,
        contract: r.contract as null | { club_name: string; contract_type: string; start_date: string; end_date: string | null; salary_info: string | null },
      };
    },
  });
}

export function AthleteProfile() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const tab = (TABS.some((t) => t.k === sp.get("tab")) ? sp.get("tab") : "geral") as TabK;
  const setTab = (t: TabK) => setSp(t === "geral" ? {} : { tab: t }, { replace: true });

  const { isAdmin, isScout, isPlayer, linkedPlayerId } = useAuth();
  const { can, isPlayerRole } = usePermissions();
  const isPlayerRoleOnly = (isPlayer || isPlayerRole) && !isAdmin && !isScout;
  const canAccess = isPlayerRoleOnly ? linkedPlayerId === id : can("players", "view");
  const canEdit = can("players", "edit");
  const canReport = can("reports", "create");
  const canDelete = isAdmin && can("players", "delete");

  const [delOpen, setDelOpen] = useState(false);
  const { data, isLoading } = useAthlete(id);
  // recalcula notas desatualizadas (estatísticas lançadas por SQL, importação etc.)
  useAutoRecalcScores(canAccess ? id : null);
  const p = data?.player;
  const refetch = () => {
    qc.invalidateQueries({ queryKey: ["athlete-profile", id] });
  };

  if (isLoading) return <View className="pf-v"><div className="pf"><NoData t="Carregando atleta…" /></div></View>;
  if (!canAccess) {
    return (
      <View className="pf-v"><div className="pf">
        <NoData t="Acesso negado" sub="Você só pode visualizar o perfil do seu próprio atleta.">
          <button className="btn g sm" type="button" onClick={() => navigate("/dashboard/my-profile")}>Ir para meu perfil</button>
        </NoData>
      </div></View>
    );
  }
  if (!p) {
    return (
      <View className="pf-v"><div className="pf">
        <NoData t="Atleta não encontrado"><Link className="btn g sm" to="/dashboard/atletas">Voltar</Link></NoData>
      </div></View>
    );
  }

  const pc = posCode(p.position);
  const big = p.photo_url ? getOptimizedImageUrl(p.photo_url, { width: 600, quality: 85, format: "webp" }) || p.photo_url : null;
  const secs = safeArray(p.secondary_positions);
  const status = p.contract_status ? STATUS_LABEL[p.contract_status.toLowerCase()] ?? p.contract_status : null;

  return (
    <View className="pf-v">
      <div className="pf" data-pf={p.id}>
        <div className="pf-top" style={{ ["--s" as string]: 0 }}>
          <Link className="pf-back" to="/dashboard/atletas"><Ic n="back" />Atletas</Link>
          <div className="pf-acts">
            {canReport && <Link className="btn g sm" to={`/dashboard/relatorios/novo?player=${p.id}`}><Ic n="doc" />Novo relatório</Link>}
            {canEdit && <Link className="btn g sm" to={`/dashboard/atletas/${p.id}/editar`}><Ic n="edit" />Editar</Link>}
            {canDelete && <button className="btn g sm pf-del" type="button" onClick={() => setDelOpen(true)}><Ic n="trash" /><span>Excluir</span></button>}
          </div>
        </div>

        <section className="pf-hero" style={{ ["--s" as string]: 1, ["--c" as string]: posC(p.position) }}>
          <div className="pf-ph">
            {big ? <img src={big} alt={p.full_name} onError={(e) => { if (p.photo_url) e.currentTarget.src = p.photo_url; }} /> : <span>{p.full_name.slice(0, 2).toUpperCase()}</span>}
          </div>
          <div className="pf-id">
            <p className="pf-pos"><b>{posLabel(p.position)}</b>{secs.length > 0 && <span>{secs.slice(0, 2).map(posLabel).join(" · ")}</span>}</p>
            <h1>{p.full_name}</h1>
            <div className="pf-chips">
              {p.age != null && <span><Ic n="cal" />{p.age} anos</span>}
              {p.height != null && <span><Ic n="ruler" />{p.height} cm</span>}
              {footLabel(p.dominant_foot) && <span><Ic n="run" />{footLabel(p.dominant_foot)}</span>}
              {(p.nationality || p.country) && <span><Ic n="flag" />{p.nationality || p.country}</span>}
              {p.current_club && <span><Ic n="shield" />{p.current_club}</span>}
              {status && <span className={/contrat|emprest/i.test(status) ? "ok" : ""}>{status}</span>}
              {p.is_public != null && <span>{p.is_public ? <><Ic n="eye" />Visível no site</> : <><Ic n="eyeoff" />Oculto no site</>}</span>}
            </div>
          </div>
          <HeroScore p={p} />
        </section>

        <Tabs tabs={TABS as unknown as { k: TabK; l: string; i: string }[]} cur={tab} onPick={setTab} label="Seções do atleta" />

        <div className="pf-body in" key={tab} style={{ ["--s" as string]: 3 }}>
          {tab === "geral" && <Overview p={p} contract={data!.contract} pc={pc} canEdit={canEdit} canReport={canReport} goTab={setTab} />}
          {tab === "estatisticas" && <StatsTab p={p} />}
          {tab === "mercado" && <MarketTab p={p} onChange={refetch} />}
          {tab === "fisico" && <PhysicalTab p={p} />}
          {tab === "tecnico" && <TechnicalTab p={p} />}
          {tab === "medico" && <MedicalTab p={p} canEdit={canEdit} onChange={refetch} />}
          {tab === "contrato" && <ContractTab p={p} onChange={refetch} />}
        </div>
      </div>

      <DeletePlayerDialog open={delOpen} onOpenChange={setDelOpen} player={{ id: p.id, full_name: p.full_name }} onSuccess={() => navigate("/dashboard/atletas")} />
    </View>
  );
}

/* ---------- hero: nota, market score, valor, potencial ---------- */
function HeroScore({ p }: { p: Athlete }) {
  const nota = p.auto_rating;
  const { displayScore } = useMarketScore({
    playerId: p.id, playerName: p.full_name, position: p.position ?? "", secondaryPositions: p.secondary_positions ?? [],
    birthDate: p.birth_date, age: p.age, enabled: true,
  });
  const ms = displayScore != null ? Math.round(displayScore) : null;
  return (
    <div className="pf-score">
      <div className="pf-ovr" style={{ ["--c" as string]: scoreColor(nota) }}>
        <small>Nota M3</small>
        {nota != null ? <b className="tab">{fmt(nota, 1)}</b> : <b className="none">Sem nota</b>}
        <span>/100</span>
      </div>
      <div className="pf-mini">
        <div><small>Market score</small><b className="tab" style={{ color: scoreColor(ms) }}>{ms ?? "—"}</b></div>
        <div><small>Valor</small><b className="tab">{money(p.market_value, p.market_value_currency ?? "EUR")}</b></div>
        <div><small>Potencial</small><b className="tab" style={{ color: "var(--green)" }}>{p.auto_potential != null ? Math.round(p.auto_potential) : "—"}</b></div>
      </div>
    </div>
  );
}

/* =====================================================================
   Visão geral
   ===================================================================== */
const ATTR_K = ["ATA", "TEC", "TAT", "DEF", "CRI"] as const;
type AttrRow = { season_year: number; ata_score_100: number | null; tec_score_100: number | null; tat_score_100: number | null; def_score_100: number | null; cri_score_100: number | null; details: { minutes?: number } | null };
export function useAttributes(playerId: string) {
  const q = useQuery({
    queryKey: ["public-attribute-scores", playerId],
    enabled: !!playerId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("player_attribute_scores")
        .select("season_year, ata_score_100, tec_score_100, tat_score_100, def_score_100, cri_score_100, details")
        .eq("player_id", playerId).order("season_year", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as AttrRow[];
    },
  });
  const rows = q.data ?? [];
  const years = [...new Set(rows.map((r) => r.season_year).filter((y) => y > 0))].sort((a, b) => b - a);
  /** média ponderada por minutos de todas as linhas do ano (mesma regra do site público) */
  const forYear = (y: number | null): number[] | null => {
    if (y == null) return null;
    const yr = rows.filter((r) => r.season_year === y);
    if (!yr.length) return null;
    const s = [0, 0, 0, 0, 0];
    let w = 0;
    yr.forEach((r) => {
      const m = Math.max(Number(r.details?.minutes ?? 0), 1);
      [r.ata_score_100, r.tec_score_100, r.tat_score_100, r.def_score_100, r.cri_score_100].forEach((v, i) => { s[i] += (v ?? 0) * m; });
      w += m;
    });
    return s.map((v) => Math.round(v / (w || 1)));
  };
  return { years, forYear, isLoading: q.isLoading };
}

function useMarketHistory(playerId: string) {
  return useQuery({
    queryKey: ["player-market-value-history", playerId],
    queryFn: async () => {
      const { data } = await supabase.from("player_market_value_history")
        .select("id, value, currency, note, source, recorded_at").eq("player_id", playerId).is("deleted_at", null)
        .order("recorded_at", { ascending: true });
      return (data ?? []) as { id: string; value: number; currency: string; note: string | null; source: string | null; recorded_at: string }[];
    },
  });
}
export { useMarketHistory };

function Overview({ p, contract, pc, canEdit, canReport, goTab }: {
  p: Athlete; contract: { club_name: string; contract_type: string; start_date: string; end_date: string | null; salary_info: string | null } | null;
  pc: PosCode | null; canEdit: boolean; canReport: boolean; goTab: (t: TabK) => void;
}) {
  const st = useAthleteStats(p.id, p.position ?? undefined);
  const season = st.seasonTotals.find((s) => s.year === CUR_YEAR);
  const { years, forYear } = useAttributes(p.id);
  const [ay, setAy] = useState<string>("");
  const attrYear = ay ? Number(ay) : years[0] ?? null;
  const attrs = forYear(attrYear);
  const { data: mk = [] } = useMarketHistory(p.id);

  const ms = useMarketScore({
    playerId: p.id, playerName: p.full_name, position: p.position ?? "", secondaryPositions: p.secondary_positions ?? [],
    birthDate: p.birth_date, age: p.age, enabled: true,
  });
  const [msOpen, setMsOpen] = useState(false);

  const { data: reports = [] } = useQuery({
    queryKey: ["athlete-recent-reports", p.id],
    queryFn: async () => {
      const { data } = await supabase.from("scouting_reports")
        .select("id, match_date, final_score, competition:competitions(name)")
        .eq("player_id", p.id).order("match_date", { ascending: false }).limit(RECENT);
      return (data ?? []) as unknown as { id: string; match_date: string; final_score: number | null; competition: { name: string } | null }[];
    },
  });
  const { data: evo = [] } = useQuery({
    queryKey: ["player-rating-history-overview", p.id],
    queryFn: async () => {
      const { data } = await supabase.from("player_rating_history").select("rating")
        .eq("player_id", p.id).gte("recorded_at", RATING_SCALE_CUTOVER).order("recorded_at", { ascending: true }).limit(20);
      return ((data ?? []) as { rating: number }[]).map((r) => Number(r.rating));
    },
  });

  const relPct = Math.min(100, Math.round((reports.length / RECENT) * 100));
  const scored = reports.filter((r) => r.final_score != null);
  const avgRep = scored.length ? scored.reduce((s, r) => s + (r.final_score as number), 0) / scored.length : null;
  const lastMk = mk[mk.length - 1], prevMk = mk[mk.length - 2];
  const trend = lastMk && prevMk ? (lastMk.value > prevMk.value ? ["Subindo", "var(--green)"] : lastMk.value < prevMk.value ? ["Caindo", "var(--red)"] : ["Estável", "var(--l2)"]) : null;
  const style = getPlayStyle(p.play_style);
  const strengths = safeArray(p.strengths), dev = safeArray(p.areas_to_develop);
  const secCodes = safeArray(p.secondary_positions).map(posCode).filter((x): x is PosCode => !!x && x !== pc);
  const bd = ms.breakdown;
  const base = calculateBaseScore(bd);
  const score = ms.displayScore != null ? Math.round(ms.displayScore) : null;
  const parts = bd ? ([
    ["Janela de idade", bd.scoreAgeWindow, bd.weightsUsed.ageWindow],
    ["Impacto de desempenho", bd.scorePerformanceImpact, bd.weightsUsed.performanceImpact],
    ["Contexto competitivo", bd.scoreCompetitiveContext, bd.weightsUsed.competitiveContext],
    ["Consistência e confiabilidade", bd.scoreConsistencyReliability, bd.weightsUsed.consistencyReliability],
    ["Perfil de mercado", bd.scoreMarketProfile, bd.weightsUsed.marketProfile],
  ] as [string, number, number][]) : [];
  const recalc = () => {
    ms.recalculate("Cálculo manual")
      .then(() => toast.success("Market score recalculado"))
      .catch((e: Error) => toast.error("Erro ao recalcular", { description: e?.message }));
  };

  return (
    <>
      <Sh n={1} t={`Temporada ${CUR_YEAR}`} />
      {season && season.matches + season.minutes > 0 ? (
        <div className="pf-kpis">
          {([["G+A", season.goals + season.assists, 1], ["Gols", season.goals, 1], ["Assist.", season.assists], ["Jogos", season.matches], ["Minutos", season.minutes.toLocaleString("pt-BR")]] as [string, number | string, number?][]).map(([l, v, hl], i) => (
            <div key={l} className={`pf-k ${hl ? "hl" : ""}`}><Od value={v} delay={i * 0.05} /><small>{l}</small><em>0{i + 1}</em></div>
          ))}
        </div>
      ) : st.isLoading ? <NoData t="Carregando temporada…" /> : (
        <NoData t="Sem estatísticas da temporada" sub="Adicione jogos na aba Estatísticas ou registre um jogo ao vivo." />
      )}

      <Sh n={2} t="Raio-x" />
      <div className="pf-g3">
        <div className="card pad pf-ms">
          <div className="ch"><h2>M3 Market Score</h2>
            {canEdit && <button className={`btn g sm ${ms.isRecalculating ? "spin" : ""}`} type="button" disabled={ms.isRecalculating} onClick={recalc}><Ic n="refresh" />{score != null ? "Recalcular" : "Calcular"}</button>}
          </div>
          {ms.scoreLoading ? <NoData t="Calculando…" /> : score != null ? (
            <>
              <div className="ms-row">
                <Ring pct={score} c={scoreColor(score)} size={112} label={<span className="tab">{score}</span>} />
                <div>
                  <b style={{ color: scoreColor(score) }}>{scoreLabel(score)}</b>
                  {base != null && base > score && <p>Base {base} → ajustado {score}</p>}
                  <p>Confiança <b>{Math.round(ms.dataConfidence)}%</b></p>
                </div>
              </div>
              {bd && <p className="ms-why"><Ic n="warn" /><span>{getConfidenceExplanation(bd)}</span></p>}
              {parts.length > 0 && (
                <details className="ms-comp">
                  <summary>Ver composição completa <Ic n="chev" /></summary>
                  {parts.map(([l, v, w]) => (
                    <div className="mc" key={l}>
                      <div><span>{l}</span><b className="tab">{Math.round(v)}</b></div>
                      <Bar w={v / 100} c={scoreColor(v)} />
                      <p>Peso {Math.round(w * 100)}% na nota final</p>
                    </div>
                  ))}
                  <button className="lnk" type="button" onClick={() => setMsOpen(true)}>Análise detalhada →</button>
                </details>
              )}
            </>
          ) : <NoData t="Sem market score" sub="Precisa de relatórios e jogos registrados." />}
        </div>

        <div className="card pad">
          <div className="ch"><h2>Atributos</h2>
            {years.length > 1 && <Seg items={years.slice(0, 3).map((y) => ({ v: String(y), label: String(y) }))} value={String(attrYear)} onPick={setAy} label="Temporada dos atributos" />}
          </div>
          {attrs ? <Radar vals={attrs} labels={[...ATTR_K]} c="#30D158" aria={`Atributos ${attrYear}`} /> : <NoData t={attrYear ? `Sem avaliação em ${attrYear}` : "Sem avaliação de atributos"} />}
        </div>

        <div className="card pad pf-mk">
          <div className="ch"><h2>Valor de mercado</h2>{trend && <span className="pill c" style={{ ["--c" as string]: trend[1] }}>{trend[0]}</span>}</div>
          {lastMk ? (
            <>
              <b className="mk-v tab">{money(lastMk.value, lastMk.currency)}</b>
              <Line vals={mk.map((x) => x.value)} labels={mk.map(() => "")} c="#30D158" w={360} h={150} min={0} fmtY={(v) => money(v, lastMk.currency)} aria="Evolução do valor" />
              <div className="mk-ends">
                <span>{dBR(mk[0].recorded_at).slice(3)}<b>{money(mk[0].value, mk[0].currency)}</b></span>
                <span>{dBR(lastMk.recorded_at).slice(3)}<b>{money(lastMk.value, lastMk.currency)}</b></span>
              </div>
              <button className="lnk" type="button" onClick={() => goTab("mercado")}>Histórico completo →</button>
            </>
          ) : (
            <NoData t="Sem valor registrado">
              {canEdit && <button className="btn g sm" type="button" onClick={() => goTab("mercado")}><Ic n="plus" />Registrar valor</button>}
            </NoData>
          )}
        </div>
      </div>

      <div className="pf-g3 mt">
        <div className="card pad">
          <div className="ch"><h2>Evolução da nota</h2>
            {evo.length > 1 && (() => { const d = evo[evo.length - 1] - evo[0]; return <b style={{ color: d >= 0 ? "var(--green)" : "var(--red)" }}>{d >= 0 ? "+" : ""}{fmt(d, 1)}</b>; })()}
          </div>
          {evo.length > 1 ? (
            <>
              <Line vals={evo} labels={evo.map(() => "")} c="#FFD60A" w={360} h={150} min={Math.max(0, Math.floor(Math.min(...evo) - 10))} aria="Evolução da nota" />
              <div className="mk-ends"><span>Inicial<b>{fmt(evo[0], 1)}</b></span><span>Atual<b style={{ color: "var(--yellow)" }}>{fmt(evo[evo.length - 1], 1)}</b></span></div>
            </>
          ) : <NoData t="Sem histórico de nota" />}
        </div>

        <div className="card pad">
          <div className="ch"><h2>Confiabilidade</h2>
            {reports.length > 0 && <b className="tab" style={{ fontSize: 28, color: relPct > 70 ? "var(--green)" : relPct >= 50 ? "var(--orange)" : "var(--red)" }}>{relPct}%</b>}
          </div>
          {reports.length > 0 ? (
            <div className="rel">
              <div className="rel-bar">{[...Array(10)].map((_, i) => <i key={i} className={i < relPct / 10 ? "on" : ""} style={{ ["--k" as string]: i }} />)}</div>
              <p>
                <span className="pill c" style={{ ["--c" as string]: relPct > 70 ? "var(--green)" : relPct >= 50 ? "var(--orange)" : "var(--red)" }}>{relPct > 70 ? "Alta" : relPct >= 50 ? "Média" : "Baixa"}</span>
                {" "}Baseado em {reports.length} {reports.length === 1 ? "relatório" : "relatórios"}
              </p>
              {relPct < 100 && <p className="rel-tip"><Ic n="info" />Mais {RECENT - reports.length} {RECENT - reports.length === 1 ? "relatório" : "relatórios"} de jogos diferentes levam a confiabilidade ao máximo.</p>}
            </div>
          ) : <NoData t="Sem relatórios" />}
        </div>

        <div className="card pad">
          <div className="ch"><h2>Relatórios recentes</h2>
            {avgRep != null && <span className="tab" style={{ fontWeight: 800, color: "var(--orange)" }}>{fmt(avgRep, 1)} <small style={{ color: "var(--l3)", fontWeight: 600 }}>média</small></span>}
          </div>
          {reports.length ? (
            <>
              <ul className="rrec">
                {reports.map((r) => (
                  <li key={r.id}>
                    <Link to={`/dashboard/relatorios/${r.id}`} style={{ display: "contents" }}>
                      <span><b>{r.competition?.name ?? "Relatório"}</b><small>{dLong(r.match_date)}</small></span>
                      <em className="tab" style={{ color: scoreColor(r.final_score) }}>{r.final_score != null ? fmt(r.final_score, 1) : "—"}</em>
                    </Link>
                  </li>
                ))}
              </ul>
              <Link className="lnk" to="/dashboard/relatorios">Todos os relatórios →</Link>
            </>
          ) : (
            <NoData t="Nenhum relatório">
              {canReport && <Link className="btn g sm" to={`/dashboard/relatorios/novo?player=${p.id}`}><Ic n="plus" />Novo relatório</Link>}
            </NoData>
          )}
        </div>
      </div>

      <Sh n={3} t="Perfil do atleta" />
      <div className="pf-g2">
        <div className="card pad">
          <div className="ch"><h2>Perfil tático</h2></div>
          {p.primary_tactical_role || pc ? (
            <div className="tat">
              {pc && <div className="tat-pitch"><PitchMini spots={[[pc, true], ...secCodes.slice(0, 3).map((c) => [c, false] as [PosCode, boolean])]} /></div>}
              <Kv rows={[["Função principal", p.primary_tactical_role], ["Função secundária", p.secondary_tactical_role], ["Preferência de altura", p.playing_height_preference]]} />
            </div>
          ) : <NoData t="Perfil tático não definido" />}
        </div>
        <div className="card pad">
          <div className="ch"><h2>Estilo de jogo</h2></div>
          {style || strengths.length || dev.length ? (
            <>
              {style && <><p className="style-t">{style.nome}</p><p className="style-d">{style.descricao}</p></>}
              <div className="sw2">
                <div><small>Pontos fortes</small><div className="chips">{strengths.length ? strengths.map((x) => <span key={x} className="pill c" style={{ ["--c" as string]: "var(--green)" }}>{x}</span>) : <span className="pill">—</span>}</div></div>
                <div><small>Áreas de desenvolvimento</small><div className="chips">{dev.length ? dev.map((x) => <span key={x} className="pill c" style={{ ["--c" as string]: "var(--orange)" }}>{x}</span>) : <span className="pill">—</span>}</div></div>
              </div>
            </>
          ) : <NoData t="Estilo de jogo não definido" />}
        </div>
      </div>
      <div className="pf-g2 mt">
        <div className="card pad">
          <div className="ch"><h2>Identidade</h2></div>
          <Kv rows={[
            ["Posição", posLabel(p.position) + (secCodes.length ? ` · ${secCodes.map(posLabel).join(", ")}` : "")],
            ["Idade", p.age != null ? `${p.age} anos` : null],
            ["Altura", p.height != null ? `${p.height} cm` : null],
            ["Pé dominante", p.dominant_foot],
            ["Nacionalidade", p.nationality],
            ["Clube", p.current_club],
          ]} />
        </div>
        <div className="card pad">
          <div className="ch"><h2>Contrato</h2><button className="lnk" type="button" onClick={() => goTab("contrato")}>Detalhes →</button></div>
          {contract ? (
            <Kv rows={[
              ["Clube", contract.club_name],
              ["Tipo", { permanent: "Definitivo", loan: "Empréstimo", youth: "Formação" }[contract.contract_type?.toLowerCase()] ?? contract.contract_type],
              ["Início", dLong(contract.start_date)],
              ["Término", dLong(contract.end_date)],
              ["Salário", contract.salary_info ?? p.salary_info],
              ["Agente", p.agent_name],
            ]} />
          ) : (
            <Kv rows={[["Clube", p.current_club], ["Até", dLong(p.contract_end)], ["Agente", p.agent_name]]} />
          )}
        </div>
      </div>

      <MarketScoreDetailModal open={msOpen} onOpenChange={setMsOpen} athleteId={p.id} athleteName={p.full_name}
        position={p.position ?? ""} age={p.age} birthDate={p.birth_date} photoUrl={p.photo_url} currentClub={p.current_club} />
    </>
  );
}
