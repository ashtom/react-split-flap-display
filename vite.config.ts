import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    cssCodeSplit: true,
    lib: {
      cssFileName: "styles",
      entry: resolve(__dirname, "src/index.ts"),
      fileName: (format) => format === "cjs" ? "index.cjs" : "index.js",
      formats: ["es", "cjs"],
      name: "ReactSplitFlap",
    },
    rollupOptions: {
      external: ["react", "react/jsx-runtime"],
    },
  },
});
