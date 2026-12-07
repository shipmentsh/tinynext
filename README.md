# tinynext

Write a marketing site with Next.js files and ship almost no JavaScript. tinynext runs the App Router on Preact, as a Vite plugin.

## What you get

- **No JavaScript by default.** A page without client components is plain HTML. One with a small client component loads about 6 KB, nearly all of it Preact.
- **Next.js as you know it.** `app/` with layouts and pages, `next/link`, `next/image`, `next/font`, metadata and MDX.
- **Any host.** The build is static files. Add Cloudflare Workers for server-rendered pages, server actions and live parts in static pages.
- **React libraries.** shadcn/ui, Base UI and others work through Preact.
- **A size report.** The build prints what each page loads, and a budget can stop it.

## Start

Needs Node 24 or later. For agents, see [`docs/agents.md`](https://github.com/shipmentsh/tinynext/blob/main/packages/tinynext/docs/agents.md).

```sh
npm create tinynext
```

## Write a page

Pages are server components, rendered to HTML when the site is built.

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

## Add JavaScript where it's needed

A file that starts with `"use client"` also runs in the browser. Only the components a page uses are in its script. `start` says when they start: `"use"` on the first press or key, `"visible"` once on screen, or `"idle"` after the page.

```tsx
"use client";

import { useState } from "react";

export const start = "use";

export function Like() {
  const [likes, setLikes] = useState(0);
  return <button onClick={() => setLikes(likes + 1)}>♥ {likes}</button>;
}
```

## Cloudflare Workers

`npm create tinynext -- --workers` makes a site that also runs on Workers, with server actions, `route.ts` and bindings, and `npm run deploy`. A part that reads cookies or headers, inside `<Suspense>`, is rendered for each visitor while the rest of the page stays static.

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

## What's supported

Most of the App Router: layouts, pages, dynamic segments, `generateStaticParams`, metadata, social images, sitemaps, `next/image`, `next/font`, `next/og` and MDX.

Not supported: middleware, ISR and `"use cache"`, parallel and intercepting routes, and `next.config` (options go in `vite.config.ts`). The build says when a site uses one.

## License

MIT
