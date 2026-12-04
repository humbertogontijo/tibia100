import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // GitHub Pages project site: https://humbertogontijo.github.io/tibia-true-face/
  base: '/tibia-true-face/',
  publicDir: 'public',
})