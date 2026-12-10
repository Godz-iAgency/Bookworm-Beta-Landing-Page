import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  // The page is served from bookworm-ai.app/beta (Bookworm proxies that path here), so every
  // file it loads has to live under /beta/. vercel.json answers /beta/* here as well, so this
  // project's own address keeps working.
  base: "/beta/",
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        privacy: resolve(import.meta.dirname, "privacy.html"),
      },
    },
  },
});
