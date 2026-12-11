import { escapeHtml } from "../document.js";
import type { Metadata, ResolvedMetadata, Robots, Viewport } from "../next/index.js";

/** The param that picks one of the files generateImageMetadata or generateSitemaps lists. */
export const ID = "__id";

export interface MetadataModule {
  metadata?: Metadata;
  generateMetadata?: (props: object, parent: Promise<object>) => Metadata | Promise<Metadata>;
  viewport?: Viewport;
  generateViewport?: (props: object) => Viewport | Promise<Viewport>;
}

/** What files beside a page add to it. */
export interface Links {
  head: string;
  /** Icons drawn by code with generateImageMetadata, which says what they are. */
  icons?: (ImageFile & { rel: string })[];
  openGraph?: ImageFile[];
  twitter?: ImageFile[];
}

/** A page's links, its path, and the first module of its own folder. */
interface Page extends Links {
  path: string;
  leaf?: number;
}

export interface ImageFile {
  url: string;
  type?: string;
  alt?: string;
  width?: number;
  height?: number;
  /** The code that draws it, and what loads that. */
  file?: string;
  /** Whether that code lists the images with generateImageMetadata. */
  many?: boolean;
  load?: () => Promise<ImageModule>;
}

/** What such code exports beside its function. */
export interface ImageModule {
  alt?: string;
  size?: { width: number; height: number };
  contentType?: string;
  generateImageMetadata?: (props: { params: object }) => ImageEntry[] | Promise<ImageEntry[]>;
}

export interface ImageEntry {
  id: string | number;
  alt?: string;
  size?: { width: number; height: number };
  contentType?: string;
}

type Attributes = Record<string, unknown>;
type Address = string | URL | null | undefined;

export const many = <T>(value: T | T[] | null | undefined): T[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];

const asObject = (item: unknown) =>
  (typeof item === "string" || item instanceof URL ? { url: item } : item) as {
    url: string;
    [key: string]: string;
  };

const snake = (name: string) => name.replace(/[A-Z]/g, (char) => "_" + char.toLowerCase());

export const tag = (name: string, attributes: Attributes) =>
  `<${name}${Object.entries(attributes)
    .filter(([, value]) => value != null && value !== false)
    .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
    .join("")}>`;

const named = (name: string, content: unknown) =>
  content == null || content === "" ? "" : tag("meta", { name, content });

const property = (name: string, content: unknown) =>
  content == null || content === "" ? "" : tag("meta", { property: name, content });

/** The tags of a list of URLs, or of objects with one and more about it. */
const things = (
  write: (name: string, content: unknown) => string,
  name: string,
  value: unknown,
  url: (value: Address) => unknown,
) =>
  many(value).flatMap((item) =>
    Object.entries(asObject(item)).map(([key, part]) =>
      key === "url" ? write(name, url(part)) : write(`${name}:${snake(key)}`, part),
    ),
  );

const OG_NAMES: Record<string, string> = {
  emails: "email",
  phoneNumbers: "phone_number",
  faxNumbers: "fax_number",
  alternateLocale: "locale:alternate",
};
const OG_BASICS =
  /^(siteName|locale|alternateLocale|determiner|countryName|ttl|emails|phoneNumbers|faxNumbers)$/;
const OG_DONE = /^(title|description|url|images|videos|audio|type)$/;

interface Merged {
  metadata: Metadata;
  title?: string;
  template?: string;
  /** The page's own, or the last file's. */
  last: Metadata;
}

const withImages = <T extends { images?: unknown }>(one: T | null | undefined) =>
  one ? { ...one, ...(one.images != null && { images: many(one.images).map(asObject) }) } : null;

/** What generateMetadata gets as its parent. */
const resolved = ({ metadata, title, template }: Merged) =>
  ({
    ...metadata,
    title: title == null ? null : { absolute: title, template: template ?? null },
    openGraph: withImages(metadata.openGraph),
    twitter: withImages(metadata.twitter),
  }) as ResolvedMetadata;

const defined = <T extends object>(value: T | undefined) =>
  value
    ? (Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T)
    : ({} as T);

/** One file's metadata over those above it. */
function add({ metadata, title, template }: Merged, own: Metadata, below: boolean): Merged {
  const inTemplate = (text: string) => template?.replace("%s", () => text) ?? text;
  if (typeof own.title === "string") title = inTemplate(own.title);
  else if (own.title) {
    const { absolute, default: fallback } = own.title;
    title = absolute ?? (fallback && inTemplate(fallback)) ?? title;
  }
  // A folder's title starts its own template, or none, for the files below it.
  if (below && own.title != null)
    template = typeof own.title === "string" ? undefined : (own.title.template ?? undefined);
  return { metadata: { ...metadata, ...defined(own) }, title, template, last: own };
}

/** Later files win, field by field; a title template reaches the files below it, as in Next.js. Each file's starts at once, and waits for those above it only when it reads its parent. */
async function merge(modules: MetadataModule[], props: object, leaf: number) {
  let above = Promise.resolve<Merged>({ metadata: {}, last: {} });
  for (const [i, module] of modules.entries()) {
    const parent = above.then(resolved);
    parent.catch(() => {});
    const own = (async () =>
      (await module.generateMetadata?.(props, parent)) ?? module.metadata ?? {})();
    above = Promise.all([above, own]).then(([merged, mine]) => add(merged, mine, i !== leaf));
  }
  const [merged, ...viewports] = await Promise.all([
    above,
    ...modules.map(async (module) => (await module.generateViewport?.(props)) ?? module.viewport),
  ]);
  const viewport: Viewport = { width: "device-width", initialScale: 1 };
  return {
    ...merged,
    viewport: Object.assign(viewport, ...viewports.map(defined)) as Viewport,
  };
}

function robots(value: Robots | string) {
  if (typeof value === "string") return value;
  const { googleBot: _, index, follow, ...rest } = value;
  return [
    index !== undefined && (index ? "index" : "noindex"),
    follow !== undefined && (follow ? "follow" : "nofollow"),
    ...Object.entries(rest).map(([key, item]) =>
      item === true ? key : item === false || item === undefined ? false : `${key}:${item}`,
    ),
  ]
    .filter(Boolean)
    .join(", ");
}

/** The metadata and viewport of a page, as the HTML at the top of its `<head>`. */
export async function head(
  modules: MetadataModule[],
  props: object,
  { path, leaf = -1, ...links }: Page,
) {
  const { metadata: m, viewport: v, title, last } = await merge(modules, props, leaf);
  const url = (value: Address) => {
    const base = m.metadataBase && new URL(m.metadataBase);
    if (value == null || !base || URL.canParse(value) || String(value).startsWith("//"))
      return value ?? undefined;
    // A path is from the site's root, and "./" from the page's own.
    const at = String(value).replace(/^\.(?=\/)/, () => path);
    const joined = `${base.pathname.replace(/\/$/, "")}/${at.replace(/^\/+/, "")}`;
    return new URL(joined, base).href.replace(/(?<=\w)\/$/, "");
  };
  // An image file is used unless the page itself names another or opts out with null.
  const withFile = <T extends { images?: unknown }>(
    files?: ImageFile[],
    all?: T | null,
    own?: T | null,
  ) => (own === null ? null : files && !own?.images ? { ...all!, images: files } : all);
  const og = withFile(links.openGraph, m.openGraph, last.openGraph);
  const tw = withFile(links.twitter, m.twitter, last.twitter);
  const ogImages = many<unknown>(og?.images);
  const twImages = many<unknown>(tw?.images ?? og?.images);
  const icons =
    typeof m.icons === "string" || m.icons instanceof URL || Array.isArray(m.icons)
      ? { icon: m.icons }
      : (m.icons ?? {});
  const icon = (rel: string, value: unknown) =>
    many(value).map((item) => {
      const { url: href, ...rest } = asObject(item);
      return tag("link", { rel, href, ...rest });
    });
  const alternates = (name: string, all: Record<string, unknown> = {}) =>
    Object.entries(all).flatMap(([key, value]) =>
      many(value).map((item) => {
        const { url: href, title } = asObject(item);
        return tag("link", { rel: "alternate", [name]: key, href: url(href), title });
      }),
    );
  const linksTo = (rel: string, value: unknown) =>
    many(value).map((href) => tag("link", { rel, href }));
  const names = (name: string, value: unknown) => many(value).map((one) => named(name, one));
  const canonical = m.alternates?.canonical;
  const web = m.appleWebApp === true ? {} : m.appleWebApp || undefined;

  return [
    '<meta charset="utf-8">',
    named(
      "viewport",
      [
        `width=${v.width}`,
        v.height !== undefined && `height=${v.height}`,
        `initial-scale=${v.initialScale}`,
        v.minimumScale !== undefined && `minimum-scale=${v.minimumScale}`,
        v.maximumScale !== undefined && `maximum-scale=${v.maximumScale}`,
        v.userScalable !== undefined && `user-scalable=${v.userScalable ? "yes" : "no"}`,
        v.viewportFit && `viewport-fit=${v.viewportFit}`,
        v.interactiveWidget && `interactive-widget=${v.interactiveWidget}`,
      ]
        .filter(Boolean)
        .join(", "),
    ),
    ...many(v.themeColor).map((color) =>
      typeof color === "string"
        ? named("theme-color", color)
        : tag("meta", { name: "theme-color", media: color.media, content: color.color }),
    ),
    named("color-scheme", v.colorScheme),
    title == null ? "" : `<title>${escapeHtml(title)}</title>`,
    named("description", m.description),
    named("application-name", m.applicationName),
    ...many(m.authors).map(
      (author) =>
        (author.url ? tag("link", { rel: "author", href: String(author.url) }) : "") +
        named("author", author.name),
    ),
    named("generator", m.generator),
    named("keywords", many(m.keywords).join(",")),
    named("referrer", m.referrer),
    named("creator", m.creator),
    named("publisher", m.publisher),
    named("abstract", m.abstract),
    ...linksTo("archives", m.archives),
    ...linksTo("assets", m.assets),
    ...linksTo("bookmarks", m.bookmarks),
    ...linksTo("prev", m.pagination?.previous),
    ...linksTo("next", m.pagination?.next),
    named("category", m.category),
    named("classification", m.classification),
    m.robots == null ? "" : named("robots", robots(m.robots)),
    typeof m.robots === "object" && m.robots?.googleBot != null
      ? named("googlebot", robots(m.robots.googleBot))
      : "",
    ...many<unknown>(canonical).map((item) => {
      const { url: href, title } = asObject(item);
      return tag("link", { rel: "canonical", href: url(href), title });
    }),
    ...alternates("hreflang", m.alternates?.languages),
    ...alternates("media", m.alternates?.media),
    ...alternates("type", m.alternates?.types),
    m.manifest == null ? "" : tag("link", { rel: "manifest", href: String(m.manifest) }),
    ...names("google-site-verification", m.verification?.google),
    ...names("yandex-verification", m.verification?.yandex),
    ...names("y_key", m.verification?.yahoo),
    ...names("me", m.verification?.me),
    ...Object.entries(m.verification?.other ?? {}).flatMap(([name, value]) => names(name, value)),
    named(
      "format-detection",
      Object.entries(m.formatDetection ?? {})
        .filter(([, on]) => on === false)
        .map(([key]) => `${key}=no`)
        .join(", "),
    ),
    m.itunes
      ? named(
          "apple-itunes-app",
          [
            `app-id=${m.itunes.appId}`,
            m.itunes.appArgument && `app-argument=${m.itunes.appArgument}`,
          ]
            .filter(Boolean)
            .join(", "),
        )
      : "",
    property("fb:app_id", m.facebook?.appId),
    ...many(m.facebook?.admins).map((admin) => property("fb:admins", admin)),
    property("pinterest-rich-pin", m.pinterest?.richPin),
    ...(web
      ? [
          web.capable === false ? "" : named("mobile-web-app-capable", "yes"),
          named("apple-mobile-web-app-title", web.title),
          ...many<unknown>(web.startupImage).map((item) => {
            const { url: href, media } = asObject(item);
            return tag("link", { rel: "apple-touch-startup-image", href, media });
          }),
          named("apple-mobile-web-app-status-bar-style", web.statusBarStyle ?? "default"),
        ]
      : []),
    ...Object.entries(m.appLinks ?? {}).flatMap(([platform, apps]) =>
      many(apps).flatMap((app) =>
        Object.entries(app).map(([key, value]) => property(`al:${platform}:${key}`, value)),
      ),
    ),
    ...(og
      ? [
          property("og:title", og.title ?? title),
          property("og:description", og.description ?? m.description),
          property("og:url", url(og.url)),
          ...things(property, "og:image", ogImages, url),
          ...things(property, "og:video", og.videos, url),
          ...things(property, "og:audio", og.audio, url),
          property("og:type", og.type),
          ...Object.entries(og).flatMap(([key, value]) => {
            if (OG_DONE.test(key)) return [];
            if (OG_BASICS.test(key))
              return many<unknown>(value).map((one) =>
                property(`og:${OG_NAMES[key] ?? snake(key)}`, one),
              );
            const name = key === "series" ? key : snake(key).replace(/s$/, "");
            const prefix = og.type?.split(".")[0] ?? "article";
            return things(property, `${prefix}:${name}`, value as unknown, (one) => one);
          }),
        ]
      : []),
    ...(tw || og
      ? [
          named("twitter:card", tw?.card ?? (twImages.length ? "summary_large_image" : "summary")),
          named("twitter:site", tw?.site),
          named("twitter:site:id", tw?.siteId),
          named("twitter:creator", tw?.creator),
          named("twitter:creator:id", tw?.creatorId),
          named("twitter:title", tw?.title ?? og?.title ?? title),
          named("twitter:description", tw?.description ?? og?.description ?? m.description),
          ...things(named, "twitter:image", twImages, url),
          ...many(tw?.players).flatMap((player) => [
            named("twitter:player", player.playerUrl),
            named("twitter:player:stream", player.streamUrl),
            named("twitter:player:width", player.width),
            named("twitter:player:height", player.height),
          ]),
          ...["iphone", "ipad", "googleplay"].flatMap((platform) => {
            const at = platform as "iphone";
            if (!tw?.app) return [];
            return [
              named(`twitter:app:name:${platform}`, tw.app.name),
              named(`twitter:app:id:${platform}`, tw.app.id[at]),
              named(`twitter:app:url:${platform}`, tw.app.url?.[at]),
            ];
          }),
        ]
      : []),
    ...icon("icon", icons.icon),
    ...icon("shortcut icon", "shortcut" in icons ? icons.shortcut : undefined),
    ...icon("apple-touch-icon", "apple" in icons ? icons.apple : undefined),
    ...icon("icon", "other" in icons ? icons.other : undefined),
    ...Object.entries(m.other ?? {}).flatMap(([name, content]) =>
      many(content).map((item) => named(name, item)),
    ),
    links.head,
  ].join("");
}
