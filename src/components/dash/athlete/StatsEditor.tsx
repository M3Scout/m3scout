import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { clampStatValue, validateSeasonStats } from "@/lib/statLimits";
import { invalidatePlayerSummary } from "@/lib/playerSummaryCache";
import { recalculatePlayerScores } from "@/lib/recalculatePlayerScores";
import { Ic } from "../icons";
import { TIER_COLOR, fmt } from "../ui";
import { useArm } from "./shared";
import { liveStatToScoutValues, loadStatsEditorData, type Competition } from "./statsData";

/* =====================================================================
   Editor de estatísticas — lista de competições + números por grupo
   Grava em player_stats (linhas manuais e correções de jogo ao vivo).
   ===================================================================== */

/* colunas de player_stats editáveis (atenção: *_total de passes, dribles e
   duelos guardam a quantidade de ERROS, como no restante do sistema) */
type Single = ["s", string, string, string?];
type Combo = ["c", string, [string, string][], string, string];
type Group = [string, string, string, string, (Single | Combo)[]];
const OUTFIELD: Group[] = [
  ["Ataque", "#FF5A4F", "ball", "Finalizações e presença na área", [
    ["s", "goals", "Gols"],
    ["c", "Finalizações", [["shots_on_target", "No gol"], ["shots_off", "Fora"], ["shots_blocked", "Bloqueadas"]], "Precisão", "shots_on_target"],
    ["s", "shots_on_post", "Bolas na trave"], ["s", "offsides", "Impedimentos"], ["s", "penalties_won", "Pênaltis sofridos"],
  ]],
  ["Passes", "#FFB340", "assist", "Criação e distribuição", [
    ["s", "assists", "Assistências"], ["s", "key_passes", "Passes decisivos", "Passe que termina em finalização"],
    ["s", "chances_created", "Chances criadas", "Oportunidade clara gerada para o time"], ["s", "progressive_passes", "Passes progressivos", "Avançam o jogo em direção ao gol"],
    ["c", "Passes", [["accurate_passes", "Certos"], ["total_passes", "Errados"]], "Acerto", "accurate_passes"],
    ["c", "Cruzamentos", [["crosses_success", "Certos"], ["crosses_failed", "Errados"]], "Acerto", "crosses_success"],
    ["c", "Passes longos", [["long_passes_accurate", "Certos"], ["long_passes_total", "Errados"]], "Acerto", "long_passes_accurate"],
  ]],
  ["Dribles e posse", "#40C8E0", "run", "Condução e perda de bola", [
    ["c", "Dribles", [["successful_dribbles", "Certos"], ["total_dribbles", "Errados"]], "Acerto", "successful_dribbles"],
    ["s", "fouls_drawn", "Faltas sofridas"], ["s", "possession_lost", "Bolas perdidas"],
  ]],
  ["Defesa", "#6E8BFF", "shield", "Recuperação, duelos e disciplina", [
    ["s", "steals", "Roubadas de bola"], ["s", "tackles", "Desarmes"], ["s", "interceptions", "Interceptações"], ["s", "clearances", "Cortes"], ["s", "blocked_shots", "Chutes bloqueados", "Finalização do adversário bloqueada pelo jogador"],
    ["s", "recoveries", "Recuperações"], ["s", "times_dribbled_past", "Dribles sofridos"],
    ["c", "Duelos no chão", [["ground_duels_won", "Ganhos"], ["ground_duels_total", "Perdidos"]], "Aproveitamento", "ground_duels_won"],
    ["c", "Duelos aéreos", [["aerial_duels_won", "Ganhos"], ["aerial_duels_total", "Perdidos"]], "Aproveitamento", "aerial_duels_won"],
    ["s", "fouls_committed", "Faltas cometidas"], ["s", "yellow_cards", "Cartões amarelos"], ["s", "red_cards", "Cartões vermelhos"],
  ]],
];
const GK_GROUP: Group = ["Goleiro", "#BF5AF2", "shield", "Defesas e saídas", [
  ["s", "saves", "Defesas"], ["s", "goals_conceded", "Gols sofridos"], ["s", "clean_sheets", "Jogos sem sofrer gol"], ["s", "penalties_saved", "Pênaltis defendidos"],
  ["s", "errors_leading_to_goal", "Erros que viraram gol"], ["s", "saves_inside_box", "Defesas dentro da área"], ["s", "punches", "Socos"], ["s", "high_claims", "Bolas altas"],
  ["c", "Saídas do gol", [["successful_runs_out", "Certas"], ["runs_out_failed", "Erradas"]], "Acerto", "successful_runs_out"],
]];
const STAT_KEYS = [
  "goals", "assists", "yellow_cards", "red_cards", "penalties_won", "steals", "tackles", "interceptions", "recoveries", "saves", "goals_conceded",
  "clean_sheets", "penalties_saved", "errors_leading_to_goal", "aerial_duels_won", "aerial_duels_total", "accurate_passes", "total_passes",
  "duels_won", "total_duels", "ground_duels_won", "ground_duels_total", "chances_created", "key_passes", "shots", "shots_on_target", "shots_blocked",
  "saves_inside_box", "punches", "high_claims", "successful_runs_out", "total_runs_out", "fouls_committed", "fouls_drawn", "offsides",
  "clearances", "times_dribbled_past", "possession_lost", "long_passes_accurate", "long_passes_total", "successful_dribbles",
  "total_dribbles", "crosses_success", "crosses_failed", "progressive_passes", "shots_on_post", "blocked_shots",
];

export interface SRow {
  key: string; kind: "manual" | "live"; id?: string; correction?: boolean; groupKey?: string;
  y: number; comp: string | null; compName: string | null; j: number; min: number;
  /** valores no formato de edição (shots_off e runs_out_failed derivados) */
  v: Record<string, number>; isNew?: boolean; unlock?: boolean;
}
const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? Math.max(0, n) : 0; };
/** coluna → formato de edição */
const toEdit = (src: Record<string, unknown>): Record<string, number> => {
  const v: Record<string, number> = {};
  STAT_KEYS.forEach((k) => { v[k] = num(src[k]); });
  v.shots_off = Math.max(0, v.shots - v.shots_on_target - v.shots_blocked);
  v.runs_out_failed = Math.max(0, v.total_runs_out - v.successful_runs_out);
  return v;
};
/** formato de edição → colunas */
const toCols = (v: Record<string, number>) => {
  const o: Record<string, number> = {};
  STAT_KEYS.forEach((k) => { o[k] = clampStatValue(k, num(v[k])); });
  o.shots = clampStatValue("shots", num(v.shots_on_target) + num(v.shots_off) + num(v.shots_blocked));
  o.total_runs_out = num(v.successful_runs_out) + num(v.runs_out_failed);
  o.duels_won = o.ground_duels_won + o.aerial_duels_won;
  o.total_duels = o.ground_duels_total + o.aerial_duels_total;
  return o;
};
const sig = (r: SRow) => JSON.stringify([r.y, r.comp, r.j, r.min, toCols(r.v)]);
const emptyV = () => toEdit({});

/* ---------- estado do editor (fica no EditAthlete para entrar na barra de salvar) ---------- */
export function useStatsEditor(playerId: string, gk: boolean) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<SRow[]>([]);
  const [base, setBase] = useState<SRow[]>([]);
  const [comps, setComps] = useState<Competition[]>([]);
  const [loading, setLoading] = useState(true);
  const deleted = useMemo(() => base.filter((b) => b.kind === "manual" && !rows.some((r) => r.key === b.key)), [base, rows]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { stats, competitions, liveGroups } = await loadStatsEditorData(playerId);
      const name = (id: string | null) => { const c = competitions.find((x) => x.id === id); return c ? c.display_name || c.name : null; };
      const manual: SRow[] = stats.map((s) => ({
        key: `ps_${s.id}`, kind: "manual", id: String(s.id), correction: !!s.is_live_correction, y: num(s.season_year),
        comp: (s.competition_id as string) ?? null, compName: name((s.competition_id as string) ?? null), j: num(s.matches), min: num(s.minutes), v: toEdit(s),
      }));
      /* com correção gravada, a correção substitui o ao vivo (mesma regra da visualização) */
      const corrected = new Set(manual.filter((m) => m.correction).map((m) => `${m.y}_${m.comp ?? "none"}`));
      const live: SRow[] = liveGroups.filter((g) => !corrected.has(g.groupKey)).map((g) => ({
        key: `live_${g.groupKey}`, kind: "live", groupKey: g.groupKey, y: g.season_year, comp: g.competition_id,
        compName: g.competition_name, j: g.matches, min: g.minutes, v: toEdit(liveStatToScoutValues(g)),
      }));
      const all = [...manual, ...live].sort((a, b) => b.y - a.y || (a.compName ?? "").localeCompare(b.compName ?? ""));
      setRows(all); setBase(all); setComps(competitions);
    } catch (e) {
      console.error(e);
      toast.error("Erro ao carregar estatísticas");
    } finally { setLoading(false); }
  }, [playerId]);
  useEffect(() => { load(); }, [load]);

  const changedKeys = useMemo(() => {
    const b = Object.fromEntries(base.map((r) => [r.key, sig(r)]));
    return new Set(rows.filter((r) => r.isNew || b[r.key] !== sig(r)).map((r) => r.key));
  }, [rows, base]);
  const dirty = changedKeys.size + deleted.length;
  const reset = () => setRows(base.map((r) => ({ ...r, v: { ...r.v } })));

  /** valida; devolve mensagem de erro ou null */
  const validate = (): { msg: string; key?: string } | null => {
    const nc = rows.find((r) => !r.comp);
    if (nc) return { msg: "Escolha a competição da linha nova", key: nc.key };
    const seen = new Set<string>();
    for (const r of rows.filter((x) => x.kind === "manual")) {
      const k = `${r.y}_${r.comp}`;
      if (seen.has(k)) return { msg: `${r.compName ?? "Competição"} ${r.y} aparece duas vezes`, key: r.key };
      seen.add(k);
    }
    for (const r of rows.filter((x) => changedKeys.has(x.key))) {
      const issues = validateSeasonStats({ matches: r.j, minutes: r.min, ...toCols(r.v) });
      if (issues.length) return { msg: `${r.compName ?? "Competição"} (${r.y}): ${issues[0].message}`, key: r.key };
    }
    return null;
  };

  const save = async () => {
    const touched = new Set<number>();
    for (const d of deleted) {
      const { error } = await supabase.from("player_stats").delete().eq("id", d.id!);
      if (error) throw error;
      touched.add(d.y);
    }
    for (const r of rows.filter((x) => changedKeys.has(x.key))) {
      const cols = { player_id: playerId, season_year: r.y, competition_id: r.comp, matches: clampStatValue("matches", r.j), minutes: clampStatValue("minutes", r.min), ...toCols(r.v) };
      if (r.kind === "live") {
        /* correção sobre o ao vivo: a visualização passa a usar esta linha no lugar do ao vivo */
        const { error } = await supabase.from("player_stats").upsert({ ...cols, is_live_correction: true }, { onConflict: "player_id,season_year,competition_id" });
        if (error) throw error;
      } else if (r.isNew || !r.id) {
        const { error } = await supabase.from("player_stats").insert(cols);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("player_stats").update(cols).eq("id", r.id);
        if (error) throw error;
      }
      touched.add(r.y);
      const b = base.find((x) => x.key === r.key);
      if (b && b.y !== r.y) touched.add(b.y);
    }
    if (touched.size) {
      invalidatePlayerSummary(playerId);
      touched.forEach((yr) => recalculatePlayerScores(playerId, yr).catch(console.warn));
      qc.invalidateQueries({ queryKey: ["player-stats", playerId] });
      qc.invalidateQueries({ queryKey: ["public-attribute-scores", playerId] });
    }
  };

  return { rows, setRows, base, comps, loading, dirty, changedKeys, reset, validate, save, reload: load, gk };
}
export type StatsEditorState = ReturnType<typeof useStatsEditor>;

/* ---------- painel ---------- */
export function StatsPanel({ ed, focusKey }: { ed: StatsEditorState; focusKey?: string | null }) {
  const { rows, setRows, base, comps, changedKeys, gk } = ed;
  const groups = gk ? [GK_GROUP, ...OUTFIELD] : OUTFIELD;
  const [sel, setSel] = useState<string | null>(null);
  const [det, setDet] = useState(false);
  const [cbOpen, setCbOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const sdet = useRef<HTMLDivElement>(null);
  const sx = useRef<HTMLDivElement>(null);
  const arm = useArm(3000);

  useEffect(() => { if (focusKey) { setSel(focusKey); setDet(true); } }, [focusKey]);
  const si = rows.findIndex((r) => r.key === (sel ?? rows[0]?.key));
  const s = si > -1 ? rows[si] : null;
  const orig = s ? base.find((b) => b.key === s.key) : null;
  const locked = !!s && s.kind === "live" && !s.unlock;
  const compOf = (id: string | null) => comps.find((c) => c.id === id);

  const update = (fn: (r: SRow) => SRow) => setRows((rs) => rs.map((r, i) => (i === si ? fn(r) : r)));
  const setV = (k: string, n: number) => {
    const v = Math.max(0, Math.min(k === "min" ? 9999 : 999, Math.round(n) || 0));
    update((r) => (k === "j" ? { ...r, j: v } : k === "min" ? { ...r, min: v } : { ...r, v: { ...r.v, [k]: v } }));
  };
  const gv = (r: SRow, k: string) => (k === "j" ? r.j : k === "min" ? r.min : r.v[k] ?? 0);
  const pick = (key: string) => {
    if (s && !s.comp && key !== s.key) { toast("Escolha a competição antes de trocar"); return; }
    setSel(key); setDet(true); setCbOpen(false);
    if (window.innerWidth < 900) window.setTimeout(() => sx.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const addNew = () => {
    if (rows.some((r) => !r.comp)) { toast("Termine a competição nova antes"); return; }
    const key = `new_${Date.now()}`;
    setRows((rs) => [{ key, kind: "manual", y: new Date().getFullYear(), comp: null, compName: null, j: 0, min: 0, v: emptyV(), isNew: true }, ...rs]);
    setSel(key); setDet(true); window.setTimeout(() => { setQ(""); setCbOpen(true); }, 150);
  };
  const removeCur = (el: HTMLElement) => arm(el, () => {
    setRows((rs) => rs.filter((r) => r.key !== s!.key));
    setSel(null); setDet(false); toast("Competição removida — salve para confirmar");
  }, () => toast("Toque de novo para remover esta competição"));
  const undoCur = () => { if (orig) update(() => ({ ...orig, v: { ...orig.v } })); toast("Mudanças desfeitas"); };

  /* resumo por temporada */
  const byYear = useMemo(() => {
    const by: Record<number, { j: number; min: number; g: number; a: number }> = {};
    rows.forEach((r) => { const t = (by[r.y] ||= { j: 0, min: 0, g: 0, a: 0 }); t.j += r.j; t.min += r.min; t.g += r.v.goals; t.a += r.v.assists; });
    return Object.entries(by).sort((a, b) => Number(b[0]) - Number(a[0]));
  }, [rows]);
  const years = [...new Set(rows.map((r) => r.y))].sort((a, b) => b - a);
  const yearOpts = (() => { const y = new Date().getFullYear(); return [y, y - 1, y - 2, y - 3, y - 4]; })();
  const list = comps.filter((c) => { const t = q.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); return !t || (c.display_name || c.name).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().includes(t); });
  const chooseComp = (c: Competition) => { update((r) => ({ ...r, comp: c.id, compName: c.display_name || c.name })); setCbOpen(false); };

  /* clique fora fecha o combobox */
  useEffect(() => {
    if (!cbOpen) return;
    const h = (e: MouseEvent) => { if (!sdet.current?.querySelector("[data-cb]")?.contains(e.target as Node)) setCbOpen(false); };
    document.addEventListener("click", h);
    return () => document.removeEventListener("click", h);
  }, [cbOpen]);

  if (ed.loading) return <div className="nodata"><Ic n="refresh" /><b>Carregando estatísticas…</b></div>;

  const passPct = (v: Record<string, number>) => { const t = v.accurate_passes + v.total_passes; return t ? Math.round((v.accurate_passes / t) * 100) : null; };
  const filled = (g: Group, v: Record<string, number>) => g[4].reduce((n, r) => n + (r[0] === "s" ? (v[r[1]] ? 1 : 0) : r[2].some(([k]) => v[k]) ? 1 : 0), 0);
  const gsum = (gi: number, v: Record<string, number>) => {
    const name = groups[gi][0];
    if (name === "Ataque") return <><b>{v.goals}</b> gols · <b>{v.shots_on_target + v.shots_off + v.shots_blocked}</b> finalizações</>;
    if (name === "Passes") { const pp = passPct(v); return <><b>{v.assists}</b> assist. · passe <b>{pp == null ? "—" : pp + "%"}</b></>; }
    if (name === "Dribles e posse") return <><b>{v.successful_dribbles}/{v.successful_dribbles + v.total_dribbles}</b> dribles certos</>;
    if (name === "Defesa") return <><b>{v.tackles + v.interceptions + v.steals}</b> ações · <b>{v.yellow_cards}</b> amarelos</>;
    return <><b>{v.saves}</b> defesas · <b>{v.clean_sheets}</b> sem sofrer gol</>;
  };

  const bumpEl = (el: HTMLElement) => { const w = el.closest<HTMLElement>(".st3"); if (!w) return; requestAnimationFrame(() => { w.classList.remove("bump"); void w.offsetWidth; w.classList.add("bump"); }); };
  const step = (k: string, label: string, cls = "") => {
    if (!s) return null;
    const v = gv(s, k), o = orig ? gv(orig, k) : 0, chg = v !== o;
    return (
      <div className={`st3 ${cls} ${chg ? "chg" : ""} ${v ? "" : "z"}`} key={k} data-k={k}>
        <div className="st3-h"><span>{label}</span><em>{chg ? `antes ${o}` : ""}</em></div>
        <div className="st3-c">
          <button type="button" className="m" aria-label={`Diminuir ${label}`} disabled={locked || !v} onClick={(e) => { bumpEl(e.currentTarget); setV(k, v - (e.shiftKey ? 10 : 1)); }}><Ic n="minusc" /></button>
          <input className="tab" inputMode="numeric" value={v} aria-label={label} disabled={locked} data-sk={k}
            onFocus={(e) => window.setTimeout(() => e.target.select(), 0)}
            onChange={(e) => setV(k, Number(e.target.value.replace(/\D/g, "").slice(0, 4)) || 0)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setV(k, v + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1)); }
              if (e.key === "Enter") { e.preventDefault(); const all = [...(sdet.current?.querySelectorAll<HTMLInputElement>("[data-sk]") ?? [])]; all[all.indexOf(e.currentTarget) + 1]?.focus(); }
            }} />
          <button type="button" className="p" aria-label={`Aumentar ${label}`} disabled={locked} onClick={(e) => { bumpEl(e.currentTarget); setV(k, v + (e.shiftKey ? 10 : 1)); }}><Ic n="plusc" /></button>
        </div>
      </div>
    );
  };
  const pair = (r: Combo) => {
    if (!s) return null;
    const [, title, parts, plabel, pk] = r, kinds = ["ok", "bad", "mid"];
    const t = parts.reduce((n, [k]) => n + (s.v[k] ?? 0), 0), pc = t ? Math.round(((s.v[pk] ?? 0) / t) * 100) : null;
    return (
      <div className={`pc3 n${parts.length}`} key={title}>
        <div className="pc3-h"><b>{title}</b><span className="pc3-pc tab">{pc == null ? "—" : pc + "%"}</span>
          <small>{plabel.toLowerCase()}{parts.length > 2 && <> · <b className="tab">{t}</b> no total</>}</small></div>
        <div className="pc3-bar">{parts.map(([k], i) => <i key={k} className={kinds[i]} style={{ flex: s.v[k] ?? 0 }} />)}</div>
        <div className="pc3-s">
          {parts.map(([k, l], i) => step(k, `${i === 0 ? "✓" : i === 1 ? "✕" : "◦"} ${l}`, kinds[i]))}
          {parts.length < 3 && <div className="st3 tot"><div className="st3-h"><span>Total</span><em className="auto">auto</em></div><div className="st3-c"><b className="tab">{t}</b></div></div>}
        </div>
      </div>
    );
  };

  const c = s ? compOf(s.comp) : null;
  return (
    <>
      <div className="ex-ph"><span>04</span><div><h2>Estatísticas</h2><p>Escolha uma competição na lista para editar os números.</p></div>
        <button type="button" className="btn g sm" onClick={addNew}><Ic n="plus" />Nova competição</button></div>
      <div className="ex-ssum">
        {byYear.map(([y, t]) => (
          <div className="ex-ss" key={y}><span className="tab">{y}</span>
            {[[t.j, "jogos"], [t.min.toLocaleString("pt-BR"), "minutos"], [t.g, "gols"], [t.a, "assist."]].map(([x, l]) => <b className="tab" key={l as string}>{x}<small>{l}</small></b>)}
          </div>
        ))}
      </div>
      <div className={`ex-s ${det ? "det" : ""}`} ref={sx}>
        <aside className="ex-sl">
          {years.length ? years.map((y) => (
            <div key={y}>
              <p className="ex-sy">{y}</p>
              {rows.filter((r) => r.y === y).map((r) => {
                const cc = compOf(r.comp), chg = changedKeys.has(r.key);
                return (
                  <button key={r.key} type="button" className={`ex-si ${r.key === s?.key ? "on" : ""} ${chg ? "chg" : ""}`} onClick={() => pick(r.key)}>
                    <span className="tier" style={{ ["--c" as string]: cc?.tier ? TIER_COLOR[cc.tier] ?? "#8E8E93" : "#8E8E93" }}>{cc?.tier ?? "?"}</span>
                    <span><b>{r.compName || "Nova competição"}</b>
                      <small>{r.kind === "live" && <><i className="lv"><Ic n="bolt" />Ao vivo</i> · </>}{r.correction && "Corrigido · "}{r.j} {r.j === 1 ? "jogo" : "jogos"} · {r.v.goals}G {r.v.assists}A</small></span>
                    {chg ? <em className="ex-dot on" /> : <Ic n="chev" />}
                  </button>
                );
              })}
            </div>
          )) : <div className="nodata"><Ic n="chart" /><b>Nenhuma competição</b><span>Use “Nova competição”.</span></div>}
        </aside>

        <div className={`ex-sd ${locked ? "locked" : ""}`} ref={sdet}>
          {!s ? (
            <div className="nodata ex-empty"><Ic n="chart" /><b>Escolha uma competição</b><span>ou crie uma nova para começar.</span></div>
          ) : (
            <>
              <button type="button" className="ex-sback" onClick={() => setDet(false)}><Ic n="back" />Competições</button>
              <header className="xd-h">
                <div><small>{s.kind === "live" ? <i className="lv"><Ic n="bolt" />Jogo ao vivo</i> : s.isNew ? "Nova competição" : s.correction ? "Correção do jogo ao vivo" : "Lançamento manual"}</small><h3>{s.compName || "Nova competição"}</h3></div>
                {s.kind === "manual" && <button type="button" className="iconb" aria-label="Remover competição" onClick={(e) => removeCur(e.currentTarget)}><Ic n="trash" /></button>}
              </header>
              {locked && (
                <div className="sx-lock"><Ic n="lock" /><span>Números do <b>Jogo ao vivo</b>. Alterar aqui grava uma correção que substitui o que foi registrado nas partidas.</span>
                  <button type="button" className="btn g sm" onClick={() => update((r) => ({ ...r, unlock: true }))}>Editar mesmo assim</button></div>
              )}
              <section className="xd-top">
                <div className="xd-row">
                  <div className="xd-f"><span className="xd-l">Temporada</span>
                    <div className="yr3" role="radiogroup">
                      {[...new Set([...yearOpts, s.y])].sort((a, b) => b - a).map((y) => (
                        <button key={y} type="button" role="radio" aria-checked={y === s.y} disabled={locked || s.kind === "live"} onClick={() => update((r) => ({ ...r, y }))}>{y}</button>
                      ))}
                    </div>
                  </div>
                  <div className="xd-f xd-cf"><span className="xd-l">Competição <b>*</b></span>
                    <div className="cb3" data-cb>
                      <button type="button" className="cb3-b" aria-haspopup="listbox" aria-expanded={cbOpen} disabled={locked || s.kind === "live"} onClick={() => { setQ(""); setCbOpen((o) => !o); }}>
                        {c ? <><span className="tier" style={{ ["--c" as string]: TIER_COLOR[c.tier ?? ""] ?? "#8E8E93" }}>{c.tier ?? "?"}</span><span className="cb3-n">{c.display_name || c.name}</span><span className="cb3-k">coef. {fmt(c.final_coefficient, 2)}</span></>
                          : s.compName ? <span className="cb3-n">{s.compName}</span> : <span className="cb3-n ph">Escolha a competição</span>}
                        <Ic n="chev" />
                      </button>
                      {cbOpen && (
                        <div className="cb3-p">
                          <label className="cb3-s"><Ic n="search" /><input autoFocus placeholder="Buscar competição…" autoComplete="off" aria-label="Buscar competição" value={q}
                            onChange={(e) => { setQ(e.target.value); setHi(0); }}
                            onKeyDown={(e) => {
                              if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setHi((h) => (h + (e.key === "ArrowDown" ? 1 : -1) + list.length) % Math.max(1, list.length)); }
                              if (e.key === "Enter") { e.preventDefault(); if (list[hi]) chooseComp(list[hi]); }
                              if (e.key === "Escape") { e.preventDefault(); setCbOpen(false); }
                            }} /></label>
                          <div className="cb3-l" role="listbox">
                            {list.length ? list.slice(0, 80).map((x, i) => (
                              <button key={x.id} type="button" role="option" aria-selected={x.id === s.comp} className={i === hi ? "hi" : ""} onClick={() => chooseComp(x)}>
                                <span className="tier" style={{ ["--c" as string]: TIER_COLOR[x.tier ?? ""] ?? "#8E8E93" }}>{x.tier ?? "?"}</span>
                                <span className="cb3-n">{x.display_name || x.name}</span><span className="cb3-k">{x.country}</span><span className="cb3-k">coef. {fmt(x.final_coefficient, 2)}</span>
                                {x.id === s.comp && <Ic n="check" />}
                              </button>
                            )) : <p className="cb3-none">Nenhuma competição encontrada</p>}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div className="xd-row two">{step("j", "Jogos", "big")}{step("min", "Minutos", "big")}</div>
              </section>
              <div className="xd-k3">
                {([["Jogos", s.j, "#F2F2F4"], ["Minutos", s.min.toLocaleString("pt-BR"), "#F2F2F4"], ["Min/jogo", s.j ? Math.round(s.min / s.j) : "—", "#F2F2F4"],
                  ["Gols", s.v.goals, "#FF5A4F"], ["Assist.", s.v.assists, "#FFB340"], ["Finaliz.", s.v.shots_on_target + s.v.shots_off + s.v.shots_blocked, "#FF5A4F"],
                  ["Passe", passPct(s.v) == null ? "—" : passPct(s.v) + "%", "#FFB340"], ["Desarmes", s.v.tackles, "#6E8BFF"]] as [string, number | string, string][]).map(([l, x, cc]) => (
                  <span key={l} style={{ ["--c" as string]: cc }}><b className="tab">{x}</b><small>{l}</small></span>
                ))}
              </div>
              <nav className="xd-jump">
                {groups.map((g, k) => (
                  <button key={g[0]} type="button" style={{ ["--c" as string]: g[1] }} onClick={() => sdet.current?.querySelector(`[data-gp="${k}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                    <Ic n={g[2]} />{g[0]}<em className="tab">{filled(g, s.v)}/{g[4].length}</em>
                  </button>
                ))}
              </nav>
              {groups.map((g, k) => (
                <section className="xg3" key={g[0]} data-gp={k} style={{ ["--c" as string]: g[1] }}>
                  <header className="xg3-h"><span className="xg3-i"><Ic n={g[2]} /></span><div><h4>{g[0]}</h4><p>{g[3]}</p></div><span className="xg3-s">{gsum(k, s.v)}</span></header>
                  <div className="xg3-b">{g[4].map((r) => (r[0] === "s" ? step(r[1], r[2]) : pair(r)))}</div>
                </section>
              ))}
              {orig && <div className="xd-foot"><button type="button" className="lnk" onClick={undoCur}><Ic n="refresh" />Desfazer mudanças nesta competição</button></div>}
            </>
          )}
        </div>
      </div>
    </>
  );
}

