import { useState, useRef, useEffect, useId } from "react";
import {
  X,
  Upload,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Link2,
  CalendarClock,
  Info,
} from "lucide-react";
import { m } from "framer-motion";
import toast from "react-hot-toast";
import { useTheme } from "../../../contexts/ThemeContext";
import { homePopupSchema } from "../../../utils/validationSchemas";
import { validatePromoImageFile } from "../../../utils/imageValidation";
import {
  uploadImageToCloudinary,
  deleteImageFromCloudinary,
} from "../../../services/cloudinaryService";
import { toPeruDateTimeLocal } from "../../../utils/events";
import { optimizeCloudinaryUrl } from "../../../utils/cloudinaryOptimize";

/**
 * PopupFormModal — Formulario de creación y edición de pop-ups de imagen 4:5.
 */
export default function PopupFormModal({
  popup = null,
  activeEventPromo = null,
  activeImagePopup = null,
  onClose,
  onSave,
}) {
  const { isDark } = useTheme();
  const isEditing = Boolean(popup);
  const titleId = useId();
  const altId = useId();
  const linkId = useId();
  const expiresId = useId();
  const fileInputId = useId();

  const fileInputRef = useRef(null);

  const [form, setForm] = useState(() => ({
    title: popup?.title || "",
    alt_text: popup?.alt_text || "",
    link_url: popup?.link_url || "",
    open_in_new_tab: popup?.open_in_new_tab ?? true,
    is_active: popup?.is_active ?? false,
    expires_at: popup?.expires_at ? toPeruDateTimeLocal(popup.expires_at) : "",
  }));

  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(
    popup?.image_url
      ? optimizeCloudinaryUrl(popup.image_url, { width: 600, crop: "limit" })
      : "",
  );
  const [imageMeta, setImageMeta] = useState(null); // { width, height, ratio }
  const [imageError, setImageError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [isDragging, setIsDragging] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Clean up object URL when unmounting or changing file
  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Escape key closes modal when not submitting
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !isSubmitting) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isSubmitting, onClose]);

  const handleFileSelection = async (file) => {
    if (!file) return;
    setImageError("");

    const result = await validatePromoImageFile(file);
    if (!result.valid) {
      setSelectedFile(null);
      setImageMeta(
        result.width && result.height
          ? { width: result.width, height: result.height, ratio: result.ratio }
          : null,
      );
      setImageError(result.error);
      return;
    }

    if (previewUrl && previewUrl.startsWith("blob:")) {
      URL.revokeObjectURL(previewUrl);
    }

    const nextObjectUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(nextObjectUrl);
    setImageMeta({
      width: result.width,
      height: result.height,
      ratio: result.ratio,
    });
    setImageError("");
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      handleFileSelection(file);
    }
  };

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    // 1. Validate image presence
    if (!isEditing && !selectedFile) {
      setImageError("Debes subir una imagen en formato vertical 4:5.");
      return;
    }
    if (imageError) {
      return;
    }

    // 2. Validate form fields with Zod
    const parsed = homePopupSchema.safeParse(form);
    if (!parsed.success) {
      const nextErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setIsSubmitting(true);
    let uploadedNewUrl = null;

    try {
      let finalImageUrl = popup?.image_url || "";

      if (selectedFile) {
        uploadedNewUrl = await uploadImageToCloudinary(selectedFile);
        finalImageUrl = uploadedNewUrl;
      }

      const payload = {
        ...parsed.data,
        image_url: finalImageUrl,
      };

      const result = await onSave(payload);

      if (!result?.success) {
        // Best-effort cleanup if we uploaded a new image but DB save failed
        if (uploadedNewUrl) {
          deleteImageFromCloudinary(uploadedNewUrl);
        }
        toast.error(result?.error || "No se pudo guardar el pop-up.");
        return;
      }

      // If editing and image was replaced, clean up the old Cloudinary image best-effort
      if (isEditing && uploadedNewUrl && popup?.image_url) {
        deleteImageFromCloudinary(popup.image_url);
      }
    } catch (err) {
      toast.error(err?.message || "Error al subir la imagen o guardar.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const otherActiveImage =
    activeImagePopup && activeImagePopup.id !== popup?.id
      ? activeImagePopup
      : null;

  const inputBaseClass = `w-full px-3.5 py-2.5 rounded-xl border text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary ${
    isDark
      ? "bg-gray-800 border-gray-700 text-white placeholder-gray-400"
      : "bg-white border-gray-300 text-gray-900 placeholder-gray-400"
  }`;

  const labelClass = `block text-xs font-semibold uppercase tracking-wider mb-1.5 ${
    isDark ? "text-gray-300" : "text-gray-700"
  }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 overscroll-contain"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <m.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="popup-form-modal-title"
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", duration: 0.35, bounce: 0.12 }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-3xl shadow-2xl border overscroll-contain ${
          isDark
            ? "bg-gray-900 border-gray-800 text-white"
            : "bg-white border-gray-200 text-gray-900"
        }`}
      >
        {/* Header */}
        <div
          className={`sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b backdrop-blur-md ${
            isDark
              ? "bg-gray-900/95 border-gray-800"
              : "bg-white/95 border-gray-200"
          }`}
        >
          <div>
            <h2
              id="popup-form-modal-title"
              className="text-lg font-bold tracking-tight"
            >
              {isEditing ? "Editar pop-up de imagen" : "Nuevo pop-up de imagen"}
            </h2>
            <p
              className={`text-xs mt-0.5 ${
                isDark ? "text-gray-400" : "text-gray-500"
              }`}
            >
              Formato vertical 4:5 (recomendado: 1080×1350 px, máx. 5 MB).
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Cerrar formulario"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isDark
                ? "text-gray-400 hover:text-white hover:bg-gray-800"
                : "text-gray-500 hover:text-gray-800 hover:bg-gray-100"
            }`}
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} noValidate className="p-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Left column: 4:5 Image Uploader & Live Preview */}
            <div className="md:col-span-5 flex flex-col gap-3">
              <label htmlFor={fileInputId} className={labelClass}>
                Imagen promocional (4:5) *
              </label>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`relative w-full aspect-[4/5] rounded-2xl border-2 border-dashed overflow-hidden flex flex-col items-center justify-center transition-colors ${
                  isDragging
                    ? "border-primary bg-primary/10"
                    : imageError
                      ? "border-red-500 bg-red-500/5"
                      : isDark
                        ? "border-gray-700 bg-gray-950/60 hover:border-gray-600"
                        : "border-gray-300 bg-gray-50 hover:border-gray-400"
                }`}
              >
                {previewUrl ? (
                  <>
                    <img
                      src={previewUrl}
                      alt={form.alt_text || "Vista previa del pop-up"}
                      className="w-full h-full object-contain bg-gray-950"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between gap-2">
                      {imageMeta ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/90 text-white text-[11px] font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {imageMeta.width}×{imageMeta.height} px
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-black/60 text-white text-[11px] font-medium">
                          Imagen actual
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-white/95 hover:bg-white text-gray-900 text-xs font-semibold shadow-sm transition-transform active:scale-95 cursor-pointer"
                      >
                        Cambiar
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="p-5 text-center flex flex-col items-center gap-2.5">
                    <div
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                        isDark
                          ? "bg-gray-800 text-gray-300"
                          : "bg-white text-gray-600 shadow-sm"
                      }`}
                    >
                      <ImageIcon className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold">
                      Arrastra tu imagen 4:5 aquí
                    </p>
                    <p
                      className={`text-xs leading-relaxed ${
                        isDark ? "text-gray-400" : "text-gray-500"
                      }`}
                    >
                      JPG, PNG, WebP o AVIF · Mín. 400×500 px · Máx. 5 MB
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-semibold transition-transform active:scale-95 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      Seleccionar archivo
                    </button>
                  </div>
                )}

                <input
                  id={fileInputId}
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileSelection(file);
                    e.target.value = "";
                  }}
                  className="sr-only"
                />
              </div>

              {imageError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{imageError}</span>
                </div>
              )}
            </div>

            {/* Right column: Fields */}
            <div className="md:col-span-7 flex flex-col gap-4">
              {/* Title */}
              <div>
                <label htmlFor={titleId} className={labelClass}>
                  Título *
                </label>
                <input
                  id={titleId}
                  type="text"
                  value={form.title}
                  onChange={(e) => handleChange("title", e.target.value)}
                  placeholder="Ej. Convocatoria Beca Verano 2027"
                  aria-invalid={Boolean(fieldErrors.title)}
                  aria-describedby={
                    fieldErrors.title ? `${titleId}-error` : undefined
                  }
                  className={`${inputBaseClass} ${
                    fieldErrors.title ? "border-red-500" : ""
                  }`}
                />
                {fieldErrors.title && (
                  <p
                    id={`${titleId}-error`}
                    role="alert"
                    className="mt-1 text-xs text-red-500 flex items-center gap-1"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {fieldErrors.title}
                  </p>
                )}
              </div>

              {/* Alt Text */}
              <div>
                <label htmlFor={altId} className={labelClass}>
                  Texto alternativo (accesibilidad) *
                </label>
                <input
                  id={altId}
                  type="text"
                  value={form.alt_text}
                  onChange={(e) => handleChange("alt_text", e.target.value)}
                  placeholder="Describe brevemente el contenido visual del anuncio"
                  aria-invalid={Boolean(fieldErrors.alt_text)}
                  aria-describedby={
                    fieldErrors.alt_text ? `${altId}-error` : undefined
                  }
                  className={`${inputBaseClass} ${
                    fieldErrors.alt_text ? "border-red-500" : ""
                  }`}
                />
                {fieldErrors.alt_text && (
                  <p
                    id={`${altId}-error`}
                    role="alert"
                    className="mt-1 text-xs text-red-500 flex items-center gap-1"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {fieldErrors.alt_text}
                  </p>
                )}
              </div>

              {/* Optional Link URL */}
              <div>
                <label htmlFor={linkId} className={labelClass}>
                  <span className="inline-flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Enlace al hacer clic (opcional)
                  </span>
                </label>
                <input
                  id={linkId}
                  type="text"
                  value={form.link_url}
                  onChange={(e) => handleChange("link_url", e.target.value)}
                  placeholder="/edutracker o https://..."
                  aria-invalid={Boolean(fieldErrors.link_url)}
                  aria-describedby={
                    fieldErrors.link_url ? `${linkId}-error` : undefined
                  }
                  className={`${inputBaseClass} ${
                    fieldErrors.link_url ? "border-red-500" : ""
                  }`}
                />
                {fieldErrors.link_url && (
                  <p
                    id={`${linkId}-error`}
                    role="alert"
                    className="mt-1 text-xs text-red-500 flex items-center gap-1"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {fieldErrors.link_url}
                  </p>
                )}

                {form.link_url.trim() && !form.link_url.trim().startsWith("/") && (
                  <label className="mt-2.5 inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.open_in_new_tab}
                      onChange={(e) =>
                        handleChange("open_in_new_tab", e.target.checked)
                      }
                      className="rounded border-gray-300 text-primary focus:ring-primary"
                    />
                    <span className={isDark ? "text-gray-300" : "text-gray-700"}>
                      Abrir enlace externo en una nueva pestaña
                    </span>
                  </label>
                )}
              </div>

              {/* Optional Expiration Date */}
              <div>
                <label htmlFor={expiresId} className={labelClass}>
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                    Fecha de expiración (opcional · hora Perú)
                  </span>
                </label>
                <input
                  id={expiresId}
                  type="datetime-local"
                  value={form.expires_at}
                  onChange={(e) => handleChange("expires_at", e.target.value)}
                  className={inputBaseClass}
                />
                <p
                  className={`mt-1 text-[11px] ${
                    isDark ? "text-gray-400" : "text-gray-500"
                  }`}
                >
                  Déjalo vacío si no deseas vencimiento automático.
                </p>
              </div>

              {/* Active Toggle */}
              <div
                className={`p-4 rounded-2xl border ${
                  isDark
                    ? "bg-gray-800/60 border-gray-700"
                    : "bg-gray-50 border-gray-200"
                }`}
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="block text-sm font-semibold">
                      Activar en el Home al guardar
                    </span>
                    <span
                      className={`block text-xs mt-0.5 ${
                        isDark ? "text-gray-400" : "text-gray-500"
                      }`}
                    >
                      Solo puede existir un modal promocional activo a la vez.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.is_active}
                    onChange={(e) => handleChange("is_active", e.target.checked)}
                    className="h-5 w-5 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
                  />
                </label>

                {form.is_active && (activeEventPromo || otherActiveImage) && (
                  <div
                    role="status"
                    className="mt-3 flex items-start gap-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs leading-relaxed"
                  >
                    <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {activeEventPromo
                        ? `Al activar este pop-up, se desactivará automáticamente el modal de evento promocional "${activeEventPromo.title}".`
                        : `Al activar este pop-up, se desactivará automáticamente el pop-up de imagen "${otherActiveImage.title}".`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Footer actions */}
          <div
            className={`mt-6 pt-4 border-t flex items-center justify-end gap-3 ${
              isDark ? "border-gray-800" : "border-gray-200"
            }`}
          >
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                isDark
                  ? "bg-gray-800 hover:bg-gray-700 text-gray-200"
                  : "bg-gray-100 hover:bg-gray-200 text-gray-700"
              }`}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-60 text-white text-sm font-semibold shadow-md shadow-primary/20 transition-transform active:scale-[0.98] cursor-pointer"
            >
              {isSubmitting && (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              )}
              <span>
                {isSubmitting
                  ? "Guardando..."
                  : isEditing
                    ? "Guardar cambios"
                    : "Crear pop-up"}
              </span>
            </button>
          </div>
        </form>
      </m.div>
    </div>
  );
}
