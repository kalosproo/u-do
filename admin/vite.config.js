import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Its own app and its own Vercel project (Root Directory: admin), but it wears
// the main site's look: styles, theme and background come from ../src, so the
// two can't drift apart. Vercel needs "Include files outside the root
// directory in the Build Step" on, which is its default.
export default defineConfig({
  plugins: [react()],
  // Files from ../src must use this app's React, the only one Vercel installs.
  resolve: { dedupe: ["react", "react-dom", "react-icons"] },
  server: { fs: { allow: [".."] } },
});
