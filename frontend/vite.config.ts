import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const target = process.env.API_PROXY_TARGET ?? 'http://localhost:8080'
const proxy = { '/api': target, '/swagger-ui': target, '/v3/api-docs': target }

export default defineConfig({
  plugins: [react()],
  server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy },
  preview: { host: '0.0.0.0', port: 3000, strictPort: true, proxy },
  test: { include: ['src/**/*.test.ts'] },
})
