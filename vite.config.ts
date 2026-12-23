import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBuildingsProxy } from './server/buildingsProxy.ts'
import { BUILDINGS_PROXY_PATH, resolveBuildingSource } from './src/buildingSource.ts'
import { layerConfig } from './src/layerConfig.ts'

const publicDir = fileURLToPath(new URL('./public', import.meta.url))

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'ARCGIS_')
  return {
    server: { port: 5173, strictPort: true },
    plugins: [
      react(),
      {
        name: 'local-buildings-proxy',
        configureServer(server) {
          server.middlewares.use(BUILDINGS_PROXY_PATH, createBuildingsProxy({
            sceneUrl: resolveBuildingSource(layerConfig.buildings.url).sceneUrl,
            clientId: env.ARCGIS_CLIENT_ID,
            clientSecret: env.ARCGIS_CLIENT_SECRET,
          }))
        },
      },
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
    define: {
      CESIUM_BASE_URL: JSON.stringify('/cesium'),
    },
  }
})
