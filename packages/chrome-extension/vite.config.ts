import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  resolve: {
    alias: {
      // The @polyscope/sdk bundles Node.js-specific code for resolveApiToken
      // (fs/promises, os, path). The Chrome extension always provides an API
      // token explicitly, so these modules are never called at runtime.
      // Stub them out for the browser build.
      "node:fs/promises": resolve(__dirname, "src/stubs/node-empty.ts"),
      "fs/promises": resolve(__dirname, "src/stubs/node-empty.ts"),
      "node:os": resolve(__dirname, "src/stubs/node-empty.ts"),
      os: resolve(__dirname, "src/stubs/node-empty.ts"),
      "node:path": resolve(__dirname, "src/stubs/node-path.ts"),
      path: resolve(__dirname, "src/stubs/node-path.ts"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "popup.html"),
        content: resolve(__dirname, "src/content/index.ts"),
        background: resolve(__dirname, "src/background/index.ts"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
