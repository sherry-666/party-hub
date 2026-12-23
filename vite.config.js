import { copyFileSync, mkdirSync, createReadStream } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The AR engine of the wall painting game loads its parts relative to its own
// address and may only be distributed unmodified, so it is copied, not bundled.
const arEngine = () => {
  const source = path.join(path.dirname(createRequire(import.meta.url).resolve('@8thwall/engine-binary')), 'dist')
  const files = {
    'xr.js': 'xr.js',
    'xr-slam.js': 'xr-slam.js',
    'resources/powered-by.svg': 'resources/powered-by.svg',
    'LICENSE.txt': 'LICENSE'
  }
  const types = { '.js': 'text/javascript', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' }
  let outDir
  return {
    name: 'ar-engine',
    configResolved: (config) => { outDir = path.resolve(config.root, config.build.outDir, 'xr8') },
    configureServer: (server) => {
      server.middlewares.use('/xr8', (req, res, next) => {
        const name = req.url.split('?')[0].slice(1)
        if (!Object.hasOwn(files, name)) return next()
        res.setHeader('Content-Type', types[path.extname(name)])
        createReadStream(path.join(source, files[name])).pipe(res)
      })
    },
    closeBundle: () => {
      for (const [name, file] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(outDir, name)), { recursive: true })
        copyFileSync(path.join(source, file), path.join(outDir, name))
      }
    }
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), arEngine()],
  server: {
    port: 3001
  }
})
