import tinynext from "tinynext";
import { defineConfig } from "vite-plus";

export default defineConfig({ plugins: [tinynext({ workers: true })] });
