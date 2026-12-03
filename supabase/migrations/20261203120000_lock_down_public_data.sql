-- =====================================================================
-- Restringe o que visitantes (anon) conseguem ler.
--
-- PARTE 1 — rodar ANTES do deploy do front
--   a) get_public_player_season_stats: estatísticas por temporada somente de
--      atletas públicos (substitui a leitura direta da view unificada pelo
--      perfil público).
--   b) public_players_safe sem colunas internas de scouting que o site
--      público não usa (valor de mercado, pontos a desenvolver, etc.).
--      Continuam: dados básicos, físicos, vídeo, notas e posição.
--
-- PARTE 2 — rodar DEPOIS do deploy do front
--   Visitante deixa de ler unified_player_season_stats (todos os atletas,
--   inclusive não publicados). Usuários logados continuam lendo.
-- =====================================================================

-- ---------------- PARTE 1 ----------------

CREATE OR REPLACE FUNCTION public.get_public_player_season_stats(p_player_id uuid)
RETURNS SETOF public.unified_player_season_stats
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT u.*
  FROM public.unified_player_season_stats u
  WHERE u.player_id = p_player_id
    AND EXISTS (SELECT 1 FROM public.public_players_safe p WHERE p.id = p_player_id);
$$;

GRANT EXECUTE ON FUNCTION public.get_public_player_season_stats(uuid) TO anon, authenticated, service_role;

-- DROP sem CASCADE: se algum objeto depender da view, falha e nada muda.
BEGIN;
DROP VIEW public.public_players_safe;

CREATE VIEW public.public_players_safe AS
 SELECT p.id,
    p.slug,
    p.full_name,
    p."position",
    p.secondary_positions,
    p.birth_date,
    p.age,
    p.height,
    p.dominant_foot,
    p.nationality,
    public.resolve_current_club(p.id) AS current_club,
    p.country,
    p.photo_url,
    p.bio_public,
    p.highlight_video_url,
    p.is_public,
    p.is_archived,
    p.auto_rating,
    p.play_style,
    p.primary_tactical_role,
    p.secondary_tactical_role,
    p.wingspan,
    p.created_at,
    p.updated_at,
    COALESCE(ph.weight, p.weight) AS weight,
    COALESCE(ph.body_fat_percentage, p.body_fat_percentage) AS body_fat_percentage,
    COALESCE(ph.muscle_mass, p.muscle_mass) AS muscle_mass,
    COALESCE(ph.max_speed, p.max_speed) AS max_speed,
    COALESCE(ph.sprint_30m, p.sprint_30m) AS sprint_30m,
    COALESCE(ph.vo2_max, p.vo2_max) AS vo2_max
   FROM public.players p
     LEFT JOIN LATERAL ( SELECT player_physical_history.weight,
            player_physical_history.body_fat_percentage,
            player_physical_history.muscle_mass,
            player_physical_history.max_speed,
            player_physical_history.sprint_30m,
            player_physical_history.vo2_max
           FROM player_physical_history
          WHERE player_physical_history.player_id = p.id
          ORDER BY player_physical_history.recorded_at DESC
         LIMIT 1) ph ON true
  WHERE p.is_public = true AND (p.is_archived = false OR p.is_archived IS NULL);

GRANT SELECT ON public.public_players_safe TO anon, authenticated, service_role;
COMMIT;

-- ---------------- PARTE 2 ----------------

REVOKE SELECT ON public.unified_player_season_stats FROM anon;
