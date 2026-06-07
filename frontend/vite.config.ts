import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: '/_voyp/',
  plugins: [react()],
  server: {
    port: 9902,
    strictPort: true,
    proxy: {
      '/_voyp/_api': 'http://localhost:9901'
    }
  }
})
