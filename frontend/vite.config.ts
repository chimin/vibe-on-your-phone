import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  base: '/_sra/',
  plugins: [react()],
  server: {
    proxy: {
      '/_sra/_api': 'http://localhost:3000'
    }
  }
})
