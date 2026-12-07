import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useAuth } from "@/hooks/authContext";
import { safeArray } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Trophy,
  Upload,
  Download,
  Loader2,
  AlertTriangle,
  Plus,
  Copy,
  HelpCircle,
  Trash2,
  Info,
  Search,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";

// New components
import { CompetitionFilters } from "@/components/competitions/CompetitionFilters";
import { CompetitionRowCard, CompetitionMobileCard } from "@/components/competitions/CompetitionRowCard";
import { getTierFromCoefficient, getTierAdminBadgeClass, getTierThresholdsTooltip } from "@/lib/tierClassification";
import { PermissionGate } from "@/components/auth/PermissionGate";
import { Seg, Title, View } from "@/components/dash/ui";

interface Competition {
  id: string;
  name: string;
  display_name: string | null;
  competition_code: string | null;
  country: string;
  state: string | null;
  type: string;
  division: string | null;
  phase: string | null;
  base_coefficient: number;
  computed_coefficient: number;
  final_coefficient: number;
  tier: string;
  visibility_score: number | null;
  is_active: boolean;
  is_unique: boolean | null;
  has_phases: boolean;
}

const COMPETITION_TYPES = [
  { value: "league", label: "Liga" },
  { value: "cup", label: "Copa" },
  { value: "state_league", label: "Estadual" },
  { value: "continental", label: "Continental" },
];

const DIVISIONS = ["A1", "A2", "A3", "A4", "Serie A", "Serie B", "Serie C", "Serie D"];

const BRAZILIAN_STATES = [
  "AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT",
  "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO",
];

const CONFIRMATION_TEXT = "EXCLUIR TUDO";

/**
 * Normaliza string para busca fuzzy:
 *  - Remove acentos/diacríticos (NFD + strip combining marks)
 *  - Converte hífens e travessões em espaços
 *  - Colapsa espaços múltiplos
 *  - Lowercase
 * Permite buscar "goias" e encontrar "Goiás", "serie a" → "Série A", etc.
 */
const norm = (str: string) =>
  str
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const Competitions = () => {
  const { isAdmin } = useAuth();
  const isMobile = useIsMobile();
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearch, setMobileSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("all");
  const [moreFilters, setMoreFilters] = useState(false);
  const [typeFilter, setTypeFilter] = useState("all");
  const [stateFilter, setStateFilter] = useState("all");
  const [countryFilter, setCountryFilter] = useState("all");
  const [divisionFilter, setDivisionFilter] = useState("all");
  const [visibilityFilter, setVisibilityFilter] = useState<[number, number]>([0, 100]);
  const [coefficientFilter, setCoefficientFilter] = useState<[number, number]>([0, 1.20]);
  
  // Delete all dialog
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [confirmationInput, setConfirmationInput] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  
  // Single delete dialog
  const [deleteEntry, setDeleteEntry] = useState<Competition | null>(null);
  const [deleteSingleOpen, setDeleteSingleOpen] = useState(false);
  
  // Deduplication dialog
  const [dedupeDialogOpen, setDedupeDialogOpen] = useState(false);
  const [duplicates, setDuplicates] = useState<{ key: string; competitions: Competition[]; canonical: Competition }[]>([]);
  const [isDeduping, setIsDeduping] = useState(false);
  
  // Recalculate state
  const [isRecalculating, setIsRecalculating] = useState(false);
  
  // Create/Edit dialog
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCompetition, setEditingCompetition] = useState<Competition | null>(null);
  const [saving, setSaving] = useState(false);
  
  // Form state
  const [formData, setFormData] = useState({
    name: "",
    display_name: "",
    country: "Brasil",
    state: "",
    type: "league",
    division: "",
    base_coefficient: 1.0,
    visibility_score: 50,
    is_active: true,
    has_phases: false,
  });

  useEffect(() => {
    fetchCompetitions();
  }, []);

  const fetchCompetitions = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("competitions")
      .select("*")
      .order("country")
      .order("name");

    if (data) {
      // is_active é anulável no banco; NULL já era tratado como inativo
      setCompetitions(data.map((c) => ({ ...c, is_active: c.is_active ?? false })));
    }
    if (error) {
      console.error("Error fetching competitions:", error);
    }
    setLoading(false);
  };

  // Get unique values for filters
  const uniqueCountries = useMemo(() => {
    const countries = new Set<string>();
    competitions.forEach((comp) => {
      if (comp.country) countries.add(comp.country);
    });
    return Array.from(countries).sort();
  }, [competitions]);

  const uniqueStates = useMemo(() => {
    const states = new Set<string>();
    competitions.forEach((comp) => {
      if (comp.state) states.add(comp.state);
    });
    return Array.from(states).sort();
  }, [competitions]);

  const uniqueDivisions = useMemo(() => {
    const divisions = new Set<string>();
    competitions.forEach((comp) => {
      if (comp.division) divisions.add(comp.division);
    });
    return Array.from(divisions).sort();
  }, [competitions]);

  const filteredCompetitions = useMemo(() => {
    return competitions.filter((comp) => {
      const searchNorm = norm(searchQuery || mobileSearch || "");
      const matchesSearch =
        searchNorm === "" ||
        norm(comp.name || "").includes(searchNorm) ||
        norm(comp.display_name || "").includes(searchNorm) ||
        norm(comp.state || "").includes(searchNorm) ||
        norm(comp.country || "").includes(searchNorm);
      const matchesTier = tierFilter === "all" || getTierFromCoefficient(comp.final_coefficient) === tierFilter;
      const matchesType = typeFilter === "all" || comp.type === typeFilter;
      const matchesState = stateFilter === "all" || comp.state === stateFilter;
      const matchesCountry = countryFilter === "all" || comp.country === countryFilter;
      const matchesDivision = divisionFilter === "all" || comp.division === divisionFilter;
      const matchesVisibility =
        (comp.visibility_score ?? 50) >= visibilityFilter[0] &&
        (comp.visibility_score ?? 50) <= visibilityFilter[1];
      const matchesCoefficient =
        comp.final_coefficient >= coefficientFilter[0] &&
        comp.final_coefficient <= coefficientFilter[1];
      return matchesSearch && matchesTier && matchesType && matchesState && matchesCountry && matchesDivision && matchesVisibility && matchesCoefficient;
    });
  }, [competitions, searchQuery, mobileSearch, tierFilter, typeFilter, stateFilter, countryFilter, divisionFilter, visibilityFilter, coefficientFilter]);

  const getTypeLabel = (type: string) => {
    const found = COMPETITION_TYPES.find(t => t.value === type);
    return found?.label || type;
  };

  const getTypeColor = (type: string) => {
    const colors: Record<string, string> = {
      league: "admin-badge-primary",
      cup: "admin-badge-warning",
      state_league: "admin-badge-success",
      continental: "admin-badge-default",
    };
    return colors[type] || "admin-badge-default";
  };

  const clearFilters = () => {
    setSearchQuery("");
    setTierFilter("all");
    setTypeFilter("all");
    setStateFilter("all");
    setCountryFilter("all");
    setDivisionFilter("all");
    setVisibilityFilter([0, 100]);
    setCoefficientFilter([0, 1.20]);
  };

  const hasActiveFilters =
    Boolean(searchQuery) ||
    tierFilter !== "all" ||
    typeFilter !== "all" ||
    stateFilter !== "all" ||
    countryFilter !== "all" ||
    divisionFilter !== "all" ||
    visibilityFilter[0] !== 0 ||
    visibilityFilter[1] !== 100 ||
    coefficientFilter[0] !== 0 ||
    coefficientFilter[1] !== 1.20;

  // Open create dialog
  const handleCreate = () => {
    setEditingCompetition(null);
    setFormData({
      name: "",
      display_name: "",
      country: "Brasil",
      state: "",
      type: "league",
      division: "",
      base_coefficient: 1.0,
      visibility_score: 50,
      is_active: true,
      has_phases: false,
    });
    setDialogOpen(true);
  };

  // Open edit dialog
  const handleEdit = (comp: Competition) => {
    setEditingCompetition(comp);
    setFormData({
      name: comp.name,
      display_name: comp.display_name || "",
      country: comp.country,
      state: comp.state || "",
      type: comp.type,
      division: comp.division || "",
      base_coefficient: Number(comp.base_coefficient),
      visibility_score: comp.visibility_score ?? 50,
      is_active: comp.is_active,
      has_phases: comp.has_phases ?? false,
    });
    setDialogOpen(true);
  };

  // Validate form based on rules
  const validateForm = (): string | null => {
    if (!formData.name.trim()) return "Nome é obrigatório";
    
    // base_coefficient range: 0.05 – 5.00
    if (formData.base_coefficient < 0.05 || formData.base_coefficient > 5.00) {
      return "Coeficiente base deve estar entre 0.05 e 5.00";
    }
    
    // visibility_score range: 0 – 100
    if (formData.visibility_score < 0 || formData.visibility_score > 100) {
      return "Visibilidade deve estar entre 0 e 100";
    }
    
    // State is required for state_league type
    if (formData.type === "state_league" && !formData.state) {
      return "Estado é obrigatório para campeonatos estaduais";
    }
    
    // State division validation
    if (formData.type === "state_league" && formData.country === "Brasil" && formData.division) {
      if (formData.state === "SP") {
        if (!["A1", "A2", "A3", "A4"].includes(formData.division)) {
          return "São Paulo permite apenas divisões A1, A2, A3 ou A4";
        }
      } else {
        if (!["A1", "A2"].includes(formData.division)) {
          return "Estados fora de SP permitem apenas divisões A1 ou A2";
        }
      }
    }
    
    return null;
  };

  // Save competition (create or update)
  const handleSave = async () => {
    const validationError = validateForm();
    if (validationError) {
      toast.error(validationError);
      return;
    }

    setSaving(true);

    try {
      // computed_coefficient is auto-calculated by trigger (equals base_coefficient)
      // Phase weight is applied at scouting report level, not here
      const competitionData = {
        name: formData.name.trim(),
        display_name: formData.display_name.trim() || null,
        country: formData.country,
        state: formData.state || null,
        type: formData.type as "league" | "cup" | "state_league" | "continental",
        division: formData.division || null,
        base_coefficient: formData.base_coefficient,
        visibility_score: formData.visibility_score,
        is_active: formData.is_active,
        has_phases: formData.has_phases,
      };

      if (editingCompetition) {
        const { error } = await supabase
          .from("competitions")
          .update(competitionData)
          .eq("id", editingCompetition.id);

        if (error) throw error;
        toast.success("Competição atualizada!");
      } else {
        const { error } = await supabase
          .from("competitions")
          .insert([competitionData]);

        if (error) throw error;
        toast.success("Competição criada!");
      }

      setDialogOpen(false);
      fetchCompetitions();
    } catch (error: any) {
      console.error("Error saving competition:", error);
      toast.error(error.message || "Erro ao salvar competição");
    } finally {
      setSaving(false);
    }
  };

  // Delete single competition
  const handleDeleteSingle = async () => {
    if (!deleteEntry) return;

    setIsDeleting(true);
    try {
      const { error } = await supabase
        .from("competitions")
        .delete()
        .eq("id", deleteEntry.id);

      if (error) throw error;

      toast.success("Competição excluída!");
      setDeleteSingleOpen(false);
      setDeleteEntry(null);
      fetchCompetitions();
    } catch (error: any) {
      console.error("Error deleting competition:", error);
      toast.error(error.message || "Erro ao excluir competição");
    } finally {
      setIsDeleting(false);
    }
  };

  // Delete all competitions
  const handleDeleteAll = async () => {
    if (confirmationInput !== CONFIRMATION_TEXT) {
      toast.error("Texto de confirmação incorreto");
      return;
    }

    setIsDeleting(true);

    try {
      const { error: reportsError } = await supabase
        .from("scouting_reports")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000");

      if (reportsError) throw reportsError;

      const { error: competitionsError } = await supabase
        .from("competitions")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000");

      if (competitionsError) throw competitionsError;

      setCompetitions([]);
      setDeleteDialogOpen(false);
      setConfirmationInput("");
      toast.success("Todas as competições foram removidas.");
    } catch (error: any) {
      console.error("Error deleting competitions:", error);
      toast.error(error.message || "Erro ao excluir competições");
    } finally {
      setIsDeleting(false);
    }
  };

  // Find duplicates based on country + type + state + division + name
  const findDuplicates = () => {
    const grouped = new Map<string, Competition[]>();
    
    competitions.forEach((comp) => {
      const key = `${comp.country}|${comp.type}|${comp.state || ''}|${comp.division || ''}|${comp.name}`;
      const existing = grouped.get(key) || [];
      existing.push(comp);
      grouped.set(key, existing);
    });
    
    const dupes: { key: string; competitions: Competition[]; canonical: Competition }[] = [];
    
    grouped.forEach((comps, key) => {
      if (comps.length > 1) {
        // Sort by created_at to pick the oldest as canonical (if available), otherwise first
        const sorted = [...comps].sort((a, b) => a.id.localeCompare(b.id));
        dupes.push({
          key,
          competitions: comps,
          canonical: sorted[0],
        });
      }
    });
    
    setDuplicates(dupes);
    setDedupeDialogOpen(true);
  };

  // Remove duplicates - migrate player_stats to canonical, delete duplicates
  const handleDeduplicate = async () => {
    if (duplicates.length === 0) return;
    
    setIsDeduping(true);
    
    try {
      for (const group of duplicates) {
        const duplicateIds = group.competitions
          .filter(c => c.id !== group.canonical.id)
          .map(c => c.id);
        
        // Migrate player_stats to canonical competition
        const { error: statsError } = await supabase
          .from("player_stats")
          .update({ competition_id: group.canonical.id })
          .in("competition_id", duplicateIds);
        
        if (statsError) {
          console.error("Error migrating stats:", statsError);
        }
        
        // Migrate scouting_reports to canonical competition
        const { error: reportsError } = await supabase
          .from("scouting_reports")
          .update({ competition_id: group.canonical.id })
          .in("competition_id", duplicateIds);
        
        if (reportsError) {
          console.error("Error migrating reports:", reportsError);
        }
        
        // Delete duplicate competitions
        const { error: deleteError } = await supabase
          .from("competitions")
          .delete()
          .in("id", duplicateIds);
        
        if (deleteError) throw deleteError;
      }
      
      toast.success(`${duplicates.length} grupos de duplicados removidos!`);
      setDedupeDialogOpen(false);
      setDuplicates([]);
      fetchCompetitions();
    } catch (error: any) {
      console.error("Error deduplicating:", error);
      toast.error(error.message || "Erro ao remover duplicados");
    } finally {
      setIsDeduping(false);
    }
  };

  // Recalculate all coefficients and tiers
  const handleRecalculateAll = async () => {
    setIsRecalculating(true);
    
    try {
      const { data, error } = await supabase.rpc('recalculate_all_competition_coefficients');
      
      if (error) throw error;
      
      toast.success(`${data?.length || 0} competições recalculadas!`);
      fetchCompetitions();
    } catch (error: any) {
      console.error("Error recalculating:", error);
      toast.error(error.message || "Erro ao recalcular coeficientes");
    } finally {
      setIsRecalculating(false);
    }
  };

  const isConfirmationValid = confirmationInput === CONFIRMATION_TEXT;

  const handleExportCSV = () => {
    const headers = ["name", "display_name", "competition_code", "country", "state", "type", "division", "phase", "base_coefficient", "computed_coefficient", "final_coefficient", "tier", "visibility_score", "is_active", "is_unique", "has_phases"];
    const rows = filteredCompetitions.map(c => [
      c.name,
      c.display_name ?? "",
      c.competition_code ?? "",
      c.country,
      c.state ?? "",
      c.type,
      c.division ?? "",
      c.phase ?? "",
      c.base_coefficient,
      c.computed_coefficient,
      c.final_coefficient,
      c.tier,
      c.visibility_score ?? "",
      c.is_active,
      c.is_unique ?? "",
      c.has_phases,
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `competicoes_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <View>
      {/* Header */}
      <div>
        <div className="ph" style={{ ["--s" as string]: 0 }}>
          <div><Title text="Competições" /></div>
          <div className="ph-acts">
            <div style={{ display: "contents" }}>
              <span className="hidden md:inline-flex">
                <PermissionGate module="competitions" action="delete">
                  {competitions.length > 0 && (
                    <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                      <button type="button" className="btn g" style={{ color: "var(--red)", width: 44, padding: 0 }} onClick={() => setDeleteDialogOpen(true)} aria-label="Excluir todas as competições" title="Excluir todas as competições">
                        <Trash2 className="w-4 h-4" />
                      </button>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                            <AlertTriangle className="w-5 h-5" />
                            Excluir TODAS as Competições?
                          </AlertDialogTitle>
                          <AlertDialogDescription className="space-y-4">
                            <p>
                              Esta ação irá remover permanentemente todas as{" "}
                              <strong>{competitions.length} competições</strong> e{" "}
                              <strong>todos os relatórios vinculados</strong>.
                            </p>
                            <div className="space-y-2 pt-2">
                              <Label>
                                Digite <strong>{CONFIRMATION_TEXT}</strong> para confirmar:
                              </Label>
                              <Input
                                value={confirmationInput}
                                onChange={(e) => setConfirmationInput(e.target.value)}
                                placeholder={CONFIRMATION_TEXT}
                                className="font-mono"
                              />
                            </div>
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel onClick={() => setConfirmationInput("")} className="rounded-full">
                            Cancelar
                          </AlertDialogCancel>
                          <Button
                            variant="destructive"
                            onClick={handleDeleteAll}
                            disabled={!isConfirmationValid || isDeleting}
                            className="rounded-full"
                          >
                            {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
                            Excluir Todas
                          </Button>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </PermissionGate>
              </span>
              <span className="hidden md:inline-flex">
                <Link to="/dashboard/competicoes/importar" className="btn g">
                  <Upload className="w-4 h-4" />
                  Importar CSV
                </Link>
              </span>
              {filteredCompetitions.length > 0 && (
                <button type="button" className="btn g hidden md:inline-flex" onClick={handleExportCSV}>
                  <Download className="w-4 h-4" />
                  Exportar CSV
                </button>
              )}
              {isAdmin && (
                <button type="button" className="btn r" onClick={handleCreate}>
                  <Plus className="w-4 h-4" />
                  Nova competição
                </button>
              )}
            </div>
          </div>
        </div>
        {searchOpen && (
          <div className="sm:hidden mt-1">
            <input
              autoFocus
              value={mobileSearch}
              onChange={e => setMobileSearch(e.target.value)}
              placeholder="Buscar competição..."
              className="w-full rounded-xl px-4 py-2.5 text-sm outline-none"
              style={{ background: "#0f0f10", border: "1px solid rgba(255,255,255,0.07)", color: "#ededee" }}
            />
          </div>
        )}
      </div>

      <div className="tools" style={{ ["--s" as string]: 1 }}>
        <label className="field">
          <Search className="w-4 h-4" />
          <span className="sr">Buscar</span>
          <input type="search" placeholder="Buscar competição" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
        </label>
        <Seg
          label="Tier"
          value={tierFilter}
          onPick={setTierFilter}
          items={[{ v: "all", label: "Todos" }, { v: "S", label: "Tier S" }, { v: "A", label: "Tier A" }, { v: "B", label: "Tier B" }, { v: "C", label: "Tier C" }, { v: "D", label: "Tier D" }]}
        />
        <button type="button" className={`btn ${moreFilters ? "" : "g"}`} onClick={() => setMoreFilters((v) => !v)}>
          {moreFilters ? "Ocultar filtros" : "Mais filtros"}
        </button>
      </div>
      {moreFilters && (
        <div className="hidden sm:block" style={{ marginBottom: "var(--gap)" }}>
          <CompetitionFilters
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            tierFilter={tierFilter}
            onTierChange={setTierFilter}
            typeFilter={typeFilter}
            onTypeChange={setTypeFilter}
            countryFilter={countryFilter}
            onCountryChange={setCountryFilter}
            stateFilter={stateFilter}
            onStateChange={setStateFilter}
            visibilityFilter={visibilityFilter}
            onVisibilityChange={setVisibilityFilter}
            coefficientFilter={coefficientFilter}
            onCoefficientChange={setCoefficientFilter}
            countries={uniqueCountries}
            states={uniqueStates}
            onClear={clearFilters}
            hasActiveFilters={hasActiveFilters}
          />
        </div>
      )}

      {/* Info Banner */}
      <div className="info" style={{ ["--s" as string]: 1, background: "rgba(10,132,255,.1)" }}>
        <Info className="w-4 h-4" style={{ color: "var(--teal)", flex: "none" }} />
        <span>O <b style={{ color: "var(--teal)" }}>coeficiente</b> de cada competição entra direto no score automático dos atletas. Competições tier S e A pesam mais na avaliação.</span>
      </div>

      {/* Results count */}
      {hasActiveFilters && (
        <p className="text-xs text-muted-foreground">
          Mostrando {filteredCompetitions.length} de {competitions.length} competições
        </p>
      )}

      {/* Competition List */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </div>
      ) : filteredCompetitions.length === 0 ? (
        <div className="rounded-xl border p-12 text-center" style={{ background: "#0f0f10", borderColor: "rgba(255,255,255,0.07)" }}>
          <Trophy className="w-10 h-10 mx-auto mb-4" style={{ color: "#62616a" }} />
          <p className="font-display font-semibold text-[15px] mb-1.5" style={{ color: "#ededee" }}>
            {hasActiveFilters ? "Nenhuma competição encontrada" : "Nenhuma competição cadastrada"}
          </p>
          <p className="font-editorial-mono text-[11px] mb-6" style={{ color: "#62616a" }}>
            {hasActiveFilters
              ? "Ajuste ou remova os filtros para ver resultados."
              : "Crie uma nova competição ou importe um arquivo CSV."
            }
          </p>
          <div className="flex gap-2 justify-center">
            {hasActiveFilters ? (
              <Button variant="outline" onClick={clearFilters}>Limpar Filtros</Button>
            ) : (
              <>
                <Button onClick={handleCreate}>
                  <Plus className="w-4 h-4 mr-2" />
                  Nova Competição
                </Button>
                <Link to="/dashboard/competicoes/importar">
                  <Button variant="outline">
                    <Upload className="w-4 h-4 mr-2" />
                    Importar CSV
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "var(--gap)" }}>
          {isMobile ? (
            // Mobile: Card layout
            safeArray(filteredCompetitions).map((comp) => (
              <CompetitionMobileCard
                key={comp.id}
                competition={comp}
                isAdmin={isAdmin}
                onEdit={handleEdit}
                onDelete={(c) => {
                  setDeleteEntry(c as Competition);
                  setDeleteSingleOpen(true);
                }}
              />
            ))
          ) : (
            // Desktop: Row cards
            safeArray(filteredCompetitions).map((comp) => (
              <CompetitionRowCard
                key={comp.id}
                competition={comp}
                isAdmin={isAdmin}
                onEdit={handleEdit}
                onDelete={(c) => {
                  setDeleteEntry(c as Competition);
                  setDeleteSingleOpen(true);
                }}
              />
            ))
          )}
        </div>
      )}

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingCompetition ? "Editar Competição" : "Nova Competição"}
            </DialogTitle>
            <DialogDescription>
              {editingCompetition 
                ? "Atualize os dados da competição." 
                : "Preencha os dados para criar uma nova competição."
              }
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 space-y-2">
                <Label>Nome *</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  placeholder="Brasil – Campeonato X"
                />
              </div>

              <div className="col-span-2 space-y-2">
                <Label>Nome de Exibição</Label>
                <Input
                  value={formData.display_name}
                  onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                  placeholder="Campeonato X"
                />
              </div>

              <div className="space-y-2">
                <Label>País</Label>
                <Input
                  value={formData.country}
                  onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                  placeholder="Brasil"
                />
              </div>

              <div className="space-y-2">
                <Label>Tipo</Label>
                <Select 
                  value={formData.type} 
                  onValueChange={(v) => setFormData({ ...formData, type: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {safeArray(COMPETITION_TYPES).map((type) => (
                      <SelectItem key={type.value} value={type.value}>
                        {type.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {formData.type === "state_league" && (
                <div className="space-y-2">
                  <Label>Estado (UF) <span className="text-destructive">*</span></Label>
                  <Select 
                    value={formData.state || "NONE"} 
                    onValueChange={(v) => setFormData({ ...formData, state: v === "NONE" ? "" : v })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NONE">Selecione...</SelectItem>
                      {safeArray(BRAZILIAN_STATES).map((state) => (
                        <SelectItem key={state} value={state}>{state}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-2">
                <Label>Divisão</Label>
                <Select 
                  value={formData.division || "NONE"} 
                  onValueChange={(v) => setFormData({ ...formData, division: v === "NONE" ? "" : v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Nenhuma</SelectItem>
                    {safeArray(DIVISIONS).map((div) => (
                      <SelectItem key={div} value={div}>{div}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label>Coeficiente Base</Label>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger>
                        <HelpCircle className="w-4 h-4 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        <p className="font-semibold mb-1">Valores de Referência:</p>
                        <ul className="text-xs space-y-0.5">
                          <li>Libertadores: 1.30</li>
                          <li>Série A: 1.00</li>
                          <li>Copa do Brasil: 0.85</li>
                          <li>Série B: 0.60</li>
                          <li>SP A1: 0.55</li>
                          <li>Outros estados A1: 0.35</li>
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <Input
                  type="number"
                  step="0.05"
                  min="0.05"
                  max="5.00"
                  value={formData.base_coefficient}
                  onChange={(e) => setFormData({ ...formData, base_coefficient: parseFloat(e.target.value) || 1.0 })}
                  placeholder="0.05 - 5.00"
                />
                <p className="text-xs text-muted-foreground">
                  Define a força da competição (0.05 – 5.00)
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Label className="text-muted-foreground">Coeficiente Final & Tier</Label>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger>
                        <HelpCircle className="w-4 h-4 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        <p className="mb-2">Calculados automaticamente a partir do base.</p>
                        <p className="font-semibold mb-1">Classificação:</p>
                        <ul className="text-xs space-y-0.5">
                          {getTierThresholdsTooltip().map(({ tier, range, colorClass }) => (
                            <li key={tier}><span className={colorClass}>{tier}:</span> {range}</li>
                          ))}
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <div className="flex items-center gap-3">
                  <Input
                    type="text"
                    value={`×${Number.isFinite(formData.base_coefficient) ? formData.base_coefficient.toFixed(2) : "0.00"}`}
                    readOnly
                    disabled
                    className="bg-muted/50 text-muted-foreground font-mono cursor-not-allowed flex-1"
                  />
                  <Badge 
                    variant="outline" 
                    className={getTierAdminBadgeClass(getTierFromCoefficient(formData.base_coefficient))}
                  >
                    Tier {getTierFromCoefficient(formData.base_coefficient)}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Somente leitura — calculado ao salvar
                </p>
              </div>

              <div className="col-span-2 space-y-2">
                <div className="flex items-center gap-2">
                  <Label>Visibilidade: {formData.visibility_score}</Label>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger>
                        <HelpCircle className="w-4 h-4 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs">
                        <p><strong>0:</strong> Oculto dos dropdowns públicos</p>
                        <p><strong>1-100:</strong> Visível, ordenado por prioridade</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <Slider
                  value={[formData.visibility_score]}
                  onValueChange={([v]) => setFormData({ ...formData, visibility_score: v })}
                  min={0}
                  max={100}
                  step={1}
                />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Oculto</span>
                  <span>Máxima visibilidade</span>
                </div>
              </div>

              <div className="col-span-2 flex items-center gap-6">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="is_active"
                    checked={formData.is_active}
                    onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                    className="w-4 h-4"
                  />
                  <Label htmlFor="is_active" className="cursor-pointer">
                    Ativa
                  </Label>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="has_phases"
                    checked={formData.has_phases}
                    onChange={(e) => setFormData({ ...formData, has_phases: e.target.checked })}
                    className="w-4 h-4"
                  />
                  <Label htmlFor="has_phases" className="cursor-pointer">
                    Possui fases (mata-mata)
                  </Label>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="rounded-full">
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={saving} className="bg-[#e63946] hover:bg-[#d62839] text-white rounded-full">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingCompetition ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Single Dialog */}
      <AlertDialog open={deleteSingleOpen} onOpenChange={setDeleteSingleOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir competição?</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir <strong>{deleteEntry?.name}</strong>?
              Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button 
              variant="destructive" 
              onClick={handleDeleteSingle}
              disabled={isDeleting}
            >
              {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
              Excluir
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Deduplication Dialog */}
      <Dialog open={dedupeDialogOpen} onOpenChange={setDedupeDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Copy className="w-5 h-5" />
              Remover Duplicados
            </DialogTitle>
            <DialogDescription>
              {duplicates.length === 0 
                ? "Nenhum duplicado encontrado. Todas as competições são únicas."
                : `Encontrados ${duplicates.length} grupos de competições duplicadas.`
              }
            </DialogDescription>
          </DialogHeader>

          {duplicates.length > 0 && (
            <div className="space-y-4 py-4">
              <p className="text-sm text-muted-foreground">
                Registros serão migrados para a competição canônica (primeiro registro) e os duplicados serão removidos.
              </p>
              <div className="space-y-3 max-h-[300px] overflow-y-auto">
                {safeArray(duplicates).map((group, idx) => (
                  <div key={idx} className="glass-card p-3 space-y-2">
                    <p className="font-medium text-sm">
                      {group.canonical.name}
                      {group.canonical.state && ` (${group.canonical.state})`}
                      {group.canonical.division && ` - ${group.canonical.division}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      <strong>{group.competitions.length}</strong> registros encontrados. 
                      Mantendo: <span className="text-primary">{group.canonical.id.slice(0, 8)}...</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDedupeDialogOpen(false)}>
              {duplicates.length === 0 ? "Fechar" : "Cancelar"}
            </Button>
            {duplicates.length > 0 && (
              <Button onClick={handleDeduplicate} disabled={isDeduping}>
                {isDeduping && <Loader2 className="w-4 h-4 animate-spin" />}
                Remover {duplicates.reduce((acc, g) => acc + g.competitions.length - 1, 0)} Duplicados
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
};

const CompetitionsPage = () => (
  <ErrorBoundary fallbackMessage="Erro ao carregar competições. Por favor, tente novamente.">
    <Competitions />
  </ErrorBoundary>
);

export default CompetitionsPage;