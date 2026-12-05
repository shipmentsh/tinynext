import { escapeHtml } from "../document.js";
import type { MetadataRoute } from "../next/index.js";
import { many, tag } from "./metadata.js";

const date = (value: string | Date) => (value instanceof Date ? value.toISOString() : value);

/** What sitemap.ts, robots.ts and manifest.ts return, as the file they stand for. */
export const metadataFiles: Record<string, { type: string; write: (value: unknown) => string }> = {
  "sitemap.xml": {
    type: "application/xml",
    write: (value) => {
      const entries = value as MetadataRoute.Sitemap;
      const languages = entries.some((entry) => entry.alternates?.languages);
      const images = entries.some((entry) => entry.images);
      return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${languages ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ""}${images ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ""}>
${entries
  .map((entry) =>
    [
      `<url><loc>${escapeHtml(entry.url)}</loc>`,
      ...Object.entries(entry.alternates?.languages ?? {}).map(([hreflang, href]) =>
        tag("xhtml:link", { rel: "alternate", hreflang, href }).replace(/>$/, "/>"),
      ),
      ...many(entry.images).map(
        (src) => `<image:image><image:loc>${escapeHtml(src)}</image:loc></image:image>`,
      ),
      entry.lastModified ? `<lastmod>${date(entry.lastModified)}</lastmod>` : "",
      entry.changeFrequency ? `<changefreq>${entry.changeFrequency}</changefreq>` : "",
      entry.priority === undefined ? "" : `<priority>${entry.priority}</priority>`,
      "</url>",
    ].join(""),
  )
  .join("\n")}
</urlset>
`;
    },
  },
  "robots.txt": {
    type: "text/plain",
    write: (value) => {
      const { rules, sitemap, host } = value as MetadataRoute.Robots;
      const blocks = many(rules).map((rule) =>
        [
          ...(rule.userAgent === undefined ? ["*"] : many(rule.userAgent)).map(
            (agent) => `User-Agent: ${agent}`,
          ),
          ...many(rule.allow).map((path) => `Allow: ${path}`),
          ...many(rule.disallow).map((path) => `Disallow: ${path}`),
          ...(rule.crawlDelay === undefined ? [] : [`Crawl-delay: ${rule.crawlDelay}`]),
        ].join("\n"),
      );
      const rest = [
        ...(host ? [`Host: ${host}`] : []),
        ...many(sitemap).map((href) => `Sitemap: ${href}`),
      ];
      return [...blocks, ...(rest.length ? [rest.join("\n")] : [])].join("\n\n") + "\n";
    },
  },
  "manifest.webmanifest": {
    type: "application/manifest+json",
    write: (value) => JSON.stringify(value),
  },
};
