import { createClient } from "@supabase/supabase-js";

const escapeXml = (str) =>
  String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const safeIsoDate = (value, fallback) => {
  if (!value) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? fallback
    : parsed.toISOString().split("T")[0];
};

export default async function handler(req, res) {
  try {
    const supabaseUrl =
      process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      console.error("Sitemap error: missing Supabase URL or public API key");
      return res.status(500).send("Missing Supabase configuration");
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // Traer oportunidades publicadas y eventos publicados en paralelo
    const [opportunitiesRes, eventsRes] = await Promise.all([
      supabase
        .from("opportunities")
        .select("id, slug, updated_at")
        .eq("is_published", true)
        .order("updated_at", { ascending: false }),
      supabase
        .from("events")
        .select("slug, created_at, starts_at")
        .eq("status", "published")
        .not("slug", "is", null)
        .order("created_at", { ascending: false }),
    ]);

    if (opportunitiesRes.error) {
      console.error("Sitemap opportunities query error:", opportunitiesRes.error);
      return res.status(500).send("Error generating sitemap");
    }

    if (eventsRes.error) {
      console.error("Sitemap events query error:", eventsRes.error);
    }

    const baseUrl = "https://eduus.club";
    const today = new Date().toISOString().split("T")[0];

    // Rutas estáticas con prioridad y frecuencia de cambio adecuadas
    const staticRoutes = [
      { path: "", changefreq: "weekly", priority: "1.0" },
      { path: "/nosotros", changefreq: "monthly", priority: "0.8" },
      { path: "/unete", changefreq: "monthly", priority: "0.8" },
      { path: "/edutracker", changefreq: "daily", priority: "0.9" },
      { path: "/privacidad", changefreq: "yearly", priority: "0.3" },
      { path: "/terminos", changefreq: "yearly", priority: "0.3" },
    ];

    // Generar XML de cada URL como bloque limpio y consistente
    const buildUrlEntry = (loc, lastmod, changefreq, priority) =>
      [
        "  <url>",
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${escapeXml(lastmod)}</lastmod>`,
        `    <changefreq>${escapeXml(changefreq)}</changefreq>`,
        `    <priority>${escapeXml(priority)}</priority>`,
        "  </url>",
      ].join("\n");

    const staticUrls = staticRoutes
      .map((route) =>
        buildUrlEntry(
          `${baseUrl}${route.path}`,
          today,
          route.changefreq,
          route.priority,
        ),
      )
      .join("\n");

    const opportunityUrls = (opportunitiesRes.data || [])
      .map((item) =>
        buildUrlEntry(
          `${baseUrl}/edutracker/oportunidad/${encodeURIComponent(item.slug || item.id)}`,
          safeIsoDate(item.updated_at, today),
          "weekly",
          "0.7",
        ),
      )
      .join("\n");

    const eventUrls = (eventsRes.data || [])
      .filter((item) => item.slug)
      .map((item) =>
        buildUrlEntry(
          `${baseUrl}/eventos/${encodeURIComponent(item.slug)}`,
          safeIsoDate(item.created_at || item.starts_at, today),
          "weekly",
          "0.7",
        ),
      )
      .join("\n");

    const sitemap = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      staticUrls,
      opportunityUrls,
      eventUrls,
      "</urlset>",
    ]
      .filter(Boolean)
      .join("\n");

    // Cache de 24 horas (los crawlers revisan aprox. cada 24 h)
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate");
    return res.status(200).send(sitemap);
  } catch (err) {
    console.error("Unexpected error generating sitemap:", err);
    return res.status(500).send("Error generating sitemap");
  }
}

