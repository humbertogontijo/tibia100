import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { siteData } from './site-data'

export default defineConfig({
  plugins: [react(), siteData()],
  // GitHub Pages project site: https://humbertogontijo.github.io/tibia-true-face/
  base: '/tibia-true-face/',
  publicDir: 'public',
})
