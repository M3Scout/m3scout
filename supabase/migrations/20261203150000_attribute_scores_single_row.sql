-- =====================================================================
-- Uma única nota por atleta/temporada em player_attribute_scores.
--
-- O motor atual (TypeScript, v25-ts) grava uma linha agregada por
-- temporada (competition_id NULL). Linhas antigas por competição, do motor
-- SQL desativado, continuavam na tabela e entravam na média das telas
-- (perfil, painel, comparação e site público), misturando nota velha com
-- a nova. Só admin pode apagar pelo RLS, então a limpeza é feita aqui.
-- =====================================================================

-- 1) Ao gravar a nota agregada, remove as linhas por competição da mesma temporada
CREATE OR REPLACE FUNCTION public.trg_pas_drop_per_competition_rows()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.competition_id IS NULL THEN
    DELETE FROM public.player_attribute_scores
    WHERE player_id = NEW.player_id
      AND season_year = NEW.season_year
      AND competition_id IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS pas_drop_per_competition_rows ON public.player_attribute_scores;
CREATE TRIGGER pas_drop_per_competition_rows
  AFTER INSERT OR UPDATE ON public.player_attribute_scores
  FOR EACH ROW EXECUTE FUNCTION public.trg_pas_drop_per_competition_rows();

-- 2) Limpeza única: linhas por competição onde já existe a nota agregada
DELETE FROM public.player_attribute_scores s
WHERE s.competition_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.player_attribute_scores a
    WHERE a.player_id = s.player_id
      AND a.season_year = s.season_year
      AND a.competition_id IS NULL
  );
