-- =====================================================================
-- Scout ao vivo: "Passe Progressivo" passa a contar também como passe certo.
--
-- Regra do sistema: progressivos são um subconjunto dos passes certos
-- (total de passes = certos + errados). Antes, o botão de progressivo só
-- somava em progressive_passes, e o passe não entrava nos certos se o scout
-- não marcasse também "Passe Certo".
--
-- Vale para eventos registrados a partir desta migration; jogos antigos não
-- são alterados. Mesma função de antes (última versão em
-- 20260611000000_add_progressive_passes_shots_on_post.sql) + o bloco final.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.apply_event_stats(
  p_delta      integer,
  p_event_type text,
  p_match_id   uuid,
  p_player_id  uuid
) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
AS $function$
DECLARE
  v_column_name text;
BEGIN
  v_column_name := CASE p_event_type
    WHEN 'goal'              THEN 'goals'
    WHEN 'shot'              THEN 'shots'
    WHEN 'shot_on_target'    THEN 'shots_on_target'
    WHEN 'shot_on_post'      THEN 'shots_on_post'
    WHEN 'offside'           THEN 'offsides'
    WHEN 'shot_blocked'      THEN 'shots_blocked'
    WHEN 'penalty_won'       THEN 'penalties_won'
    WHEN 'assist'            THEN 'assists'
    WHEN 'key_pass'          THEN 'key_passes'
    WHEN 'chance_created'    THEN 'chances_created'
    WHEN 'pass_success'      THEN 'passes_completed'
    WHEN 'pass_total'        THEN 'passes_total'
    WHEN 'progressive_pass'  THEN 'progressive_passes'
    WHEN 'cross_success'     THEN 'crosses_success'
    WHEN 'cross_failed'      THEN 'crosses_failed'
    WHEN 'dribble_success'   THEN 'dribbles_success'
    WHEN 'dribble_attempt'   THEN 'dribbles_total'
    WHEN 'foul_suffered'     THEN 'fouls_suffered'
    WHEN 'possession_lost'   THEN 'possession_lost'
    WHEN 'ball_action'       THEN 'ball_actions'
    WHEN 'tackle'            THEN 'tackles'
    WHEN 'interception'      THEN 'interceptions'
    WHEN 'recovery'          THEN 'recoveries'
    WHEN 'steal'             THEN 'steals'
    WHEN 'clearance'         THEN 'clearances'
    WHEN 'duel_won'          THEN 'duels_won'
    WHEN 'duel_total'        THEN 'duels_total'
    WHEN 'aerial_duel_won'   THEN 'aerial_duels_won'
    WHEN 'aerial_duel_total' THEN 'aerial_duels_total'
    WHEN 'ground_duel_won'   THEN 'duels_won'
    WHEN 'ground_duel_total' THEN 'duels_total'
    WHEN 'foul_committed'    THEN 'fouls_committed'
    WHEN 'was_dribbled'      THEN 'was_dribbled'
    WHEN 'blocked_shot'      THEN 'blocked_shots'
    WHEN 'yellow'            THEN 'yellow_cards'
    WHEN 'red'               THEN 'red_cards'
    WHEN 'save'              THEN 'saves'
    WHEN 'goal_conceded'     THEN 'goals_conceded'
    ELSE NULL
  END;

  IF v_column_name IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.match_player_stats (match_id, player_id)
  VALUES (p_match_id, p_player_id)
  ON CONFLICT (match_id, player_id) DO NOTHING;

  EXECUTE format(
    'UPDATE public.match_player_stats SET %I = GREATEST(0, %I + $1) WHERE match_id = $2 AND player_id = $3',
    v_column_name,
    v_column_name
  ) USING p_delta, p_match_id, p_player_id;

  -- Passe progressivo também é um passe certo (os progressivos são um
  -- subconjunto dos certos). +1 ao registrar, -1 ao desfazer.
  IF p_event_type = 'progressive_pass' THEN
    UPDATE public.match_player_stats
       SET passes_completed = GREATEST(0, passes_completed + p_delta)
     WHERE match_id = p_match_id AND player_id = p_player_id;
  END IF;
END;
$function$;
