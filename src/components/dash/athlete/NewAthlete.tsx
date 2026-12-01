import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/authContext";
import { formatFinancialValue } from "@/lib/formatters";
import type { CurrencyCode } from "@/components/ui/currency-input";
import { Ic } from "../icons";
import { Title, View } from "../ui";
import { COUNTRIES, NoData, POS_C, POS_LABEL, POS_NAME, PitchPicker, PosSummary, ageOf, slugify, ytId, type PosCode } from "./shared";
import { dropProps, uploadPhoto, usePhotoPicker } from "./photo";

/* =====================================================================
   Novo atleta — design "novo jogador"
   ===================================================================== */

const FEET = [["Direito", "Direito"], ["Esquerdo", "Esquerdo"], ["Ambidestro", "Ambidestro"]] as const;
const maskMoney = (s: string) => { const n = s.replace(/\D/g, ""); return n ? (Number(n) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : ""; };
const unmask = (s: string) => { const n = s.replace(/\D/g, ""); return n ? Number(n) / 100 : null; };

export function NewAthlete() {
  const navigate = useNavigate();
  const { user, isAdmin, isScout } = useAuth();
  const photo = usePhotoPicker();
  const [drag, setDrag] = useState(false);
  const [f, setF] = useState({
    name: "", nat: "Brasil", dob: "", h: "", foot: "", club: "", cty: "Brasil", vid: "", bio: "", pub: false,
    cend: "", ag: "", agc: "", sal: "", salc: "BRL", mul: "", mulc: "BRL", cn: "", internal: "",
  });
  const [main, setMain] = useState<PosCode | null>(null);
  const [secs, setSecs] = useState<PosCode[]>([]);
  const [errs, setErrs] = useState<{ name?: boolean; pos?: boolean }>({});
  const [saving, setSaving] = useState(false);
  const [curSec, setCurSec] = useState("1");
  const root = useRef<HTMLFormElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((o) => ({ ...o, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  /* seção ativa no índice lateral */
  useEffect(() => {
    const secsEl = root.current?.querySelectorAll<HTMLElement>("[data-sec]");
    if (!secsEl) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setCurSec((e.target as HTMLElement).dataset.sec!); }), { rootMargin: "-40% 0px -55% 0px" });
    secsEl.forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);

  if (!(isAdmin || isScout)) {
    return <View><NoData t="Acesso restrito"><Link className="btn g sm" to="/dashboard/atletas">Voltar</Link></NoData></View>;
  }

  const age = ageOf(f.dob);
  const yt = f.vid.trim() ? ytId(f.vid) : null;
  const vidBad = !!f.vid.trim() && !yt;
  const req = [!!f.name.trim(), !!main, !!f.nat];
  const done = req.filter(Boolean).length;
  const stepOk = {
    "1": !!f.name.trim() && !!f.nat, "2": !!main, "3": !!(f.bio || f.vid || f.pub), "4": !!(f.ag || f.cend || f.sal),
  } as Record<string, boolean>;
  const footLbl = f.foot || "—";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const bad = { name: !f.name.trim(), pos: !main };
    setErrs(bad);
    if (bad.name || bad.pos) {
      const el = root.current?.querySelector<HTMLElement>(bad.name ? "[name=name]" : "[data-pitch]");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (bad.name) el?.focus();
      toast.error("Preencha os campos obrigatórios");
      return;
    }
    setSaving(true);
    try {
      const name = f.name.trim();
      const photo_url = photo.file ? await uploadPhoto(photo.file, name) : null;
      const sal = unmask(f.sal), mul = unmask(f.mul);
      const { data, error } = await supabase.from("players").insert({
        full_name: name, slug: slugify(name),
        position: POS_NAME[main!], secondary_positions: secs.map((s) => POS_NAME[s]),
        nationality: f.nat, birth_date: f.dob || null, age,
        height: f.h ? parseInt(f.h, 10) : null, dominant_foot: f.foot || null,
        current_club: f.club.trim() || null, country: f.cty || null,
        bio_public: f.bio.trim() || null, highlight_video_url: f.vid.trim() || null, is_public: f.pub, photo_url,
        contract_end: f.cend || null, contract_notes: f.cn.trim() || null,
        salary_info: sal ? formatFinancialValue(sal, f.salc as CurrencyCode) : null,
        release_clause: mul ? formatFinancialValue(mul, f.mulc as CurrencyCode) : null,
        internal_notes: f.internal.trim() || null, agent_name: f.ag.trim() || null, agent_contact: f.agc.trim() || null,
        created_by: user?.id,
      }).select("id").single();
      if (error) throw error;
      toast.success(`${name.split(" ")[0]} cadastrado`);
      navigate(`/dashboard/atletas/${data.id}`);
    } catch (err) {
      toast.error((err as Error).message || "Erro ao cadastrar atleta");
      setSaving(false);
    }
  };

  return (
    <View className="na-v">
      <header className="ph na-h" style={{ ["--s" as string]: 0 }}>
        <div><p className="ph-k"><Link to="/dashboard/atletas" style={{ textDecoration: "none" }}>← Atletas</Link></p><Title text="Novo atleta" /></div>
      </header>
      <form className="na" ref={root} noValidate onSubmit={submit}>
        <aside className="na-prev" style={{ ["--s" as string]: 1 }} aria-label="Pré-visualização">
          <div className="na-card" style={{ ["--c" as string]: main ? POS_C[main] : "#8E8E93" }}>
            <div className={`na-ph ${photo.preview ? "has" : ""} ${drag ? "drag" : ""}`} {...dropProps(photo.pick, setDrag)}>
              <span className="na-ph-e"><Ic n="camera" /><b>Adicionar foto</b><small>JPG, PNG ou WebP · até 8 MB</small></span>
              {photo.preview && <img src={photo.preview} alt="" />}
              <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Foto do atleta" onChange={(e) => { photo.pick(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
            <div className="na-cb">
              <span className="na-pos">{main ? POS_LABEL[main] : "Posição"}</span>
              <h2 className={f.name.trim() ? "" : "emp"}>{f.name.trim() || "Nome do atleta"}</h2>
              <p>{[age != null ? `${age} anos` : "Idade", f.nat, f.club.trim() || "Clube"].join(" · ")}</p>
              <div className="na-facts">
                <span><small>Altura</small><b>{f.h ? `${f.h} cm` : "—"}</b></span>
                <span><small>Pé</small><b>{footLbl}</b></span>
                <span><small>Secund.</small><b>{secs.length ? secs.join(" · ") : "—"}</b></span>
              </div>
              <span className={`na-site ${f.pub ? "on" : ""}`}>{f.pub ? <><Ic n="eye" />Visível no site</> : <><Ic n="eyeoff" />Oculto no site</>}</span>
            </div>
          </div>
          <ol className="na-steps">
            {[["1", "Identidade"], ["2", "Posição"], ["3", "Perfil público"], ["4", "Privado"]].map(([k, l]) => (
              <li key={k} className={`${stepOk[k] ? "ok" : ""} ${curSec === k ? "cur" : ""}`}
                onClick={() => root.current?.querySelector(`[data-sec="${k}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{l}</li>
            ))}
          </ol>
        </aside>

        <div className="na-f">
          <section className="card pad na-s" style={{ ["--s" as string]: 2 }} data-sec="1">
            <div className="na-sh"><span>01</span><h2>Identidade</h2></div>
            <label className={`fl ${errs.name ? "inv" : ""}`}><span>Nome completo <b>*</b></span>
              <input className="inp" name="name" required autoComplete="off" placeholder="Nome completo do atleta" value={f.name}
                onChange={(e) => { set("name")(e); if (errs.name) setErrs((o) => ({ ...o, name: false })); }} />
              <em className="err">Informe o nome completo.</em>
            </label>
            <div className="f2">
              <label className="fl"><span>Nacionalidade <b>*</b></span><select className="inp" value={f.nat} onChange={set("nat")}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="fl"><span>Data de nascimento</span><input className="inp" type="date" max={`${new Date().getFullYear() - 12}-12-31`} value={f.dob} onChange={set("dob")} /><em className="hint">{age != null ? `${age} anos` : ""}</em></label>
              <label className="fl"><span>Altura</span><div className="unit"><input className="inp" inputMode="numeric" maxLength={3} placeholder="180" value={f.h} onChange={(e) => setF((o) => ({ ...o, h: e.target.value.replace(/\D/g, "") }))} /><i>cm</i></div></label>
              <div className="fl"><span>Pé dominante</span>
                <div className="segf" role="radiogroup">
                  {FEET.map(([v, l]) => <label key={v}><input type="radio" name="foot" value={v} checked={f.foot === v} onChange={set("foot")} /><span>{l}</span></label>)}
                </div>
              </div>
              <label className="fl"><span>Clube atual</span><input className="inp" placeholder="Nome do clube" value={f.club} onChange={set("club")} /></label>
              <label className="fl"><span>País de atuação</span><select className="inp" value={f.cty} onChange={set("cty")}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            </div>
          </section>

          <section className="card pad na-s" style={{ ["--s" as string]: 3 }} data-sec="2">
            <div className="na-sh"><span>02</span><h2>Posição</h2><p>Toque no campo: o primeiro toque define a posição principal, os seguintes marcam as secundárias.</p></div>
            <PitchPicker main={main} secs={secs} onChange={(m, s) => { setMain(m); setSecs(s); setErrs((o) => ({ ...o, pos: false })); }} onLimit={() => toast("Até 3 posições secundárias")} />
            <PosSummary main={main} secs={secs} onClear={() => { setMain(null); setSecs([]); }} />
            <em className={`err ${errs.pos ? "on" : ""}`}>Escolha a posição principal no campo.</em>
          </section>

          <section className="card pad na-s" style={{ ["--s" as string]: 4 }} data-sec="3">
            <div className="na-sh"><span>03</span><h2>Perfil público</h2></div>
            <label className="fl"><span>Vídeo de destaque</span>
              <div className="vid"><span><Ic n="yt" /></span><input className={`inp ${vidBad ? "bad" : ""}`} inputMode="url" placeholder="youtube.com/watch?v=… ou youtu.be/…" value={f.vid} onChange={set("vid")} /></div>
              <em className={`hint ${yt ? "good" : vidBad ? "bad" : ""}`}>{yt ? "Vídeo do YouTube reconhecido" : vidBad ? "Cole um link do YouTube (youtube.com ou youtu.be)" : ""}</em>
            </label>
            {yt && <div className="vprev"><img src={`https://i.ytimg.com/vi/${yt}/hqdefault.jpg`} alt="Miniatura do vídeo" /><span><Ic n="yt" />Pré-visualização do destaque</span></div>}
            <label className="fl"><span>Biografia</span>
              <textarea className="inp" rows={4} maxLength={600} placeholder="Apresentação pública do atleta: estilo, trajetória, conquistas." value={f.bio} onChange={set("bio")} />
              <em className="hint">{f.bio.length}/600</em>
            </label>
            <label className="tgl"><input type="checkbox" role="switch" checked={f.pub} onChange={set("pub")} /><span className="sw" />
              <span><b>Exibir no site público</b><small>O atleta aparece na página Talentos e ganha página própria.</small></span></label>
          </section>

          <section className="card pad na-s priv" style={{ ["--s" as string]: 5 }} data-sec="4">
            <div className="na-sh"><span>04</span><h2><Ic n="lock" />Informações privadas</h2><p>Visíveis apenas para a equipe interna.</p></div>
            <div className="f3">
              <label className="fl"><span>Fim do contrato</span><input className="inp" type="date" value={f.cend} onChange={set("cend")} /></label>
              <label className="fl"><span>Nome do agente</span><input className="inp" placeholder="Nome do empresário" value={f.ag} onChange={set("ag")} /></label>
              <label className="fl"><span>Contato do agente</span><input className="inp" placeholder="E-mail ou telefone" value={f.agc} onChange={set("agc")} /></label>
            </div>
            <div className="f2">
              {([["sal", "salc", "Salário"], ["mul", "mulc", "Multa rescisória"]] as const).map(([k, kc, l]) => (
                <label className="fl" key={k}><span>{l}</span>
                  <div className="money">
                    <select className="inp" aria-label="Moeda" value={f[kc]} onChange={set(kc)}><option value="BRL">R$ BRL</option><option value="EUR">€ EUR</option><option value="USD">US$ USD</option></select>
                    <input className="inp" inputMode="numeric" placeholder="0,00" value={f[k]} onChange={(e) => setF((o) => ({ ...o, [k]: maskMoney(e.target.value) }))} />
                  </div>
                </label>
              ))}
            </div>
            <label className="fl"><span>Notas de contrato</span><textarea className="inp" rows={3} placeholder="Cláusulas especiais, bônus, observações…" value={f.cn} onChange={set("cn")} /></label>
            <label className="fl"><span>Notas internas</span><textarea className="inp" rows={3} placeholder="Observações internas sobre o atleta…" value={f.internal} onChange={set("internal")} /></label>
          </section>
          <p className="na-info" style={{ ["--s" as string]: 6 }}><Ic n="chart" /><span><b>Estatísticas:</b> depois do cadastro você vai para o perfil do atleta; os números por temporada e competição entram pela edição do atleta.</span></p>
        </div>

        <div className="na-bar">
          <span className="na-prog"><i style={{ ["--w" as string]: done / 3 }} /></span>
          <span className="na-pt">{done === 3 ? "Pronto para cadastrar" : `${done} de 3 obrigatórios`}</span>
          <span className="sp" />
          <Link className="btn g" to="/dashboard/atletas">Cancelar</Link>
          <button className="btn r" type="submit" disabled={saving}><Ic n="check" />{saving ? "Cadastrando…" : "Cadastrar atleta"}</button>
        </div>
      </form>
      {photo.cropper}
    </View>
  );
}
