import { readFile, writeFile } from 'node:fs/promises'
const packages = [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'qrcode.react',
  'jsqr',
  'zod',
  '@fontsource-variable/inter',
  '@fontsource-variable/manrope',
]
const notices = (
  await Promise.all(
    packages.map(
      async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8')),
    ),
  )
).join('\n\n')
const html = await readFile('dist/index.html', 'utf8')
const file = html.replace('<html lang="en">', '<html lang="en" data-mode="portable">')
if (!file.includes('data-mode="portable"')) throw Error('Portable build marker missing')
const attach = (text) =>
  text.replace(
    '</body>',
    '<template id="licenses">' +
      notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
      '</template></body>',
  )
await writeFile('dist/index.html', attach(html))
await writeFile('dist/SlipSignal.html', attach(file))
