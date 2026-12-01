import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/authContext";
import { usePermissions } from "@/hooks/usePermissions";
import { resolveCurrentContract } from "@/lib/currentContract";
import { PLAY_STYLES } from "@/lib/playStyles";
import { getEliteBenchmark } from "@/lib/physicalBenchmarks";
import { DeletePlayerDialog } from "@/components/players/DeletePlayerDialog";
import { Ic } from "../icons";
import { View, fmt } from "../ui";
import {
  COUNTRIES, NoData, POS_C, POS_LABEL, POS_NAME, PitchPicker, PosSummary, Tabs, ageOf, posCode, slugify, withCurrent, ytId, type PosCode,
} from "./shared";
import { dropProps, uploadPhoto, usePhotoPicker } from "./photo";
import { StatsPanel, useStatsEditor } from "./StatsEditor";
import type { Athlete } from "./types";

/* =====================================================================
   Editar atleta — 4 abas, uma barra de salvar flutuante (design v7/v8)
   ===================================================================== */

const EX_TABS = [
  { k: "basico", l: "Básico", i: "users" },
  { k: "fisico", l: "Físico", i: "pulse" },
  { k: "tecnico", l: "Técnico", i: "target" },
  { k: "stats", l: "Estatísticas", i: "chart" },
] as const;
type TabK = (typeof EX_TABS)[number]["k"];

const ROLE_GROUPS: [string, string[]][] = [
  ["Goleiros", ["Goleiro Clássico", "Goleiro-Líbero"]],
  ["Zagueiros", ["Zagueiro Rebatedor", "Zagueiro Construtor", "Zagueiro de Sobra (Líbero)"]],
  ["Laterais", ["Lateral Defensivo (Base)", "Lateral Ofensivo (Ala)", "Lateral Invertido (Construtor)"]],
  ["Volantes e meias centrais", ["Primeiro Volante (Cão de Guarda)", "Volante Armador (Regista)", "Meia Central (Box-to-Box)"]],
  ["Meias ofensivos", ["Camisa 10 Clássico (Armador)", "Meia-Atacante (Infiltrador)", "Meia Moderno (Pressão)"]],
  ["Pontas e extremos", ["Ponta Clássico", "Extremo Invertido", "Ponta Construtor"]],
  ["Atacantes", ["Segundo Atacante", "Centroavante Rompedor (Homem de Área)", "Atacante de Referência (Pivô)", "Falso 9"]],
];
const ROLES = ROLE_GROUPS.flatMap(([, o]) => o);
/* função tática → estilos recomendados (nomes de PLAY_STYLES) */
const ROLE_STYLES: Record<string, string[]> = {
  "Goleiro Clássico": ["Tático / Leitor de Jogo", "Combativo / Agressivo"], "Goleiro-Líbero": ["Elegante / Técnico", "Cadenciador / Maestro"],
  "Zagueiro Rebatedor": ["Combativo / Agressivo", "Impositivo / Físico"], "Zagueiro Construtor": ["Elegante / Técnico", "Cadenciador / Maestro"],
  "Zagueiro de Sobra (Líbero)": ["Tático / Leitor de Jogo", "Elegante / Técnico"],
  "Lateral Defensivo (Base)": ["Tático / Leitor de Jogo", "Combativo / Agressivo", "Incansável / Operário"],
  "Lateral Ofensivo (Ala)": ["Velocista / Explosivo", "Incansável / Operário"],
  "Lateral Invertido (Construtor)": ["Elegante / Técnico", "Vertical / Direto", "Incansável / Operário"],
  "Primeiro Volante (Cão de Guarda)": ["Combativo / Agressivo", "Tático / Leitor de Jogo"],
  "Volante Armador (Regista)": ["Cadenciador / Maestro", "Elegante / Técnico"], "Meia Central (Box-to-Box)": ["Incansável / Operário", "Impositivo / Físico"],
  "Camisa 10 Clássico (Armador)": ["Elegante / Técnico", "Cadenciador / Maestro", "Tático / Leitor de Jogo"],
  "Meia-Atacante (Infiltrador)": ["Infiltrador / Caçador de Espaços", "Oportunista / Frio"],
  "Meia Moderno (Pressão)": ["Incansável / Operário", "Vertical / Direto", "Combativo / Agressivo"],
  "Ponta Clássico": ["Velocista / Explosivo", "Vertical / Direto"], "Extremo Invertido": ["Driblador / Liso", "Vertical / Direto", "Velocista / Explosivo"],
  "Ponta Construtor": ["Elegante / Técnico", "Tático / Leitor de Jogo"],
  "Segundo Atacante": ["Infiltrador / Caçador de Espaços", "Oportunista / Frio", "Tático / Leitor de Jogo"],
  "Centroavante Rompedor (Homem de Área)": ["Oportunista / Frio", "Velocista / Explosivo"],
  "Atacante de Referência (Pivô)": ["Impositivo / Físico", "Combativo / Agressivo"], "Falso 9": ["Tático / Leitor de Jogo", "Elegante / Técnico"],
};
const TRAITS = ["Visão de Jogo", "Finalização", "Bola Parada", "Drible", "Velocidade", "Passe Longo", "Cabeceio", "Marcação", "Liderança",
  "Antecipação", "Força Física", "Posicionamento", "Controle de Bola", "Jogo Aéreo", "Cruzamento", "Resistência", "Tomada de Decisão", "Pé Fraco"];
const STYLES = PLAY_STYLES.map((s) => s.nome);

interface F {
  name: string; nat: string; dob: string; club: string; cty: string; vid: string; bio: string; pub: boolean;
  h: string; peso: string; gordura: string; massa: string; env: string; vel: string; sprint: string; vo2: string; aval: string;
  foot: string; alt: string; estilo: string; f1: string; f2: string;
  main: PosCode | null; secs: PosCode[]; strong: string[]; dev: string[];
}
const TAB_OF: Record<string, TabK> = {
  name: "basico", nat: "basico", dob: "basico", club: "basico", cty: "basico", vid: "basico", bio: "basico", pub: "basico", photo: "basico",
  h: "fisico", peso: "fisico", gordura: "fisico", massa: "fisico", env: "fisico", vel: "fisico", sprint: "fisico", vo2: "fisico", aval: "fisico",
  foot: "tecnico", alt: "tecnico", estilo: "tecnico", f1: "tecnico", f2: "tecnico", main: "tecnico", secs: "tecnico", strong: "tecnico", dev: "tecnico",
};
const s = (v: unknown) => (v == null ? "" : String(v).replace(".", ","));
const footOf = (v: string | null) => (!v ? "" : /amb/i.test(v) ? "Ambidestro" : /esq/i.test(v) ? "Esquerdo" : "Direito");
const numOf = (v: string) => { const n = parseFloat(v.replace(",", ".")); return v.trim() && !isNaN(n) ? n : null; };

function fromPlayer(p: Athlete, club: string): F {
  const main = posCode(p.position);
  return {
    name: p.full_name ?? "", nat: p.nationality || "Brasil", dob: p.birth_date ?? "", club: club === "Livre" ? "" : club, cty: p.country || "Brasil",
    vid: p.highlight_video_url ?? "", bio: p.bio_public ?? "", pub: !!p.is_public,
    h: s(p.height), peso: s(p.weight), gordura: s(p.body_fat_percentage), massa: s(p.muscle_mass), env: s(p.wingspan),
    vel: s(p.max_speed), sprint: s(p.sprint_30m), vo2: s(p.vo2_max), aval: p.last_physical_evaluation ?? "",
    foot: footOf(p.dominant_foot), alt: p.playing_height_preference ?? "", estilo: p.play_style ?? "",
    f1: p.primary_tactical_role ?? "", f2: p.secondary_tactical_role ?? "",
    main, secs: (p.secondary_positions ?? []).map(posCode).filter((x): x is PosCode => !!x && x !== main).slice(0, 3),
    strong: [...(p.strengths ?? [])], dev: [...(p.areas_to_develop ?? [])],
  };
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function EditAthlete() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const tab = (EX_TABS.some((t) => t.k === sp.get("tab")) ? sp.get("tab") : "basico") as TabK;
  const setTab = (t: TabK) => setSp(t === "basico" ? {} : { tab: t }, { replace: true });
  const { isAdmin, isScout } = useAuth();
  const { can } = usePermissions();
  const canEdit = isAdmin || isScout;
  const canDelete = isAdmin && can("players", "delete");

  const [p, setP] = useState<Athlete | null>(null);
  const [base, setBase] = useState<F | null>(null);
  const [f, setF] = useState<F | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errs, setErrs] = useState<{ name?: boolean; pos?: boolean }>({});
  const [delOpen, setDelOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const [focusStat, setFocusStat] = useState<string | null>(null);
  const photo = usePhotoPicker();
  const backArmed = useRef(false);
  const stats = useStatsEditor(id ?? "", posCode(f?.main ?? p?.position) === "GOL");

  useEffect(() => {
    if (!id) return;
    (async () => {
      const [{ data, error }, { data: contracts }] = await Promise.all([
        supabase.from("players").select("*").eq("id", id).limit(1),
        supabase.from("player_contract_history").select("club_name, is_current, start_date, end_date, contract_type, is_archived").eq("player_id", id).eq("is_archived", false),
      ]);
      const row = Array.isArray(data) ? (data[0] as unknown as Athlete) : null;
      if (error || !row) { setNotFound(true); return; }
      /* clube pela mesma regra do banco: empréstimo ativo > contrato vigente > Livre */
      const club = contracts?.length ? resolveCurrentContract(contracts).club ?? "Livre" : row.current_club || "Livre";
      const v = fromPlayer(row, club);
      setP(row); setBase(v); setF(v); photo.reset(row.photo_url);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /* alterações */
  const changed = useMemo(() => {
    if (!f || !base) return [] as string[];
    const c = (Object.keys(f) as (keyof F)[]).filter((k) => !same(f[k], base[k])) as string[];
    if (photo.file || (photo.preview ?? null) !== (p?.photo_url ?? null)) c.push("photo");
    return c;
  }, [f, base, photo.file, photo.preview, p]);
  const nChanges = changed.length + stats.dirty;
  const dirtyTabs = new Set<string>([...changed.map((k) => TAB_OF[k]), ...(stats.dirty ? ["stats"] : [])]);
  const isDirty = nChanges > 0;

  useEffect(() => {
    if (!isDirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [isDirty]);

  const save = async () => {
    if (!f || !p || !id || saving) return;
    const bad = { name: !f.name.trim(), pos: !f.main };
    setErrs(bad);
    if (bad.name) { toast.error("Informe o nome completo"); setTab("basico"); return; }
    if (bad.pos) { toast.error("Escolha a posição principal"); setTab("tecnico"); return; }
    const sv = stats.validate();
    if (sv) { toast.error(sv.msg); setTab("stats"); setFocusStat(sv.key ?? null); return; }
    setSaving(true);
    try {
      const up: Record<string, unknown> = {};
      const ch = new Set(changed);
      if (ch.has("name")) { up.full_name = f.name.trim(); up.slug = slugify(f.name.trim()); }
      if (ch.has("main")) up.position = POS_NAME[f.main!];
      if (ch.has("secs") || ch.has("main")) up.secondary_positions = f.secs.map((x) => POS_NAME[x]);
      if (ch.has("nat")) up.nationality = f.nat;
      if (ch.has("dob")) { up.birth_date = f.dob || null; up.age = ageOf(f.dob); }
      if (ch.has("club")) up.current_club = f.club.trim() || null;
      if (ch.has("cty")) up.country = f.cty || null;
      if (ch.has("vid")) up.highlight_video_url = f.vid.trim() || null;
      if (ch.has("bio")) up.bio_public = f.bio.trim() || null;
      if (ch.has("pub")) up.is_public = f.pub;
      const nums: [keyof F, string, boolean?][] = [["h", "height", true], ["peso", "weight"], ["gordura", "body_fat_percentage"], ["massa", "muscle_mass"], ["env", "wingspan", true], ["vel", "max_speed"], ["sprint", "sprint_30m"], ["vo2", "vo2_max"]];
      nums.forEach(([k, col, int]) => { if (ch.has(k)) { const n = numOf(f[k] as string); up[col] = n == null ? null : int ? Math.round(n) : n; } });
      if (ch.has("aval")) up.last_physical_evaluation = f.aval || null;
      if (ch.has("foot")) up.dominant_foot = f.foot || null;
      if (ch.has("alt")) up.playing_height_preference = f.alt || null;
      if (ch.has("estilo")) up.play_style = f.estilo || null;
      if (ch.has("f1")) up.primary_tactical_role = f.f1 || null;
      if (ch.has("f2")) up.secondary_tactical_role = f.f2 || null;
      if (ch.has("strong")) up.strengths = f.strong;
      if (ch.has("dev")) up.areas_to_develop = f.dev;
      if (ch.has("photo")) up.photo_url = photo.file ? await uploadPhoto(photo.file, f.name) : photo.preview ?? null;
      if (Object.keys(up).length) {
        const { error } = await supabase.from("players").update(up).eq("id", id);
        if (error) throw error;
      }
      if (stats.dirty) await stats.save();
      qc.invalidateQueries({ queryKey: ["athlete-profile", id] });
      qc.invalidateQueries({ queryKey: ["dash-m3", "players"] });
      toast.success("Alterações salvas");
      backArmed.current = true;
      navigate(`/dashboard/atletas/${id}`);
    } catch (e) {
      toast.error((e as Error).message || "Erro ao salvar");
      setSaving(false);
    }
  };
  const discard = () => { if (base) setF(base); photo.reset(p?.photo_url ?? null); stats.reset(); setErrs({}); toast("Alterações descartadas"); };

  /* ⌘S salva */
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveRef.current(); } };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!canEdit) return <View><NoData t="Acesso restrito"><Link className="btn g sm" to="/dashboard/atletas">Voltar</Link></NoData></View>;
  if (notFound) return <View><NoData t="Atleta não encontrado"><Link className="btn g sm" to="/dashboard/atletas">Voltar</Link></NoData></View>;
  if (!f || !p) return <View><div className="ex"><NoData t="Carregando atleta…" /></div></View>;

  const set = <K extends keyof F>(k: K, v: F[K]) => setF((o) => (o ? { ...o, [k]: v } : o));
  const inp = (k: keyof F) => ({ value: f[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set(k, e.target.value as never) });
  const cls = (k: string, extra = "") => `${extra} ${f[k as keyof F] && (!Array.isArray(f[k as keyof F]) || (f[k as keyof F] as unknown[]).length) && k !== "pub" ? "done" : ""} ${changed.includes(k) ? "chg" : ""}`;
  const age = ageOf(f.dob);
  const yt = f.vid.trim() ? ytId(f.vid) : null, vidBad = !!f.vid.trim() && !yt;
  const C = [f.name, f.nat, f.dob, f.club, photo.preview, f.vid, f.h, f.peso, f.gordura, f.massa, f.aval, f.main, f.foot, f.estilo, f.f1, f.strong.length, stats.rows.length];
  const pct = Math.round((C.filter(Boolean).length / C.length) * 100);
  const bench = getEliteBenchmark(f.main ? POS_NAME[f.main] : p.position);
  const PHYS: [keyof F, string, string, number?, boolean?][] = [
    ["h", "Altura", "cm", bench.altura], ["peso", "Peso", "kg", bench.peso], ["gordura", "Gordura corporal", "%", bench.gordura, true],
    ["massa", "Massa muscular", "kg", 45], ["env", "Envergadura", "cm"], ["vel", "Velocidade máxima", "km/h", 36],
    ["sprint", "Sprint 30 m", "s", 3.9, true], ["vo2", "VO2 máx.", "ml/kg/min", 65],
  ];
  const hN = numOf(f.h), wN = numOf(f.peso);
  const sugStyles = [...new Set([...(ROLE_STYLES[f.f1] ?? []), ...(ROLE_STYLES[f.f2] ?? [])])];
  const tagBox = (k: "strong" | "dev", label: string, color: string) => {
    const other = k === "strong" ? "dev" : "strong";
    return (
      <div className={`ex-card ${cls(k)}`} data-f={k} key={k}>
        <h3>{label}</h3>
        <div className="ex-tags" style={{ ["--c" as string]: color }}>
          <div className="ex-tg-on">
            {f[k].length ? f[k].map((t, i) => (
              <span className="tg" key={t}>{t}<button type="button" aria-label={`Remover ${t}`} onClick={() => set(k, f[k].filter((_, j) => j !== i))}><Ic n="x" /></button></span>
            )) : <span className="ex-none">Nenhum ainda</span>}
          </div>
          <div className="ex-tg-add">
            <input placeholder="Escrever outro e Enter…" aria-label={`Adicionar em ${label}`} onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const t = e.currentTarget.value.trim();
              if (!t) return;
              if (f[k].some((x) => x.toLowerCase() === t.toLowerCase())) { toast("Já está na lista"); return; }
              set(k, [...f[k], t]); e.currentTarget.value = "";
            }} />
          </div>
          <small>Sugestões</small>
          <div className="ex-tg-sug">
            {TRAITS.filter((t) => !f[k].includes(t) && !f[other].includes(t)).map((t) => (
              <button type="button" key={t} onClick={() => set(k, [...f[k], t])}><Ic n="plus" />{t}</button>
            ))}
          </div>
        </div>
      </div>
    );
  };
  const chips = (k: "estilo" | "f1" | "f2", opts: string[]) => (
    <div className="cs" role="radiogroup" data-f={k}>
      {withCurrent(opts, f[k]).map((o) => (
        <label key={o}>
          <input type="radio" name={k} value={o} checked={f[k] === o} onChange={() => set(k, o)} onClick={() => { if (f[k] === o) set(k, ""); }} />
          <span>{o}</span>
        </label>
      ))}
    </div>
  );
  const goBack = (e: React.MouseEvent) => {
    if (isDirty && !backArmed.current) { e.preventDefault(); backArmed.current = true; toast("Há alterações não salvas. Toque de novo para sair sem salvar"); }
  };

  return (
    <View className="ex-v">
      <div className="ex" style={{ ["--c" as string]: f.main ? POS_C[f.main] : "#8E8E93" }}>
        <header className="ex-top" style={{ ["--s" as string]: 0 }}>
          <Link className="pf-back ex-back" to={`/dashboard/atletas/${id}`} onClick={goBack}><Ic n="back" />Perfil</Link>
          <span className="ex-mode"><i />Modo edição</span>
        </header>
        <section className="ex-hero" style={{ ["--s" as string]: 1 }}>
          <span className="ex-av">{photo.preview ? <img src={photo.preview} alt="" /> : f.name.slice(0, 2)}</span>
          <div className="ex-id"><small>{f.main ? POS_LABEL[f.main] + (f.secs.length ? " · " + f.secs.map((x) => POS_LABEL[x]).join(", ") : "") : "Sem posição"}</small><h1>{f.name || "Sem nome"}</h1></div>
          <div className="ex-comp">
            <div><small>Perfil</small><b className="tab">{pct}%</b></div>
            <span className="ex-cb"><i style={{ width: `${pct}%`, background: pct === 100 ? "var(--green)" : pct >= 70 ? "var(--yellow)" : "var(--orange)" }} /></span>
          </div>
        </section>
        <Tabs tabs={EX_TABS as unknown as { k: TabK; l: string; i: string }[]} cur={tab} onPick={setTab} label="Seções" className="ex-tabs" dirty={dirtyTabs} />

        <form className="ex-f" noValidate style={{ ["--s" as string]: 3 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
          {tab === "basico" && (
            <div className="ex-p in">
              <div className="ex-ph"><span>01</span><div><h2>Básico</h2><p>Identidade e perfil público</p></div></div>
              <div className="ex-b1">
                <div className={`ex-photo ${changed.includes("photo") ? "chg" : ""}`}>
                  <div className={`ex-photo-i ${photo.preview ? "has" : ""} ${drag ? "drag" : ""}`} {...dropProps(photo.pick, setDrag)}>
                    {photo.preview && <img src={photo.preview} alt="" />}
                    <span className="ex-photo-e"><Ic n="camera" /><b>Arraste uma foto</b><small>ou clique para escolher · JPG, PNG, WebP até 8 MB</small></span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Foto do atleta" onChange={(e) => { photo.pick(e.target.files?.[0]); e.target.value = ""; }} />
                  </div>
                  <div className="ex-photo-a">
                    <label className="btn g sm"><Ic n="camera" />Trocar<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { photo.pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
                    <button type="button" className="btn g sm" onClick={() => { if (photo.preview) { photo.clear(); toast("Foto removida"); } }}><Ic n="trash" />Remover</button>
                  </div>
                </div>
                <div className="ex-col">
                  <div className="ex-card"><h3>Identidade</h3>
                    <label className={`exf ${cls("name")} ${errs.name ? "inv" : ""}`} data-f="name"><span>Nome completo<b>*</b></span>
                      <input className="ex-in" required autoComplete="off" placeholder="Nome completo" {...inp("name")} /><em className="err">Informe o nome completo.</em></label>
                    <div className="ex-g2">
                      <label className={`exf ${cls("nat")}`} data-f="nat"><span>Nacionalidade<b>*</b></span>
                        <select className="ex-in" {...inp("nat")}>{withCurrent(COUNTRIES, f.nat).map((c) => <option key={c}>{c}</option>)}</select></label>
                      <label className={`exf ${cls("dob")}`} data-f="dob"><span>Nascimento</span>
                        <input className="ex-in" type="date" max={`${new Date().getFullYear() - 12}-12-31`} {...inp("dob")} /><em className="hint">{age != null ? `${age} anos` : ""}</em></label>
                      <label className={`exf ${cls("club")}`} data-f="club"><span>Clube atual</span><input className="ex-in" placeholder="Livre" {...inp("club")} /></label>
                      <label className={`exf ${cls("cty")}`} data-f="cty"><span>País de atuação</span>
                        <select className="ex-in" {...inp("cty")}>{withCurrent(COUNTRIES, f.cty).map((c) => <option key={c}>{c}</option>)}</select></label>
                    </div>
                  </div>
                  <div className="ex-card"><h3>Perfil público</h3>
                    <label className={`ex-pub ${changed.includes("pub") ? "chg" : ""}`} data-f="pub">
                      <input type="checkbox" role="switch" checked={f.pub} onChange={(e) => set("pub", e.target.checked)} /><span className="sw" />
                      <span><b>{f.pub ? "Visível no site" : "Oculto do site"}</b><small>Página Talentos e página própria do atleta</small></span>
                    </label>
                    <label className={`exf ${cls("vid")}`} data-f="vid"><span>Vídeo de destaque</span>
                      <div className={`ex-vid ${vidBad ? "bad" : ""}`}><Ic n="yt" /><input className="ex-in" inputMode="url" placeholder="Link do YouTube" {...inp("vid")} /></div>
                      <em className={`hint ${yt ? "good" : vidBad ? "bad" : ""}`}>{yt ? "Vídeo do YouTube reconhecido" : vidBad ? "Cole um link do YouTube (youtube.com ou youtu.be)" : ""}</em></label>
                    {yt && <div className="vprev"><img src={`https://i.ytimg.com/vi/${yt}/hqdefault.jpg`} alt="Miniatura do vídeo" /><span><Ic n="yt" />Vídeo de destaque</span></div>}
                    <label className={`exf ${cls("bio")}`} data-f="bio"><span>Biografia</span>
                      <textarea className="ex-in" rows={3} maxLength={600} placeholder="Apresentação pública do atleta" {...inp("bio")} /><em className="hint">{f.bio.length}/600</em></label>
                  </div>
                </div>
              </div>
              {canDelete && (
                <div className="ex-danger"><div><b>Excluir atleta</b><p>Remove o perfil, relatórios, metas e estatísticas. Não dá para desfazer.</p></div>
                  <button type="button" className="btn g" onClick={() => setDelOpen(true)}><Ic n="trash" /><span>Excluir</span></button></div>
              )}
            </div>
          )}

          {tab === "fisico" && (
            <div className="ex-p in">
              <div className="ex-ph"><span>02</span><div><h2>Físico</h2><p>Valores da última avaliação. Comparados ao padrão de elite da posição.</p></div>
                <label className={`ex-date ${cls("aval")}`} data-f="aval"><Ic n="cal" /><span>Avaliação</span><input className="ex-in" type="date" {...inp("aval")} /></label>
              </div>
              <div className="ex-phys">
                {PHYS.map(([k, l, u, el, inv]) => {
                  const v = numOf(f[k] as string), r = v == null || !el ? 0 : inv ? Math.min(1, el / v) : Math.min(1, v / el);
                  return (
                    <label className={`ex-m ${cls(k)}`} data-f={k} key={k}>
                      <span className="ex-m-l">{l}</span>
                      <span className="ex-m-v"><input className="ex-in" inputMode="decimal" placeholder="—" autoComplete="off" value={f[k] as string}
                        onChange={(e) => set(k, e.target.value.replace(/[^\d,.]/g, "").replace(".", ",") as never)} /><i>{u}</i></span>
                      {el ? (
                        <span className="ex-m-r"><span className="ex-m-b"><i style={{ width: `${(r * 100).toFixed(1)}%`, background: v == null ? "transparent" : r > 0.92 ? "var(--green)" : r > 0.8 ? "var(--yellow)" : "var(--orange)" }} /></span>
                          <small>Elite {String(el).replace(".", ",")} {u}</small></span>
                      ) : <span className="ex-m-r"><small>Sem referência de elite</small></span>}
                    </label>
                  );
                })}
                <div className="ex-m auto"><span className="ex-m-l">IMC</span><span className="ex-m-v"><b>{hN && wN ? fmt(wN / (hN / 100) ** 2, 1) : "—"}</b></span><span className="ex-m-r"><small>Calculado com altura e peso</small></span></div>
              </div>
              <p className="na-info" style={{ marginTop: 16 }}><Ic n="info" /><span>Para guardar uma nova avaliação no histórico (gráfico de evolução), use <b>Adicionar dados</b> na aba Físico do perfil.</span></p>
            </div>
          )}

          {tab === "tecnico" && (
            <div className="ex-p in">
              <div className="ex-ph"><span>03</span><div><h2>Técnico</h2><p>Toque no campo: primeiro toque é a posição principal, os seguintes são secundárias.</p></div></div>
              <div className="ex-t1">
                <div className="ex-card ex-pitchc">
                  <PitchPicker main={f.main} secs={f.secs} changed={changed.includes("main") || changed.includes("secs")}
                    onChange={(m, sc) => { setF((o) => (o ? { ...o, main: m, secs: sc } : o)); setErrs((o) => ({ ...o, pos: false })); }} onLimit={() => toast("Até 3 posições secundárias")} />
                  <PosSummary main={f.main} secs={f.secs} />
                  <em className={`err ${errs.pos ? "on" : ""}`}>Escolha a posição principal no campo.</em>
                </div>
                <div className="ex-col">
                  <div className="ex-card"><h3>Pé dominante</h3>
                    <div className={`segf ${cls("foot")}`} role="radiogroup" data-f="foot">
                      {["Direito", "Esquerdo", "Ambidestro"].map((x) => <label key={x}><input type="radio" name="foot" checked={f.foot === x} onChange={() => set("foot", x)} /><span>{x}</span></label>)}
                    </div></div>
                  <div className="ex-card"><h3>Altura de jogo</h3>
                    <div className={`segf ${cls("alt")}`} role="radiogroup" data-f="alt">
                      {["Baixo", "Médio", "Alto"].map((x) => <label key={x}><input type="radio" name="alt" checked={f.alt === x} onChange={() => set("alt", x)} /><span>{x}</span></label>)}
                    </div></div>
                  <div className={`ex-card ${cls("estilo")}`}><h3>Estilo de jogo</h3>
                    {chips("estilo", STYLES)}
                    {sugStyles.length > 0 && <p className="ex-sug"><small>Combina com a função: {sugStyles.join(" · ")}</small></p>}
                  </div>
                </div>
              </div>
              <div className="ex-g2 mt">
                <div className={`ex-card ${cls("f1")}`}><h3>Função tática principal</h3>{chips("f1", ROLES)}</div>
                <div className={`ex-card ${cls("f2")}`}><h3>Função tática secundária</h3>{chips("f2", ROLES)}</div>
                {tagBox("strong", "Pontos fortes", "#30D158")}
                {tagBox("dev", "Pontos a desenvolver", "#FF9F0A")}
              </div>
            </div>
          )}

          {tab === "stats" && <div className="ex-p in"><StatsPanel ed={stats} focusKey={focusStat} /></div>}
        </form>

        <div className={`ex-bar ${isDirty ? "on" : ""}`} aria-live="polite">
          <span className="ex-bar-t"><i /><b>{nChanges} {nChanges > 1 ? "alterações" : "alteração"}</b>
            <small>{EX_TABS.filter((t) => dirtyTabs.has(t.k)).map((t) => t.l).join(" · ")}</small></span>
          <button type="button" className="btn g sm" onClick={discard} disabled={saving}>Descartar</button>
          <button type="button" className="btn r sm" onClick={save} disabled={saving}><Ic n="check" />{saving ? "Salvando…" : "Salvar"}</button>
        </div>
      </div>
      {photo.cropper}
      <DeletePlayerDialog open={delOpen} onOpenChange={setDelOpen} player={{ id: p.id, full_name: p.full_name }} onSuccess={() => navigate("/dashboard/atletas")} />
    </View>
  );
}
