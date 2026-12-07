/**
 * Prévia de link (Open Graph) do perfil público do atleta.
 *
 * Robôs de redes sociais (WhatsApp, Facebook, X, LinkedIn, Telegram…) não
 * executam JavaScript, então não enxergam as meta tags que o app React põe
 * na página. O vercel.json reescreve /atleta/:slug para esta função quando o
 * User-Agent é de um desses robôs; pessoas continuam recebendo o app normal.
 *
 * Substitui a edge function og-player do Supabase: o gateway do Supabase
 * entrega HTML como text/plain (com sandbox), o que impede a prévia.
 */
import { SITE_URL, escapeHtml, rest } from "./_public";

const FALLBACK_IMAGE = `${SITE_URL}/og-default.png`;
const DEFAULT_DESCRIPTION =
  "Agência especializada em scouting profissional, análise de desempenho e gestão de carreiras de atletas de futebol.";

type Player = { full_name: string; position: string | null; current_club: string | null; photo_url: string | null };

function renderHtml(o: { title: string; description: string; image: string; url: string }) {
  const t = escapeHtml(o.title), d = escapeHtml(o.description), i = escapeHtml(o.image), u = escapeHtml(o.url);
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${t}</title>
  <meta name="description" content="${d}" />
  <link rel="canonical" href="${u}" />
  <meta property="og:type" content="profile" />
  <meta property="og:site_name" content="M3 Agency" />
  <meta property="og:locale" content="pt_BR" />
  <meta property="og:title" content="${t}" />
  <meta property="og:description" content="${d}" />
  <meta property="og:url" content="${u}" />
  <meta property="og:image" content="${i}" />
  <meta property="og:image:secure_url" content="${i}" />
  <meta property="og:image:alt" content="${t}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${t}" />
  <meta name="twitter:description" content="${d}" />
  <meta name="twitter:image" content="${i}" />
</head>
<body>
  <p><a href="${u}">${t}</a></p>
</body>
</html>`;
}

export async function GET(request: Request): Promise<Response> {
  const slug = new URL(request.url).searchParams.get("slug")?.trim() ?? "";
  const url = `${SITE_URL}/atleta/${encodeURIComponent(slug)}`;
  let player: Player | null = null;

  if (slug) {
    try {
      const rows = await rest<Player[]>(
        `public_players_safe?select=full_name,position,current_club,photo_url&slug=eq.${encodeURIComponent(slug)}&limit=1`
      );
      player = rows[0] ?? null;
    } catch (e) {
      console.error("[og-player]", e);
    }
  }

  const html = player
    ? renderHtml({
        title: `${player.full_name} — M3 Agency`,
        description: [player.position, player.current_club, "Perfil oficial na M3 Agency"].filter(Boolean).join(" · "),
        image: player.photo_url || FALLBACK_IMAGE,
        url,
      })
    : renderHtml({ title: "M3 Agency — Gestão de Atletas", description: DEFAULT_DESCRIPTION, image: FALLBACK_IMAGE, url });

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // 5 min no CDN: atualizações de foto/clube aparecem rápido
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
