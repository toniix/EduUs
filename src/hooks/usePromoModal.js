import { useState, useEffect, useRef, useCallback } from "react";
import { eventsService } from "../services/eventsService";
import { homePopupsService } from "../services/homePopupsService";

const PROMO_DELAY_MS = 1500;

/**
 * Calcula el tiempo restante hasta una fecha objetivo.
 * @param {string} targetIso - Fecha ISO string
 * @returns {{ days, hours, minutes, seconds, isUrgent, isExpired }}
 */
function calcCountdown(targetIso) {
  const diff = new Date(targetIso) - new Date();
  if (diff <= 0) {
    return {
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      isUrgent: false,
      isExpired: true,
    };
  }
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const isUrgent = diff < 24 * 60 * 60 * 1000; // menos de 24h

  return { days, hours, minutes, seconds, isUrgent, isExpired: false };
}

/** Clave de localStorage por id de evento */
const eventDismissKey = (id) => `promo-dismissed-${id}`;

/** Clave de localStorage por id de pop-up de imagen */
const imageDismissKey = (id) => `promo-image-dismissed-${id}`;

/**
 * Hook que encapsula toda la lógica del modal promocional del Home
 * (soporta pop-up de imagen 4:5 o modal de evento promocional, mutuamente excluyentes).
 */
export function usePromoModal() {
  const [promoType, setPromoType] = useState(null); // "image" | "event" | null
  const [imagePopup, setImagePopup] = useState(null);
  const [event, setEvent] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [countdown, setCountdown] = useState(null);

  const timerRef = useRef(null);
  const intervalRef = useRef(null);

  // 1. Fetch paralelo del pop-up de imagen activo y del evento promo al montar
  useEffect(() => {
    let cancelled = false;

    const fetchPromo = async () => {
      try {
        const [activeImagePopup, activeEvent] = await Promise.all([
          homePopupsService.getActivePopup(),
          eventsService.getPromoEvent(),
        ]);

        if (cancelled) return;

        // Resolver UN solo modal activo: pop-up de imagen tiene prioridad si existe
        if (activeImagePopup) {
          const dismissed = localStorage.getItem(
            imageDismissKey(activeImagePopup.id),
          );
          if (dismissed) {
            setIsLoading(false);
            return;
          }

          setPromoType("image");
          setImagePopup(activeImagePopup);
          setEvent(null);
          setIsLoading(false);

          timerRef.current = setTimeout(() => {
            if (!cancelled) setIsOpen(true);
          }, PROMO_DELAY_MS);
          return;
        }

        if (activeEvent) {
          const dismissed = localStorage.getItem(
            eventDismissKey(activeEvent.id),
          );
          if (dismissed) {
            setIsLoading(false);
            return;
          }

          setPromoType("event");
          setEvent(activeEvent);
          setImagePopup(null);
          setIsLoading(false);

          timerRef.current = setTimeout(() => {
            if (!cancelled) setIsOpen(true);
          }, PROMO_DELAY_MS);
          return;
        }

        setIsLoading(false);
      } catch {
        if (!cancelled) setIsLoading(false);
      }
    };

    fetchPromo();

    return () => {
      cancelled = true;
      clearTimeout(timerRef.current);
    };
  }, []);

  // 2. Countdown en tiempo real mientras el modal de evento está abierto
  useEffect(() => {
    if (!isOpen || promoType !== "event" || !event?.starts_at) return;

    const tick = () => setCountdown(calcCountdown(event.starts_at));
    tick();
    intervalRef.current = setInterval(tick, 1000);

    return () => clearInterval(intervalRef.current);
  }, [isOpen, promoType, event]);

  const close = useCallback(() => {
    if (promoType === "image" && imagePopup) {
      localStorage.setItem(imageDismissKey(imagePopup.id), "true");
    } else if (promoType === "event" && event) {
      localStorage.setItem(eventDismissKey(event.id), "true");
    }
    setIsOpen(false);
    clearInterval(intervalRef.current);
  }, [promoType, imagePopup, event]);

  const openRegister = useCallback(() => {
    setIsOpen(false);
    clearInterval(intervalRef.current);
    setRegisterOpen(true);
  }, []);

  const closeRegister = useCallback(() => {
    setRegisterOpen(false);
  }, []);

  return {
    isOpen,
    promoType,
    imagePopup,
    event,
    isLoading,
    countdown,
    close,
    openRegister,
    registerOpen,
    closeRegister,
  };
}
