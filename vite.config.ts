import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// BASE_PATH sert à la mise en ligne sur GitHub Pages (le site est servi sous /<nom-du-dépôt>/)
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react()],
  server: { port: 5199, strictPort: true },
})
