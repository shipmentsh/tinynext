import tinynext from "tinynext";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [tinynext({ workers: true })] });
