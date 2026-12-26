import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Its own app and its own Vercel project (Root Directory: admin), but it wears
// the main site's look: styles, theme and background come from ../src, so the
// two can't drift apart. Vercel needs "Include files outside the root
// directory in the Build Step" on, which is its default.
export default defineConfig({
  plugins: [react()],
  resolve: {
    // Files from ../src must use this app's packages, the only ones Vercel installs.
    dedupe: ["react", "react-dom", "react-icons", "firebase", "@firebase/firestore"],
    // As in the main site: docs/DATABASE.md.
    alias: [{
      find: /^firebase\/firestore$/,
      replacement: fileURLToPath(new URL("../src/services/store.js", import.meta.url)),
    }],
  },
  // The admin watches numbers move, so on our own database it looks again every 30 seconds.
  define: { "import.meta.env.VITE_LIVE_SECONDS": "30" },
  server: { fs: { allow: [".."] } },
});
