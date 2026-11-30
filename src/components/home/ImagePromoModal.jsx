import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { X, ExternalLink } from "lucide-react";
import { m, AnimatePresence, useReducedMotion } from "framer-motion";
import { optimizeCloudinaryUrl } from "../../utils/cloudinaryOptimize";

/**
 * ImagePromoModal — Modal promocional 4:5 para el Home y vista previa en el panel admin.
 */
export default function ImagePromoModal({
  isOpen,
  popup,
  onClose,
  isPreview = false,
}) {
  const shouldReduceMotion = useReducedMotion();
  const closeButtonRef = useRef(null);
  const dialogRef = useRef(null);
  const previousActiveRef = useRef(null);

  // Keyboard handling (Escape to close + focus trap) and focus restoration
  useEffect(() => {
    if (!isOpen) return;

    previousActiveRef.current = document.activeElement;
    // Focus close button once mounted
    const focusTimer = requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];

        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      if (
        previousActiveRef.current &&
        typeof previousActiveRef.current.focus === "function"
      ) {
        previousActiveRef.current.focus();
      }
    };
  }, [isOpen, onClose]);

  if (!popup) return null;

  const trimmedLink = popup.link_url?.trim() || "";
  const isInternalLink = trimmedLink.startsWith("/");
  const optimizedSrc = optimizeCloudinaryUrl(popup.image_url, {
    width: 900,
    crop: "limit",
  });

  const handleLinkClick = (e) => {
    if (isPreview) {
      e.preventDefault();
      return;
    }
    onClose();
  };

  const imageElement = (
    <img
      src={optimizedSrc}
      alt={popup.alt_text || popup.title}
      className="w-full h-full object-contain rounded-3xl select-none drop-shadow-[0_24px_48px_rgba(0,0,0,0.45)]"
      decoding="async"
    />
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4 overscroll-contain"
        >
          <m.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={popup.title}
            initial={{
              opacity: 0,
              scale: shouldReduceMotion ? 1 : 0.95,
              y: shouldReduceMotion ? 0 : 12,
            }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              scale: shouldReduceMotion ? 1 : 0.96,
              y: shouldReduceMotion ? 0 : 8,
            }}
            transition={
              shouldReduceMotion
                ? { duration: 0.15 }
                : { type: "spring", duration: 0.35, bounce: 0.12 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative w-[min(90vw,420px,68dvh)] aspect-[4/5] overscroll-contain"
          >
            {/* Preview indicator badge in Admin */}
            {isPreview && (
              <span className="absolute top-2.5 left-2.5 z-20 px-3 py-1 rounded-full bg-black/75 text-white text-[11px] font-semibold tracking-wide backdrop-blur-md border border-white/15 pointer-events-none">
                Vista previa · 4:5
              </span>
            )}

            {/* High-contrast close button */}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Cerrar anuncio"
              className="absolute top-2.5 right-2.5 z-20 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/25 shadow-lg backdrop-blur-md flex items-center justify-center transition-transform duration-150 ease-out active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/70 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>

            {/* Poster image (optionally linked) */}
            {trimmedLink ? (
              isInternalLink ? (
                <Link
                  to={trimmedLink}
                  onClick={handleLinkClick}
                  aria-label={`${popup.title} — Ir al enlace`}
                  className="group block w-full h-full relative rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  {imageElement}
                  {isPreview && (
                    <span className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 text-white text-xs font-medium backdrop-blur-md border border-white/15 max-w-[85%] truncate">
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{trimmedLink}</span>
                    </span>
                  )}
                </Link>
              ) : (
                <a
                  href={trimmedLink}
                  target={popup.open_in_new_tab ? "_blank" : undefined}
                  rel={
                    popup.open_in_new_tab ? "noopener noreferrer" : undefined
                  }
                  onClick={handleLinkClick}
                  aria-label={`${popup.title} — Abrir enlace${popup.open_in_new_tab ? " en nueva pestaña" : ""}`}
                  className="group block w-full h-full relative rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                >
                  {imageElement}
                  {isPreview && (
                    <span className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 text-white text-xs font-medium backdrop-blur-md border border-white/15 max-w-[85%] truncate">
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{trimmedLink}</span>
                    </span>
                  )}
                </a>
              )
            ) : (
              <div className="w-full h-full">{imageElement}</div>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
