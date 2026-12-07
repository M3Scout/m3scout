/**
 * Sitemap dinâmico do site público — servido em /sitemap.xml (ver vercel.json).
 * Páginas fixas + atletas publicados (public_players_safe) + notícias publicadas.
 */
// Helpers embutidos: o Node do Vercel (ESM) não resolve import relativo sem extensão.
/**
 * Valores PÚBLICOS do Supabase (os mesmos do .env versionado e do bundle do
 * site) para as funções do Vercel em /api, que não leem o .env do Vite.
 * As leituras passam pelo RLS e pelas views públicas — nada sensível aqui.
 */
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://httxbfcvzknyncprzcuy.supabase.co";
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_A8Dy22KjjC5kwTY0gkJMCQ_qOlUpsQX";
const SITE_URL = "https://www.m3agency.com.br";

/** GET no PostgREST com a chave pública */
async function rest<T>(pathAndQuery: string): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");

const STATIC_PAGES: [path: string, changefreq: string, priority: string][] = [
  ["/", "weekly", "1.0"],
  ["/atletas", "weekly", "0.9"],
  ["/representacao-de-talentos", "monthly", "0.7"],
  ["/sobre", "monthly", "0.6"],
  ["/imprensa", "weekly", "0.7"],
  ["/competitions", "weekly", "0.5"],
  ["/contato", "yearly", "0.5"],
];

type Row = { slug: string | null; updated_at: string | null };

const urlTag = (loc: string, lastmod: string | null, changefreq: string, priority: string) =>
  [
    "  <url>",
    `    <loc>${escapeHtml(loc)}</loc>`,
    lastmod ? `    <lastmod>${lastmod.slice(0, 10)}</lastmod>` : null,
    `    <changefreq>${changefreq}</changefreq>`,
    `    <priority>${priority}</priority>`,
    "  </url>",
  ].filter(Boolean).join("\n");

export async function GET(): Promise<Response> {
  const urls = STATIC_PAGES.map(([p, f, pr]) => urlTag(`${SITE_URL}${p}`, null, f, pr));
  try {
    const [players, news] = await Promise.all([
      rest<Row[]>("public_players_safe?select=slug,updated_at&slug=not.is.null&order=full_name"),
      rest<Row[]>("news_articles?select=slug,updated_at&status=eq.published&slug=not.is.null&order=updated_at.desc"),
    ]);
    for (const p of players) if (p.slug) urls.push(urlTag(`${SITE_URL}/atleta/${encodeURIComponent(p.slug)}`, p.updated_at, "weekly", "0.8"));
    for (const n of news) if (n.slug) urls.push(urlTag(`${SITE_URL}/imprensa/${encodeURIComponent(n.slug)}`, n.updated_at, "monthly", "0.6"));
  } catch (e) {
    // sem banco, ainda devolve as páginas fixas
    console.error("[sitemap]", e);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600, s-maxage=3600" },
  });
}
