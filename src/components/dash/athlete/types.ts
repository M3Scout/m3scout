/** linha de `players` usada no perfil, no cadastro e na edição */
export interface Athlete {
  id: string; slug: string | null; full_name: string; position: string | null; secondary_positions: string[] | null;
  age: number | null; birth_date: string | null; nationality: string | null; current_club: string | null; country: string | null;
  height: number | null; dominant_foot: string | null; photo_url: string | null; bio_public: string | null;
  highlight_video_url: string | null; is_public: boolean | null;
  contract_start: string | null; contract_end: string | null; contract_notes: string | null; salary_info: string | null;
  release_clause: string | null; contract_status: string | null; agent_name: string | null; agent_contact: string | null;
  m3_contract_start: string | null; m3_contract_end: string | null; m3_contract_file_url: string | null;
  weight: number | null; body_fat_percentage: number | null; muscle_mass: number | null; wingspan: number | null;
  max_speed: number | null; sprint_30m: number | null; vo2_max: number | null; last_physical_evaluation: string | null;
  playing_height_preference: string | null; play_style: string | null; primary_tactical_role: string | null;
  secondary_tactical_role: string | null; strengths: string[] | null; areas_to_develop: string[] | null;
  physical_status: string | null; medical_notes: string | null; internal_notes: string | null;
  auto_rating: number | null; auto_potential: number | null;
  market_value: number | null; market_value_currency: string | null; market_value_trend: string | null;
}
