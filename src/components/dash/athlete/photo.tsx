import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ImageCropperModal } from "@/components/players/ImageCropperModal";
import { slugify } from "./shared";

const MAX = 8 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

/** escolher foto → recortar → pré-visualizar; o envio acontece só ao salvar */
export function usePhotoPicker(initial: string | null = null) {
  const [preview, setPreview] = useState<string | null>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [raw, setRaw] = useState<string | null>(null);
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    if (!TYPES.includes(f.type)) { toast.error("Use JPG, PNG ou WebP"); return; }
    if (f.size > MAX) { toast.error("A foto passa de 8 MB"); return; }
    const r = new FileReader();
    r.onloadend = () => setRaw(r.result as string);
    r.readAsDataURL(f);
  };
  const clear = () => { setFile(null); setPreview(null); };
  const reset = (url: string | null) => { setFile(null); setPreview(url); };
  const cropper = raw ? (
    <ImageCropperModal open={!!raw} imageSrc={raw} onClose={() => setRaw(null)}
      onCropComplete={(blob) => { setFile(new File([blob], "photo.webp", { type: "image/webp" })); setPreview(URL.createObjectURL(blob)); setRaw(null); }} />
  ) : null;
  return { preview, file, pick, clear, reset, cropper };
}

/** envia a foto recortada para o bucket público e devolve a URL */
export async function uploadPhoto(file: File, name: string) {
  const fileName = `${slugify(name)}-${Date.now()}.${file.name.split(".").pop()}`;
  const { error } = await supabase.storage.from("player-photos").upload(fileName, file);
  if (error) throw error;
  return supabase.storage.from("player-photos").getPublicUrl(fileName).data.publicUrl;
}

/** props de arrastar-e-soltar para uma área de foto */
export function dropProps(onFile: (f: File | undefined) => void, setDrag: (v: boolean) => void) {
  return {
    onDragEnter: (e: React.DragEvent) => { e.preventDefault(); setDrag(true); },
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDrag(true); },
    onDragLeave: (e: React.DragEvent) => { e.preventDefault(); setDrag(false); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files?.[0]); },
  };
}
