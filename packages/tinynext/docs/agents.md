# tinynext for agents

The full reference behind the README, for agents that write a site on tinynext. Read the README first for the overview.

## Rules

- The `react` and `next` packages aren't installed and don't need to be. Their imports (`react`, `next/link`, `next/image`, `next/font/google`, …) get Preact and tinynext.
- Pages are static HTML. Put `"use client"` only in the small components that need the browser, not in pages: each one adds JavaScript.
- `vite.config.ts` has the options, as there's no `next.config`.
- Cookies, headers, server actions and other code for each request need a server: `tinynext({ server: true })` for Node.js and others, or `tinynext({ workers: true })` for Cloudflare Workers. Read them in a component inside `<Suspense>` and the rest of the page stays static.
- The build says when a site uses something that isn't supported. Change the site to what is.
- After a change, run `npm run check` (formatting, lint and types) and `npm run build`.

## Setup

Node 24 or later.

```bash
npm create tinynext
```

It asks whether to use Tailwind CSS, set up with its Vite plugin as Tailwind's docs do it, and whether the site is for Cloudflare Workers. `--no-tailwind` and `--workers` (or `--no-workers`) answer for it. The site uses [Vite+](https://viteplus.dev): `npm run check` checks formatting, lint and types. Or start from nothing:

```bash
npm install tinynext preact
npm install -D vite @types/react @types/react-dom
```

`package.json` has `"type": "module"`.

### From Next.js

`npm create tinynext` in a Next.js site's folder (or with that folder's name) converts it in place. It stops when git has uncommitted changes in that folder, and for a site with only the Pages Router. It:

- replaces `next`, `react`, `react-dom`, `typescript`, `eslint-config-next` and Next.js's MDX and Tailwind loaders with tinynext, Preact and Vite+, and the `next` scripts with `vp`.
- writes `vite.config.ts` from `next.config`: `images`, plus `server: true` or `workers: true` when the site has server actions, reads cookies or headers, renders on each request or takes POST requests. Then it deletes `next.config`.
- writes `redirects()` and `rewrites()` to `public/_redirects`, and `headers()` to `public/_headers`, when `_redirects` can match them.
- on Tailwind 4, swaps `@tailwindcss/postcss` or `@tailwindcss/turbopack` for `@tailwindcss/vite`, and deletes a PostCSS config with only Tailwind in it. Tailwind 3 keeps its PostCSS config, which Vite reads.
- deletes `next-env.d.ts` and an ESLint config with only Next.js's rules, so `vp check` lints. It drops the `next` plugin and `.next` files from `tsconfig.json`, adds `tinynext/types`, and puts the starter's notes in `AGENTS.md` in place of Next.js's. It keeps the site's package manager, and adds the settings pnpm and Yarn need.

Sites on OpenNext's Cloudflare adapter or on vinext are for Workers, so it doesn't ask:

- OpenNext: `wrangler.jsonc` becomes `cloudflare.config.ts` with the site's bindings and vars, without OpenNext's caches. `const { env } = getCloudflareContext()` becomes `import { env } from "cloudflare:workers"`. It deletes `open-next.config.ts`, and the `opennextjs-cloudflare` and `wrangler` scripts.
- vinext: it replaces `vite.config.ts` when it only has vinext's plugins, and takes vinext's entry, caches and asset rules out of `cloudflare.config.ts`, keeping the site's own bindings and exports. A Worker of the site's own that wrapped `vinext/server/fetch-handler` wraps `tinynext/worker`. It deletes the `*:vinext` scripts.

It lists what's left to do by hand: options it didn't carry over, `env`, `basePath`, rules with `has` or `missing`, rewrites to other sites, and ESLint configs with other rules. Then `npm run build` names anything else that isn't supported.

`vite.config.ts`:

```ts
import tinynext from "tinynext";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [tinynext()] });
```

`tsconfig.json`:

```json
{ "extends": "tinynext/tsconfig", "include": ["app", "components"] }
```

`app/globals.css`:

```css
body {
  font-family: system-ui;
}
```

`app/layout.tsx`:

```tsx
import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = { title: { default: "Acme", template: "%s – Acme" } };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

`app/page.tsx`:

```tsx
import Link from "next/link";

export default function Page() {
  return (
    <main>
      <h1>Acme</h1>
      <Link href="/pricing">Pricing</Link>
    </main>
  );
}
```

Then `vite dev`, `vite build` and `vite preview`. The site is in `dist/`, with a server in `dist/client/` and `dist/server/`, and with Workers in `.cloudflare/output/`. Git ignores those and `.tinynext/`. With Vite+, it's `vp` instead of `vite`, and `vite-plus` instead of `vite` in the config.

`react` and `next` aren't installed: their imports get Preact and tinynext. The types are React's own, which are there for editors, and tinynext's for `next`. React's also list what doesn't exist here, such as `Activity`, and the build says so when a site uses it.

## Client components

A file that starts with `"use client"` runs in the browser too. Props can be plain values, dates, maps, sets, promises, JSX and server actions, and the rest of the page stays HTML. A whole page can be one. Server components can be children of client components.

Only the components a page renders are in its script. A `"use client"` file without state, effects, handlers or anything else for the browser is left as plain HTML, and so is one that only uses `useId`. A component that uses `next/dynamic`, or more than about 10 KB of libraries, is fetched on its own: what's on the screen first, then the rest in the page's order.

A file can say when its components hydrate, with `export const hydrate`:

| | |
| --- | --- |
| `"use"` | When it's used. Its script is fetched when the page is idle, or sooner when the pointer is over it, and it starts on a press, focus or key. A click before then counts. |
| `"visible"` | Once it's on the screen. Its script is fetched 200 pixels before. |
| `"idle"` | When the page is idle, after the rest. |
| `"load"` | With the page, wherever it is. |

That's when it starts. Its code is in the page's script when it's small, since fetching it later takes another round trip. With more than about 2 KB gzipped, libraries included, it's fetched at the times above. What a few of those share is in one file when it's small, so it isn't a request for each piece, and a large library stays in its own.

Without one, a component on the screen starts as soon as its code is there, and the rest when the page is idle. One without a box, such as a closed dialog, counts as the rest. A page loads about 1 KB of JavaScript with itself, which fetches Preact once a component needs it. When all of them are `"visible"`, that's never for a visitor who doesn't scroll to one. A page with a `"load"` component has Preact with itself, which saves a round trip, so it's for what is typed in or dragged straight away. Buttons with `commandfor` open dialogs and popovers without JavaScript, so in a browser that doesn't have it yet, a component with one starts with the page. In dev, every component starts with the page. Next.js and vinext don't read `hydrate`.

It also works in JSX that a server component passes to a client one, such as the panels of tabs: the client component starts without it, and it starts at its own time, with the context it's in. `"visible"` in a panel that's hidden waits until it's shown. `"idle"` doesn't, so it's ready before the panel opens, even when the tabs don't render that panel yet and its HTML isn't in the page. They start one at a time, in the page's order, so the first panel comes first. That adds about 0.9 KB to the pages that do it, and nothing to others.

The build prints the JavaScript and CSS each page loads with itself and later, gzipped. `tinynext({ budget: { js: 20, css: 10 } })`, in KB, stops it when a page loads more. Components without `hydrate` count with all they bring, since they could be on the screen, and those with `"use"`, `"visible"` or `"idle"` don't, unless they're small and in the script of one that does.

Server components can use a package's client components straight away, such as `ThemeProvider` from `next-themes` or Base UI's `Accordion.Root`. shadcn's components work as they are with Base UI, its default. Use Base UI over Radix: under Preact, Radix's Tooltip closes right after opening, and its Select, Popover and DropdownMenu misbehave.

React libraries work, through `preact/compat`, which is in a page's JavaScript only when something uses it: about 4 KB for a library, and about 1.2 KB of it when your own code does what the build can't rewrite, such as spreading props on an input. The build writes the rest of what React does differently the way Preact does it. Libraries that use what React 19 added, such as `useOptimistic` in `nuqs`, get it too.

`useSearchParams()` is empty in the HTML, which is the same for everyone, and has its values once the browser has the page.

## Server

```ts
export default defineConfig({ plugins: [tinynext({ server: true })] });
```

| Feature | How |
| --- | --- |
| Live part in a static page | Put `<Suspense>` around a component that reads `cookies()`, `headers()`, `searchParams` or `connection()` |
| Page rendered for each request | Read one of those outside `<Suspense>`, have a `[param]` folder without `generateStaticParams`, or export `dynamic = "force-dynamic"` |
| Server actions | A file that starts with `"use server"`, or a function in a server component that does. Such a function can't use variables of the function around it: pass them with `bind`. Values bound on the server are signed, so the browser can't change them, but they're in the page, so don't bind secrets. Each build signs with a new key, so a page open from before a deploy loads again when it calls one; to keep the key, set `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` in the environment of the build, not in `.env`. Arguments from the browser can be anything, so check them in the action. Arguments and results are plain JSON, up to 1 MB. One that sets a cookie or calls `refresh`, or `revalidatePath` naming that page or a layout around it, loads the page again, so what it returns isn't shown. `revalidatePath` also drops the copy `revalidate` kept of the path it names. A path with `[param]` in it drops none. Forms work without JavaScript, except that they don't show `useActionState`'s result |
| API routes | `route.ts` with any method. A `GET` that doesn't read the request is built as a file, unless it exports `dynamic = "force-dynamic"` |
| Pages kept for a time | `export const revalidate = 60` in a page, a layout or a `GET` route.ts, with a server. The first request makes it as the build would, with its live parts fetched apart, and it's kept for 60 seconds. After that, a request gets the kept one while the next is made. Each deploy starts over. On Workers it's kept in the cache of each data center, which workers.dev doesn't have, and `revalidatePath` drops it in that data center only. On Node.js it's kept in memory, up to 64 MB. A `route.ts` keeps what `GET` answers, made without the request: one that reads it, its query string included, is made for each request. Without a server, the page is built once |
| Middleware | `middleware.ts` or `proxy.ts` beside `app/`, with a server, as in Next.js: `config.matcher` with `has` and `missing`, `NextResponse.next()` with request headers, `rewrite()`, `redirect()`, and cookies. It runs for the paths its matcher names, built pages too, but never files in `assets/`. A live part counts as its page's path, so a rewrite gives it the parts of where the page went. A server action counts as the page in its `Referer` header, and runs without middleware when there's none, so an action checks who's calling it itself. A page `revalidate` keeps isn't kept by a CDN in front when middleware runs for it, unless the middleware sets `cache-control`. On Workers, Cloudflare bills each request to those paths, since the Worker runs first |

Pages the build rendered are files, which are served without running any of the site's code.

### Node.js and others

`vite build` makes `dist/client/`, with the files, and `dist/server/`, with the code. `tinynext start` (or `npm run start`, which runs `node dist/server/index.js`) serves both, and `vite preview` does too.

| | |
| --- | --- |
| Address | `PORT`, or 3000, on every address unless `HOST` is one. `HOSTNAME` isn't read, since containers have their own name in it |
| Environment | What the process has. `.env` files are read in dev, while building and in `vite preview`, so in production it's `node --env-file=.env dist/server/index.js` |
| Files | With ETags, ranges and gzip, and `public/_headers` and `public/_redirects` work as on Cloudflare. Files in `assets/` are cached for a year |
| Stopping | On `SIGTERM` and `SIGINT` it ends the requests it has and what's in `after()`, for up to 10 seconds |
| Proxies | `x-forwarded-proto` says whether the URL is https. The proxy has to pass on the `Host` header |

`dist/` is all it needs, so a container can have just that. The exception is a site that resizes images or draws social images on request: those use packages with binaries, so it needs `node_modules` with tinynext for the system it runs on. So do packages the site leaves out of its code, which those with binaries of their own have to be: `ssr: { external: ["better-sqlite3"] }` in the Vite config.

```dockerfile
FROM node:24-slim
WORKDIR /site
COPY dist dist
CMD ["node", "dist/server/index.js"]
```

`dist/server/handler.js` has the site as `export default { fetch(request) }`. `bun dist/server/handler.js` serves it, and a server of your own can call its `fetch`. It reads files with Node's modules, so it's for hosts that have those. Without `dist/client/` beside it, it only renders, for where something else serves the files.

### Cloudflare Workers

```bash
npm install -D "@cloudflare/vite-plugin@^2.0.1" cf
```

```ts
export default defineConfig({ plugins: [tinynext({ workers: true })] });
```

It's the same as `server`, with no server to run. `import { env } from "cloudflare:workers"` has the bindings, also while building. Bindings and the Worker's name are in `cloudflare.config.ts`. Pages the build rendered never reach the Worker, and a site with nothing to run on one is deployed without it. Deploy with `cf deploy`.

A Worker of your own, as that file's `entrypoint`, answers what it likes and gives the rest to the site. Its Durable Objects and other exports are its own too:

```ts
import site from "tinynext/worker";

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/api/")) return api(request, env);
    return site.fetch(request, env, ctx);
  },
};
```

Each page's styles and preloaded fonts are also in its `Link` header, so with Early Hints on (Speed > Settings > Content Optimization in the domain's dashboard) browsers fetch them before the page arrives. `_headers` takes 100 rules, so on a larger site the pages nearest the home page have it, after the rules of the site's own.

Cloudflare looks for a file first, so list the Worker's paths in `assets: { runWorkerFirst: ["/api/*"] }`; the site adds its own. The Worker that renders pages while building has the site's bindings, but not those to the site's own Worker, such as its Durable Objects. The project's other Workers aren't running yet, so a page can't call one while it's built.

A Vite plugin can say all of this for a site: its `api.tinynext.workers` is options of Cloudflare's plugin. A package with other code for the server, as in Next.js's `react-server`, exports it under the condition `tinynext`.

## Images, fonts and text

`next/image` works as in Next.js. The build makes the sizes pages ask for with Sharp, as WebP files beside the page, and those of other sites in `remotePatterns` too, so visitors get them from the site. They're as they were when it was built. In dev the originals are shown. Options are Next's `images`, in `tinynext({ images: { remotePatterns: [...] } })`: `remotePatterns`, `deviceSizes`, `imageSizes`, `qualities`, `formats`, `unoptimized` and `loaderFile`, for a service such as Cloudinary. The build uses the first format.

Pages rendered for each request and client components can ask for images the build doesn't know, such as one from a database. With a server, `/_next/image` resizes those, unless there's a `loaderFile`. `server` does it with Sharp, and keeps up to 64 MB of them in memory. Workers do it with Cloudflare Images, which is free for 5,000 images a month (each size is one) and then $0.50 per 1,000. A site without such pages never uses it. Without a server, a client component's image has its original when its `src` is a string and the page didn't render it.

`next/font/google` and `next/font/local` are only CSS: the build downloads the files, so visitors ask Google for nothing, and makes a fallback with the same size so text doesn't move. Options are written out in the call, which is at the top of a file.

A browser fetches a font as soon as any text on the page uses it, even far down. `load: "idle"`, which is tinynext's own option, is for fonts below the first screen: they're fetched once the page has loaded and is idle, and until then their text is in the fallback of the same size. Those of text that's hidden, such as in a tab that isn't open, come last, after the client components with `hydrate = "idle"`. It's never preloaded.

`split: true`, for Google's fonts and also tinynext's own, is for a font whose text is mostly English: the build asks Google for a file with only the letters, digits and signs of everyday text and what else the site's files have, which is about a quarter smaller. Other characters, such as accents a visitor types, come from the whole file, which the browser fetches the first time there's one. A weight that's used on its own is smaller still: `weight: "500"`.

`page.mdx` is a page and any `.mdx` file can be imported, compiled by [Sätteri](https://github.com/bruits/satteri). `mdx-components.tsx` is optional, and a file's frontmatter is the variable `frontmatter`, such as in `export const metadata = { title: frontmatter.title }`. Tables and other GitHub Markdown work. `tinynext({ mdx: { features, mdastPlugins, hastPlugins } })` has Sätteri's options, such as a plugin for highlighting. Remark and rehype plugins don't work in it.

`opengraph-image.tsx`, `twitter-image.tsx`, `icon.tsx` and `apple-icon.tsx` draw PNGs with `ImageResponse` from `next/og`, for each page `generateStaticParams` lists. With `generateImageMetadata`, they draw one for each it lists, at `icon/<id>.png`, and the function gets `id` as a promise. `generateSitemaps` in `sitemap.ts` works the same way, at `sitemap/<id>.xml`. [Takumi](https://takumi.kane.tw) draws them. A font of yours is `fetch(new URL("./font.ttf", import.meta.url))`, and goes in `fonts`.

## What's supported

| | |
| --- | --- |
| Files | `layout`, `template`, `page`, `default`, `not-found` and `global-not-found` in `app/` itself, `error` (when a client component fails, and with a server when the page does), `loading` (with a server), `route`, `instrumentation-client`, `middleware` or `proxy` (with a server), `sitemap`, `robots`, `manifest`, `page.mdx`, icons and social images as files or code, groups, parallel routes, dynamic and catch-all segments, in `app/` or `src/app/` |
| Exports | `metadata`, `generateMetadata`, `viewport`, `generateViewport`, `generateStaticParams`, `dynamic`: `"force-dynamic"` (with a server), `"force-static"` and `"error"`, `revalidate` (with a server), `dynamicParams = false`, `generateImageMetadata`, `generateSitemaps` |
| Modules | `next/link`, `next/form`, `next/script`, `next/image`, `next/font/google`, `next/font/local`, `next/og`, `next/dynamic`, `next/navigation`, `next/error`, `next/root-params`, `next/headers`, `next/cache` (`revalidatePath`, `refresh`), `next/server`, `server-only`, `client-only` |
| React | Hooks, `Suspense`, `cache`, `useActionState`, `useFormStatus`, `useOptimistic`, `ViewTransition`, resource hints such as `preload`, and `preact/compat`. `formAction` with functions and server actions. In server components, `<title>`, `<meta>`, `<link>`, async scripts, and styles with `precedence` move to the head, and each is there once |
| Styles | Anything Vite has: CSS, CSS Modules, Tailwind's plugin, Sass |
| Types | `Metadata`, `ResolvingMetadata`, `Viewport`, `PageProps`, `LayoutProps`, `RouteContext`, `NextRequest`, `NextResponse` |
| Environment | `.env` files and `NEXT_PUBLIC_*` |

In the HTML, a link, form or image with a `javascript:` URL does nothing.

Not supported: intercepting routes, `next.config`, `instrumentation`, `global-error`, `forbidden` and `unauthorized` files, `dynamicParams = true`, `"use cache"`, `revalidateTag`, `next`'s options in `fetch`, Vite's `base`. The build says so when a site uses one, and TypeScript does for `next` written in a `fetch` call.

A `[param]` folder with `generateStaticParams` has the pages it lists, and the rest are 404.

A parallel route, an `@folder`, is passed to the layout beside it by its name. Each link loads a whole page, so a slot without a page for the path shows its `default.tsx`, as Next.js does when the page is reloaded. A path only an `@folder` has uses the `default.tsx` beside the folders as its page. `global-not-found` is the 404 page for every path, without the layouts, so it has its own `<html>` and `<body>`. Without `not-found` or `global-not-found`, the 404 page is Next.js's own, in the root layout, or in a document of its own when `app/` has no root layout. A `public/404.html` or a page at `/404` stays the 404 page. Redirects are `redirect()` in a page, or a `public/_redirects` file.

Navigation is the browser's own: every link loads a page, and the browser fetches links before they're clicked where it can (speculation rules).

`<ViewTransition>` becomes the browser's own view transitions between pages, with no JavaScript. Elements with the same `name` on two pages turn into each other, and the rest fades. `share`, `enter`, `exit` and `default` are classes to style in CSS, such as `::view-transition-group(.morph)`. It's for going from one page to another: `update` and changes inside a page do nothing. Chrome, Edge and Safari have it, and other browsers just show the next page.

The build prints the pages that are rendered on request and why. On a site without a server, such a page stops it.
