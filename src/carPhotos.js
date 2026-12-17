import { useEffect, useState } from 'react'
import previews from './carPreviews.json'
import optimized from './optimizedPhotos.json'

const url = (path) => import.meta.env.BASE_URL + path
export const previewPhoto = (car) => 'data:image/webp;base64,' + previews[car.id]
export const motionPhoto = (car) => url(car.image.replace('cars/tbank/', 'cars/motion/'))
export const thumbnail = (path) => url(path.replace('cars/tbank/', 'cars/thumb/'))
export const detailPhoto = (path) => url(optimized[path] ?? path)
export const mainPhoto = (car) => detailPhoto(car.gallery[0] || car.heroImage || car.image)
export const originalPhoto = url

// Заставка, сцена подбора и галерея могут одновременно ждать один кадр.
const requests = new Map()
export function preloadPhoto(src, priority = 'auto') {
  const existing = requests.get(src)
  if (existing) {
    if (priority === 'high') existing.image.fetchPriority = 'high'
    return existing.promise
  }
  const image = new Image()
  image.fetchPriority = priority
  const request = { image, ready: false }
  requests.set(src, request)
  request.promise = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      image.src = src
      try {
        await image.decode()
        request.ready = true
        return src
      } catch {
        // Повторяем один раз. После второй ошибки остаётся предыдущий кадр.
      }
    }
    requests.delete(src)
    return null
  })()
  return request.promise
}

export const decodedPhoto = (src) => requests.get(src)?.ready ? src : null

export function usePhoto(src, priority = 'auto') {
  const [ready, setReady] = useState(null)
  useEffect(() => {
    if (!src) return
    let current = true
    preloadPhoto(src, priority).then((result) => {
      if (current) setReady(result)
    })
    return () => { current = false }
  }, [src, priority])
  return ready === src ? ready : decodedPhoto(src)
}
