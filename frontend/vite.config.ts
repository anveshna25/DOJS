import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@dojs/shared": path.resolve(import.meta.dirname, "../packages/shared/src/index.ts"),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
  },
});
