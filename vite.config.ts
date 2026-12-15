import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Tauri expects a fixed dev port; web dev uses the same port for consistency.
// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Prevent vite from obscuring rust errors in `tauri dev`
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
  },
})
