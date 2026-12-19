import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

const fromHere = (path: string) =>
  fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg"],
      manifest: {
        name: "SehatKepulauan",
        short_name: "SehatKepulauan",
        description:
          "Sistem Jejaring Rujukan, Konsultasi Jarak Jauh, dan Tindak Lanjut Pasien Wilayah Kepulauan",
        lang: "id",
        theme_color: "#0f766e",
        background_color: "#ffffff",
        display: "standalone",
        start_url: "/",
      },
      injectManifest: {
        // App shell di-precache; data klinis tetap di IndexedDB terenkripsi
        // (Dexie), bukan di cache HTTP. Navigasi /api di-deny dari fallback
        // app-shell di dalam src/sw.ts.
        globPatterns: ["**/*.{js,css,html,svg}"],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fromHere("./src"),
      // Saat development, pakai sumber shared agar tak perlu build dulu.
      "@sehatkepulauan/shared": fromHere("../shared/src/index.ts"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
    },
  },
  preview: {
    port: 4173,
    // E2E menjalankan production build; API E2E ada di port 3100.
    proxy: {
      "/api": process.env.E2E_API_TARGET ?? "http://localhost:3000",
    },
  },
});
