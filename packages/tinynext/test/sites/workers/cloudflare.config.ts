import { bindings, defineConfig, defineWorker } from "@cloudflare/config/public";

export default defineConfig({
  worker: defineWorker({
    name: "tinynext-test",
    compatibilityDate: "2026-11-01",
    env: { POSTS: bindings.kv(), GREETING: bindings.text("hello from a binding") },
  }),
});
