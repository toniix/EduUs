import { supabase, supabaseUrl, supabasePublishableKey } from "../lib/supabase";

/**
 * Sube una imagen a Cloudinary a través de la Edge Function de Supabase.
 * Las credenciales de Cloudinary residen únicamente en el servidor.
 *
 * @param {File|Blob} file - Archivo de imagen a subir
 * @returns {Promise<string>} URL pública de la imagen subida
 */
export async function uploadImageToCloudinary(file) {
  // Obtener el token de sesión actual para autenticar la llamada a la Edge Function
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    throw new Error("Se requiere autenticación para subir imágenes");
  }

  const formData = new FormData();
  formData.append("file", file);

  const response = await fetch(
    `${supabaseUrl}/functions/v1/upload-image`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(supabasePublishableKey ? { apikey: supabasePublishableKey } : {}),
      },
      body: formData,
    },
  );

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(result.error || "Error subiendo imagen");
  }

  return result.url;
}

/**
 * Elimina una imagen de Cloudinary a través de la Edge Function de Supabase.
 * Es best-effort: registra una advertencia en consola en caso de error sin lanzar excepciones.
 *
 * @param {string} imageUrl - URL pública de Cloudinary a eliminar
 * @returns {Promise<boolean>} true si se eliminó correctamente, false en caso contrario
 */
export async function deleteImageFromCloudinary(imageUrl) {
  if (!imageUrl || typeof imageUrl !== "string" || !imageUrl.includes("res.cloudinary.com")) {
    return false;
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      console.warn("deleteImageFromCloudinary: no hay sesión activa para eliminar la imagen.");
      return false;
    }

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const response = await fetch(`${supabaseUrl}/functions/v1/delete-image`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ imageUrl }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success) {
      console.warn(
        "deleteImageFromCloudinary: no se pudo eliminar la imagen de Cloudinary:",
        result.error || response.statusText,
      );
      return false;
    }

    return true;
  } catch (err) {
    console.warn("deleteImageFromCloudinary: error al eliminar la imagen:", err);
    return false;
  }
}
