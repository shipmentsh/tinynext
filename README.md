# tinynext

[![Shipment](https://raw.githubusercontent.com/shipmentsh/tinynext/main/.github/shipment.svg)](https://shipment.sh)
[![npm](https://img.shields.io/npm/v/tinynext?style=for-the-badge&labelColor=080c0d&color=ff9a4a)](https://www.npmjs.com/package/tinynext)
[![License: MIT](https://img.shields.io/github/license/shipmentsh/tinynext?style=for-the-badge&labelColor=080c0d&color=86d8a8)](https://github.com/shipmentsh/tinynext/blob/main/LICENSE)

Write Next.js, ship zero JavaScript by default. Pages render to static HTML at build time, and client components hydrate with Preact when needed. Deploy static files anywhere, or add SSR.

## What you get

- **Zero JavaScript by default.** Pages are statically generated (SSG) to plain HTML unless they use `"use client"`.
- **Kilobytes when you need state.** A page with a client component loads 1 KB up front, then about 6 KB when needed.
- **Next.js files you already know.** `app/` layouts and pages, `next/link`, `next/image`, `next/font`, `next/og`, metadata, sitemaps and MDX.
- **Built on [Preact](https://preactjs.com) and [Vite](https://vite.dev).** Write React and use libraries like shadcn/ui and Base UI, without installing `react` or `next`.
- **Static or server.** Deploy static files to any host, or add SSR, server actions and live `<Suspense>` on Node.js, Bun or [Cloudflare Workers](https://workers.cloudflare.com).

## Start

```sh
npm create tinynext
```

Needs Node 24+. For agents, see [`docs/agents.md`](https://tinynext.dev/docs/agents.md).

### Migrate from Next.js

Run the same command in an existing Next.js, OpenNext or vinext project to convert it. It updates your config, dependencies and Tailwind, migrates `next.config`, and lists anything left to do by hand.

## Pages

Files in `app/` are server components. They render to static HTML at build time and send no JavaScript.

```tsx
// app/page.tsx
import Link from "next/link";

export const metadata = { title: "Acme" };

export default function Page() {
  return (
    <main>
      <h1>Acme</h1>
      <Link href="/pricing">Pricing</Link>
    </main>
  );
}
```

## Client components

Add `"use client"` at the top of a file for interactive components. Only the ones a page renders are included in its script.

```tsx
// app/like.tsx
"use client";

import { useState } from "react";

export function Like() {
  const [likes, setLikes] = useState(0);
  return <button onClick={() => setLikes(likes + 1)}>♥ {likes}</button>;
}
```

### Hydration

Components above the fold hydrate right away, and the rest wait until the page finishes loading. Export `hydrate` to override it.

```tsx
export const hydrate = "use";
```

| Value       | When it hydrates                                         |
| ----------- | -------------------------------------------------------- |
| `"idle"`    | After the page finishes loading. Default below the fold. |
| `"use"`     | On the first press, focus or key. The click still lands. |
| `"visible"` | When it becomes visible on screen.                       |
| `"load"`    | Immediately on page load.                                |

## Server

Use server rendering when a page needs live data, server actions or API routes.

```ts
// vite.config.ts
export default defineConfig({
  plugins: [
    tinynext({ server: true }), // or workers: true
  ],
});
```

### Dynamic pages and actions

Wrap dynamic parts in `<Suspense>` so the rest of the page stays static HTML.

```tsx
import { cookies } from "next/headers";
import { Suspense } from "react";

async function Greeting() {
  const name = (await cookies()).get("name")?.value;
  return <p>Hello, {name ?? "there"}</p>;
}

export default function Page() {
  return (
    <Suspense fallback={<p>Hello</p>}>
      <Greeting />
    </Suspense>
  );
}
```

| Feature           | How it works                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| Live `<Suspense>` | Read `cookies()`, `headers()` or `searchParams` inside `<Suspense>` while the shell stays static. |
| Dynamic pages     | Read request data outside `<Suspense>`, or export `dynamic = "force-dynamic"`.                    |
| Server actions    | Add `"use server"` to a file or function and pass it to a `<form>` or client component.           |
| API routes        | Export `GET`, `POST`, etc. from `route.ts`.                                                                     |
| Revalidation      | Export `revalidate = 60` to cache a page and refresh it in the background, or clear it with `revalidatePath()`. |
| Middleware        | Add `middleware.ts` or `proxy.ts` with `config.matcher` for redirects, rewrites and auth checks.                |

### Cloudflare Workers

Works out of the box with `@cloudflare/vite-plugin`:

- Static pages serve as assets; dynamic routes, actions and API routes run on a Worker.
- Direct access to D1, R2, KV and Durable Objects via `cloudflare:workers`.
- Deploy with `npm run deploy`.

## Configuration

There is no `next.config`. Options go in `vite.config.ts`:

```ts
import tinynext from "tinynext";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tinynext({
      budget: { js: 20, css: 10 },
    }),
  ],
});
```

| Option    | What it does                                                                                                                      |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `server`  | Set `true` to enable SSR, actions and API routes on Node.js, Bun and other servers.                                               |
| `workers` | Set `true` (or Cloudflare plugin options) for the same on Cloudflare Workers, with bindings.                                      |
| `budget`  | Max gzipped KB of `js` and `css` per page. Components with `"use"`, `"visible"` or `"idle"` don't count. The build fails past it. |
| `images`  | Same shape as Next.js's `images` config (`formats`, `remotePatterns`, `unoptimized`, `loaderFile`).                               |
| `mdx`     | [Sätteri](https://github.com/bruits/satteri) options (`features`, `mdastPlugins`, `hastPlugins`) for `.mdx` files.                |

## What's supported

| Area               | Included                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Routing            | `app/` layouts, pages, loading, error and `not-found`, route groups, dynamic segments, parallel routes, `generateStaticParams`, `route.ts`, and with a server, middleware and `revalidate` |
| Assets & SEO       | `next/image`, `next/font`, `next/og`, `metadata`, `generateMetadata`, `sitemap.ts`, `robots.ts`, `manifest.ts`, social images |
| Navigation & forms | `next/link`, `next/navigation`, `next/form`, `next/script`, `next/dynamic`, Speculation Rules prefetching                     |
| Content & UI       | `.mdx` pages and imports, Tailwind CSS, shadcn/ui, Base UI, `nuqs` and standard React libraries                               |
| Not supported      | `"use cache"`, intercepting routes, `next.config` (the build tells you if one is used) |

## Commands

| Command           | What it does                                            |
| ----------------- | ------------------------------------------------------- |
| `npm run dev`     | Starts the local dev server with fast refresh.          |
| `npm run build`   | Builds the site into `dist/` and prints page sizes.     |
| `npm run preview` | Previews the production build locally.                  |
| `npm run start`   | Runs the built production server (with `server: true`). |
| `npm run deploy`  | Deploys to Cloudflare Workers (with `workers: true`).   |
| `npm run check`   | Checks formatting, lint and TypeScript types.           |

## License

MIT
