import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { prerenderPublic } from "./scripts/prerender-public.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function seoFiles() {
  return {
    name: "tickshow-seo-files",
    apply: "build" as const,
    async closeBundle() {
      await prerenderPublic();
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), seoFiles()],
  server: {
    host: true,
    // The preview pane proxies the app through its own hostname, which Vite
    // otherwise rejects with "Blocked request. This host is not allowed."
    allowedHosts: true,
  },
  preview: {
    host: true,
    allowedHosts: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
