import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { cars } from '../src/fleet.js'
import optimized from '../src/optimizedPhotos.json' with { type: 'json' }

function photo(path, width) {
  const file = readFileSync('public/' + path)
  assert.equal(file.toString('ascii', 8, 12), 'WEBP')
  const pixels = file.toString('ascii', 12, 16) === 'VP8X'
    ? file.readUIntLE(24, 3) + 1 : file.readUInt16LE(26) & 0x3fff
  assert.equal(pixels, width, path)
  return file.length
}

test('Animation images stay within 1 MB for the whole fleet', () => {
  const bytes = cars.reduce((sum, car) => sum + photo(car.image.replace('/tbank/', '/motion/'), 480), 0)
  assert.ok(bytes < 1_000_000, String(bytes))
})

test('Thumbnails and detail photos preserve originals', () => {
  for (const car of cars) {
    for (const path of car.gallery) {
      photo(path.replace('/tbank/', '/thumb/'), 260)
      if (optimized[path]) {
        const original = readFileSync('public/' + path)
        assert.ok(original.includes('VP8L'))
        assert.ok(photo(optimized[path], 1372) < original.length * .8)
      }
    }
  }
})

test('Every car has an embedded first frame for slow connections', async () => {
  const { default: previews } = await import('../src/carPreviews.json', { with: { type: 'json' } })
  for (const car of cars) {
    const file = Buffer.from(previews[car.id], 'base64')
    assert.equal(file.toString('ascii', 8, 12), 'WEBP')
  }
})
