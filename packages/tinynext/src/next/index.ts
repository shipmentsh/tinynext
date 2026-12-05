type Url = string | URL;
type OneOrMany<T> = T | T[];
interface ImageObject {
  url: Url;
  secureUrl?: Url;
  alt?: string;
  width?: string | number;
  height?: string | number;
  type?: string;
}
type Image = Url | ImageObject;
interface IconObject {
  url: Url;
  type?: string;
  sizes?: string;
  media?: string;
  rel?: string;
  color?: string;
  fetchPriority?: "high" | "low" | "auto";
}
type Icon = Url | IconObject;
type Alternate = null | Url | { url: Url; title?: string }[];
type Verification = OneOrMany<string | number>;

export interface OpenGraph {
  type?: string;
  title?: string;
  description?: string;
  url?: Url;
  siteName?: string;
  locale?: string;
  alternateLocale?: OneOrMany<string>;
  determiner?: "a" | "an" | "the" | "auto" | "";
  countryName?: string;
  ttl?: number;
  emails?: OneOrMany<string>;
  phoneNumbers?: OneOrMany<string>;
  faxNumbers?: OneOrMany<string>;
  images?: OneOrMany<Image>;
  videos?: OneOrMany<Image>;
  audio?: OneOrMany<Url | { url: Url; secureUrl?: Url; type?: string }>;
  // What an article, a book, a profile, music or a video has.
  publishedTime?: string;
  modifiedTime?: string;
  expirationTime?: string;
  releaseDate?: string;
  authors?: OneOrMany<Url>;
  section?: string;
  tags?: OneOrMany<string>;
  isbn?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  gender?: string;
  duration?: number;
  albums?: OneOrMany<Url | { url: Url; disc?: number; track?: number }>;
  songs?: OneOrMany<Url | { url: Url; disc?: number; track?: number }>;
  musicians?: OneOrMany<Url>;
  creators?: OneOrMany<Url>;
  actors?: OneOrMany<Url | { url: Url; role?: string }>;
  directors?: OneOrMany<Url>;
  writers?: OneOrMany<Url>;
  series?: Url;
}

export interface Twitter {
  card?: "summary" | "summary_large_image" | "app" | "player";
  site?: string;
  siteId?: string;
  creator?: string;
  creatorId?: string;
  title?: string;
  description?: string;
  images?: OneOrMany<Image>;
  players?: OneOrMany<{ playerUrl: Url; streamUrl: Url; width: number; height: number }>;
  app?: {
    name?: string;
    id: { iphone?: string | number; ipad?: string | number; googleplay?: string };
    url?: { iphone?: Url; ipad?: Url; googleplay?: Url };
  };
}

export interface Robots {
  index?: boolean;
  follow?: boolean;
  noarchive?: boolean;
  nosnippet?: boolean;
  noimageindex?: boolean;
  nocache?: boolean;
  notranslate?: boolean;
  indexifembedded?: boolean;
  nositelinkssearchbox?: boolean;
  unavailable_after?: string;
  "max-snippet"?: number;
  "max-image-preview"?: "none" | "standard" | "large";
  "max-video-preview"?: number | string;
  googleBot?: string | Omit<Robots, "googleBot">;
}

// Each can be null, which drops what the files above set.
export type Metadata = { [Key in keyof MetadataFields]?: MetadataFields[Key] | null };

interface MetadataFields {
  metadataBase?: URL;
  title?: string | { default?: string; template?: string; absolute?: string };
  description?: string;
  abstract?: string;
  applicationName?: string;
  authors?: OneOrMany<{ name?: string; url?: Url }>;
  generator?: string;
  keywords?: OneOrMany<string>;
  referrer?: string;
  creator?: string;
  publisher?: string;
  category?: string;
  classification?: string;
  robots?: string | Robots;
  alternates?: {
    canonical?: null | Url | { url: Url; title?: string };
    languages?: Record<string, Alternate>;
    media?: Record<string, Alternate>;
    types?: Record<string, Alternate>;
  };
  icons?:
    | Url
    | Icon[]
    | {
        icon?: OneOrMany<Icon>;
        shortcut?: OneOrMany<Icon>;
        apple?: OneOrMany<Icon>;
        other?: OneOrMany<IconObject>;
      };
  manifest?: Url;
  openGraph?: OpenGraph;
  twitter?: Twitter;
  verification?: {
    google?: Verification;
    yandex?: Verification;
    yahoo?: Verification;
    me?: Verification;
    other?: Record<string, Verification>;
  };
  formatDetection?: {
    telephone?: boolean;
    date?: boolean;
    address?: boolean;
    email?: boolean;
    url?: boolean;
  };
  appleWebApp?:
    | boolean
    | {
        capable?: boolean;
        title?: string;
        statusBarStyle?: "default" | "black" | "black-translucent";
        startupImage?: OneOrMany<string | { url: string; media?: string }>;
      };
  itunes?: { appId: string; appArgument?: string };
  facebook?: { appId?: string; admins?: OneOrMany<string> };
  pinterest?: { richPin: string | boolean };
  appLinks?: Partial<
    Record<
      | "ios"
      | "iphone"
      | "ipad"
      | "android"
      | "windows_phone"
      | "windows"
      | "windows_universal"
      | "web",
      OneOrMany<Record<string, Url | number | boolean | undefined>>
    >
  >;
  pagination?: { previous?: null | Url; next?: null | Url };
  archives?: OneOrMany<string>;
  assets?: OneOrMany<string>;
  bookmarks?: OneOrMany<string>;
  other?: Record<string, OneOrMany<string | number>>;
}

/** What generateMetadata gets of the files above it. */
export interface ResolvedMetadata extends Omit<Metadata, "title" | "openGraph" | "twitter"> {
  title: { absolute: string; template: string | null } | null;
  openGraph: (Omit<OpenGraph, "images"> & { images?: ImageObject[] }) | null;
  twitter: (Omit<Twitter, "images"> & { images?: ImageObject[] }) | null;
}
export type ResolvingMetadata = Promise<ResolvedMetadata>;

export interface Viewport {
  width?: string | number;
  height?: string | number;
  initialScale?: number;
  minimumScale?: number;
  maximumScale?: number;
  userScalable?: boolean;
  viewportFit?: "auto" | "cover" | "contain";
  interactiveWidget?: "resizes-visual" | "resizes-content" | "overlays-content";
  themeColor?: OneOrMany<string | { color: string; media?: string }>;
  colorScheme?: "normal" | "light" | "dark" | "light dark" | "dark light" | "only light";
}

type ChangeFrequency = "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";

export declare namespace MetadataRoute {
  type Sitemap = {
    url: string;
    lastModified?: string | Date;
    changeFrequency?: ChangeFrequency;
    priority?: number;
    alternates?: { languages?: Record<string, string> };
    images?: string[];
  }[];
  interface Rule {
    userAgent?: OneOrMany<string>;
    allow?: OneOrMany<string>;
    disallow?: OneOrMany<string>;
    crawlDelay?: number;
  }
  interface Robots {
    rules: OneOrMany<Rule>;
    sitemap?: OneOrMany<string>;
    host?: string;
  }
  type Manifest = Record<string, unknown>;
}
