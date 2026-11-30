import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Plus,
  Eye,
  Pencil,
  Trash2,
  Power,
  Link2,
  CalendarClock,
  Image as ImageIcon,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import toast from "react-hot-toast";
import { useTheme } from "../../../contexts/ThemeContext";
import { useAuth } from "../../../contexts/AuthContext";
import {
  homePopupsService,
  isPopupExpired,
} from "../../../services/homePopupsService";
import { eventsService } from "../../../services/eventsService";
import { formatEventDate } from "../../../utils/events";
import { optimizeCloudinaryUrl } from "../../../utils/cloudinaryOptimize";
import InlineLoader from "../../ui/LoadingSpinner";
import ModalConfirmacion from "../../ui/ModalConfirmacion";
import ImagePromoModal from "../../home/ImagePromoModal";
import PopupFormModal from "../forms/PopupFormModal";

/**
 * PopupsAdminTab — Gestión de pop-ups de imagen 4:5 para el Home.
 */
export default function PopupsAdminTab() {
  const { isDark } = useTheme();
  const { profile } = useAuth();

  const [popups, setPopups] = useState([]);
  const [activeEventPromo, setActiveEventPromo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [showForm, setShowForm] = useState(false);
  const [editingPopup, setEditingPopup] = useState(null);
  const [previewPopup, setPreviewPopup] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [confirmModal, setConfirmModal] = useState({
    open: false,
    title: "",
    message: "",
    confirmText: "Confirmar",
    variant: "info",
    onConfirm: () => {},
  });

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [allPopups, promoEvent] = await Promise.all([
        homePopupsService.getAllPopups(),
        eventsService.getPromoEvent(),
      ]);
      setPopups(allPopups);
      setActiveEventPromo(promoEvent);
    } catch (err) {
      console.error("Error al cargar pop-ups:", err);
      setError(err.message || "Error al cargar los pop-ups.");
      toast.error("Error al cargar los pop-ups");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const activeImagePopup = useMemo(
    () => popups.find((p) => p.is_active && !isPopupExpired(p.expires_at)) || null,
    [popups],
  );

  const handleOpenCreate = () => {
    setEditingPopup(null);
    setShowForm(true);
  };

  const handleOpenEdit = (popup) => {
    setEditingPopup(popup);
    setShowForm(true);
  };

  const handleCloseForm = () => {
    setShowForm(false);
    setEditingPopup(null);
  };

  const handleSave = async (payload) => {
    const result = editingPopup
      ? await homePopupsService.updatePopup(editingPopup.id, payload)
      : await homePopupsService.createPopup(payload, profile?.id);

    if (result.success) {
      toast.success(
        editingPopup
          ? "Pop-up actualizado correctamente"
          : "Pop-up creado correctamente",
      );
      handleCloseForm();
      await fetchData();
    }

    return result;
  };

  const executeToggleActive = async (popup, nextActive) => {
    setBusyId(popup.id);
    try {
      const result = await homePopupsService.setPopupActive(
        popup.id,
        nextActive,
      );
      if (result.success) {
        toast.success(
          nextActive
            ? "Pop-up activado en el Home"
            : "Pop-up desactivado correctamente",
        );
        await fetchData();
      } else {
        toast.error(result.error || "No se pudo cambiar el estado del pop-up.");
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = (popup) => {
    const expired = isPopupExpired(popup.expires_at);
    const nextActive = !popup.is_active;

    if (nextActive && expired) {
      toast.error(
        "No puedes activar un pop-up expirado. Edita o elimina su fecha de expiración primero.",
      );
      return;
    }

    if (!nextActive) {
      executeToggleActive(popup, false);
      return;
    }

    // Check mutual exclusivity: another active image popup or active event promo modal
    const otherActiveImage = popups.find(
      (p) => p.id !== popup.id && p.is_active,
    );

    if (activeEventPromo) {
      setConfirmModal({
        open: true,
        title: "Reemplazar modal promocional activo",
        message: `Actualmente el evento "${activeEventPromo.title}" está activo como modal promocional en el Home.\n\nSi activas "${popup.title}", el modal del evento se desactivará automáticamente.`,
        confirmText: "Activar pop-up",
        variant: "warning",
        onConfirm: () => {
          setConfirmModal((prev) => ({ ...prev, open: false }));
          executeToggleActive(popup, true);
        },
      });
      return;
    }

    if (otherActiveImage) {
      setConfirmModal({
        open: true,
        title: "Reemplazar pop-up activo",
        message: `El pop-up "${otherActiveImage.title}" está actualmente activo en el Home.\n\nSi activas "${popup.title}", el pop-up anterior se desactivará automáticamente.`,
        confirmText: "Activar pop-up",
        variant: "warning",
        onConfirm: () => {
          setConfirmModal((prev) => ({ ...prev, open: false }));
          executeToggleActive(popup, true);
        },
      });
      return;
    }

    executeToggleActive(popup, true);
  };

  const handleDelete = (popup) => {
    setConfirmModal({
      open: true,
      title: "Eliminar pop-up",
      message: `¿Estás seguro de eliminar "${popup.title}"? También se eliminará su imagen asociada. Esta acción no se puede deshacer.`,
      confirmText: "Eliminar",
      variant: "danger",
      onConfirm: async () => {
        setConfirmModal((prev) => ({ ...prev, open: false }));
        setBusyId(popup.id);
        try {
          const result = await homePopupsService.deletePopup(
            popup.id,
            popup.image_url,
          );
          if (result.success) {
            toast.success("Pop-up eliminado correctamente");
            await fetchData();
          } else {
            toast.error(result.error || "No se pudo eliminar el pop-up.");
          }
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const containerClass = `rounded-lg shadow-md p-6 w-full h-full flex flex-col ${
    isDark ? "bg-gray-800" : "bg-white"
  }`;

  return (
    <div className={containerClass}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h2
            className={`text-xl font-semibold flex items-center gap-2 ${
              isDark ? "text-white" : "text-gray-900"
            }`}
          >
            Pop-ups del Home
            <span className="ml-1 px-3 py-0.5 rounded-full bg-secondary text-white text-xs font-semibold">
              {popups.length} {popups.length === 1 ? "anuncio" : "anuncios"}
            </span>
          </h2>
          <p
            className={`text-xs mt-1 ${
              isDark ? "text-gray-400" : "text-gray-500"
            }`}
          >
            Publica afiches verticales 4:5 (recomendado 1080×1350 px). Son
            mutuamente excluyentes con el modal promocional de eventos.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="bg-primary text-white px-4 py-2.5 rounded-xl hover:bg-primary/90 flex items-center gap-2 text-sm font-semibold whitespace-nowrap shadow-sm transition-transform active:scale-[0.98] cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nuevo pop-up
        </button>
      </div>

      {/* Top Status Bar: What is currently active on Home */}
      <div
        className={`mb-6 p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
          activeImagePopup
            ? isDark
              ? "bg-emerald-950/30 border-emerald-800/60"
              : "bg-emerald-50 border-emerald-200"
            : activeEventPromo
              ? isDark
                ? "bg-amber-950/30 border-amber-800/60"
                : "bg-amber-50 border-amber-200"
              : isDark
                ? "bg-gray-900/60 border-gray-700"
                : "bg-gray-50 border-gray-200"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              activeImagePopup
                ? "bg-emerald-500/15 text-emerald-500"
                : activeEventPromo
                  ? "bg-amber-500/15 text-amber-500"
                  : isDark
                    ? "bg-gray-800 text-gray-400"
                    : "bg-gray-200/70 text-gray-500"
            }`}
          >
            {activeImagePopup ? (
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            ) : activeEventPromo ? (
              <Sparkles className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ImageIcon className="w-5 h-5" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <p
              className={`text-xs font-semibold uppercase tracking-wider ${
                activeImagePopup
                  ? "text-emerald-600 dark:text-emerald-400"
                  : activeEventPromo
                    ? "text-amber-600 dark:text-amber-400"
                    : isDark
                      ? "text-gray-400"
                      : "text-gray-500"
              }`}
            >
              Estado actual en el Home
            </p>
            <p
              className={`text-sm font-semibold truncate ${
                isDark ? "text-white" : "text-gray-900"
              }`}
            >
              {activeImagePopup
                ? `Pop-up de imagen activo: "${activeImagePopup.title}"`
                : activeEventPromo
                  ? `Modal de evento promocional activo: "${activeEventPromo.title}"`
                  : "No hay ningún modal promocional activo en el Home"}
            </p>
          </div>
        </div>

        {activeImagePopup && (
          <button
            type="button"
            onClick={() => setPreviewPopup(activeImagePopup)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              isDark
                ? "bg-gray-800 hover:bg-gray-700 text-white"
                : "bg-white hover:bg-gray-100 text-gray-800 border border-gray-200"
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            Vista previa activa
          </button>
        )}
      </div>

      {/* Loading */}
      {loading && <InlineLoader message="Cargando pop-ups..." size="md" />}

      {/* Error */}
      {!loading && error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-sm font-medium flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Empty State or Cards Grid */}
      {!loading && !error && (
        <>
          {popups.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-16 px-4 text-center">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 dark:bg-primary/20 flex items-center justify-center text-primary mb-4">
                <ImageIcon className="w-8 h-8" aria-hidden="true" />
              </div>
              <h3
                className={`text-lg font-bold mb-1.5 ${
                  isDark ? "text-white" : "text-gray-900"
                }`}
              >
                No hay pop-ups registrados
              </h3>
              <p
                className={`text-sm max-w-md mb-6 leading-relaxed ${
                  isDark ? "text-gray-400" : "text-gray-500"
                }`}
              >
                Crea un pop-up de imagen vertical 4:5 para anunciar convocatorias,
                becas o avisos importantes directamente en el Home.
              </p>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white font-semibold text-sm shadow-md shadow-primary/20 flex items-center gap-2 transition-transform active:scale-[0.98] cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Crear primer pop-up
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
              {popups.map((popup) => {
                const expired = isPopupExpired(popup.expires_at);
                const status = expired
                  ? "expired"
                  : popup.is_active
                    ? "active"
                    : "inactive";

                const statusBadge =
                  status === "active"
                    ? {
                        label: "Activo",
                        className:
                          "bg-emerald-500 text-white shadow-sm shadow-emerald-500/30",
                      }
                    : status === "expired"
                      ? {
                          label: "Expirado",
                          className: "bg-amber-500 text-gray-950",
                        }
                      : {
                          label: "Inactivo",
                          className: isDark
                            ? "bg-gray-700 text-gray-200"
                            : "bg-gray-200 text-gray-700",
                        };

                const isBusy = busyId === popup.id;

                return (
                  <article
                    key={popup.id}
                    className={`rounded-2xl border overflow-hidden flex flex-col transition-shadow ${
                      status === "active"
                        ? isDark
                          ? "bg-gray-900 border-emerald-500/60 shadow-lg shadow-emerald-950/40"
                          : "bg-white border-emerald-400 shadow-md shadow-emerald-500/10"
                        : isDark
                          ? "bg-gray-900/70 border-gray-700"
                          : "bg-white border-gray-200 shadow-sm"
                    }`}
                  >
                    {/* 4:5 Thumbnail */}
                    <div className="relative w-full aspect-[4/5] bg-gray-950 overflow-hidden">
                      <img
                        src={optimizeCloudinaryUrl(popup.image_url, {
                          width: 450,
                          crop: "limit",
                        })}
                        alt={popup.alt_text || popup.title}
                        className="w-full h-full object-contain"
                        loading="lazy"
                      />
                      <span
                        className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>

                    {/* Metadata */}
                    <div className="p-4 flex-1 flex flex-col gap-2.5">
                      <h3
                        className={`font-semibold text-sm leading-snug line-clamp-2 ${
                          isDark ? "text-white" : "text-gray-900"
                        }`}
                        title={popup.title}
                      >
                        {popup.title}
                      </h3>

                      <div
                        className={`space-y-1.5 text-xs ${
                          isDark ? "text-gray-400" : "text-gray-500"
                        }`}
                      >
                        {popup.link_url && (
                          <div
                            className="flex items-center gap-1.5 min-w-0"
                            title={popup.link_url}
                          >
                            <Link2
                              className="w-3.5 h-3.5 shrink-0 text-primary"
                              aria-hidden="true"
                            />
                            <span className="truncate">{popup.link_url}</span>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5">
                          <CalendarClock
                            className="w-3.5 h-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            {popup.expires_at
                              ? `${expired ? "Expiró" : "Expira"}: ${formatEventDate(popup.expires_at)}`
                              : "Sin fecha de expiración"}
                          </span>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="mt-auto pt-3 border-t border-gray-200 dark:border-gray-800 flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleActive(popup)}
                          className={`w-full py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer ${
                            popup.is_active
                              ? isDark
                                ? "bg-gray-800 hover:bg-gray-700 text-gray-200"
                                : "bg-gray-100 hover:bg-gray-200 text-gray-800"
                              : "bg-primary hover:bg-primary/90 text-white"
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" aria-hidden="true" />
                          {popup.is_active ? "Desactivar" : "Activar"}
                        </button>

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewPopup(popup)}
                            aria-label={`Vista previa de ${popup.title}`}
                            className={`py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                              isDark
                                ? "bg-gray-800 hover:bg-gray-700 text-gray-200"
                                : "bg-gray-100 hover:bg-gray-200 text-gray-700"
                            }`}
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ver</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEdit(popup)}
                            aria-label={`Editar ${popup.title}`}
                            className={`py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                              isDark
                                ? "bg-gray-800 hover:bg-gray-700 text-gray-200"
                                : "bg-gray-100 hover:bg-gray-200 text-gray-700"
                            }`}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Editar</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(popup)}
                            aria-label={`Eliminar ${popup.title}`}
                            className="py-1.5 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1 text-red-500 hover:bg-red-500/10 transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Borrar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Create/Edit Modal */}
      {showForm && (
        <PopupFormModal
          popup={editingPopup}
          activeEventPromo={activeEventPromo}
          activeImagePopup={activeImagePopup}
          onClose={handleCloseForm}
          onSave={handleSave}
        />
      )}

      {/* Live Preview Modal */}
      <ImagePromoModal
        isOpen={Boolean(previewPopup)}
        popup={previewPopup}
        onClose={() => setPreviewPopup(null)}
        isPreview
      />

      {/* Confirmation Modal */}
      <ModalConfirmacion
        open={confirmModal.open}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmText={confirmModal.confirmText}
        variant={confirmModal.variant}
        onConfirm={confirmModal.onConfirm}
        onCancel={() => setConfirmModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
