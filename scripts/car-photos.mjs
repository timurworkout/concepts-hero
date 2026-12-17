import { execFileSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import cars from '../src/fleet.json' with { type: 'json' }

const optimized = {}
const previews = {}
function encode(src, kind, width, quality) {
  const path = src.replace('cars/tbank/', 'cars/' + kind + '/')
  mkdirSync(dirname('public/' + path), { recursive: true })
  const resize = width ? ['-resize', String(width), '0'] : []
  execFileSync('cwebp', ['-quiet', ...resize, '-q', String(quality), 'public/' + src, '-o', 'public/' + path])
  return path
}

for (const car of cars) {
  encode(car.image, 'motion', 480, 90)
  // Первый кадр сетки должен быть доступен до ответа сервера даже на 3G.
  const tiny = execFileSync('cwebp', ['-quiet', '-resize', '64', '0', '-q', '55', '-alpha_q', '30', 'public/' + car.image, '-o', '-'])
  previews[car.id] = tiny.toString('base64')
  for (const src of car.gallery) {
    encode(src, 'thumb', 260, 95)
    const input = 'public/' + src
    if (!execFileSync('webpinfo', [input], { encoding: 'utf8' }).includes('Format: Lossless')) continue
    const path = encode(src, 'detail', null, 95)
    if (statSync('public/' + path).size < statSync(input).size * .8) optimized[src] = path
  }
}
writeFileSync('src/optimizedPhotos.json', JSON.stringify(optimized, null, 2) + '\n')
writeFileSync('src/carPreviews.json', JSON.stringify(previews, null, 2) + '\n')
