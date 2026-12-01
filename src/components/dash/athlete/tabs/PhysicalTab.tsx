import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/authContext";
import { getEliteBenchmark } from "@/lib/physicalBenchmarks";
import { Ic } from "../../icons";
import { Bar, fmt } from "../../ui";
import { Line, NoData, Radar, Sh, Sheet, dBR, todayISO } from "../shared";
import type { Athlete } from "../types";

/* ---------- Físico ---------- */
interface Rec {
  id: string; recorded_at: string; height: number | null; weight: number | null; body_fat_percentage: number | null;
  muscle_mass: number | null; max_speed: number | null; sprint_30m: number | null; vo2_max: number | null; notes: string | null;
}
type MK = "weight" | "body_fat_percentage" | "muscle_mass" | "max_speed" | "sprint_30m" | "vo2_max" | "height";
const SERIES: Record<MK, [string, string, string, number]> = {
  weight: ["Peso", "kg", "#0A84FF", 1], body_fat_percentage: ["% Gordura", "%", "#FF375F", 1], muscle_mass: ["Massa muscular", "kg", "#30D158", 1],
  max_speed: ["Vel. máx.", "km/h", "#FFD60A", 1], sprint_30m: ["Sprint 30 m", "s", "#BF5AF2", 2], vo2_max: ["VO2 máx.", "ml/kg/min", "#64D2FF", 1], height: ["Altura", "cm", "#FF9F0A", 0],
};
/* faixas (mesmas do painel anterior) */
const RANGES: Record<string, { idealLow: number; idealHigh: number }> = {
  height: { idealLow: 170, idealHigh: 190 }, weight: { idealLow: 65, idealHigh: 85 }, wingspan: { idealLow: 175, idealHigh: 200 },
  body_fat_percentage: { idealLow: 8, idealHigh: 15 }, muscle_mass: { idealLow: 35, idealHigh: 55 }, bmi: { idealLow: 20, idealHigh: 24 },
  max_speed: { idealLow: 30, idealHigh: 35 }, sprint_30m: { idealLow: 3.8, idealHigh: 4.3 }, vo2_max: { idealLow: 50, idealHigh: 65 },
};
const status = (v: number, k: string) => { const r = RANGES[k]; if (!r) return "Ideal"; return v < r.idealLow ? "Baixo" : v <= r.idealHigh ? "Ideal" : "Alto"; };
const AXES = [
  { key: "max_speed", label: "Velocidade", elite: 36, inverse: false, rangeMax: 40, unit: " km/h", d: 1 },
  { key: "sprint_30m", label: "Sprint", elite: 3.9, inverse: true, rangeMax: 5.0, unit: " s", d: 2 },
  { key: "vo2_max", label: "VO2 máx.", elite: 65, inverse: false, rangeMax: 75, unit: "", d: 1 },
  { key: "body_fat_percentage", label: "% Gordura", elite: 10, inverse: true, rangeMax: 25, unit: "%", d: 1 },
  { key: "muscle_mass", label: "Massa musc.", elite: 45, inverse: false, rangeMax: 70, unit: " kg", d: 1 },
];
const normalize = (v: number, a: (typeof AXES)[number]) =>
  Math.round(Math.max(0, Math.min(100, a.inverse ? ((a.rangeMax - v) / (a.rangeMax - a.elite)) * 100 : (v / a.elite) * 100)));

export function PhysicalTab({ p }: { p: Athlete }) {
  const qc = useQueryClient();
  const { user, isAdmin, isScout } = useAuth();
  const canEdit = isAdmin || isScout;
  const bench = getEliteBenchmark(p.position);
  const [metric, setMetric] = useState<MK>("weight");
  const [dlg, setDlg] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: hist = [], isLoading } = useQuery({
    queryKey: ["player-physical-history", p.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("player_physical_history").select("*").eq("player_id", p.id).order("recorded_at", { ascending: true });
      if (error) throw error;
      return data as unknown as Rec[];
    },
  });
  /* cada métrica usa o último valor registrado nela (uma avaliação pode ter só parte dos campos) */
  const latest = (k: keyof Rec) => { for (let i = hist.length - 1; i >= 0; i--) { const v = hist[i][k]; if (v != null) return v as number; } return null; };
  const R = {
    height: latest("height") ?? p.height, weight: latest("weight") ?? p.weight, wingspan: p.wingspan,
    body_fat_percentage: latest("body_fat_percentage") ?? p.body_fat_percentage, muscle_mass: latest("muscle_mass") ?? p.muscle_mass,
    max_speed: latest("max_speed") ?? p.max_speed, sprint_30m: latest("sprint_30m") ?? p.sprint_30m, vo2_max: latest("vo2_max") ?? p.vo2_max,
  } as Record<string, number | null>;
  const bmi = R.weight && R.height ? R.weight / (R.height / 100) ** 2 : null;
  const axes = AXES.map((a) => (a.key === "body_fat_percentage" ? { ...a, elite: bench.gordura } : a));
  const anyData = Object.values(R).some((v) => v != null) || hist.length > 0;
  const lastEval = hist.length ? hist[hist.length - 1].recorded_at : p.last_physical_evaluation;

  const save = async (fd: FormData) => {
    if (!user) { toast.error("É necessário estar autenticado"); return; }
    const num = (k: string) => { const s = String(fd.get(k) ?? "").replace(",", ".").trim(); const n = parseFloat(s); return s && !isNaN(n) ? n : null; };
    const row = { height: num("height"), weight: num("weight"), body_fat_percentage: num("body_fat_percentage"), muscle_mass: num("muscle_mass"), max_speed: num("max_speed"), sprint_30m: num("sprint_30m"), vo2_max: num("vo2_max") };
    if (Object.values(row).every((v) => v == null)) { toast.error("Preencha ao menos um campo de medida"); return; }
    setSaving(true);
    const { error } = await supabase.from("player_physical_history").insert({
      player_id: p.id, recorded_at: String(fd.get("d")), ...row, height: row.height != null ? Math.round(row.height) : null,
      notes: String(fd.get("notes") || "") || null, created_by: user.id,
    });
    setSaving(false);
    if (error) { toast.error(error.code === "23505" ? "Já existe um registro para esta data" : "Erro ao salvar avaliação"); return; }
    toast.success("Avaliação física registrada");
    qc.invalidateQueries({ queryKey: ["player-physical-history", p.id] });
    qc.invalidateQueries({ queryKey: ["latest-physical-evaluation", p.id] });
    setDlg(false);
  };

  const addBtn = canEdit ? <button className="btn g sm" type="button" onClick={() => setDlg(true)}><Ic n="plus" />Adicionar dados</button> : null;
  const dialog = (
    <Sheet open={dlg} title="Nova avaliação física" sub={p.full_name} onClose={() => setDlg(false)} onSubmit={save} saving={saving}>
      <label className="fl"><span>Data</span><input className="inp" type="date" name="d" defaultValue={todayISO()} required /></label>
      <div className="f2">
        {([["height", "Altura (cm)", R.height], ["weight", "Peso (kg)"], ["body_fat_percentage", "% Gordura"], ["muscle_mass", "Massa muscular (kg)"], ["max_speed", "Vel. máx. (km/h)"], ["sprint_30m", "Sprint 30 m (s)"], ["vo2_max", "VO2 máx."]] as [string, string, number?][]).map(([k, l, dv]) => (
          <label className="fl" key={k}><span>{l}</span><input className="inp" name={k} inputMode="decimal" placeholder="—" defaultValue={dv != null ? String(dv) : ""} /></label>
        ))}
      </div>
      <label className="fl"><span>Observações</span><textarea className="inp" name="notes" rows={2} placeholder="Condições da avaliação, equipamento…" /></label>
    </Sheet>
  );

  if (isLoading) return <NoData t="Carregando avaliações…" />;
  if (!anyData) return <><Sh n={1} t="Físico" /><NoData t="Nenhuma avaliação física" sub="Registre a primeira avaliação para acompanhar a evolução.">{addBtn}</NoData>{dialog}</>;

  const avail = (Object.keys(SERIES) as MK[]).filter((k) => hist.some((r) => r[k] != null));
  const cur = avail.includes(metric) ? metric : avail[0];
  const serie = cur ? hist.filter((r) => r[cur] != null) : [];
  const card = (k: string, l: string, v: number | null, u: string, elite?: number, inv?: boolean, d = 1) => {
    if (v == null) return (
      <div className="card pad phc" key={k}><small>{l}</small><p className="nc">Dado não coletado</p>{canEdit && <button className="lnk" type="button" onClick={() => setDlg(true)}>+ Coletar</button>}</div>
    );
    const st = status(v, k), ok = st === "Ideal";
    const ratio = elite ? (inv ? Math.min(1, elite / v) : Math.min(1, v / elite)) * 0.9 : 0.5;
    return (
      <div className="card pad phc" key={k}>
        <div className="phc-h"><small>{l}</small><span className="pill c" style={{ ["--c" as string]: ok ? "var(--green)" : st === "Baixo" ? "var(--orange)" : "var(--red)" }}>{st}</span></div>
        <b className="tab">{fmt(v, d).replace(/,0+$/, "")}<span>{u}</span></b>
        <Bar w={ratio} c={ok ? "var(--green)" : "var(--red)"} />
        {elite != null && <p>Elite: <b>{fmt(elite, d).replace(/,0+$/, "")}{u}</b></p>}
      </div>
    );
  };

  return (
    <>
      <Sh n={1} t="Evolução física">{addBtn}</Sh>
      <div className="card pad">
        {cur ? (
          <>
            <div className="phy-t" role="group" aria-label="Métrica">
              {avail.map((k) => <button key={k} type="button" aria-pressed={k === cur} style={{ ["--c" as string]: SERIES[k][2] }} onClick={() => setMetric(k)}><i />{SERIES[k][0]}</button>)}
            </div>
            <div className="phy-c">
              <Line key={cur} vals={serie.map((r) => r[cur] as number)} labels={serie.map((r) => dBR(r.recorded_at).slice(0, 5))} c={SERIES[cur][2]} h={260} aria={SERIES[cur][0]} fmtY={(v) => fmt(v, SERIES[cur][3])} />
            </div>
            {(() => {
              const s = serie.map((r) => r[cur] as number), dd = s[s.length - 1] - s[0];
              return <p className="phy-n">{SERIES[cur][0]} · atual <b>{fmt(s[s.length - 1], SERIES[cur][3])} {SERIES[cur][1]}</b>{s.length > 1 && <> · variação <b style={{ color: dd >= 0 ? "var(--green)" : "var(--orange)" }}>{dd >= 0 ? "+" : ""}{fmt(dd, SERIES[cur][3])}</b> desde {dBR(serie[0].recorded_at).slice(0, 5)}</>}</p>;
            })()}
          </>
        ) : <NoData t="Sem histórico de avaliações" sub="Os valores abaixo vêm do cadastro do atleta." />}
      </div>

      <Sh n={2} t="Performance vs elite"><span className="pill c" style={{ ["--c" as string]: "var(--red)" }}>Benchmark: {bench.label}</span></Sh>
      <div className="card pad pf-g2 vs">
        <div>
          <Radar vals={axes.map((a) => (R[a.key] == null ? null : normalize(R[a.key] as number, a)))} labels={axes.map((a) => a.label)} c="#30D158"
            refVals={axes.map(() => 100)} raw={axes.map((a) => (R[a.key] == null ? "" : fmt(R[a.key] as number, a.d) + a.unit))} aria="Atleta vs elite" />
          <div className="vs-leg"><span><i className="d" />Benchmark elite</span><span><i />Atleta</span></div>
        </div>
        <ul className="vs-l">
          {axes.map((a) => {
            const v = R[a.key];
            if (v == null) return <li key={a.key}><span>{a.label}</span><em>sem dado</em></li>;
            const r = a.inverse ? a.elite / v : v / a.elite;
            return <li key={a.key}><span>{a.label}</span><b className="tab">{fmt(v, a.d)}{a.unit}</b><small>elite {fmt(a.elite, a.d)}{a.unit}</small><Bar w={r} c={r > 0.92 ? "var(--green)" : "var(--orange)"} /></li>;
          })}
        </ul>
      </div>

      <Sh n={3} t="Medidas corporais" />
      <div className="pf-g3">
        {card("height", "Altura", R.height, "cm", bench.altura, false, 0)}
        {card("weight", "Peso", R.weight, "kg", bench.peso)}
        {card("wingspan", "Envergadura", R.wingspan, "cm", undefined, false, 0)}
      </div>
      <Sh n={4} t="Composição corporal" />
      <div className="pf-g3">
        {card("body_fat_percentage", "% Gordura", R.body_fat_percentage, "%", bench.gordura, true)}
        {card("muscle_mass", "Massa muscular", R.muscle_mass, "kg", 45)}
        {card("bmi", "IMC", bmi, "", bench.imc, true)}
      </div>
      <Sh n={5} t="Performance" />
      <div className="pf-g3">
        {card("max_speed", "Velocidade máx.", R.max_speed, "km/h", 36)}
        {card("sprint_30m", "Sprint 30 m", R.sprint_30m, "s", 3.9, true, 2)}
        {card("vo2_max", "VO2 máx.", R.vo2_max, "ml/kg/min", 65)}
      </div>
      {lastEval && <p className="pf-foot">Última avaliação: {dBR(lastEval)}</p>}
      {dialog}
    </>
  );
}
