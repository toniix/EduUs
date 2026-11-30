// supabase/functions/_shared/security.ts
import { createClient, type SupabaseClient, type User } from "https://esm.sh/@supabase/supabase-js@2";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://eduus.club",
  "https://www.eduus.club",
  "http://localhost:5173",
  "http://localhost:4173",
];

/**
 * Constant-time string comparison to prevent timing attacks on secret verification.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);

  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Escapes HTML special characters for safe interpolation in email templates.
 */
export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Validates that a URL uses an explicit http: or https: protocol.
 * Returns the normalized URL string or null if invalid/unsafe.
 */
export function sanitizeHttpUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function isLocalOrPreviewOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    }
    if (
      parsed.protocol === "https:" &&
      (parsed.hostname.endsWith(".vercel.app") ||
        parsed.hostname.endsWith(".netlify.app"))
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Builds CORS headers honoring the ALLOWED_ORIGINS env var (comma-separated).
 * Falls back safely to production + local/preview origins when ALLOWED_ORIGINS is unset.
 */
export function getCorsHeaders(
  req: Request,
  extraHeaders?: string,
): Record<string, string> {
  const envOrigins = Deno.env.get("ALLOWED_ORIGINS")?.trim();
  const allowedOrigins = envOrigins
    ? envOrigins
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean)
    : DEFAULT_ALLOWED_ORIGINS;

  const requestOrigin = req.headers.get("Origin");
  let allowOrigin = allowedOrigins[0] || DEFAULT_ALLOWED_ORIGINS[0];

  if (requestOrigin) {
    if (
      allowedOrigins.includes(requestOrigin) ||
      (!envOrigins && isLocalOrPreviewOrigin(requestOrigin))
    ) {
      allowOrigin = requestOrigin;
    }
  }

  const baseHeaders = "authorization, x-client-info, apikey, content-type";
  const allowHeaders = extraHeaders
    ? `${baseHeaders}, ${extraHeaders}`
    : baseHeaders;

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": allowHeaders,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export type VerifyUserResult =
  | {
      ok: true;
      user: User;
      role: string | null;
      supabaseAdmin: SupabaseClient;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

/**
 * Parses Supabase's default `SUPABASE_SECRET_KEYS` JSON dictionary
 * (e.g. `{"default":"sb_secret_..."}`) safely.
 */
function parseSecretKeysEnv(): { defaultKey: string; allKeys: string[] } {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS")?.trim();
  if (!raw) return { defaultKey: "", allKeys: [] };

  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      const allKeys = Object.values(record)
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim());
      const defaultVal =
        typeof record.default === "string" && record.default.trim().length > 0
          ? record.default.trim()
          : (allKeys[0] ?? "");
      return { defaultKey: defaultVal, allKeys };
    }
  } catch {
    // If misconfigured as a plain string, treat it as a single key
    return { defaultKey: raw, allKeys: [raw] };
  }

  return { defaultKey: "", allKeys: [] };
}

/**
 * Returns the configured Supabase server-side admin key, supporting:
 * 1. Default `SUPABASE_SECRET_KEYS` JSON map (`{"default":"sb_secret_..."}`)
 * 2. Singular `SUPABASE_SECRET_KEY`
 * 3. Legacy `SUPABASE_SERVICE_ROLE_KEY`
 */
export function getSupabaseAdminKey(): string {
  const { defaultKey } = parseSecretKeysEnv();
  return (
    defaultKey ||
    Deno.env.get("SUPABASE_SECRET_KEY")?.trim() ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ||
    ""
  );
}

/**
 * Returns all configured server-side admin keys for constant-time internal auth checks.
 */
function getAllSupabaseAdminKeys(): string[] {
  const { allKeys } = parseSecretKeysEnv();
  const candidates = [
    ...allKeys,
    Deno.env.get("SUPABASE_SECRET_KEY")?.trim(),
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim(),
  ].filter((key): key is string => Boolean(key));
  return Array.from(new Set(candidates));
}

/**
 * Verifies the caller's Supabase JWT and optionally enforces case-insensitive role membership
 * against public.profiles.role.
 */
export async function verifyUserAndRole(
  req: Request,
  allowedRoles?: string[],
): Promise<VerifyUserResult> {
  const authHeader = req.headers.get("Authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    return { ok: false, status: 401, error: "Se requiere autenticación" };
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const adminKey = getSupabaseAdminKey();

  if (!supabaseUrl || !adminKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY");
    return {
      ok: false,
      status: 500,
      error: "Error de configuración del servidor",
    };
  }

  const supabaseAdmin = createClient(supabaseUrl, adminKey);

  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(
    token,
  );

  if (userError || !userData?.user) {
    return {
      ok: false,
      status: 401,
      error: "Token de autenticación inválido o expirado",
    };
  }

  let normalizedRole: string | null = null;

  if (allowedRoles && allowedRoles.length > 0) {
    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (profileError) {
      console.error("Error fetching user role:", profileError);
      return {
        ok: false,
        status: 500,
        error: "Error verificando permisos del usuario",
      };
    }

    normalizedRole = profile?.role ? String(profile.role).toLowerCase() : null;
    const allowedNormalized = allowedRoles.map((r) => r.toLowerCase());

    if (!normalizedRole || !allowedNormalized.includes(normalizedRole)) {
      return {
        ok: false,
        status: 403,
        error: "No tienes permisos para realizar esta acción",
      };
    }
  }

  return {
    ok: true,
    user: userData.user,
    role: normalizedRole,
    supabaseAdmin,
  };
}

export type VerifyInternalResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

/**
 * Verifies an internal caller (cron job or DB webhook) using either:
 * 1. A dedicated secret header matching Deno.env.get(envSecretName), OR
 * 2. Authorization: Bearer <SUPABASE_SECRET_KEY | SUPABASE_SERVICE_ROLE_KEY>, OR
 * 3. apikey: <SUPABASE_SECRET_KEY>
 * All comparisons use constant-time equality.
 */
export function verifyInternalSecret(
  req: Request,
  headerName: string,
  envSecretName: string,
): VerifyInternalResult {
  const configuredSecret = Deno.env.get(envSecretName)?.trim();
  const providedSecret = req.headers.get(headerName)?.trim();

  if (
    configuredSecret &&
    providedSecret &&
    timingSafeEqual(providedSecret, configuredSecret)
  ) {
    return { ok: true };
  }

  const adminKeys = getAllSupabaseAdminKeys();

  const authHeader = req.headers.get("Authorization") || "";
  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  const bearerToken = bearerMatch?.[1]?.trim();
  const apiKeyHeader = req.headers.get("apikey")?.trim();

  for (const adminKey of adminKeys) {
    if (bearerToken && timingSafeEqual(bearerToken, adminKey)) {
      return { ok: true };
    }
    if (apiKeyHeader && timingSafeEqual(apiKeyHeader, adminKey)) {
      return { ok: true };
    }
  }

  return { ok: false, status: 401, error: "No autorizado" };
}
