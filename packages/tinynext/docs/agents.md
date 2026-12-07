# tinynext for agents

The full reference behind the README, for agents that write a site on tinynext. Read the README first for the overview.

## Rules

- The `react` and `next` packages aren't installed and don't need to be. Their imports (`react`, `next/link`, `next/image`, `next/font/google`, …) get Preact and tinynext.
- Pages are static HTML. Put `"use client"` only in the small components that need the browser, not in pages: each one adds JavaScript.
- `vite.config.ts` has the options, as there's no `next.config`.
- Cookies, headers, server actions and other code for each request need Cloudflare Workers: `tinynext({ workers: true })`. Read them in a component inside `<Suspense>` and the rest of the page stays static.
- The build says when a site uses something that isn't supported. Change the site to what is.
- After a change, run `npm run check` (formatting, lint and types) and `npm run build`.

## Setup

Node 24 or later.

```bash
npm create tinynext
```

It asks whether the site is for Cloudflare Workers, and `npm create tinynext -- --workers` doesn't ask. The site uses [Vite+](https://viteplus.dev): `npm run check` checks formatting, lint and types. Or start from nothing:

```bash
npm install tinynext preact
npm install -D vite @types/react @types/react-dom
```

`package.json` has `"type": "module"`.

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

Then `vite dev`, `vite build` and `vite preview`. The site is in `dist/`, or in `.cloudflare/output/` with Workers. Git ignores those and `.tinynext/`. With Vite+, it's `vp` instead of `vite`, and `vite-plus` instead of `vite` in the config.

`react` and `next` aren't installed: their imports get Preact and tinynext. The types are React's own, which are there for editors, and tinynext's for `next`. React's also list what doesn't exist here, such as `Activity`, and the build says so when a site uses it.

## Client components

A file that starts with `"use client"` runs in the browser too. Props can be plain values, dates, maps, sets, promises, JSX and server actions, and the rest of the page stays HTML. A whole page can be one. Server components can be children of client components.

Only the components a page renders are in its script. A `"use client"` file without state, effects, handlers or anything else for the browser is left as plain HTML, and so is one that only uses `useId`. A component that uses a library or `next/dynamic` is fetched on its own: what's on the screen first, then the rest in the page's order.

A file can say when its components start, with `export const start`:

| | |
| --- | --- |
| `"use"` | When it's used. Its script is fetched when the page is idle, or sooner when the pointer is over it, and it starts on a press, focus or key. A click before then counts. |
| `"visible"` | Once it's on the screen. |
| `"idle"` | When the page is idle, after the rest. |

Without one, a component on the screen starts with the page, and the rest when the page is idle. A page whose components are all `"use"` or `"idle"` loads about 1 KB of JavaScript with itself, and Preact comes later. Buttons with `commandfor` open dialogs and popovers without JavaScript, so in a browser that doesn't have it yet, a component with one starts with the page. In dev, every component starts with the page. Next.js and vinext don't read `start`.

The build prints the JavaScript and CSS each page loads with itself and later, gzipped. `tinynext({ budget: { js: 20, css: 10 } })`, in KB, stops it when a page loads more with itself.

Server components can use a package's client components straight away, such as `ThemeProvider` from `next-themes` or Base UI's `Accordion.Root`. shadcn's components work as they are.

React libraries work, through `preact/compat`, which is in a page's JavaScript only when something uses it. Without it there's about 1.3 KB less. Libraries that use what React 19 added, such as `useOptimistic` in `nuqs`, get it too.

`useSearchParams()` is empty in the HTML, which is the same for everyone, and has its values once the browser has the page.

## Cloudflare Workers

```bash
npm install -D "@cloudflare/vite-plugin@^2.0.0-rc.9" cf
```

```ts
export default defineConfig({ plugins: [tinynext({ workers: true })] });
```

| Feature | How |
| --- | --- |
| Live part in a static page | Put `<Suspense>` around a component that reads `cookies()`, `headers()`, `searchParams` or `connection()` |
| Page rendered for each request | Read one of those outside `<Suspense>`, have a `[param]` folder without `generateStaticParams`, or export `dynamic = "force-dynamic"` |
| Server actions | A file that starts with `"use server"`, or a function in a server component that does. Such a function can't use variables of the function around it: pass them with `bind`. Values bound on the server are signed, so the browser can't change them, but they're in the page, so don't bind secrets. Each build signs with a new key, so a page open from before a deploy loads again when it calls one; to keep the key, set `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` in the environment of the build, not in `.env`. Arguments from the browser can be anything, so check them in the action. Arguments and results are plain JSON, up to 1 MB. One that sets a cookie or calls `revalidatePath` or `refresh` loads the page again, so what it returns isn't shown. There's no cache, so `revalidatePath` can only name that page, or a layout around it. Forms work without JavaScript, except that they don't show `useActionState`'s result |
| API routes | `route.ts` with any method. A `GET` that doesn't read the request is built as a file, unless it exports `dynamic = "force-dynamic"` |
| Bindings | `import { env } from "cloudflare:workers"`, also while building |

Bindings and the Worker's name are in `cloudflare.config.ts`. Pages the build rendered never reach the Worker, and a site with nothing to run on one is deployed without it. Deploy with `cf deploy`.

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

Cloudflare looks for a file first, so list the Worker's paths in `assets: { runWorkerFirst: ["/api/*"] }`; the site adds its own. The Worker that renders pages while building has the site's bindings, but not those to the site's own Worker, such as its Durable Objects. The project's other Workers aren't running yet, so a page can't call one while it's built.

A Vite plugin can say all of this for a site: its `api.tinynext.workers` is options of Cloudflare's plugin. A package with other code for the server, as in Next.js's `react-server`, exports it under the condition `tinynext`.

## Images, fonts and text

`next/image` works as in Next.js. The build makes the sizes pages ask for with Sharp, as WebP files beside the page, and those of other sites in `remotePatterns` too, so visitors get them from the site. They're as they were when it was built. In dev the originals are shown. Options are Next's `images`, in `tinynext({ images: { remotePatterns: [...] } })`: `remotePatterns`, `deviceSizes`, `imageSizes`, `qualities`, `formats`, `unoptimized` and `loaderFile`, for a service such as Cloudinary. The build uses the first format.

Pages rendered for each request and client components can ask for images the build doesn't know, such as one from a database. With Workers, `/_next/image` resizes those with Cloudflare Images, unless there's a `loaderFile`. It's free for 5,000 images a month (each size is one) and then $0.50 per 1,000. A site without such pages never uses it. Without Workers, a client component's image has its original when its `src` is a string and the page didn't render it.

`next/font/google` and `next/font/local` are only CSS: the build downloads the files, so visitors ask Google for nothing, and makes a fallback with the same size so text doesn't move. Options are written out in the call, which is at the top of a file.

`page.mdx` is a page and any `.mdx` file can be imported, compiled by [Sätteri](https://github.com/bruits/satteri). `mdx-components.tsx` is optional, and a file's frontmatter is the variable `frontmatter`, such as in `export const metadata = { title: frontmatter.title }`. Tables and other GitHub Markdown work. `tinynext({ mdx: { features, mdastPlugins, hastPlugins } })` has Sätteri's options, such as a plugin for highlighting. Remark and rehype plugins don't work in it.

`opengraph-image.tsx`, `twitter-image.tsx`, `icon.tsx` and `apple-icon.tsx` draw PNGs with `ImageResponse` from `next/og`, for each page `generateStaticParams` lists. [Takumi](https://takumi.kane.tw) draws them. A font of yours is `fetch(new URL("./font.ttf", import.meta.url))`, and goes in `fonts`.

## What's supported

| | |
| --- | --- |
| Files | `layout`, `template`, `page`, `not-found` in `app/` itself, `error` (when a client component fails, and on Workers when the page does), `loading` (for Workers), `route`, `instrumentation-client`, `sitemap`, `robots`, `manifest`, `page.mdx`, icons and social images as files or code, groups, dynamic and catch-all segments, in `app/` or `src/app/` |
| Exports | `metadata`, `generateMetadata`, `viewport`, `generateViewport`, `generateStaticParams`, `dynamic`: `"force-dynamic"` (for Workers), `"force-static"` and `"error"` |
| Modules | `next/link`, `next/form`, `next/script`, `next/image`, `next/font/google`, `next/font/local`, `next/og`, `next/dynamic`, `next/navigation`, `next/error`, `next/root-params`, `next/headers`, `next/cache` (`revalidatePath`, `refresh`), `next/server`, `server-only`, `client-only` |
| React | Hooks, `Suspense`, `cache`, `useActionState`, `useFormStatus`, `useOptimistic`, `ViewTransition`, resource hints such as `preload`, and `preact/compat`. `formAction` with functions and server actions. In server components, `<title>`, `<meta>`, `<link>`, async scripts, and styles with `precedence` move to the head, and each is there once |
| Styles | Anything Vite has: CSS, CSS Modules, Tailwind's plugin, Sass |
| Types | `Metadata`, `ResolvingMetadata`, `Viewport`, `PageProps`, `LayoutProps`, `RouteContext`, `NextRequest`, `NextResponse` |
| Environment | `.env` files and `NEXT_PUBLIC_*` |

In the HTML, a link, form or image with a `javascript:` URL does nothing.

Not supported: parallel and intercepting routes, `middleware` and `proxy`, `next.config`, `instrumentation`, `default`, `global-error`, `global-not-found`, `forbidden` and `unauthorized` files, ISR (`revalidate`, `dynamicParams`, `"use cache"`), `generateSitemaps`, `generateImageMetadata`, `next`'s options in `fetch`, Vite's `base`. The build says so when a site uses one, and TypeScript does for `next` written in a `fetch` call.

A `[param]` folder with `generateStaticParams` has the pages it lists, and the rest are 404. Redirects are `redirect()` in a page, or a `public/_redirects` file.

Navigation is the browser's own: every link loads a page, and the browser fetches links before they're clicked where it can (speculation rules).

`<ViewTransition>` becomes the browser's own view transitions between pages, with no JavaScript. Elements with the same `name` on two pages turn into each other, and the rest fades. `share`, `enter`, `exit` and `default` are classes to style in CSS, such as `::view-transition-group(.morph)`. It's for going from one page to another: `update` and changes inside a page do nothing. Chrome, Edge and Safari have it, and other browsers just show the next page.

The build prints the pages that are rendered on request and why. On a site without Workers, such a page stops it.
