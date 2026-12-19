import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import pkg from "./package.json" with { type: "json" };

const upstream = (path) =>
  fileURLToPath(new URL("../../" + path, import.meta.url));

export default defineConfig({
  plugins: [tailwind()],
  build: {
    rolldownOptions: {
      onwarn(warning, emit) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") emit(warning);
      },
    },
  },
  resolve: {
    // Keep upstream UI imports resolving into this build's dependency tree.
    alias: { "@": upstream("app/src"), "@openbot/shared": upstream("shared") },
    dedupe: Object.keys(pkg.dependencies),
  },
});
