import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/authContext";
import { Ic } from "../../icons";
import { D, Line, MES, NoData, Sh, Sheet, dBR, dLong, money, moneyFull, todayISO, useArm } from "../shared";
import { useMarketHistory } from "../AthleteProfile";
import type { Athlete } from "../types";
import { sqlNull } from "@/lib/rpcArgs";

/* ---------- Valor de mercado ---------- */
type Entry = { id: string; value: number; currency: string; note: string | null; source: string | null; recorded_at: string };
const digits = (s: string) => s.replace(/\D/g, "");
const groupNum = (s: string) => { const n = digits(s); return n ? Number(n).toLocaleString("pt-BR") : ""; };

export function MarketTab({ p, onChange }: { p: Athlete; onChange: () => void }) {
  const { isAdmin, isScout } = useAuth();
  const canEdit = isAdmin || isScout;
  const qc = useQueryClient();
  const { data: h = [], isLoading } = useMarketHistory(p.id);
  const [val, setVal] = useState("");
  const [saving, setSaving] = useState(false);
  const [edit, setEdit] = useState<Entry | null>(null);
  const arm = useArm(3000);

  const refresh = async () => {
    await supabase.rpc("recalculate_player_market_value_summary", { p_player_id: p.id });
    await qc.invalidateQueries({ queryKey: ["player-market-value-history", p.id] });
    onChange();
  };
  const add = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget), form = e.currentTarget;
    const v = Number(digits(String(fd.get("v") ?? "")));
    if (!v) { toast.error("Informe um valor válido"); return; }
    setSaving(true);
    const { error } = await supabase.rpc("update_player_market_value", {
      p_player_id: p.id, p_value: v, p_currency: String(fd.get("cur")),
      p_note: sqlNull(String(fd.get("n") || "") || null), p_source: sqlNull(String(fd.get("src") || "") || null),
      p_recorded_at: new Date(String(fd.get("d"))).toISOString(),
    });
    setSaving(false);
    if (error) { toast.error("Erro ao salvar", { description: error.message }); return; }
    toast.success("Valor registrado");
    form.reset(); setVal("");
    refresh();
  };
  const saveEdit = async (fd: FormData) => {
    if (!edit) return;
    const v = Number(digits(String(fd.get("v") ?? "")));
    if (!v) { toast.error("Informe um valor válido"); return; }
    setSaving(true);
    const { error } = await supabase.from("player_market_value_history").update({
      value: v, currency: String(fd.get("cur")), recorded_at: new Date(String(fd.get("d"))).toISOString(),
      note: String(fd.get("n") || "") || null, source: String(fd.get("src") || "") || null,
    }).eq("id", edit.id);
    setSaving(false);
    if (error) { toast.error("Erro ao editar", { description: error.message }); return; }
    toast.success("Registro atualizado");
    setEdit(null); refresh();
  };
  const remove = async (x: Entry) => {
    const { error } = await supabase.from("player_market_value_history").update({ deleted_at: new Date().toISOString() }).eq("id", x.id);
    if (error) { toast.error("Erro ao excluir", { description: error.message }); return; }
    toast.success("Registro excluído");
    refresh();
  };

  if (isLoading) return <NoData t="Carregando valores…" />;
  const last = h[h.length - 1], prev = h[h.length - 2];
  const max = h.reduce<Entry | null>((b, x) => (!b || x.value > b.value ? x : b), null);
  const trend = last && prev ? (last.value > prev.value ? ["Subindo", "var(--green)", "up"] : last.value < prev.value ? ["Caindo", "var(--red)", "down"] : ["Estável", "var(--l2)", null]) : null;

  return (
    <>
      <div className="pf-kpis k3">
        <div className="pf-k big"><small>Valor atual</small><span className="tab">{last ? money(last.value, last.currency) : "—"}</span>
          {trend && <em className="trend" style={{ color: trend[1] as string }}>{trend[2] ? <Ic n={trend[2]} /> : "—"} {trend[0]}</em>}</div>
        <div className="pf-k big"><small>Valor máximo</small><span className="tab" style={{ color: "var(--orange)" }}>{max ? money(max.value, max.currency) : "—"}</span>{max && <em>{dLong(max.recorded_at)}</em>}</div>
        <div className="pf-k big"><small>Última atualização</small><span className="tab" style={{ fontSize: "clamp(26px,2.4vw,36px)" }}>{last ? dLong(last.recorded_at) : "—"}</span>{last && <em>{last.source || "Sem fonte"}</em>}</div>
      </div>
      <div className={`${canEdit ? "pf-g2r" : ""} mt`}>
        {canEdit && (
          <form className="card pad mk-f" onSubmit={add}>
            <div className="ch"><h2>Atualizar valor</h2></div>
            <label className="fl"><span>Valor</span>
              <div className="money">
                <select className="inp" name="cur" aria-label="Moeda" defaultValue={p.market_value_currency ?? "EUR"}><option value="EUR">€ EUR</option><option value="BRL">R$ BRL</option><option value="USD">US$ USD</option></select>
                <input className="inp" name="v" inputMode="numeric" placeholder="1.000.000" required value={val} onChange={(e) => setVal(groupNum(e.target.value))} />
              </div>
            </label>
            <label className="fl"><span>Data</span><input className="inp" type="date" name="d" defaultValue={todayISO()} required /></label>
            <label className="fl"><span>Fonte <i>opcional</i></span><input className="inp" name="src" placeholder="Transfermarkt, scout…" list="mk-srcs" />
              <datalist id="mk-srcs"><option>Transfermarkt</option><option>Scout M3</option><option>Proposta recebida</option></datalist></label>
            <label className="fl"><span>Nota <i>opcional</i></span><textarea className="inp" name="n" rows={2} placeholder="Observações sobre a atualização" /></label>
            <button className="btn r" type="submit" disabled={saving}><Ic n="check" />{saving ? "Salvando…" : "Salvar valor"}</button>
          </form>
        )}
        <div className="card pad">
          <div className="ch"><h2>Evolução do valor</h2><span className="pill">{h.length} {h.length === 1 ? "registro" : "registros"}</span></div>
          {h.length ? (
            <Line vals={h.map((x) => x.value)} labels={h.map((x) => { const d = D(x.recorded_at); return MES[d.getMonth()] + " " + String(d.getFullYear()).slice(2); })}
              c="#FF6B3D" h={300} min={0} fmtY={(v) => money(v, last?.currency)} aria="Evolução do valor de mercado" />
          ) : <NoData t="Sem registros ainda" sub={canEdit ? "Use o formulário para registrar o primeiro valor." : undefined} />}
        </div>
      </div>

      <Sh n={1} t="Histórico de valores" />
      <div className="card">
        <div className="mh">
          {h.length ? h.slice().reverse().map((x, i) => (
            <div className="mh-r" key={x.id}>
              <span className="mh-d">{dBR(x.recorded_at)}{i === 0 && <em>Atual</em>}</span>
              <b className="tab" style={i === 0 ? { color: "var(--orange)" } : undefined}>{moneyFull(x.value, x.currency)}</b>
              <span className="mh-c">{x.currency}</span>
              <span className="mh-s">{x.source || "—"}</span>
              <span className="mh-n">{x.note || "—"}</span>
              {canEdit && (
                <span style={{ display: "flex", gap: 6 }}>
                  <button className="iconb" type="button" aria-label={`Editar registro de ${dBR(x.recorded_at)}`} onClick={() => setEdit(x)}><Ic n="edit" /></button>
                  <button className="iconb" type="button" aria-label={`Excluir registro de ${dBR(x.recorded_at)}`}
                    onClick={(e) => arm(e.currentTarget, () => remove(x), () => toast("Toque de novo para excluir"))}><Ic n="trash" /></button>
                </span>
              )}
            </div>
          )) : <div className="nodata" style={{ margin: 16 }}>Nenhum registro.</div>}
        </div>
      </div>

      <Sheet open={!!edit} title="Editar registro" sub={p.full_name} onClose={() => setEdit(null)} onSubmit={saveEdit} saving={saving}>
        {edit && (
          <>
            <label className="fl"><span>Valor</span>
              <div className="money">
                <select className="inp" name="cur" defaultValue={edit.currency}><option value="EUR">€ EUR</option><option value="BRL">R$ BRL</option><option value="USD">US$ USD</option></select>
                <input className="inp" name="v" inputMode="numeric" required defaultValue={Math.round(edit.value).toLocaleString("pt-BR")} onInput={(e) => { e.currentTarget.value = groupNum(e.currentTarget.value); }} />
              </div>
            </label>
            <label className="fl"><span>Data</span><input className="inp" type="date" name="d" required defaultValue={edit.recorded_at.slice(0, 10)} /></label>
            <label className="fl"><span>Fonte</span><input className="inp" name="src" defaultValue={edit.source ?? ""} list="mk-srcs" /></label>
            <label className="fl"><span>Nota</span><textarea className="inp" name="n" rows={2} defaultValue={edit.note ?? ""} /></label>
          </>
        )}
      </Sheet>
    </>
  );
}
