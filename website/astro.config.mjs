import { defineConfig } from "astro/config";

// A static site: every page is built ahead of time, in English (/) and Arabic (/ar/).
export default defineConfig({
  trailingSlash: "always",
  devToolbar: { enabled: false },
});
