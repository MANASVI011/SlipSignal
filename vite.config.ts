import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
export default defineConfig({
  define: {'import.meta.env.VITE_PREVIEW_REV': JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA || process.env.VITE_PREVIEW_REV || '')},
  plugins: [viteSingleFile()],
  build: { target: 'es2022', assetsInlineLimit: 2000000, chunkSizeWarningLimit: 1800 },
})
