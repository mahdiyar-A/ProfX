import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

/** Each screen becomes one HTML file with everything inside, because a chat does not let a screen load anything. */
export default defineConfig(({ mode }) => ({
  plugins: [react(), viteSingleFile()],
  build: { outDir: 'dist/screens', emptyOutDir: false, target: 'es2022', rollupOptions: { input: `${mode === 'files' ? 'files' : 'lesson'}.html` }, chunkSizeWarningLimit: 5000 },
}))
