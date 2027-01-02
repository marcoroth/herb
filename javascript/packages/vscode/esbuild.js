const esbuild = require("esbuild")
const { copyFileSync, mkdirSync } = require("fs")

const production = process.argv.includes('--production')
const watch = process.argv.includes('--watch')

/**
 * @type {import('esbuild').Plugin}
 */
const esbuildProblemMatcherPlugin = {
  name: 'esbuild-problem-matcher',

  setup(build) {
    build.onStart(() => {
      console.log('[watch] build started')
    })
    build.onEnd((result) => {
      result.errors.forEach(({ text, location }) => {
        console.error(`✘ [ERROR] ${text}`)
        console.error(`    ${location.file}:${location.line}:${location.column}:`)
      })
      console.log('[watch] build finished')
    })
  },
}

// Banner to shim import.meta.url for CJS compatibility
// This is needed because some ESM dependencies (like fdir used by tinyglobby)
// use import.meta.url with createRequire, which breaks when bundled to CJS
const importMetaBanner = `
var import_meta_url = typeof document === 'undefined' ? require('url').pathToFileURL(__filename).href : (document.currentScript && document.currentScript.src || new URL('extension.js', document.baseURI).href);
`

async function main() {
  const ctx = await esbuild.context({
    entryPoints: [
      'src/extension.ts'
    ],
    bundle: true,
    format: 'cjs',
    minify: production,
    keepNames: true,
    sourcemap: !production,
    sourcesContent: false,
    platform: 'node',
    mainFields: ['module', 'main'],
    outfile: 'dist/extension.js',
    external: ['vscode'],
    logLevel: 'silent',
    banner: {
      js: importMetaBanner,
    },
    define: {
      'import.meta.url': 'import_meta_url',
    },
    plugins: [
      esbuildProblemMatcherPlugin,
    ],
  })

  const serverCtx = await esbuild.context({
    entryPoints: ['../language-server/dist/herb-language-server.js'],
    bundle: true,
    format: 'cjs',
    minify: production,
    keepNames: true,
    sourcemap: !production,
    sourcesContent: false,
    platform: 'node',
    mainFields: ['module', 'main'],
    outfile: 'dist/herb-language-server.js',
    logLevel: 'silent',
    plugins: [
      esbuildProblemMatcherPlugin,
    ],
  })

  const workerCtx = await esbuild.context({
    entryPoints: ['src/parse-worker.js'],
    bundle: true,
    format: 'cjs',
    minify: production,
    keepNames: true,
    sourcemap: !production,
    sourcesContent: false,
    platform: 'node',
    outfile: 'dist/parse-worker.js',
    external: [],
    logLevel: 'silent',
    banner: {
      js: importMetaBanner,
    },
    define: {
      'import.meta.url': 'import_meta_url',
    },
  })

  const contentMapperCtx = await esbuild.context({
    entryPoints: ['../ts-content-mapper/dist/server.js'],
    bundle: true,
    format: 'cjs',
    minify: production,
    keepNames: true,
    sourcemap: !production,
    sourcesContent: false,
    platform: 'node',
    mainFields: ['module', 'main'],
    outfile: 'dist/content-mapper/server.js',
    logLevel: 'silent',
    plugins: [
      esbuildProblemMatcherPlugin,
    ],
  })

  mkdirSync('dist/content-mapper', { recursive: true })
  copyFileSync('../ts-content-mapper/dist/types/elements.d.ts', 'dist/content-mapper/elements.d.ts')

  if (watch) {
    await ctx.watch()
    await serverCtx.watch()
    await workerCtx.watch()
    await contentMapperCtx.watch()
  } else {
    await ctx.rebuild()
    await serverCtx.rebuild()
    await workerCtx.rebuild()
    await contentMapperCtx.rebuild()
    await ctx.dispose()
    await serverCtx.dispose()
    await workerCtx.dispose()
    await contentMapperCtx.dispose()
  }
}

main().catch(e => {
  console.error(e)
  process.exit(1)
})
