import { supabase } from "../lib/supabase";
import { peruDateTimeLocalToIso } from "../utils/events";
import { deleteImageFromCloudinary } from "./cloudinaryService";

/**
 * Checks whether an ISO timestamp is in the past.
 * @param {string|null|undefined} isoString
 * @returns {boolean}
 */
export function isPopupExpired(isoString) {
  if (!isoString) return false;
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return false;
  return date.getTime() <= Date.now();
}

class HomePopupsService {
  /**
   * Public query: fetches the currently active, non-expired image popup.
   * Fails safely by returning null.
   */
  async getActivePopup() {
    try {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabase
        .from("home_popups")
        .select("*")
        .eq("is_active", true)
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .limit(1)
        .maybeSingle();

      if (error) return null;
      return data || null;
    } catch {
      return null;
    }
  }

  /**
   * Admin/editor query: fetches all image popups ordered by active first, then newest.
   */
  async getAllPopups() {
    const { data, error } = await supabase
      .from("home_popups")
      .select("*")
      .order("is_active", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Error al obtener pop-ups: ${error.message}`);
    }
    return data || [];
  }

  /**
   * Creates a new home image popup.
   * Mutual exclusivity with other popups and event promo_modal is enforced by DB triggers.
   */
  async createPopup(payload, userId = null) {
    try {
      let authUserId = userId;
      if (!authUserId) {
        const { data: userData } = await supabase.auth.getUser();
        authUserId = userData?.user?.id ?? null;
      }

      const expiresAtIso = payload.expires_at
        ? peruDateTimeLocalToIso(payload.expires_at)
        : null;

      if (payload.is_active && isPopupExpired(expiresAtIso)) {
        return {
          success: false,
          data: null,
          error:
            "No puedes activar un pop-up cuya fecha de expiración ya pasó.",
        };
      }

      const record = {
        title: payload.title?.trim(),
        image_url: payload.image_url?.trim(),
        alt_text: payload.alt_text?.trim(),
        link_url: payload.link_url?.trim() || null,
        open_in_new_tab: Boolean(payload.open_in_new_tab ?? true),
        is_active: Boolean(payload.is_active ?? false),
        expires_at: expiresAtIso,
        created_by: authUserId,
      };

      const { data, error } = await supabase
        .from("home_popups")
        .insert([record])
        .select("*")
        .single();

      if (error) throw new Error(error.message);

      return { success: true, data, error: null };
    } catch (err) {
      return { success: false, data: null, error: err.message };
    }
  }

  /**
   * Updates an existing home image popup.
   */
  async updatePopup(id, payload) {
    try {
      const expiresAtIso =
        payload.expires_at !== undefined
          ? payload.expires_at
            ? peruDateTimeLocalToIso(payload.expires_at)
            : null
          : undefined;

      if (payload.is_active === true && isPopupExpired(expiresAtIso)) {
        return {
          success: false,
          data: null,
          error:
            "No puedes activar un pop-up cuya fecha de expiración ya pasó.",
        };
      }

      const patch = {};
      if (payload.title !== undefined) patch.title = payload.title?.trim();
      if (payload.image_url !== undefined)
        patch.image_url = payload.image_url?.trim();
      if (payload.alt_text !== undefined)
        patch.alt_text = payload.alt_text?.trim();
      if (payload.link_url !== undefined)
        patch.link_url = payload.link_url?.trim() || null;
      if (payload.open_in_new_tab !== undefined)
        patch.open_in_new_tab = Boolean(payload.open_in_new_tab);
      if (payload.is_active !== undefined)
        patch.is_active = Boolean(payload.is_active);
      if (expiresAtIso !== undefined) patch.expires_at = expiresAtIso;

      const { data, error } = await supabase
        .from("home_popups")
        .update(patch)
        .eq("id", id)
        .select("*")
        .single();

      if (error) throw new Error(error.message);

      return { success: true, data, error: null };
    } catch (err) {
      return { success: false, data: null, error: err.message };
    }
  }

  /**
   * Activates or deactivates a popup. Blocks activating an already-expired popup.
   */
  async setPopupActive(id, isActive) {
    try {
      if (isActive) {
        const { data: current, error: fetchError } = await supabase
          .from("home_popups")
          .select("id, expires_at")
          .eq("id", id)
          .single();

        if (fetchError) throw new Error(fetchError.message);

        if (isPopupExpired(current?.expires_at)) {
          return {
            success: false,
            data: null,
            error:
              "No puedes activar un pop-up que ya expiró. Actualiza o elimina su fecha de expiración primero.",
          };
        }
      }

      const { data, error } = await supabase
        .from("home_popups")
        .update({ is_active: Boolean(isActive) })
        .eq("id", id)
        .select("*")
        .single();

      if (error) throw new Error(error.message);

      return { success: true, data, error: null };
    } catch (err) {
      return { success: false, data: null, error: err.message };
    }
  }

  /**
   * Deletes a popup row and performs best-effort cleanup of its Cloudinary image.
   */
  async deletePopup(id, imageUrl = null) {
    try {
      const { error } = await supabase
        .from("home_popups")
        .delete()
        .eq("id", id);

      if (error) throw new Error(error.message);

      if (imageUrl) {
        deleteImageFromCloudinary(imageUrl);
      }

      return { success: true, error: null };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }
}

export const homePopupsService = new HomePopupsService();
