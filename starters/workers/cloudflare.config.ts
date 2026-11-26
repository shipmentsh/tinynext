import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "site",
    compatibilityDate: "2026-11-25",
    observability: { enabled: true },
  },
});
