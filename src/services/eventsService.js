import { supabase } from "../lib/supabase";
import { createSlug } from "../utils/slugify";
import { peruDateTimeLocalToIso } from "../utils/events";

/**
 * SELECT base para eventos — incluye conteo de inscritos para calcular spots_left.
 * La columna spots_left YA NO existe en la tabla; se computa aquí.
 */
const EVENT_SELECT = `
  *,
  speaker:speakers(*),
  event_speakers(
    id,
    display_order,
    speaker:speakers(*)
  ),
  event_access(zoom_link),
  registrations:event_registrations(count)
`;

/** Transforma el row de Supabase al shape que usan los componentes */
function transformEvent(row) {
  if (!row) return null;

  const registrationCount = row.registrations?.[0]?.count ?? 0;
  const spotsLeft =
    row.capacity !== null
      ? Math.max(0, row.capacity - registrationCount)
      : null;

  // Extraer speakers desde la tabla intermedia event_speakers
  const relationSpeakers = (row.event_speakers || [])
    .slice()
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
    .map((es) => es.speaker)
    .filter(Boolean);

  // Si no hay ponentes en event_speakers pero sí en row.speaker (heredado), incluirlo
  const allSpeakers =
    relationSpeakers.length > 0
      ? relationSpeakers
      : row.speaker
        ? [row.speaker]
        : [];

  // zoom_link solo vendrá poblado por PostgREST si el usuario tiene permiso RLS en event_access (admin/editor)
  const zoomLink =
    row.event_access?.zoom_link ?? row.event_access?.[0]?.zoom_link ?? null;

  return {
    ...row,
    speakers: allSpeakers,
    speaker: allSpeakers[0] || null, // Retrocompatibilidad para vistas heredadas
    speaker_ids: allSpeakers.map((s) => s.id),
    spots_left: spotsLeft,
    zoom_link: zoomLink,
    registrations: undefined, // limpiar el campo intermedio
    event_speakers: undefined,
    event_access: undefined,
  };
}

class EventsService {
  /**
   * Eventos públicos: solo los publicados, ordenados por fecha de inicio.
   */
  async getEvents() {
    try {
      const { data, error } = await supabase
        .from("events")
        .select(EVENT_SELECT)
        .eq("status", "published")
        .order("starts_at", { ascending: true });

      if (error) throw error;

      return (data || []).map((row) => transformEvent(row));
    } catch (err) {
      console.error("Error en getEvents:", err);
      throw err;
    }
  }

  /**
   * Todos los eventos para el panel admin (incluye borradores).
   */
  async getAllEvents() {
    const { data, error } = await supabase
      .from("events")
      .select(EVENT_SELECT)
      .order("starts_at", { ascending: true });

    if (error) throw new Error(`Error al obtener eventos: ${error.message}`);
    return (data || []).map((row) => transformEvent(row));
  }

  /**
   * Evento marcado como modal promocional.
   * Falla silenciosamente (retorna null) si no hay o si hay error.
   */
  async getPromoEvent() {
    try {
      const { data, error } = await supabase
        .from("events")
        .select(EVENT_SELECT)
        .eq("promo_modal", true)
        .eq("status", "published")
        .order("starts_at", { ascending: true })
        .limit(1)
        .maybeSingle();

      if (error) return null;
      return data ? transformEvent(data) : null;
    } catch {
      return null;
    }
  }

  /**
   * Evento destacado para el home.
   * Usa el mismo evento que el promo_modal (el evento del mes).
   */
  async getFeaturedEvent() {
    return this.getPromoEvent();
  }

  /**
   * Helper privado para obtener un evento único por cualquier campo (id, slug, etc.).
   * @private
   */
  async _getEventBy(column, value) {
    if (!value) return null;
    try {
      const { data, error } = await supabase
        .from("events")
        .select(EVENT_SELECT)
        .eq(column, value)
        .maybeSingle();

      if (error)
        throw new Error(
          `Error al obtener evento por ${column}: ${error.message}`,
        );
      return data ? transformEvent(data) : null;
    } catch (err) {
      console.error(`Error al obtener evento por ${column} (${value}):`, err);
      throw err;
    }
  }

  /**
   * Obtiene un evento por ID.
   */
  async getEventById(id) {
    return this._getEventBy("id", id);
  }

  /**
   * Obtiene un evento por SLUG para vista pública.
   */
  async getEventBySlug(slug) {
    return this._getEventBy("slug", slug);
  }

  // ─────────────────────────────────────────────
  // CRUD ADMIN / EDITOR
  // ─────────────────────────────────────────────

  /**
   * Crea un nuevo evento asignando created_by al usuario autenticado.
   * @returns {Promise<{success: boolean, data: Object|null, error: string|null}>}
   */
  async createEvent(formData, _userRole = null, userId = null) {
    try {
      // Obtener usuario autenticado si no se provee
      let authUserId = userId;
      if (!authUserId) {
        const { data: userData } = await supabase.auth.getUser();
        authUserId = userData?.user?.id ?? null;
      }

      const fullPayload = this._buildPayload(formData);
      const speakerIds = fullPayload._speaker_ids || [];
      const zoomLink = fullPayload._zoom_link;
      const { _speaker_ids, _zoom_link, ...eventPayload } = fullPayload;

      const payload = {
        ...eventPayload,
        created_by: authUserId,
      };
      delete payload.zoom_link; // garantizar que nunca vaya a la tabla events

      // Validar inconsistencias lógicas
      const validationError = this._validateEvent(payload);
      if (validationError) {
        return { success: false, data: null, error: validationError };
      }

      // Si el nuevo evento se crea y se marca como promo_modal = true, desmarcar otros
      if (payload.promo_modal === true) {
        await supabase
          .from("events")
          .update({ promo_modal: false })
          .eq("promo_modal", true);
      }

      const { data, error } = await supabase
        .from("events")
        .insert([payload])
        .select(EVENT_SELECT)
        .single();

      if (error) throw new Error(error.message);

      // Sincronizar en la tabla intermedia event_speakers
      if (speakerIds.length > 0 && data?.id) {
        await this._syncEventSpeakers(data.id, speakerIds);
      }

      // Sincronizar enlace de Zoom en la tabla event_access
      if (data?.id && zoomLink) {
        await supabase
          .from("event_access")
          .upsert({ event_id: data.id, zoom_link: zoomLink });
      }

      const freshEvent = data?.id ? await this.getEventById(data.id) : null;

      return {
        success: true,
        data: freshEvent || transformEvent(data),
        error: null,
      };
    } catch (err) {
      return { success: false, data: null, error: err.message };
    }
  }

  /**
   * Actualiza un evento existente.
   * - Solo el creador o un admin puede editarlo.
   * - Si recibe un formData completo (tiene 'title') → lo pasa por _buildPayload para limpiar tipos.
   * - Si recibe un patch parcial (ej: { promo_modal: true }) → lo envía directo sin tocar otros campos.
   * @returns {Promise<{success: boolean, data: Object|null, error: string|null}>}
   */
  async updateEvent(id, formData, userRole = null, userId = null) {
    try {
      // 1. Obtener usuario autenticado si no se provee
      let authUserId = userId;
      let authRole = userRole;
      if (!authUserId || !authRole) {
        const { data: userData } = await supabase.auth.getUser();
        authUserId = authUserId || userData?.user?.id;
        if (!authRole && authUserId) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", authUserId)
            .single();
          authRole = profile?.role;
        }
      }

      // 2. Obtener los valores actuales del evento para validación cruzada y combinación de parches
      const { data: current, error: fetchError } = await supabase
        .from("events")
        .select(
          "status, starts_at, ends_at, capacity, price, promo_modal, created_by",
        )
        .eq("id", id)
        .single();

      if (fetchError) throw new Error(fetchError.message);

      // 3. Verificar permisos: Solo admin o el creador puede editar
      const isCreator =
        current.created_by && authUserId && current.created_by === authUserId;
      const isAdmin = authRole === "admin";

      if (!isAdmin && !isCreator) {
        return {
          success: false,
          data: null,
          error:
            "No tienes permiso para modificar este evento. Solo el creador o un administrador puede editarlo.",
        };
      }

      // 4. Construir el payload del cambio
      const isFull = "title" in formData;
      const fullPayload = isFull ? this._buildPayload(formData) : formData;
      const speakerIds = isFull
        ? fullPayload._speaker_ids
        : Array.isArray(formData.speaker_ids)
          ? formData.speaker_ids
          : null;
      const zoomLink = isFull ? fullPayload._zoom_link : formData.zoom_link;

      const { _speaker_ids, _zoom_link, ...cleanPatch } = fullPayload;
      const patch = cleanPatch;
      delete patch.zoom_link; // garantizar que no vaya a la tabla events

      // 5. Crear el payload combinado para validar el estado resultante completo
      const mergedPayload = {
        ...current,
        ...patch,
      };

      // Si el estado resultante es borrador (draft) y está marcado como promo_modal, lo desmarcamos automáticamente
      if (
        mergedPayload.status === "draft" &&
        mergedPayload.promo_modal === true
      ) {
        patch.promo_modal = false;
        mergedPayload.promo_modal = false;
      }

      // 6. Validar inconsistencias lógicas
      const validationError = this._validateEvent(mergedPayload);
      if (validationError) {
        return { success: false, data: null, error: validationError };
      }

      // 7. Si se marca como promo_modal, desmarcar cualquier otro evento promocional activo
      if (patch.promo_modal === true) {
        await supabase
          .from("events")
          .update({ promo_modal: false })
          .neq("id", id)
          .eq("promo_modal", true);
      }

      // 8. Ejecutar la actualización en Supabase
      const { data, error } = await supabase
        .from("events")
        .update(patch)
        .eq("id", id)
        .select(EVENT_SELECT)
        .single();

      if (error) throw new Error(error.message);

      // 9. Sincronizar en event_speakers si se enviaron speaker_ids
      if (speakerIds !== null) {
        await this._syncEventSpeakers(id, speakerIds);
      }

      // 10. Sincronizar zoom_link en la tabla satélite event_access
      if (zoomLink !== undefined) {
        if (zoomLink) {
          await supabase
            .from("event_access")
            .upsert({ event_id: id, zoom_link: zoomLink });
        } else {
          await supabase.from("event_access").delete().eq("event_id", id);
        }
      }

      const freshEvent = await this.getEventById(id);

      return {
        success: true,
        data: freshEvent || transformEvent(data),
        error: null,
      };
    } catch (err) {
      return { success: false, data: null, error: err.message };
    }
  }

  /**
   * Elimina un evento.
   * Solo el creador o un admin puede eliminarlo.
   * Verifica que no tenga inscripciones activas primero.
   * @returns {Promise<{success: boolean, error: string|null}>}
   */
  async deleteEvent(id, userRole = null, userId = null) {
    try {
      // 1. Obtener usuario autenticado si no se provee
      let authUserId = userId;
      let authRole = userRole;
      if (!authUserId || !authRole) {
        const { data: userData } = await supabase.auth.getUser();
        authUserId = authUserId || userData?.user?.id;
        if (!authRole && authUserId) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("role")
            .eq("id", authUserId)
            .single();
          authRole = profile?.role;
        }
      }

      // 2. Verificar que exista el evento y obtener created_by
      const { data: current, error: fetchError } = await supabase
        .from("events")
        .select("id, created_by")
        .eq("id", id)
        .single();

      if (fetchError || !current) {
        return {
          success: false,
          error: "No se encontró el evento o ya fue eliminado.",
        };
      }

      // 3. Verificar permisos: Solo admin o el creador puede eliminar
      const isCreator =
        current.created_by && authUserId && current.created_by === authUserId;
      const isAdmin = authRole === "admin";

      if (!isAdmin && !isCreator) {
        return {
          success: false,
          error:
            "No tienes permiso para eliminar este evento. Solo el creador o un administrador puede eliminarlo.",
        };
      }

      // 4. Verificar si tiene inscritos activos
      const { count } = await supabase
        .from("event_registrations")
        .select("id", { count: "exact", head: true })
        .eq("event_id", id)
        .eq("status", "registered");

      if (count > 0) {
        return {
          success: false,
          error: `No se puede eliminar: hay ${count} inscripción(es) activa(s).`,
        };
      }

      const { error } = await supabase.from("events").delete().eq("id", id);

      if (error) throw new Error(error.message);
      return { success: true, error: null };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  // ─────────────────────────────────────────────
  // INSCRIPCIONES
  // ─────────────────────────────────────────────

  /**
   * Registra a un usuario en un evento.
   * Ejecuta el RPC atómico register_for_event para evitar condiciones de carrera en cupos,
   * con fallback seguro si la función RPC aún no está desplegada en el entorno.
   * @returns {Promise<{success: boolean, data: null, error: string|null}>}
   */
  async registerForEvent(
    eventId,
    {
      name,
      email,
      career,
      dni,
      phone,
      age,
      occupation,
      interest_reason,
      referral_source,
      is_student_at_location,
    },
  ) {
    try {
      const normalizedEmail = email?.trim().toLowerCase() || "";

      // Obtener usuario autenticado (opcional)
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData?.user?.id ?? null;

      // 1. Intentar inscripción atómica vía RPC
      const { data: rpcResult, error: rpcError } = await supabase.rpc(
        "register_for_event",
        {
          p_event_id: eventId,
          p_name: name,
          p_email: normalizedEmail,
          p_career: career ?? null,
          p_dni: dni ?? null,
          p_phone: phone ?? null,
          p_age: age ?? null,
          p_occupation: occupation ?? null,
          p_interest_reason: interest_reason ?? null,
          p_referral_source: referral_source ?? null,
          p_is_student_at_location: Boolean(is_student_at_location),
          p_user_id: userId,
        },
      );

      if (!rpcError) {
        if (rpcResult?.success) {
          return { success: true, data: null, error: null };
        }
        return {
          success: false,
          data: null,
          error:
            rpcResult?.error ||
            "Error al procesar tu inscripción. Intenta de nuevo.",
        };
      }

      // Si el error NO corresponde a función RPC inexistente, propagar el error
      if (rpcError.code !== "PGRST202" && rpcError.code !== "42883") {
        throw new Error(rpcError.message);
      }

      // 2. Fallback retrocompatible si el RPC aún no fue desplegado en la BD
      const { data: eventRow, error: eventErr } = await supabase
        .from("events")
        .select("id, capacity, status")
        .eq("id", eventId)
        .single();

      if (eventErr || !eventRow || eventRow.status !== "published") {
        return {
          success: false,
          data: null,
          error: "El evento no existe o fue deshabilitado.",
        };
      }

      // Contar únicamente inscripciones activas (registered / attended)
      const { count: activeCount, error: countErr } = await supabase
        .from("event_registrations")
        .select("id", { count: "exact", head: true })
        .eq("event_id", eventId)
        .in("status", ["registered", "attended"]);

      if (countErr) throw new Error(countErr.message);

      if (
        eventRow.capacity !== null &&
        (activeCount ?? 0) >= eventRow.capacity
      ) {
        return {
          success: false,
          data: null,
          error: "El evento ya no tiene cupos disponibles.",
        };
      }

      // Verificar si ya existe una inscripción con este correo
      const { data: existing } = await supabase
        .from("event_registrations")
        .select("id, status")
        .eq("event_id", eventId)
        .ilike("email", normalizedEmail)
        .maybeSingle();

      if (existing) {
        if (
          existing.status === "registered" ||
          existing.status === "attended"
        ) {
          return {
            success: false,
            data: null,
            error: "Este correo ya está inscrito en el evento.",
          };
        }
        // Si fue cancelado, se puede re-inscribir actualizando
        const { error } = await supabase
          .from("event_registrations")
          .update({
            status: "registered",
            name,
            career,
            dni,
            phone,
            age,
            occupation,
            interest_reason,
            referral_source,
            is_student_at_location,
          })
          .eq("id", existing.id);

        if (error) throw new Error(error.message);

        return {
          success: true,
          data: null,
          error: null,
        };
      }

      const { error } = await supabase.from("event_registrations").insert([
        {
          event_id: eventId,
          user_id: userId,
          name,
          email: normalizedEmail,
          career,
          dni,
          phone,
          age,
          occupation,
          interest_reason,
          referral_source,
          is_student_at_location,
        },
      ]);

      if (error) throw new Error(error.message);

      return {
        success: true,
        data: null,
        error: null,
      };
    } catch (err) {
      return { success: false, data: null, error: err.message };
    }
  }

  /**
   * Obtiene todos los inscritos de un evento.
   * @returns {Promise<Array>}
   */
  async getRegistrations(eventId) {
    const { data, error } = await supabase
      .from("event_registrations")
      .select("*")
      .eq("event_id", eventId)
      .order("registered_at", { ascending: false });

    if (error) throw new Error(`Error al obtener inscritos: ${error.message}`);
    return data || [];
  }

  /**
   * Cambia el estado de una inscripción (registered / attended / cancelled).
   * @returns {Promise<{success: boolean, error: string|null}>}
   */
  async updateRegistrationStatus(registrationId, status) {
    try {
      const { error } = await supabase
        .from("event_registrations")
        .update({ status })
        .eq("id", registrationId);

      if (error) throw new Error(error.message);
      return { success: true, error: null };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }

  /**
   * Obtiene TODAS las inscripciones de todos los eventos, con datos del evento.
   * @returns {Promise<Array>}
   */
  async getAllRegistrations() {
    const { data, error } = await supabase
      .from("event_registrations")
      .select(
        `
        *,
        event:events(id, title, slug, starts_at, category)
      `,
      )
      .order("registered_at", { ascending: false });

    if (error)
      throw new Error(`Error al obtener inscripciones: ${error.message}`);
    return data || [];
  }

  // ─────────────────────────────────────────────
  // HELPERS
  // ─────────────────────────────────────────────

  /** Construye el payload limpio a partir del formData del formulario */
  _buildPayload(formData) {
    const {
      title,
      slug,
      category,
      modality,
      description,
      location,
      banner_url,
      starts_at,
      ends_at,
      capacity,
      price,
      promo_modal,
      registration_url,
      status,
      directed_to,
      extra_details,
      brochure_url,
      zoom_link,
      benefits,
      speaker_id,
      speaker_ids,
    } = formData;

    let normalizedSpeakerIds = [];
    if (Array.isArray(speaker_ids)) {
      normalizedSpeakerIds = speaker_ids.filter(Boolean);
    } else if (speaker_id) {
      normalizedSpeakerIds = [speaker_id];
    }

    return {
      title: title?.trim(),
      slug: slug?.trim() || this._generateSlug(title),
      category,
      modality,
      description: description?.trim() || null,
      location: location?.trim() || null,
      banner_url: banner_url?.trim() || null,
      starts_at: peruDateTimeLocalToIso(starts_at),
      ends_at: peruDateTimeLocalToIso(ends_at),
      capacity: capacity !== "" && capacity !== null ? Number(capacity) : null,
      price: price !== "" && price !== null ? Number(price) : 0,
      promo_modal: promo_modal ?? false,
      registration_url: registration_url?.trim() || null,
      status: status || "draft",
      directed_to: directed_to?.trim() || null,
      extra_details: extra_details?.trim() || null,
      brochure_url: brochure_url?.trim() || null,
      benefits: Array.isArray(benefits) ? benefits : [],
      speaker_id: normalizedSpeakerIds[0] || null,
      _speaker_ids: normalizedSpeakerIds,
      _zoom_link:
        modality === "virtual" || modality === "hibrido"
          ? zoom_link?.trim() || null
          : null,
    };
  }

  /**
   * Sincroniza los ponentes asociados a un evento en la tabla event_speakers.
   */
  async _syncEventSpeakers(eventId, speakerIds = []) {
    if (!eventId) return;
    try {
      const { error: deleteError } = await supabase
        .from("event_speakers")
        .delete()
        .eq("event_id", eventId);

      if (deleteError) {
        console.warn("Aviso al limpiar event_speakers:", deleteError.message);
        return;
      }

      if (speakerIds && speakerIds.length > 0) {
        const rowsToInsert = speakerIds.map((speakerId, index) => ({
          event_id: eventId,
          speaker_id: speakerId,
          display_order: index,
        }));

        const { error: insertError } = await supabase
          .from("event_speakers")
          .insert(rowsToInsert);

        if (insertError) {
          console.warn(
            "Aviso al insertar en event_speakers:",
            insertError.message,
          );
        }
      }
    } catch (err) {
      console.warn("Excepción al sincronizar event_speakers:", err.message);
    }
  }

  /** Genera slug básico desde un título */
  _generateSlug(title = "") {
    return createSlug(title);
  }

  /**
   * Realiza validaciones lógicas cruzadas de consistencia sobre el payload del evento.
   * @param {Object} payload - Objeto que representa el estado del evento
   * @returns {string|null} - Retorna un string con el error de validación o null si todo es consistente
   */
  _validateEvent(payload) {
    // 0. Validar banner obligatorio
    if (
      "banner_url" in payload &&
      (!payload.banner_url || !payload.banner_url.trim())
    ) {
      return "El banner del evento es obligatorio.";
    }

    // 1. Validar fechas de inicio y fin
    if (payload.starts_at && payload.ends_at) {
      const starts = new Date(payload.starts_at);
      const ends = new Date(payload.ends_at);
      if (ends <= starts) {
        return "La fecha de finalización debe ser posterior a la fecha de inicio.";
      }
    }

    // 2. Validar publicación de eventos pasados
    if (payload.status === "published" && payload.starts_at) {
      const starts = new Date(payload.starts_at);
      const now = new Date();
      if (starts < now) {
        return "No puedes publicar un evento cuya fecha de inicio ya ha pasado.";
      }
    }

    // 3. Validar capacidad
    if (payload.capacity !== null && payload.capacity < 0) {
      return "La capacidad del evento no puede ser un número negativo.";
    }

    // 4. Validar precio
    if (payload.price !== null && payload.price < 0) {
      return "El precio del evento no puede ser un número negativo.";
    }

    // 5. Validar evento promocional (promo_modal)
    if (payload.promo_modal === true) {
      if (payload.status !== "published") {
        return "El evento debe estar publicado para marcarlo como destacado.";
      }
      if (payload.starts_at) {
        const starts = new Date(payload.starts_at);
        const now = new Date();
        if (starts < now) {
          return "No puedes marcar un evento pasado como destacado o promocional.";
        }
      }
    }

    return null;
  }

  /**
   * Verifica si un usuario está registrado en un evento.
   * @param {string} eventId
   * @param {string} userId
   * @returns {Promise<{registered: boolean, name: string|null}>}
   */
  async checkUserRegistration(eventId, userId) {
    if (!eventId || !userId) return { registered: false, name: null };
    try {
      const { data, error } = await supabase
        .from("event_registrations")
        .select("name, status")
        .eq("event_id", eventId)
        .eq("user_id", userId)
        .eq("status", "registered")
        .limit(1);

      if (error) throw error;
      if (data && data.length > 0) {
        return {
          registered: true,
          name: data[0].name,
        };
      }
      return { registered: false, name: null };
    } catch (err) {
      console.error("Error checking user registration:", err);
      return { registered: false, name: null };
    }
  }
}

export const eventsService = new EventsService();
