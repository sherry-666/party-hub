import { copyFileSync, mkdirSync, createReadStream } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const TYPES = {
  '.js': 'text/javascript', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8'
}

// Puts files of a package next to the app, unbundled, because the package loads them by
// address. `files` maps addresses below `folder` to files below `source`.
const servePackageFiles = ({ folder, source, files }) => {
  let outDir
  return {
    name: `serve-${folder}`,
    configResolved: (config) => { outDir = path.resolve(config.root, config.build.outDir, folder) },
    configureServer: (server) => {
      server.middlewares.use(`/${folder}`, (req, res, next) => {
        const name = req.url.split('?')[0].slice(1)
        if (!Object.hasOwn(files, name)) return next()
        res.setHeader('Content-Type', TYPES[path.extname(name)])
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

const packageDir = (entry) => path.dirname(createRequire(import.meta.url).resolve(entry))

// Wall painting. The engine may only be distributed unmodified.
const arEngine = servePackageFiles({
  folder: 'xr8',
  source: path.join(packageDir('@8thwall/engine-binary'), 'dist'),
  files: {
    'xr.js': 'xr.js',
    'xr-slam.js': 'xr-slam.js',
    'resources/powered-by.svg': 'resources/powered-by.svg',
    'LICENSE.txt': 'LICENSE'
  }
})

// Shootout. The model that finds the faces is in public/vision.
const faceDetection = servePackageFiles({
  folder: 'vision',
  source: packageDir('@mediapipe/tasks-vision'),
  files: {
    'vision_wasm_internal.js': 'wasm/vision_wasm_internal.js',
    'vision_wasm_internal.wasm': 'wasm/vision_wasm_internal.wasm',
    'LICENSE.txt': 'LICENSE',
    'NOTICE.txt': 'NOTICE'
  }
})

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), arEngine, faceDetection],
  server: {
    port: 3001
  }
})
