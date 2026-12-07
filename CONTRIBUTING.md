# Contributing

## Layout

```
packages/tinynext/
  src/plugin/   the Vite plugin: routes, directives, packages, images, fonts, the build and dev
  src/server/   what renders pages, in Node or on Workers
  src/client/   what runs in the browser. Every byte here is in pages
  src/next/     the next/* modules
  types/        the types a site has
  test/         Vitest tests, and e2e/: Playwright tests of the sites in sites/, built and in dev
packages/create-tinynext/
  src/          npm create tinynext
starters/
  static/       the site it makes
  workers/      the same site for Cloudflare Workers
```

Both packages have the same version, and a test says so. Both starters have the same `app/`, and a test says that too. `npm pack` copies them into create-tinynext.

## Setup

Node 24 or later, and bun to install:

```sh
bun install
bun run build
```

## Checks

```sh
bun run check     # format, lint and types
bun run test
bun run test:e2e  # in Chromium
```

`bunx playwright install chromium` in `packages/tinynext` installs the browser once. `ONLY="workers dev"` runs only the e2e tests of one site in one mode.

`node packages/tinynext/scripts/google-fonts.ts` updates the list of Google's fonts.

## Rules

- A page without client components has no JavaScript, and a small one has about 6 KB. What most pages don't use isn't in their script.
- Next.js's names and files mean what they mean there, or the build says that they don't work.
- A bug comes with a test that fails without its fix.
- Comments say what the code can't. Behavior goes in `packages/tinynext/docs/agents.md`.
