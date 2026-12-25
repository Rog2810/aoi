import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Lets tests import app code that uses the "@/..." shortcut for src/ (same as tsconfig.json), and draw components. */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
