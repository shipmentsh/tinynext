# A tinynext site

Next.js App Router files on Preact, built by Vite. Before writing code, read `node_modules/tinynext/docs/agents.md`: what's supported and what isn't, client components, servers, images, fonts and MDX.

- The `react` and `next` packages aren't installed and don't need to be. Their imports (`react`, `next/link`, `next/image`, `next/font/google`, …) get Preact and tinynext.
- Pages are static HTML. Put `"use client"` only in the small components that need the browser, not in pages: each one adds JavaScript.
- `vite.config.ts` has the options, as there's no `next.config`. Middleware and ISR aren't supported. The build says so when a site uses something that isn't.
- Cookies, headers, server actions and other code for each request need a server: `tinynext({ server: true })` for Node.js and others, or `tinynext({ workers: true })` for Cloudflare Workers. Read them in a component inside `<Suspense>` and the rest of the page stays static.

|                                  |                                         |
| -------------------------------- | --------------------------------------- |
| Run                              | `npm run dev`                           |
| Check formatting, lint and types | `npm run check`                         |
| Format                           | `npm run format`                        |
| Build                            | `npm run build`, then `npm run preview` |

## Cloudflare Workers

`npm run deploy` builds the site and deploys it with Cloudflare's CLI, `cf`. The Worker's name and bindings are in `cloudflare.config.ts`, and `import { env } from "cloudflare:workers"` has the bindings. There's no Wrangler configuration.
