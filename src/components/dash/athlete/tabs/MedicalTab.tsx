import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Ic } from "../../icons";
import { D, MES, NoData, Sh, Sheet, days, dLong, todayISO, useArm } from "../shared";
import type { Athlete } from "../types";

/* ---------- Médico ---------- */
interface Injury { id: string; injury_type: string; start_date: string; return_date: string | null; severity: string; notes: string | null }
/* uma chave canônica por status (a mesma que o painel anterior gravava) + sinônimos antigos */
const MEDST = {
  apto: ["Apto para atividade", "Liberado para treinos e competições", "#30D158", "check"],
  retorno_progressivo: ["Em transição", "Retorno gradual, carga controlada", "#FFD60A", "pulse"],
  em_recuperacao: ["Em tratamento", "Fisioterapia e acompanhamento médico", "#FF9F0A", "medic"],
  lesionado: ["Lesionado", "Fora de treinos e jogos", "#FF3B30", "warn"],
} as const;
type StK = keyof typeof MEDST;
const SYN: Record<string, StK> = {
  apto: "apto", fit: "apto", transition: "retorno_progressivo", transicao: "retorno_progressivo", retorno_progressivo: "retorno_progressivo",
  recovering: "em_recuperacao", em_recuperacao: "em_recuperacao", injured: "lesionado", lesionado: "lesionado",
};
const SEV: Record<string, [string, string]> = {
  leve: ["Leve", "var(--green)"], mild: ["Leve", "var(--green)"],
  media: ["Moderada", "var(--orange)"], "média": ["Moderada", "var(--orange)"], medium: ["Moderada", "var(--orange)"],
  grave: ["Grave", "var(--red)"], severe: ["Grave", "var(--red)"],
};
const sev = (s: string) => SEV[s?.toLowerCase()] ?? ["Leve", "var(--green)"];
const COMMON = ["Distensão muscular", "Entorse de tornozelo", "Lesão no joelho", "Contusão", "Fratura", "Tendinite", "Pubalgia", "Lesão no ombro", "Lombalgia", "Fadiga muscular"];
const span = (a: string, b: string | null) => {
  const d = days(a, b ?? todayISO());
  return d >= 14 ? `${Math.round(d / 7)} semanas` : `${d} ${d === 1 ? "dia" : "dias"}`;
};
/* observações: cada entrada "dd/mm/aaaa · texto", separadas por linha em branco */
const parseObs = (s: string | null) => (s ?? "").split(/\n{2,}/).map((t) => t.trim()).filter(Boolean).map((t) => {
  const m = t.match(/^(\d{2}\/\d{2}\/\d{4}) · ([\s\S]*)$/);
  return m ? [m[1], m[2]] : ["", t];
});

export function MedicalTab({ p, canEdit, onChange }: { p: Athlete; canEdit: boolean; onChange: () => void }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Injury | "new" | null>(null);
  const [saving, setSaving] = useState(false);
  const [obs, setObs] = useState("");
  const arm = useArm(3000);
  const { data: inj = [], isLoading } = useQuery({
    queryKey: ["player-injuries", p.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("player_injuries").select("*").eq("player_id", p.id).order("start_date", { ascending: false });
      if (error) throw error;
      return data as Injury[];
    },
  });
  const reload = () => qc.invalidateQueries({ queryKey: ["player-injuries", p.id] });
  const stKey: StK = SYN[(p.physical_status ?? "apto").toLowerCase()] ?? "apto";
  const S = MEDST[stKey];

  const setStatus = async (k: StK) => {
    if (k === stKey) return;
    const { error } = await supabase.from("players").update({ physical_status: k }).eq("id", p.id);
    if (error) { toast.error("Erro ao atualizar status"); return; }
    toast.success(`Status atualizado: ${MEDST[k][0]}`);
    onChange();
  };
  const saveInjury = async (fd: FormData) => {
    const payload = {
      player_id: p.id, injury_type: String(fd.get("t") ?? "").trim(), severity: String(fd.get("sev") ?? "leve"),
      start_date: String(fd.get("a") ?? ""), return_date: String(fd.get("b") || "") || null, notes: String(fd.get("n") || "") || null,
    };
    if (!payload.injury_type) { toast.error("Informe o tipo de lesão"); return; }
    if (!payload.start_date) { toast.error("Informe a data de início"); return; }
    setSaving(true);
    const { error } = edit && edit !== "new"
      ? await supabase.from("player_injuries").update(payload).eq("id", edit.id)
      : await supabase.from("player_injuries").insert(payload);
    setSaving(false);
    if (error) { toast.error("Erro ao salvar lesão"); return; }
    toast.success(edit === "new" ? "Lesão registrada" : "Lesão atualizada");
    setEdit(null); reload();
  };
  const removeInjury = async (x: Injury) => {
    const { error } = await supabase.from("player_injuries").delete().eq("id", x.id);
    if (error) { toast.error("Erro ao remover lesão"); return; }
    toast.success("Lesão removida"); reload();
  };
  const addObs = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = obs.trim();
    if (!t) return;
    const entry = `${new Date().toLocaleDateString("pt-BR")} · ${t}`;
    const next = [entry, p.medical_notes?.trim()].filter(Boolean).join("\n\n");
    const { error } = await supabase.from("players").update({ medical_notes: next }).eq("id", p.id);
    if (error) { toast.error("Erro ao salvar observação"); return; }
    toast.success("Observação adicionada");
    setObs(""); onChange();
  };

  const y = new Date().getFullYear();
  const Y0 = new Date(y, 0, 1).getTime(), Y1 = new Date(y, 11, 31).getTime();
  const pos = (s: string) => Math.max(0, Math.min(100, ((D(s).getTime() - Y0) / (Y1 - Y0)) * 100));
  const thisYear = inj.filter((x) => (x.return_date ?? todayISO()) >= `${y}-01-01` && x.start_date <= `${y}-12-31`);
  const out = thisYear.reduce((s, x) => {
    const a = x.start_date < `${y}-01-01` ? `${y}-01-01` : x.start_date, b = x.return_date ?? todayISO();
    return s + Math.max(0, days(a, b > todayISO() ? todayISO() : b));
  }, 0);
  const cur = edit && edit !== "new" ? edit : null;
  const notes = parseObs(p.medical_notes);

  return (
    <>
      <Sh n={1} t="Status físico atual" />
      <div className="card med-s" style={{ ["--c" as string]: S[2] }}>
        <span className="med-i"><Ic n={S[3]} /></span>
        <div><b>{S[0]}</b><p>{S[1]}</p></div>
        {canEdit && (
          <div className="med-pick" role="radiogroup" aria-label="Alterar status">
            {(Object.keys(MEDST) as StK[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={k === stKey} style={{ ["--c" as string]: MEDST[k][2] }} onClick={() => setStatus(k)}><i />{MEDST[k][0]}</button>
            ))}
          </div>
        )}
      </div>

      <Sh n={2} t="Histórico de lesões">
        {canEdit && <button className="btn g sm" type="button" onClick={() => setEdit("new")}><Ic n="plus" />Registrar lesão</button>}
      </Sh>
      <div className="card pad">
        <div className="ch"><h2>Linha do tempo {y}</h2><span className="pf-sub"><b>{out}</b> {out === 1 ? "dia afastado" : "dias afastado"} no ano · {thisYear.length} {thisYear.length === 1 ? "lesão" : "lesões"}</span></div>
        <div className="yt">
          <div className="yt-m">{MES.map((x) => <span key={x}>{x}</span>)}</div>
          <div className="yt-b">
            {thisYear.map((x) => {
              const a = pos(x.start_date), b = pos(x.return_date ?? todayISO());
              return <i key={x.id} style={{ left: `${a}%`, width: `max(6px,${(b - a).toFixed(2)}%)`, background: sev(x.severity)[1] }} title={`${x.injury_type} · ${dLong(x.start_date)} → ${x.return_date ? dLong(x.return_date) : "em aberto"}`} />;
            })}
            <span className="yt-now" style={{ left: `${pos(todayISO())}%` }}><em>hoje</em></span>
          </div>
        </div>
      </div>
      <div className="inj">
        {isLoading ? <NoData t="Carregando…" /> : inj.length ? inj.map((x) => {
          const [sl, sc] = sev(x.severity);
          return (
            <article className="card inj-c" key={x.id} style={{ ["--c" as string]: sc }}>
              <header>
                <h3>{x.injury_type}</h3><span className="pill c" style={{ ["--c" as string]: "inherit" }}>{sl}</span><span className="sp" />
                {canEdit && <>
                  <button className="iconb" type="button" aria-label="Editar" onClick={() => setEdit(x)}><Ic n="edit" /></button>
                  <button className="iconb" type="button" aria-label="Excluir" onClick={(e) => arm(e.currentTarget, () => removeInjury(x), () => toast("Toque de novo para excluir"))}><Ic n="trash" /></button>
                </>}
              </header>
              <div className="inj-g">
                <div><small>Início</small><b>{dLong(x.start_date)}</b></div>
                <div><small>Retorno</small><b>{x.return_date ? dLong(x.return_date) : "Em aberto"}</b></div>
                <div><small>Afastamento</small><b>{span(x.start_date, x.return_date)}</b></div>
              </div>
              {x.notes && <details className="inj-n" open={x.notes.length < 180}><summary>Relato clínico</summary><p>{x.notes}</p></details>}
            </article>
          );
        }) : <NoData t="Nenhuma lesão registrada" />}
      </div>

      <Sh n={3} t="Observações médicas" />
      <div className="card pad mobs">
        {canEdit && (
          <form onSubmit={addObs}>
            <textarea className="inp" rows={2} placeholder="Escreva uma observação médica…" required value={obs} onChange={(e) => setObs(e.target.value)} />
            <button className="btn g" type="submit"><Ic n="plus" />Adicionar</button>
          </form>
        )}
        <ul>
          {notes.length ? notes.map(([d, t], i) => <li key={i}>{d && <small>{d}</small>}<p>{t}</p></li>) : <li className="none">Nenhuma observação registrada.</li>}
        </ul>
      </div>

      <Sheet open={!!edit} title={cur ? "Editar lesão" : "Registrar lesão"} sub={p.full_name} onClose={() => setEdit(null)} onSubmit={saveInjury} saving={saving}>
        <label className="fl"><span>Tipo de lesão</span>
          <input className="inp" name="t" required defaultValue={cur?.injury_type ?? ""} placeholder="Ex.: Estiramento, Entorse, Contusão" list="injt" />
          <datalist id="injt">{COMMON.map((c) => <option key={c}>{c}</option>)}</datalist>
        </label>
        <div className="fl"><span>Gravidade</span>
          <div className="sevp">
            {([["leve", "Leve", "var(--green)"], ["media", "Moderada", "var(--orange)"], ["grave", "Grave", "var(--red)"]] as const).map(([v, l, c]) => (
              <label key={v} style={{ ["--c" as string]: c }}>
                <input type="radio" name="sev" value={v} defaultChecked={(cur ? sev(cur.severity)[0] : "Leve") === l} /><span>{l}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="f2">
          <label className="fl"><span>Início</span><input className="inp" type="date" name="a" required defaultValue={cur?.start_date ?? todayISO()} /></label>
          <label className="fl"><span>Retorno previsto <i>opcional</i></span><input className="inp" type="date" name="b" defaultValue={cur?.return_date ?? ""} /></label>
        </div>
        <label className="fl"><span>Relato clínico</span><textarea className="inp" name="n" rows={4} defaultValue={cur?.notes ?? ""} placeholder="Como aconteceu, conduta, medicação…" /></label>
      </Sheet>
    </>
  );
}
