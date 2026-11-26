import tinynext from "tinynext";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [tinynext()],
  fmt: { sortImports: true },
  lint: { options: { typeAware: true, typeCheck: true } },
});
