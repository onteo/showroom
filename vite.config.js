// Build both HTML entry points so the standalone viewer and local GLB preview ship together.
import { available, chironFiles, garageFiles } from './tools/demo-assets.mjs'
import { defineConfig } from 'vite'
import { existsSync, globSync, readFileSync, statSync } from 'node:fs'
// The browser streams decoded bytes even when a CDN sends a compressed Content-Length.
const modelBytes = Object.fromEntries(
  globSync('**/*.{glb,gltf}', { cwd: 'public/models' }).map((file) => [
    file.replaceAll('\\', '/'),
    statSync('public/models/' + file).size,
  ]),
)
// The standard build never copies optional assets. Keep the Chiron-only
// build available for deployments without garage redistribution rights.
export default defineConfig(({ command, isPreview, mode }) => {
  const local = command === 'serve' && !isPreview
  const fullDemo = mode === 'licensed-pages' && command === 'build'
  const publish = fullDemo || (mode === 'chiron-pages' && command === 'build')
  const chiron = (local || publish) && available(chironFiles)
  const garage = (local || fullDemo) && available(garageFiles)
  if (fullDemo && !garage)
    throw Error('Missing garage geometry or textures. See README.md for local setup.')
  if ((publish || (local && mode === 'private-demo')) && !chiron)
    throw Error('Missing Chiron GLB or AO. See README.md for local setup.')
  const optional = [...(chiron ? chironFiles : []), ...(garage ? garageFiles : [])]
  const previewImage = chiron ? 'chiron-alpine.jpg' : 'aventador-alpine.jpg'
  return {
    define: {
      'import.meta.env.FEATURED_MAKE': JSON.stringify(chiron ? 'Bugatti' : 'Süper Spor'),
      'import.meta.env.FEATURED_YEAR': JSON.stringify(chiron ? '2021' : '2011'),
      'import.meta.env.FEATURED_MODEL': JSON.stringify(
        chiron ? 'Chiron Super Sport 300+' : 'Aventador LP 700-4',
      ),
      'import.meta.env.PREVIEW_IMAGE': JSON.stringify(previewImage),
      'import.meta.env.FEATURED_CAR': JSON.stringify(chiron ? 'Bugatti Chiron' : 'Kama V12'),
      'import.meta.env.FEATURED_BRANDS': JSON.stringify(
        chiron
          ? 'Bugatti, Lamborghini, Ferrari and Tesla'
          : 'süper spor, yarış ve elektrikli arabalar',
      ),
      'import.meta.env.HAS_CHIRON': JSON.stringify(chiron),
      'import.meta.env.HALL_COUNT': JSON.stringify(garage ? 'four' : 'three'),
      'import.meta.env.HAS_GARAGE': JSON.stringify(garage),
      'import.meta.env.MODEL_BYTES': JSON.stringify(
        chiron
          ? { ...modelBytes, 'bugatti.glb': statSync('local-assets/models/bugatti.glb').size }
          : modelBytes,
      ),
    },
    plugins: [
      {
        name: 'showroom-distribution',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const file = req.url?.split('?')[0].slice(1)
            if (['LICENSE.txt', 'ASSETS.md.txt', 'THIRD_PARTY_NOTICES.md.txt'].includes(file)) {
              res.setHeader('Content-Type', 'text/plain; charset=utf-8')
              res.end(readFileSync(file.slice(0, -4)))
            } else next()
          })
          if (!local) return
          server.middlewares.use((req, res, next) => {
            if (optional.includes(req.url?.split('?')[0].slice(1)))
              req.url = '/local-assets' + req.url
            next()
          })
        },
        generateBundle() {
          for (const file of [...chironFiles, ...garageFiles]) {
            if (existsSync('public/' + file))
              this.error('Move restricted asset outside public/: ' + file)
          }
          if (publish)
            for (const fileName of optional) {
              this.emitFile({
                type: 'asset',
                fileName,
                source: readFileSync('local-assets/' + fileName),
              })
            }
          for (const file of ['LICENSE', 'ASSETS.md', 'THIRD_PARTY_NOTICES.md']) {
            this.emitFile({ type: 'asset', fileName: file + '.txt', source: readFileSync(file) })
          }
          // Give social crawlers a stable image URL without duplicating the JPEG in Git.
          this.emitFile({
            type: 'asset',
            fileName: previewImage,
            source: readFileSync('docs/' + previewImage),
          })
        },
      },
    ],
    build: { rollupOptions: { input: ['index.html', 'embed.html'] } },
  }
})
