import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/authContext";
import { resolveCurrentContract } from "@/lib/currentContract";
import { EditContractModal } from "@/components/players/sections/EditContractModal";
import { AddContractModal } from "@/components/players/sections/AddContractModal";
import { Ic } from "../../icons";
import { D, Kv, MES, NoData, Sh, Sheet, clamp, dBR, dLong } from "../shared";
import { STATUS_LABEL } from "../AthleteProfile";
import type { Athlete } from "../types";

/* ---------- Contrato ---------- */
interface ContractRecord {
  id: string; club_name: string; club_country: string | null; club_logo_url: string | null; contract_type: string;
  start_date: string; end_date: string | null; salary_info: string | null; transfer_fee: string | null;
  termination_fee: string | null; termination_fee_international: string | null; updated_at: string; notes: string | null;
  is_current: boolean | null; is_archived: boolean | null; sort_order: number | null; contract_file_url: string | null;
}
const TYPE: Record<string, [string, string]> = {
  permanent: ["Definitivo", "var(--green)"], loan: ["Empréstimo", "var(--blue)"], youth: ["Base/Formação", "var(--purple)"],
};
const typeOf = (t: string) => TYPE[t?.toLowerCase()] ?? [t || "Definitivo", "var(--l2)"];
const monthY = (s: string | null) => { if (!s) return "atual"; const d = D(s); return `${MES[d.getMonth()]} ${d.getFullYear()}`; };
const left = (end: string) => Math.ceil((D(end).getTime() - Date.now()) / 864e5);
const prog = (s: string, e: string) => clamp((Date.now() - D(s).getTime()) / (D(e).getTime() - D(s).getTime()), 0, 1);
const latestBy = (rows: ContractRecord[], k: "termination_fee" | "termination_fee_international") => {
  const w = rows.filter((c) => c[k]);
  return w.length ? w.reduce((a, b) => (new Date(b.updated_at) > new Date(a.updated_at) ? b : a))[k] : null;
};

export function ContractTab({ p, onChange }: { p: Athlete; onChange: () => void }) {
  const qc = useQueryClient();
  const { isAdmin, isScout } = useAuth();
  const canEdit = isAdmin || isScout;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ContractRecord | null>(null);
  const [m3Open, setM3Open] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reordering, setReordering] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data: raw = [], isLoading } = useQuery({
    queryKey: ["player-contract-history", p.id],
    queryFn: async () => {
      const { data, error } = await supabase.from("player_contract_history").select("*").eq("player_id", p.id).eq("is_archived", false);
      if (error) throw error;
      return (data ?? []) as unknown as ContractRecord[];
    },
  });
  const reload = () => { qc.invalidateQueries({ queryKey: ["player-contract-history", p.id] }); onChange(); };
  const resolved = useMemo(() => resolveCurrentContract(raw), [raw]);
  const top = resolved.contract as ContractRecord | null;
  /* contrato atual fixo no topo; os demais pela ordem manual e depois pela data */
  const history = useMemo(() => {
    const rest = raw.filter((c) => c.id !== top?.id).sort((a, b) => {
      const ao = a.sort_order, bo = b.sort_order;
      if (ao !== null && bo !== null && ao !== bo) return ao - bo;
      if (ao !== null && bo === null) return -1;
      if (ao === null && bo !== null) return 1;
      return new Date(b.start_date).getTime() - new Date(a.start_date).getTime();
    });
    return top ? [top, ...rest] : rest;
  }, [raw, top]);

  const club = raw.length ? (resolved.status === "free" ? "Livre" : resolved.club) : p.current_club;
  const start = top?.start_date ?? p.contract_start, end = top?.end_date ?? p.contract_end;
  const stRaw = raw.length ? resolved.status : p.contract_status;
  const status = stRaw ? STATUS_LABEL[stRaw.toLowerCase()] ?? stRaw : "—";
  const isFree = /free|livre/i.test(stRaw ?? "");
  const dLeft = end ? left(end) : null;

  const reorder = async (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (i < 1 || j < 1 || j >= history.length || reordering) return;
    setReordering(true);
    const next = [...history];
    [next[i], next[j]] = [next[j], next[i]];
    try {
      await Promise.all(next.map((c, idx) => supabase.from("player_contract_history").update({ sort_order: idx * 10 }).eq("id", c.id)));
      await qc.invalidateQueries({ queryKey: ["player-contract-history", p.id] });
    } catch { toast.error("Erro ao reordenar contratos"); }
    setReordering(false);
  };
  const saveM3 = async (fd: FormData) => {
    setSaving(true);
    const { error } = await supabase.from("players").update({ m3_contract_start: String(fd.get("s") || "") || null, m3_contract_end: String(fd.get("e") || "") || null }).eq("id", p.id);
    setSaving(false);
    if (error) { toast.error("Erro ao salvar contrato com a M3"); return; }
    toast.success("Contrato com a M3 atualizado");
    setM3Open(false); onChange();
  };
  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const path = `m3/${p.id}.${f.name.split(".").pop() ?? "pdf"}`;
    setUploading(true);
    try {
      const { error: u } = await supabase.storage.from("contracts").upload(path, f, { upsert: true });
      if (u) throw u;
      const { error: d } = await supabase.from("players").update({ m3_contract_file_url: path }).eq("id", p.id);
      if (d) throw d;
      toast.success("Arquivo enviado"); onChange();
    } catch { toast.error("Erro ao enviar o arquivo"); }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };
  const viewFile = async () => {
    if (!p.m3_contract_file_url) return;
    const { data, error } = await supabase.storage.from("contracts").createSignedUrl(p.m3_contract_file_url, 3600);
    if (error || !data?.signedUrl) { toast.error("Erro ao abrir o arquivo"); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  };

  if (isLoading) return <NoData t="Carregando contrato…" />;
  const m3s = p.m3_contract_start, m3e = p.m3_contract_end;
  const m3Left = m3e ? left(m3e) : null;

  return (
    <>
      <div className="pf-kpis k4">
        <div className="pf-k"><small>Status</small><span className="pill c" style={{ ["--c" as string]: isFree ? "var(--orange)" : /emprest/i.test(status) ? "var(--blue)" : "var(--green)", height: 30, fontSize: 14, marginTop: 6 }}>{status}</span></div>
        <div className="pf-k"><small>Clube atual</small><span style={{ fontSize: 22 }}>{club || "—"}</span></div>
        <div className="pf-k"><small>Início</small><span className="tab" style={{ fontSize: 22 }}>{dBR(start)}</span></div>
        <div className="pf-k"><small>Término</small><span className="tab" style={{ fontSize: 22 }}>{dBR(end)}</span></div>
      </div>
      {(isFree || (dLeft != null && dLeft <= 180)) && (
        <p className="warnl mt"><Ic n="warn" />
          {isFree ? "Atleta disponível: sem clube, livre no mercado."
            : dLeft! < 0 ? <>Contrato vencido em <b>{dLong(end)}</b>.</>
            : <>Contrato vence em <b>{dLeft} dias</b> ({dLong(end)}).</>}
        </p>
      )}
      {start && end && (
        <div className="card pad mt cbar">
          <div className="cbar-h"><b>Contrato com {club}</b><span className="tab">{dLeft! > 60 ? `${dLeft} dias restantes` : dLeft! >= 0 ? `vence em ${dLeft} dias` : "vencido"}</span></div>
          <div className="cbar-t"><i style={{ ["--w" as string]: prog(start, end).toFixed(3) }} /><span className="cbar-now" style={{ left: `${(prog(start, end) * 100).toFixed(1)}%` }} /></div>
          <div className="cbar-e"><span>{dLong(start)}</span><span>{Math.round(prog(start, end) * 100)}% cumprido</span><span>{dLong(end)}</span></div>
        </div>
      )}

      <Sh n={1} t="Detalhes do contrato" />
      <div className="card pad">
        <Kv rows={[
          ["Clube atual", club], ["País", top?.club_country ?? p.country], ["Vínculo", status], ["Tipo", top ? typeOf(top.contract_type)[0] : null],
          ["Salário", top?.salary_info ?? p.salary_info], ["Multa rescisória (nacional)", latestBy(history, "termination_fee") ?? p.release_clause],
          ["Multa rescisória (internacional)", latestBy(history, "termination_fee_international")],
          ["Agente", p.agent_name ? <>{p.agent_name}{p.agent_contact && <small style={{ display: "block", color: "var(--l3)" }}>{p.agent_contact}</small>}</> : null],
        ]} />
        {p.contract_notes && <p className="style-d" style={{ marginTop: 14 }}>{p.contract_notes}</p>}
      </div>

      <Sh n={2} t="Histórico de clubes">{canEdit && <button className="btn g sm" type="button" onClick={() => setAdding(true)}><Ic n="plus" />Adicionar</button>}</Sh>
      <div className="card pad">
        {history.length ? (
          <ol className="clubs">
            {history.map((c, i) => {
              const cur = c.id === top?.id, [tl, tc] = typeOf(c.contract_type);
              return (
                <li key={c.id} className={cur ? "cur" : ""}>
                  <span className="cl-dot" />
                  <div className="cl-m">
                    <b>{c.club_name}{cur && <em>Atual</em>}</b>
                    <small>{monthY(c.start_date)} → {monthY(c.end_date)}{c.club_country ? ` · ${c.club_country}` : ""}</small>
                    <div className="cl-v">
                      {c.transfer_fee && <span><small>Valor</small>{c.transfer_fee}</span>}
                      {c.salary_info && <span><small>Salário</small>{c.salary_info}</span>}
                    </div>
                  </div>
                  <span className="pill c" style={{ ["--c" as string]: tc }}>{tl}</span>
                  {canEdit && !cur && history.length > 2 && (
                    <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <button className="iconb" type="button" style={{ width: 28, height: 28 }} disabled={i <= 1 || reordering} aria-label="Subir" onClick={() => reorder(i, -1)}><Ic n="chev" className="up" /></button>
                      <button className="iconb" type="button" style={{ width: 28, height: 28 }} disabled={i >= history.length - 1 || reordering} aria-label="Descer" onClick={() => reorder(i, 1)}><Ic n="chev" /></button>
                    </span>
                  )}
                  {canEdit && <button className="iconb" type="button" aria-label={`Editar ${c.club_name}`} onClick={() => setEditing(c)}><Ic n="edit" /></button>}
                </li>
              );
            })}
          </ol>
        ) : <NoData t="Nenhum clube registrado no histórico" />}
      </div>

      <Sh n={3} t="Contrato com a M3">
        {canEdit && <button className="btn g sm" type="button" onClick={() => setM3Open(true)}><Ic n="edit" />Editar</button>}
      </Sh>
      <div className="card pad cm3">
        <div className="pf-g3 flat">
          <div><small>Assinatura</small><b className="tab">{dBR(m3s)}</b></div>
          <div><small>Vencimento</small><b className="tab">{dBR(m3e)}</b></div>
          <div><small>Status</small><b className="tab">{m3e ? <span className="pill c" style={{ ["--c" as string]: m3Left! < 0 ? "var(--red)" : "var(--green)" }}>{m3Left! < 0 ? "Vencido" : "Ativo"}</span> : "—"}</b></div>
        </div>
        {m3s && m3e && <div className="cbar-t"><i style={{ ["--w" as string]: prog(m3s, m3e).toFixed(3), background: m3Left! < 180 ? "var(--orange)" : "var(--green)" }} /></div>}
        {m3Left != null && m3Left >= 0 && m3Left < 180 && <p className="warnl"><Ic n="warn" />O contrato com a M3 vence em <b>{m3Left} dias</b>. Vale iniciar a renovação.</p>}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
          {p.m3_contract_file_url && <button className="btn g sm" type="button" onClick={viewFile}><Ic n="file" />Ver contrato</button>}
          {canEdit && <label className="btn g sm" style={{ cursor: "pointer" }}><Ic n="download" />{uploading ? "Enviando…" : p.m3_contract_file_url ? "Trocar arquivo" : "Enviar arquivo"}
            <input ref={fileRef} type="file" accept=".pdf,.doc,.docx,image/*" hidden onChange={upload} disabled={uploading} /></label>}
        </div>
      </div>

      <AddContractModal open={adding} onOpenChange={setAdding} playerId={p.id} onSuccess={reload} />
      <EditContractModal open={!!editing} onOpenChange={(o) => !o && setEditing(null)}
        contract={editing ? { ...editing, is_current: editing.is_current ?? false, is_archived: editing.is_archived ?? false } : null}
        playerId={p.id} onSuccess={reload} canEdit={canEdit} />
      <Sheet open={m3Open} title="Contrato com a M3" sub={p.full_name} onClose={() => setM3Open(false)} onSubmit={saveM3} saving={saving}>
        <div className="f2">
          <label className="fl"><span>Assinatura</span><input className="inp" type="date" name="s" defaultValue={m3s ?? ""} /></label>
          <label className="fl"><span>Vencimento</span><input className="inp" type="date" name="e" defaultValue={m3e ?? ""} /></label>
        </div>
      </Sheet>
    </>
  );
}
