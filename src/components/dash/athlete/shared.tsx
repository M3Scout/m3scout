import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Ic } from "../icons";
import { fmt } from "../ui";
import "./athlete.css";

/* =====================================================================
   Peças do perfil / cadastro / edição de atleta (design v4–v8)
   ===================================================================== */

/* ---------- posições: código do design ↔ valor gravado no banco ---------- */
export const POS_CODES = ["GOL", "LD", "LE", "ZAG", "VOL", "MEI", "MEA", "PD", "PE", "CA", "SA"] as const;
export type PosCode = (typeof POS_CODES)[number];
export const POS_NAME: Record<PosCode, string> = {
  GOL: "Goleiro", LD: "Lateral Direito", LE: "Lateral Esquerdo", ZAG: "Zagueiro", VOL: "Volante",
  MEI: "Meia", MEA: "Meia Atacante", PD: "Ponta Direita", PE: "Ponta Esquerda", CA: "Centroavante", SA: "Segundo Atacante",
};
export const POS_LABEL: Record<PosCode, string> = {
  GOL: "Goleiro", LD: "Lateral direito", LE: "Lateral esquerdo", ZAG: "Zagueiro", VOL: "Volante",
  MEI: "Meia", MEA: "Meia-atacante", PD: "Ponta direita", PE: "Ponta esquerda", CA: "Centroavante", SA: "Segundo atacante",
};
export const POS_C: Record<PosCode, string> = {
  GOL: "#8E8E93", LD: "#64D2FF", LE: "#64D2FF", ZAG: "#30D158", VOL: "#BF5AF2", MEI: "#FFD60A",
  MEA: "#FFD60A", PD: "#FF375F", PE: "#FF375F", CA: "#FF9F0A", SA: "#FF9F0A",
};
export const POS_XY: Record<PosCode, [number, number]> = {
  GOL: [6, 50], LD: [26, 86], ZAG: [19, 50], LE: [26, 14], VOL: [38, 50], MEI: [52, 34],
  MEA: [62, 56], PD: [74, 86], PE: [74, 14], SA: [78, 38], CA: [88, 52],
};
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
/** "Meia Atacante" | "MEA" | "meia-atacante" → "MEA" */
export const posCode = (p: string | null | undefined): PosCode | null => {
  if (!p) return null;
  const up = p.trim().toUpperCase();
  if ((POS_CODES as readonly string[]).includes(up)) return up as PosCode;
  const n = norm(p).replace(/-/g, " ");
  const hit = POS_CODES.find((c) => norm(POS_NAME[c]) === n);
  if (hit) return hit;
  if (n === "atacante") return "CA";
  if (n.startsWith("meio")) return "MEI";
  return null;
};
export const posLabel = (p: string | null | undefined) => {
  const c = posCode(p);
  return c ? POS_LABEL[c] : p || "Sem posição";
};
export const posC = (p: string | null | undefined) => {
  const c = posCode(p);
  return c ? POS_C[c] : "#8E8E93";
};
export const isGoalkeeper = (p: string | null | undefined) => posCode(p) === "GOL";

/* ---------- datas e números ---------- */
export const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "2026-03-31" (ou ISO completo) → Date local, sem fuso */
export const D = (s: string) => {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};
export const dLong = (s: string | null | undefined) => {
  if (!s) return "—";
  const d = D(s);
  return `${d.getDate()} ${MES[d.getMonth()]} ${d.getFullYear()}`;
};
export const dBR = (s: string | null | undefined) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");
export const days = (a: string, b: string) => Math.round((D(b).getTime() - D(a).getTime()) / 864e5);
export const todayISO = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};
export const ageOf = (s: string | null | undefined) => {
  if (!s) return null;
  const d = D(s), n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--;
  return a;
};
const SYM: Record<string, string> = { EUR: "€", USD: "US$ ", BRL: "R$ " };
export const money = (v: number | null | undefined, c = "EUR") => {
  if (v == null || !Number.isFinite(v)) return "—";
  const s = SYM[c] ?? "";
  return s + (v >= 1e6 ? fmt(v / 1e6, 2).replace(/,00$/, "") + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : String(v));
};
export const moneyFull = (v: number, c = "EUR") =>
  (SYM[c] ?? "") + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** cor das notas de jogo (escala 0–10) */
export const noteC = (v: number) => (v < 6 ? "#FF3B30" : v < 6.5 ? "#FF9F0A" : v < 7 ? "#FFD60A" : v < 8 ? "#30D158" : v < 9 ? "#64D2FF" : "#5E5CE6");
export const scoreLabel = (s: number) => (s >= 65 ? "Alto" : s >= 50 ? "Médio" : "Baixo");
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const ytId = (url: string) => url.match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/)?.[1] ?? null;
export const slugify = (name: string) =>
  name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export const COUNTRIES = ["Brasil", "Argentina", "Bolívia", "Chile", "Colômbia", "Equador", "Paraguai", "Peru", "Uruguai", "Venezuela", "Portugal", "Espanha", "Itália", "França", "Alemanha", "Outro"];
export const withCurrent = (list: string[], v: string | null | undefined) => (v && !list.includes(v) ? [v, ...list] : list);

/* ---------- blocos ---------- */
/** cabeçalho numerado de seção: "01  Temporada 2026" */
export function Sh({ n, t, children }: { n: number; t: ReactNode; children?: ReactNode }) {
  return (
    <div className="pf-sh">
      <span className="pf-n">{String(n).padStart(2, "0")}</span>
      <h2>{t}</h2>
      {children && <div className="pf-sh-a">{children}</div>}
    </div>
  );
}
export function Kv({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd>{v ?? "—"}</dd></div>
      ))}
    </dl>
  );
}
export function NoData({ t, sub, children }: { t: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="nodata">
      <Ic n="info" />
      <b>{t}</b>
      {sub && <span>{sub}</span>}
      {children}
    </div>
  );
}
export function Loading() {
  return <div className="nodata"><Ic n="refresh" className="spin" /><b>Carregando…</b></div>;
}

/* ---------- radar ---------- */
export function Radar({ vals, labels, c, refVals, raw, aria = "Radar", h = 280, showVals = true }: {
  vals: (number | null)[]; labels: string[]; c: string; refVals?: number[]; raw?: string[]; aria?: string; h?: number; showVals?: boolean;
}) {
  const N = labels.length, cx = 150, cy = 140, R = 96;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / N;
    return [cx + (Math.cos(a) * R * v) / 100, cy + (Math.sin(a) * R * v) / 100];
  };
  const poly = (vs: (number | null)[]) => vs.map((v, i) => pt(i, v ?? 0).map((n) => n.toFixed(1)).join(",")).join(" ");
  return (
    <svg className="pf-radar" viewBox={`0 0 300 ${h}`} role="img" aria-label={aria}>
      {[25, 50, 75, 100].map((s) => <polygon key={s} className="rg" points={poly(labels.map(() => s))} />)}
      {labels.map((_, i) => <line key={i} className="rg" x1={cx} y1={cy} x2={pt(i, 100)[0]} y2={pt(i, 100)[1]} />)}
      {refVals && <polygon points={poly(refVals)} fill="none" stroke="#FF3B30" strokeWidth="1.6" strokeDasharray="5 4" />}
      <g className="rp" style={{ ["--c" as string]: c }}>
        <polygon points={poly(vals)} fill={c} fillOpacity=".2" stroke={c} strokeWidth="2.2" strokeLinejoin="round" />
        {vals.map((v, i) => (v == null ? null : <circle key={i} cx={pt(i, v)[0]} cy={pt(i, v)[1]} r="3.6" fill={c} />))}
      </g>
      {labels.map((l, i) => {
        const [x, y] = pt(i, 126);
        return (
          <g key={l}>
            <text x={x} y={y - 3} textAnchor="middle">{l}</text>
            {showVals && (
              <text className="rv" x={x} y={y + 12} textAnchor="middle" fill={vals[i] == null ? "var(--l3)" : c}>
                {vals[i] == null ? "s/ dado" : raw ? raw[i] : vals[i]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/* ---------- linha com área ---------- */
let lineSeq = 0;
export function Line({ vals, labels, c, w = 900, h = 220, min, max, fmtY, aria = "Gráfico" }: {
  vals: (number | null)[]; labels: string[]; c: string; w?: number; h?: number; min?: number; max?: number; fmtY?: (v: number) => string; aria?: string;
}) {
  const id = useRef(`lg${++lineSeq}`).current;
  const p = { l: 44, r: 16, t: 18, b: 30 };
  const ok = vals.filter((v): v is number => v != null);
  if (!ok.length) return null;
  const lo = min ?? Math.min(...ok), hi = max ?? Math.max(...ok), pad = (hi - lo || 1) * 0.18;
  const y0 = min != null ? min : lo - pad, y1 = hi + pad;
  const X = (i: number) => p.l + (w - p.l - p.r) * (vals.length === 1 ? 0.5 : i / (vals.length - 1));
  const Y = (v: number) => p.t + (h - p.t - p.b) * (1 - (v - y0) / (y1 - y0));
  const pts = vals.map((v, i) => (v == null ? null : [X(i), Y(v)])).filter(Boolean) as number[][];
  let d = "";
  pts.forEach(([x, y], i) => {
    if (!i) d = `M${x} ${y}`;
    else {
      const [px, py] = pts[i - 1], mx = (px + x) / 2;
      d += ` C${mx} ${py} ${mx} ${y} ${x} ${y}`;
    }
  });
  const ticks = [0, 0.5, 1].map((k) => y0 + (y1 - y0) * k);
  return (
    <svg className="pf-line" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={aria}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c} stopOpacity=".28" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      {ticks.map((t, i) => (
        <g key={i}>
          <line className="gl" x1={p.l} x2={w - p.r} y1={Y(t)} y2={Y(t)} />
          <text className="ax" x={p.l - 8} y={Y(t) + 4} textAnchor="end">{fmtY ? fmtY(t) : fmt(t, 1)}</text>
        </g>
      ))}
      {pts.length > 1 && <path d={`${d} L${pts[pts.length - 1][0]} ${h - p.b} L${pts[0][0]} ${h - p.b}Z`} fill={`url(#${id})`} />}
      <path className="ln" d={d} stroke={c} pathLength={1} />
      {pts.map(([x, y], i) => (
        <g key={i} className="pt" style={{ ["--k" as string]: i }}>
          <circle cx={x} cy={y} r={i === pts.length - 1 ? 5.5 : 4} fill={i === pts.length - 1 ? c : "#0f0f10"} stroke={c} strokeWidth="2" />
        </g>
      ))}
      {labels.map((l, i) => <text key={i} className="ax" x={X(i)} y={h - 8} textAnchor="middle">{l}</text>)}
    </svg>
  );
}

/* ---------- campo com posições ---------- */
const PITCH_LINES = (
  <g className="pp-l">
    <rect x=".5" y=".5" width="104" height="67" rx="1" />
    <path d="M52.5 .5v67M.5 13.85h16.5v40.3H.5M104.5 13.85H88v40.3h16.5" />
    <circle cx="52.5" cy="34" r="9.15" />
  </g>
);
export function PitchMini({ spots }: { spots: [PosCode, boolean][] }) {
  return (
    <svg viewBox="-2 -2 109 72" aria-hidden="true">
      {PITCH_LINES}
      {spots.map(([p, main]) => {
        const [x, y] = POS_XY[p];
        return (
          <g key={p} className={`pp-s ${main ? "m" : ""}`}>
            <circle cx={x * 1.05} cy={y * 0.68} r={main ? 9 : 7} className="glow" />
            <circle cx={x * 1.05} cy={y * 0.68} r={main ? 4.4 : 3.6} />
            <text x={x * 1.05} y={y * 0.68 + (main ? 8.6 : 7.4)} textAnchor="middle">{p}</text>
          </g>
        );
      })}
    </svg>
  );
}
/** campo para escolher posições: 1º toque = principal, seguintes = secundárias (até 3) */
export function PitchPicker({ main, secs, onChange, onLimit, changed }: {
  main: PosCode | null; secs: PosCode[]; onChange: (main: PosCode | null, secs: PosCode[]) => void; onLimit: () => void; changed?: boolean;
}) {
  const tap = (p: PosCode) => {
    if (p === main) onChange(secs[0] ?? null, secs.slice(1));
    else if (secs.includes(p)) onChange(main, secs.filter((x) => x !== p));
    else if (!main) onChange(p, secs);
    else if (secs.length < 3) onChange(main, [...secs, p]);
    else onLimit();
  };
  return (
    <div className={`na-pitch ${changed ? "chg" : ""}`} data-pitch>
      <svg viewBox="-2 -2 109 72" aria-hidden="true">{PITCH_LINES}</svg>
      {POS_CODES.map((p) => (
        <button
          key={p} type="button"
          className={`pdot ${p === main ? "m" : ""} ${secs.includes(p) ? "s" : ""}`}
          style={{ left: `${POS_XY[p][0]}%`, top: `${POS_XY[p][1]}%`, ["--c" as string]: POS_C[p] }}
          aria-pressed={p === main || secs.includes(p)} aria-label={POS_LABEL[p]} onClick={() => tap(p)}
        >
          <b>{p}</b><small>{POS_LABEL[p]}</small>
        </button>
      ))}
    </div>
  );
}
export function PosSummary({ main, secs, onClear }: { main: PosCode | null; secs: PosCode[]; onClear?: () => void }) {
  return (
    <div className="na-pl">
      <div><small>Principal <b>*</b></small>
        <span className="ph-chip">{main ? <span className="pill c" style={{ ["--c" as string]: POS_C[main] }}>{POS_LABEL[main]}</span> : "Nenhuma"}</span>
      </div>
      <div><small>Secundárias</small>
        <span className="ph-chips">{secs.length ? secs.map((p) => <span key={p} className="pill">{POS_LABEL[p]}</span>) : "—"}</span>
      </div>
      {onClear && <button type="button" className="lnk" onClick={onClear}>Limpar</button>}
    </div>
  );
}

/* ---------- abas com indicador deslizante ---------- */
export function Tabs<T extends string>({ tabs, cur, onPick, label, className = "", dirty }: {
  tabs: { k: T; l: string; i: string }[]; cur: T; onPick: (t: T) => void; label: string; className?: string; dirty?: Set<string>;
}) {
  const inRef = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLElement>(null);
  const place = () => {
    const b = inRef.current?.querySelector<HTMLElement>(`[data-t="${cur}"]`);
    if (b && ind.current) { ind.current.style.width = b.offsetWidth + "px"; ind.current.style.transform = `translateX(${b.offsetLeft}px)`; }
  };
  useLayoutEffect(place);
  useEffect(() => {
    inRef.current?.querySelector<HTMLElement>(`[data-t="${cur}"]`)?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [cur]);
  useEffect(() => {
    window.addEventListener("resize", place);
    document.fonts?.ready.then(place);
    const t = window.setTimeout(place, 350);
    return () => { window.removeEventListener("resize", place); window.clearTimeout(t); };
  });
  const onKey = (e: React.KeyboardEvent) => {
    if (!/Arrow(Left|Right)/.test(e.key)) return;
    const i = tabs.findIndex((x) => x.k === cur);
    const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length].k;
    onPick(n);
    window.setTimeout(() => inRef.current?.querySelector<HTMLElement>(`[data-t="${n}"]`)?.focus(), 0);
  };
  return (
    <nav className={`pf-tabs ${className}`} style={{ ["--s" as string]: 2 }} role="tablist" aria-label={label}>
      <div className="pf-tabs-in" ref={inRef} onKeyDown={onKey}>
        {tabs.map((t) => (
          <button key={t.k} type="button" role="tab" data-t={t.k} data-xt={t.k} aria-selected={t.k === cur}
            className={dirty?.has(t.k) ? "dirty" : ""} tabIndex={t.k === cur ? 0 : -1} onClick={() => onPick(t.k)}>
            <Ic n={t.i} /><span>{t.l}</span>{dirty && <em className="ex-dot" />}
          </button>
        ))}
        <i ref={ind} />
      </div>
    </nav>
  );
}

/* ---------- diálogo (folha) nativo ---------- */
export function Sheet({ open, title, sub, onClose, onSubmit, saving, children, submitLabel = "Salvar" }: {
  open: boolean; title: string; sub?: string; onClose: () => void; onSubmit: (fd: FormData) => void; saving?: boolean; children: ReactNode; submitLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog className="sheetd" ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && (
        <form method="dialog" className="dlg-f" onSubmit={(e) => { e.preventDefault(); onSubmit(new FormData(e.currentTarget)); }}>
          <div className="sd-h">
            <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
            <button className="iconb" type="button" aria-label="Fechar" onClick={onClose}><Ic n="x" /></button>
          </div>
          <div className="sd-b">{children}</div>
          <div className="pm-f">
            <button className="btn g" type="button" onClick={onClose}>Cancelar</button>
            <button className="btn r" type="submit" disabled={saving}>{saving ? "Salvando…" : submitLabel}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}

/** botão que pede um segundo toque para confirmar (exclusões) */
export function useArm(ms = 3500) {
  const t = useRef<number>();
  useEffect(() => () => window.clearTimeout(t.current), []);
  return (el: HTMLElement, onConfirm: () => void, onArm?: () => void) => {
    if (el.dataset.armed) { delete el.dataset.armed; el.classList.remove("armed"); onConfirm(); return; }
    el.dataset.armed = "1"; el.classList.add("armed"); onArm?.();
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => { delete el.dataset.armed; el.classList.remove("armed"); }, ms);
  };
}
