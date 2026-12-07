/**
 * Valores PÚBLICOS do Supabase (os mesmos do .env versionado e do bundle do
 * site) para as funções do Vercel em /api, que não leem o .env do Vite.
 * As leituras passam pelo RLS e pelas views públicas — nada sensível aqui.
 */
export const SUPABASE_URL = process.env.VITE_SUPABASE_URL || "https://httxbfcvzknyncprzcuy.supabase.co";
export const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_A8Dy22KjjC5kwTY0gkJMCQ_qOlUpsQX";
export const SITE_URL = "https://www.m3agency.com.br";

/** GET no PostgREST com a chave pública */
export async function rest<T>(pathAndQuery: string): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
