import { defineConfig } from "vite";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import pkg from "./package.json" with { type: "json" };

const upstream = (path) =>
  fileURLToPath(new URL("../../" + path, import.meta.url));

export default defineConfig({
  plugins: [
    tailwind(),
    {
      name: "personal-app-icons",
      generateBundle() {
        // Ship just the existing install assets, without the upstream service
        // worker, offline storage, or any cached conversation content.
        for (const fileName of [
          "manifest.webmanifest",
          "apple-touch-icon.png",
          "icon-192.png",
          "icon-512.png",
          "icon-maskable-192.png",
          "icon-maskable-512.png",
        ]) {
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(upstream("app/public/" + fileName)),
          });
        }
      },
    },
  ],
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
