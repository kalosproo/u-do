import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// Firebase and React change far less often than the app does. In their own
// files they stay in the browser's cache across deploys, so a returning
// visitor downloads only the app code that actually changed.
const vendorChunk = (id) => {
  if (!id.includes('node_modules')) return undefined
  if (id.includes('/@firebase/') || id.includes('/firebase/')) return 'firebase'
  if (/\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom)\//.test(id)) return 'react'
  return undefined
}

// AdSense is for websites; its rules don't allow it inside an app.
const withoutAds = {
  name: 'without-ads',
  transformIndexHtml: (html) => html.replace(/<script async src="https:\/\/pagead2[^>]*><\/script>/, ''),
}

// Builds made with VITE_DATABASE=auto can use U.Do's own database once it is live. See docs/DATABASE.md.
const ownDatabase = {
  find: /^firebase\/firestore$/,
  replacement: fileURLToPath(new URL('src/services/store.js', import.meta.url)),
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'app' && withoutAds],
  resolve: { alias: loadEnv(mode, process.cwd()).VITE_DATABASE === 'auto' ? [ownDatabase] : [] },
  build: {
    // `--mode app` is the Android app: the same pages, plus src/app.
    outDir: mode === 'app' ? 'dist-app' : 'dist',
    rollupOptions: {
      output: { manualChunks: vendorChunk },
    },
  },
}))
