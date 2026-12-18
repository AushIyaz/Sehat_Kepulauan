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
      workbox: {
        // Offline-first: app shell di-cache Workbox; data klinis tetap di
        // IndexedDB terenkripsi (Dexie), bukan di cache HTTP biasa.
        globPatterns: ["**/*.{js,css,html,svg}"],
        navigateFallback: "/index.html",
        // Rute API tidak boleh jatuh ke app shell saat offline (1B):
        // navigasi /api selalu ke jaringan/proxy, respons error API asli.
        navigateFallbackDenylist: [/^\/api/],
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
});
