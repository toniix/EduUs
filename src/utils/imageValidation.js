const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MIN_WIDTH = 400;
const MIN_HEIGHT = 500;
const TARGET_RATIO = 4 / 5; // 0.8
const MIN_RATIO = 0.75; // -6.25% (~±6% tolerance)
const MAX_RATIO = 0.85; // +6.25% (~±6% tolerance)

/**
 * Validates a promotional popup image file for format, size, minimum dimensions, and 4:5 aspect ratio.
 *
 * @param {File} file
 * @returns {Promise<{ valid: boolean, width: number, height: number, ratio: number, error: string|null }>}
 */
export function validatePromoImageFile(file) {
  return new Promise((resolve) => {
    if (!file) {
      resolve({
        valid: false,
        width: 0,
        height: 0,
        ratio: 0,
        error: "Debes seleccionar un archivo de imagen.",
      });
      return;
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      resolve({
        valid: false,
        width: 0,
        height: 0,
        ratio: 0,
        error:
          "Formato no permitido. Usa únicamente imágenes JPG, PNG, WebP o AVIF.",
      });
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      resolve({
        valid: false,
        width: 0,
        height: 0,
        ratio: 0,
        error: `La imagen pesa ${sizeMb} MB y supera el límite máximo de 5 MB.`,
      });
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      URL.revokeObjectURL(objectUrl);

      if (!width || !height) {
        resolve({
          valid: false,
          width: 0,
          height: 0,
          ratio: 0,
          error: "No se pudieron leer las dimensiones de la imagen.",
        });
        return;
      }

      const ratio = width / height;

      if (width < MIN_WIDTH || height < MIN_HEIGHT) {
        resolve({
          valid: false,
          width,
          height,
          ratio,
          error: `Resolución insuficiente (${width}×${height} px). El mínimo requerido es ${MIN_WIDTH}×${MIN_HEIGHT} px (recomendado: 1080×1350 px).`,
        });
        return;
      }

      if (ratio < MIN_RATIO || ratio > MAX_RATIO) {
        resolve({
          valid: false,
          width,
          height,
          ratio,
          error: `Proporción inválida (${width}×${height} px, relación ${ratio.toFixed(2)}). La imagen debe tener formato vertical 4:5 (relación ${TARGET_RATIO.toFixed(2)}, tolerancia entre ${MIN_RATIO.toFixed(2)} y ${MAX_RATIO.toFixed(2)}).`,
        });
        return;
      }

      resolve({
        valid: true,
        width,
        height,
        ratio,
        error: null,
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({
        valid: false,
        width: 0,
        height: 0,
        ratio: 0,
        error: "No se pudo procesar la imagen. Verifica que el archivo no esté dañado.",
      });
    };

    img.src = objectUrl;
  });
}
