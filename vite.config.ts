import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const publicDir = fileURLToPath(new URL('./public', import.meta.url))

export default defineConfig({
  base: '/Outdoor3D/',
  server: { port: 5173, strictPort: true },
  plugins: [
    react(),
    {
      name: 'missing-relief-tile-status',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
          if (/^\/tiles\/relief-winter\/\d+\/\d+\/\d+\.webp$/.test(pathname) && !existsSync(join(publicDir, pathname.slice(1)))) {
            res.statusCode = 404
            res.end('Relief tile not available')
            return
          }
          next()
        })
      },
    },
  ],
})
