// 把交班卡的可读主源压缩成 public/handover.js 的交付产物。
// 卡片走 public 静态目录（dev 与生产构建都原样提供，不注入 Vite 客户端），
// 因此在这里显式压缩，保证 Chromium 冷加载同源 JS 解码体积 <= 8192 字节。
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entry = resolve(root, 'card/handover.js')
const outfile = resolve(root, 'public/handover.js')

await build({
  entryPoints: [entry],
  outfile,
  minify: true,
  charset: 'utf8',
  target: ['es2020'],
  format: 'iife',
  legalComments: 'none',
  logLevel: 'info',
})

const { stat } = await import('node:fs/promises')
const size = (await stat(outfile)).size
console.log(`handover card JS: ${size} bytes (budget 8192)`)
if (size > 8192) {
  console.error('handover card JS exceeds 8192 bytes')
  process.exit(1)
}
