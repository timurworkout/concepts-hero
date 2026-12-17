import { decodedPhoto, detailPhoto, mainPhoto, motionPhoto, originalPhoto, preloadPhoto, previewPhoto, thumbnail, usePhoto } from './carPhotos.js'
import MeetingMap from './MeetingMap.jsx'
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { selectCars, rankCars, carSummary, hasNumber, isAutomatic, savedCarIds, savedBookings } from './fleet.js'
import EntryIntro, { hasSeenEntryIntro } from './EntryIntro.jsx'
import { locations, locationGroups, cars, nb, rub, carDetails, rentTerms, cities, inCity, cityPrice, extras, plans, prefOptions, companions, promises, faq, addressHints } from './data.js'

const photoStyle = (src) => ({ backgroundImage: src ? `url("${src}")` : undefined })
const carPhoto = (car) => photoStyle(originalPhoto(car.image))

export const emptyQuery = {
  cityId: '', // город спрашиваем первым шагом формы
  locationId: '',
  mode: 'days', // 'hours' | 'days'
  dateFrom: '',
  timeFrom: '12:00',
  dateTo: '',
  timeTo: '12:00',
  start: 'now', // почасово: 'now' | 'HH:MM' сегодня
  hours: 4,
  planIds: [], // одна базовая цель + до двух local-уточнений
  companion: '', // с кем едем: two | family | friends
  prefs: [], // переключатели Э2
  extraIds: [], // допы живут в запросе — переживают смену машины
  address: '',
  returnMode: 'same', // 'same' — где забрал | 'point' — в нашей точке | 'free' — где удобно, как каршеринг
  returnId: '', // точка возврата; пусто — решу по дороге
}

// Хранилище браузера: избранное, вход, брони. Без него всё работает в памяти
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* приватный режим */ } }
// Место получения; для отеля и дома имя — введённый адрес
const isAddress = (l) => ['Отель', 'Адрес'].includes(l.type)
function findPlace(q) {
  const l = locations.find((x) => x.id === q.locationId)
  return l && isAddress(l) && q.address ? { ...l, name: `${cities[l.city].name}, ${q.address}` } : l
}
const union = (a, b) => [...new Set([...a, ...b])]

export default function App() {
  const [entryIntro, setEntryIntro] = useState(() => hasSeenEntryIntro() ? 'reveal' : 'scene')
  const finishEntryIntro = useCallback(() => setEntryIntro(null), [])
  useEffect(() => {
    if (!entryIntro) cars.forEach((car) => preloadPhoto(motionPhoto(car), 'low'))
  }, [entryIntro])
  const [query, setQuery] = useState(emptyQuery)
  const [screen, setScreen] = useState('e1') // 'e1' | 'e2' | 'e3' | 'final' | 'bookings'
  const [picking, setPicking] = useState(false) // заставка подбора поверх Э2
  const [pickedCarId, setPickedCarId] = useState(null)
  const [cameFrom, setCameFrom] = useState('e1') // откуда открыли Э3
  const [user, setUser] = useState(() => load('user', null))
  const [favs, setFavs] = useState(() => savedCarIds(
    user ? load('accounts', {})[user.phone]?.favs : load('onmove.guestFavs', [])
  ))
  const [sheet, setSheet] = useState(null) // 'favs' | 'login' | 'login-book' | { picker: группа }
  const [booking, setBooking] = useState(null) // бронь, которую показывает финал
  const [bookingMotion, setBookingMotion] = useState(false)
  const [, bump] = useState(0) // брони читаются из хранилища — перерисовка после изменения
  const afterLogin = useRef(null)
  const bookingInProgress = useRef(false)
  const transitionSource = useRef(null)

  // instant: у html плавный скролл, и недоехавший скролл сдвигает фото, на которое садится перелёт
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }) }, [screen, pickedCarId])

  useLayoutEffect(() => {
    const from = transitionSource.current
    if (!from) return
    transitionSource.current = null
    window.scrollTo({ top: 0, behavior: 'instant' })
    const target = screen === 'e3'
      ? [...document.querySelectorAll('.e3 .book-tile-car img')].find((el) => el.getClientRects().length > 0)
      : screen === 'e2' ? document.querySelector('.e2 .pick-photo') : null
    const drop = () => { from.fly?.el.remove(); from.veil?.remove(); from.frame?.remove() }
    if (!target) { drop(); return }
    const to = target.getBoundingClientRect()
    const differentCar = screen === 'e2' && from.carId && target.dataset.car !== from.carId
    if (reducedMotion() || differentCar || !from.rect.width || !to.width) {
      drop()
      const fade = target.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200 })
      return () => fade.cancel()
    }
    // Э2 → Э3: фото уже взято в кадр по центру (captureToExtras) — уменьшаем его в «Твою машину», вуаль уходит
    const fly = from.fly ?? flyPhoto(from.rect, from.image)
    from.fly = fly // drop() убирает и копию, созданную здесь, — иначе она остаётся поверх Э2
    const previousVisibility = target.style.visibility
    target.style.visibility = 'hidden'
    const toE3 = screen === 'e3'
    from.frame?.hide()
    from.veil?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, delay: 150, easing: 'ease-out', fill: 'forwards' }).finished.then(() => from.veil.remove(), () => {})
    const move = fly.move(from.rect, to, toE3 ? 550 : 350, 16, toE3 ? 12 : 16)
    const content = toE3 ? document.querySelector('.e3 .e3-main') : null
    const reveal = content?.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 450, delay: 180, easing: 'ease-out' })
    const cleanup = () => { target.style.visibility = previousVisibility; drop() }
    move.then(cleanup, cleanup)
    return () => { reveal?.cancel(); cleanup() }
  }, [screen])

  // При входе гостевой список переходит в аккаунт.
  useEffect(() => {
    if (!user) return save('onmove.guestFavs', favs)
    const accounts = load('accounts', {})
    accounts[user.phone] = { bookings: [], ...accounts[user.phone], favs }
    save('accounts', accounts)
  }, [favs, user])

  const login = (u) => {
    const acc = load('accounts', {})[u.phone]
    setFavs((f) => savedCarIds(union(savedCarIds(acc?.favs), f)))
    save('onmove.guestFavs', [])
    setUser(u)
    save('user', u)
    setSheet(null)
    afterLogin.current?.(u)
    afterLogin.current = null
  }
  const logout = () => { setFavs([]); setUser(null); save('user', null); setScreen('e1') }
  const askLogin = (then, reason = 'login') => { afterLogin.current = then; setSheet(reason) }
  const toggleFav = (id) => setFavs((f) => (f.includes(id) ? f.filter((x) => x !== id) : [id, ...f]))

  const captureTransition = (next, carId) => {
    transitionSource.current = null
    window.scrollTo({ top: 0, behavior: 'instant' })
    const source = next === 'e3' ? document.querySelector('.e2 .pick-photo')
      : [...document.querySelectorAll('.e3 .book-tile-car img')].find((el) => el.getClientRects().length > 0)
    if (!source) return
    const rect = source.getBoundingClientRect()
    const image = source.tagName === 'IMG' ? `url("${source.currentSrc || source.src}")` : getComputedStyle(source).backgroundImage
    transitionSource.current = { rect, image, carId }
  }
  // «Дальше — допы»: всё вокруг фото гаснет, фото встаёт в центр и берётся в кадр, потом уходит на Э3
  const capturing = useRef(false)
  const captureToExtras = async (carId) => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    document.querySelectorAll('.extras-flying, .capture-veil, .vf-fly').forEach((n) => n.remove())
    const photo = document.querySelector('.e2 .pick-photo')
    if (!photo || reducedMotion()) return captureTransition('e3', carId)
    const rect = photo.getBoundingClientRect()
    const veil = document.createElement('div')
    veil.className = 'capture-veil'
    document.body.appendChild(veil)
    const fly = flyPhoto(rect, getComputedStyle(photo).backgroundImage)
    photo.style.visibility = 'hidden'
    await veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'forwards' }).finished
    const w = Math.min(innerWidth - 32, 760), h = w * rect.height / rect.width
    const mid = new DOMRect((innerWidth - w) / 2, (innerHeight - h) / 2, w, h)
    const frame = flyFrame('photo', 32)
    frame.to(lockRect(photo), 0, 0)
    const lock = new DOMRect(mid.left + w * .08, mid.top + h * .12, w * .84, h * .76)
    await Promise.all([fly.move(rect, mid, 400, 16, 16, 'cubic-bezier(.16, 1, .3, 1)'), frame.to(lock, 0, 400)])
    await frame.press(lock)
    photo.style.visibility = ''
    transitionSource.current = { rect: mid, fly, veil, frame, carId }
  }
  const openCar = async (id, from) => {
    if (capturing.current) return // повторное нажатие во время захвата
    if (from === 'e2' && screen === 'e2') { capturing.current = true; await captureToExtras(id); capturing.current = false }
    else transitionSource.current = null
    bookingInProgress.current = false; setPickedCarId(id); setCameFrom(from); setScreen('e3'); setSheet(null)
  }
  const returnToPicking = () => { captureTransition('e2', pickedCarId); setScreen('e2') }
  const home = () => { bookingInProgress.current = false; setBookingMotion(false); setQuery(emptyQuery); setScreen('e1') }
  const replayIntro = () => {
    bookingInProgress.current = false
    setBookingMotion(false)
    setScreen('e1')
    window.scrollTo({ top: 0, behavior: 'instant' })
    setEntryIntro('scene')
  }

  // Брони живут в аккаунте: бронировать и смотреть их можно только после входа
  const bookings = savedBookings(user ? load('accounts', {})[user.phone]?.bookings : [])
  const saveBookings = (phone, update) => {
    const accounts = load('accounts', {})
    const acc = accounts[phone] ?? { favs, bookings: [] }
    accounts[phone] = { ...acc, bookings: update(acc.bookings ?? []) }
    save('accounts', accounts)
    bump((n) => n + 1)
  }
  const book = (u) => {
    if (bookingInProgress.current) return
    bookingInProgress.current = true
    const b = { id: String(Date.now()).slice(-4), carId: pickedCarId, query, total: tripTotal(cars.find((c) => c.id === pickedCarId), query), createdAt: Date.now(), cancelled: false }
    saveBookings(u.phone, (list) => [b, ...list])
    setBooking(b)
    setBookingMotion(true)
    setScreen('final')
  }
  const updateBooking = (updated) => {
    saveBookings(user.phone, (list) => list.map((b) =>
      b.id === updated.id && b.createdAt === updated.createdAt ? updated : b))
    setBooking(updated)
  }
  const cancelBooking = (b) => updateBooking({ ...b, cancelled: true })
  const openBookings = () => (user ? setScreen('bookings') : askLogin(() => setScreen('bookings')))

  const fav = { favs, toggleFav }
  let page
  if (screen === 'final' && booking) page = <Final booking={booking} animate={bookingMotion} onSave={updateBooking} onCancel={cancelBooking} onHome={home} onBookings={openBookings} />
  else if (screen === 'bookings') page = (
    <Bookings bookings={bookings} onHome={home} onCancel={cancelBooking}
      onShow={(b) => { setBookingMotion(false); setBooking(b); setScreen('final') }}
      onRepeat={(b) => { setQuery({ ...b.query, dateFrom: '', dateTo: '' }); setScreen('e2') }} />
  )
  else if (screen === 'e3') page = (
    <E3 key={pickedCarId} query={query} setQuery={setQuery} carId={pickedCarId} cameFrom={cameFrom} fav={fav}
      onBack={() => cameFrom === 'e2' ? returnToPicking() : setScreen(cameFrom)} onPickOther={returnToPicking} openPicker={(g) => setSheet({ picker: g })}
      onBook={() => (user ? book(user) : askLogin(book, 'login-book'))} />
  )
  else if (screen === 'e2') page = (
    <E2 picking={picking} query={query} setQuery={setQuery} fav={fav} onBack={() => setScreen('e1')} onPick={(id) => openCar(id, 'e2')}
      openPicker={(g) => setSheet({ picker: g })} />
  )
  else page = (
    <Landing introDone={!entryIntro} query={query} setQuery={setQuery} onSubmit={() => { setScreen('e2'); setPicking(true) }} />
  )

  return (
    <>
      <Header dark={screen === 'e1'} user={user} favs={favs} onHome={home} onReplayIntro={replayIntro} onFavs={() => setSheet(sheet === 'favs' ? null : 'favs')}
        onLogin={() => askLogin(null)} onLogout={logout}
        bookingsCount={bookings.filter((b) => bookingStatus(b) === 'up').length} onBookings={openBookings} />
      {page}
      {entryIntro && <EntryIntro full={entryIntro === 'scene'} onDone={finishEntryIntro} />}
      {picking && screen === 'e2' && <Picking query={query} onDone={() => setPicking(false)} />}
      {sheet === 'favs' && <FavSheet query={query} fav={fav} user={user} onLogin={() => askLogin(() => setSheet('favs'))}
        onOpen={(id) => openCar(id, screen === 'e2' ? 'e2' : 'e1')} onClose={() => setSheet(null)} />}
      {(sheet === 'login' || sheet === 'login-book') && <LoginSheet forBooking={sheet === 'login-book'} onLogin={login} onClose={() => setSheet(null)} />}
      {sheet?.picker && <PlacePicker query={query} group={sheet.picker} onClose={() => setSheet(null)}
        onPick={(l, address = '') => { setQuery((q) => ({ ...q, locationId: l.id, cityId: l.city, address })); setSheet(null) }} />}
    </>
  )
}

/* ---------- Шапка, избранное, вход ---------- */

export function Header({ dark, user, favs, onHome, onReplayIntro, onFavs, onLogin, onLogout, bookingsCount, onBookings }) {
  const [menu, setMenu] = useState(false)
  const menuRef = useRef(null)
  const pendingHome = useRef(null)
  useEffect(() => () => clearTimeout(pendingHome.current), [])
  // Первый клик не должен сбросить поездку до второго нажатия.
  const clickLogo = (event) => {
    clearTimeout(pendingHome.current)
    if (!onReplayIntro || event.detail === 0) {
      pendingHome.current = null
      return onHome()
    }
    if (pendingHome.current !== null) {
      pendingHome.current = null
      return onReplayIntro()
    }
    pendingHome.current = setTimeout(() => {
      pendingHome.current = null
      onHome()
    }, 350)
  }
  // Сердце в шапке подпрыгивает, когда в избранном прибавилось
  const favHeart = useRef(null)
  const favCount = useRef(favs.length)
  useEffect(() => {
    if (favs.length > favCount.current) replay(favHeart.current, 'bump')
    favCount.current = favs.length
  }, [favs.length])
  // Меню профиля закрывается кликом мимо и по Esc
  useEffect(() => {
    if (!menu) return
    const onClick = (e) => !menuRef.current?.contains(e.target) && setMenu(false)
    const onKey = (e) => e.key === 'Escape' && setMenu(false)
    document.addEventListener('mousedown', onClick)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onClick); window.removeEventListener('keydown', onKey) }
  }, [menu])
  return (
    <header className={`header ${dark ? 'header-dark' : ''}`}>
      <button className="logo" style={{ touchAction: 'manipulation' }} onClick={clickLogo} aria-label="ON MOVE — на главную">
        <LogoMark />
      </button>
      <nav className="header-nav">
        {bookingsCount > 0 && (
          <button className="header-btn" onClick={onBookings} aria-label={`Бронирования: ${bookingsCount}`}>
            <svg className="booking-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="15" rx="2" /><path d="M8 3.5v4M16 3.5v4M4 10h16M8 14h3M8 17h6" /></svg>
            <span className="header-label">Бронирования</span>
          </button>
        )}
        <button ref={favHeart} className="header-btn" onClick={onFavs} aria-label={`Избранное: ${favs.length}`}>
          <Heart on={favs.length > 0} />
          <span className="header-label">Избранное</span>
        </button>
        <div className="account" ref={menuRef}>
          <button className="header-btn" onClick={user ? () => setMenu(!menu) : onLogin} aria-label="Профиль" aria-expanded={user ? menu : undefined}>
            <svg className="profile-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></svg>
            <span className="header-label">Профиль</span>
          </button>
          {user && menu && (
            <div className="account-menu">
              <div className="account-who"><span className="muted">Ты в&nbsp;аккаунте</span><b>{user.phone}</b></div>
              <button className="account-item" onClick={() => { setMenu(false); onBookings() }}>Бронирования<span className="muted">{bookingsCount}</span></button>
              <button className="account-item account-out" onClick={() => { setMenu(false); onLogout() }}>Выйти</button>
            </div>
          )}
        </div>
      </nav>
    </header>
  )
}

// Перезапускает CSS-анимацию: снимаем класс, форсим reflow, ставим снова
const replay = (el, cls) => {
  if (!el) return
  el.classList.remove(cls)
  void el.getBoundingClientRect()
  el.classList.add(cls)
}

// Подложка переключателя переезжает под активную кнопку
function usePill(ref, active) {
  useEffect(() => {
    const root = ref.current
    const place = () => {
      const b = root?.querySelector('button.active')
      if (!b) return
      root.classList.add('pill')
      root.style.setProperty('--pill-x', `${b.offsetLeft}px`)
      root.style.setProperty('--pill-w', `${b.offsetWidth}px`)
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [ref, active])
}

// Кнопка «оживает», когда из неактивной становится активной
function useWake(ref, disabled) {
  const was = useRef(disabled)
  useEffect(() => {
    if (was.current && !disabled) replay(ref.current, 'ready')
    was.current = disabled
  }, [ref, disabled])
}

// Число досчитывается от прошлого значения (или от start при появлении) до нового
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
function useCountUp(value, start = value, ms = 400) {
  const [shown, setShown] = useState(start)
  const from = useRef(start)
  useEffect(() => {
    if (reducedMotion() || from.current === value) { from.current = value; setShown(value); return }
    const a = from.current, t0 = performance.now()
    let raf
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms)
      const v = Math.round(a + (value - a) * (1 - (1 - k) ** 3))
      from.current = v
      setShown(v)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return shown
}

// Первое число в строке досчитывается с нуля: «мест +2», «+1 200 ₽ за поездку»
function CountText({ text }) {
  const m = text.match(/\d[\d\s\u00a0\u202f]*\d|\d/)
  const target = m ? Number(m[0].replace(/\D/g, '')) : 0
  const n = useCountUp(target, 0)
  if (!m) return text
  const out = target >= 1000 ? n.toLocaleString('ru-RU') : String(n)
  return <>{text.slice(0, m.index)}{out}{text.slice(m.index + m[0].length)}</>
}

function CountNum({ value }) {
  return useCountUp(value)
}

// Заливка чипа расходится от точки нажатия
const rippleAt = (e) => {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--x', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--y', `${e.clientY - r.top}px`)
}

function Heart({ on }) {
  return (
    <svg className={`heart ${on ? 'on' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" />
    </svg>
  )
}

export function FavToggle({ id, fav, className = '' }) {
  const on = fav.favs.includes(id)
  const toggle = (e) => {
    e.stopPropagation()
    e.currentTarget.classList.remove('pop', 'deflate')
    replay(e.currentTarget, on ? 'deflate' : 'pop')
    fav.toggleFav(id)
  }
  return (
    <button type="button" className={`fav-toggle ${className}`} aria-pressed={on} aria-label={on ? 'Убрать из избранного' : 'В избранное'}
      onClick={toggle}>
      <Heart on={on} />
    </button>
  )
}

const focusable = 'button:not(:disabled), input:not(:disabled), select, textarea, [href], [tabindex]:not([tabindex="-1"])'

// Карточка-кнопка на div открывается по Enter и пробелу, как настоящая кнопка
const onActivateKey = (e, go) => {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
  e.preventDefault()
  go()
}

// Стрелки и шевроны — иконкой, а не символом шрифта
export function Arrow({ dir = 'right', chevron = false }) {
  const d = chevron ? 'M9 5l7 7-7 7' : 'M4 12h16M14 6l6 6-6 6'
  return (
    <svg className={`arrow-icon ${dir === 'left' ? 'arrow-left' : ''}`} viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
  )
}

// add — раскрыть (поворот 45° при открытии), clear — закрыть/стереть, open — перейти; назад/вперёд по экранам — Arrow
export function ActionIcon({ kind = 'open' }) {
  const d = { add: 'M10 3v14M3 10h14', open: 'M5 15 15 5M5 5h10v10', clear: 'M5 5l10 10M15 5 5 15' }[kind]
  return <svg className="arrival-icon" viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>
}

// Видоискатель: одна рамка из четырёх уголков на группу. Переезжает за курсором, как точка автофокуса;
// при нажатии дожимается, в точке нажатия — кружок фокуса. Пункты группы — [data-vf-item],
// рамка ложится на [data-vf-target] внутри пункта или на сам пункт. Только transform и opacity.
const vfKinds = {
  card: { pad: 6, from: 8, press: -4, arm: 18 },    // снаружи карточки
  photo: { pad: -14, from: 8, press: -4, arm: 22 }, // внутри фото, светлая
}

function attachViewfinder(group, kind) {
  const k = vfKinds[kind]
  const vf = document.createElement('div')
  vf.className = `vf vf-${kind}`
  vf.setAttribute('aria-hidden', 'true')
  vf.style.setProperty('--arm', `${k.arm}px`)
  vf.innerHTML = '<i></i><i></i><i></i><i></i>'
  group.append(vf)
  const corners = [...vf.children]
  let cur = null
  let pressing = false

  const rectOf = (item) => {
    const g = group.getBoundingClientRect(), r = (item.querySelector('[data-vf-target]') ?? item).getBoundingClientRect()
    return { x: r.left - g.left, y: r.top - g.top, w: r.width, h: r.height }
  }
  const place = (r, pad) => {
    const a = k.arm, right = r.x + r.w + pad - a, bottom = r.y + r.h + pad - a
    const pts = [[r.x - pad, r.y - pad], [right, r.y - pad], [right, bottom], [r.x - pad, bottom]]
    corners.forEach((c, i) => { c.style.transform = `translate(${pts[i][0]}px, ${pts[i][1]}px)` })
  }
  const snap = (fn) => { vf.classList.add('vf-instant'); fn(); void vf.offsetWidth; vf.classList.remove('vf-instant') }
  const hot = (item) => {
    group.querySelectorAll('[data-vf-hot]').forEach((n) => n.removeAttribute('data-vf-hot'))
    item?.setAttribute('data-vf-hot', '')
  }

  const show = (item) => {
    if (item === cur) return
    const visible = cur?.isConnected && vf.classList.contains('vf-on')
    cur = item
    hot(item)
    vf.classList.remove('vf-press')
    const r = rectOf(item)
    if (reducedMotion()) { snap(() => place(r, k.pad)); vf.classList.add('vf-on'); return }
    if (visible) { vf.classList.remove('vf-converge'); place(r, k.pad); return }
    // Появление: уголки снаружи сходятся к цели
    vf.classList.remove('vf-on')
    snap(() => place(r, k.pad + k.from))
    vf.classList.add('vf-converge', 'vf-on')
    place(r, k.pad)
  }
  const hide = () => { cur = null; hot(null); vf.classList.remove('vf-on') }

  const itemOf = (e) => { const item = e.target.closest?.('[data-vf-item]'); return item && group.contains(item) ? item : null }
  const onOver = (e) => { const item = itemOf(e); if (item && e.pointerType === 'mouse') show(item) }
  const onLeave = (e) => { if (e.pointerType === 'mouse' && !group.contains(document.activeElement)) hide() }
  const onFocusIn = (e) => { const item = itemOf(e); if (item?.matches(':focus-visible')) show(item) }
  const onFocusOut = (e) => { if (!group.contains(e.relatedTarget) && !group.matches(':hover')) hide() }
  const onDown = (e) => {
    const item = itemOf(e)
    if (!item) return
    show(item)
    if (reducedMotion()) return
    pressing = true
    vf.classList.add('vf-press')
    place(rectOf(item), k.pad + k.press)
    ring(e)
  }
  const onUp = () => {
    if (!pressing) return
    pressing = false
    vf.classList.remove('vf-press')
    if (cur?.isConnected) place(rectOf(cur), k.pad)
    else hide()
  }
  const onResize = () => { if (cur?.isConnected) snap(() => place(rectOf(cur), k.pad)) }
  // Кружок фокуса с четырьмя рисками; переход по клику его не ждёт
  const ring = (e) => {
    const g = group.getBoundingClientRect()
    const el = document.createElement('div')
    el.className = `vf-ring vf-${kind}`
    el.setAttribute('aria-hidden', 'true')
    el.style.left = `${e.clientX - g.left}px`
    el.style.top = `${e.clientY - g.top}px`
    el.innerHTML = '<svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="6"/><path d="M14 2v5M14 21v5M2 14h5M21 14h5"/></svg>'
    group.append(el)
    el.animate([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: .45 }, { transform: 'scale(1)', opacity: 0 }],
      { duration: 400, easing: 'cubic-bezier(.16, 1, .3, 1)' }).onfinish = () => el.remove()
  }

  group.addEventListener('pointerover', onOver)
  group.addEventListener('pointerleave', onLeave)
  group.addEventListener('focusin', onFocusIn)
  group.addEventListener('focusout', onFocusOut)
  group.addEventListener('pointerdown', onDown)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('resize', onResize)
  return () => {
    group.removeEventListener('pointerover', onOver)
    group.removeEventListener('pointerleave', onLeave)
    group.removeEventListener('focusin', onFocusIn)
    group.removeEventListener('focusout', onFocusOut)
    group.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('resize', onResize)
    vf.remove()
  }
}

// Рамка для сцен-перелётов: те же уголки, но поверх всего экрана и на WAAPI, чтобы лететь за фото.
// to() сводит рамку к прямоугольнику экрана, pad > 0 — неплотно; press() — дожим.
function flyFrame(kind, armSize = vfKinds[kind].arm) {
  let arm = armSize
  const vf = document.createElement('div')
  vf.className = `vf vf-${kind} vf-fly vf-on`
  vf.setAttribute('aria-hidden', 'true')
  vf.style.setProperty('--arm', `${arm}px`)
  vf.innerHTML = '<i></i><i></i><i></i><i></i>'
  document.body.append(vf)
  const corners = [...vf.children]
  const at = (r, pad) => {
    const right = r.right + pad - arm, bottom = r.bottom + pad - arm
    return [[r.left - pad, r.top - pad], [right, r.top - pad], [right, bottom], [r.left - pad, bottom]]
  }
  const to = (r, pad = 0, ms = 200, easing = 'cubic-bezier(.16, 1, .3, 1)') => Promise.all(at(r, pad).map((p, i) =>
    corners[i].animate([{ transform: `translate(${p[0]}px, ${p[1]}px)` }], { duration: reducedMotion() ? 0 : ms, easing, fill: 'forwards' }).finished))
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  return {
    to,
    press: async (r, pad = 0) => { await to(r, pad - 4, 100); await to(r, pad, 100) },
    hide: async (ms = 120) => { await vf.animate([{ opacity: 0 }], { duration: ms, fill: 'forwards' }).finished; vf.remove() },
    remove: () => vf.remove(),
    wait,
    // Рамка поиска на подборе становится рамкой фокуса на фото: светлая, крупнее
    retarget: (next, size = vfKinds[next].arm) => { vf.classList.replace(`vf-${kind}`, `vf-${next}`); kind = next; arm = size; vf.style.setProperty('--arm', `${size}px`) },
  }
}

// Уголки FocusLock стоят на inset 12% 8% фото — рамка сцены садится ровно туда
const lockRect = (photo) => {
  const r = photo.getBoundingClientRect(), x = r.width * .08, y = r.height * .12
  return new DOMRect(r.left + x, r.top + y, r.width - 2 * x, r.height - 2 * y)
}

// Летящая копия фото. Скругление держим в пикселях экрана: при scale радиус делим на масштаб по каждой оси
function flyPhoto(rect, image, { contain = false } = {}) {
  const el = document.createElement('div')
  el.className = `extras-flying ${contain ? 'is-contain' : ''}`
  Object.assign(el.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, backgroundImage: image })
  document.body.appendChild(el)
  const frame = (r, radius) => {
    const sx = r.width / rect.width, sy = r.height / rect.height
    return { transform: `translate(${r.left - rect.left}px, ${r.top - rect.top}px) scale(${sx}, ${sy})`, borderRadius: `${radius / sx}px / ${radius / sy}px` }
  }
  return {
    el,
    move: (from, to, ms, r0 = 16, r1 = 16, easing = 'cubic-bezier(.22,1,.36,1)') =>
      el.animate([frame(from, r0), frame(to, r1)], { duration: reducedMotion() ? 0 : ms, easing, fill: 'forwards' }).finished,
  }
}

const useViewfinder = (kind) => useCallback((group) => group ? attachViewfinder(group, kind) : undefined, [kind])

// Строчные «on move», move в рамке видоискателя; на наведении уголки расходятся и сводятся
export function LogoMark() {
  return <><span className="logo-on">on</span><span className="logo-move"><i /><i /><i /><i />move</span></>
}

// Выбранная машина на Э2 берётся в фокус: большие уголки съезжаются издалека, загорается REC.
// Ключ — id машины, поэтому сцена повторяется при каждой смене.
// still — рамку уже привела сцена (подбор, смена машины): уголки стоят, REC мигает сразу
function FocusLock({ still }) {
  return <div className={`vf-lock ${still ? 'is-still' : ''}`} aria-hidden="true"><i /><i /><i /><i /><span className="vf-rec">Rec</span></div>
}

// Ячейка поездки на Э2 и Э3: отдельный блок, иконка слева, справа «+» — пусто, «↗» — изменить
export function TripTile({ icon, img, label, value, empty, warn, onClick }) {
  const Tile = onClick ? 'button' : 'div'
  return (
    <Tile type={onClick ? 'button' : undefined} className={`book-tile ${img ? 'book-tile-car' : ''} ${warn ? 'book-tile-warn' : ''}`} onClick={onClick}>
      {img ? <img src={img} alt="" /> : <PlaceIcon type={icon} />}
      <span className="cell-text"><span className="cell-label">{label}</span>{empty ? <span className="muted">{empty}</span> : value}</span>
      {onClick && <ActionIcon kind={empty ? 'add' : 'open'} />}
    </Tile>
  )
}

function Sheet({ className = '', onClose, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') return onClose()
      if (e.key !== 'Tab') return
      // Tab ходит по кругу внутри поп-апа и не уходит на страницу под ним
      const items = [...ref.current.querySelectorAll(focusable)]
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // Фокус переходит в поп-ап, а после закрытия возвращается туда, откуда его открыли
  useEffect(() => {
    const opener = document.activeElement
    if (!ref.current.contains(document.activeElement)) ref.current.querySelector(focusable)?.focus()
    return () => opener?.focus?.()
  }, [])
  // Пока открыт поп-ап, страница под ним не скроллится
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return createPortal(
    <div className="overlay" onClick={onClose}>
      <div ref={ref} className={`sheet ${className}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>{children}</div>
    </div>,
    document.body
  )
}

function FavSheet({ query, fav, user, onLogin, onOpen, onClose }) {
  const list = fav.favs.map((id) => cars.find((c) => c.id === id)).filter(Boolean)
  return (
    <Sheet className="sheet-top" onClose={onClose}>
      <div className="sheet-head">
        <h2>Избранное</h2>
        <button className="icon-btn" aria-label="Закрыть" onClick={onClose}><ActionIcon kind="clear" /></button>
      </div>
      {list.length === 0 ? (
        <p className="muted">Пока пусто. Жми сердечко на машине — она подождёт здесь.</p>
      ) : (
        <div className="fav-list">
          {list.map((c) => (
            <div key={c.id} className="fav-card" role="button" tabIndex={0} onClick={() => onOpen(c.id)}
              onKeyDown={(e) => onActivateKey(e, () => onOpen(c.id))}>
              <div className="fav-photo photo-car" style={carPhoto(c)}><FavToggle id={c.id} fav={fav} /></div>
              <div className="card-title">{c.model}</div>
              <div className="muted">{[c.drive && `${c.drive} привод`, c.gearbox, c.seats && `${c.seats} мест`].filter(Boolean).join(' · ')}</div>
              <div className="price">{queryReady(query) ? `${rub(rentPrice(c, query))} за ${unitsText(query)}` : `${rub(c.pricePerDay)} / сутки`}</div>
            </div>
          ))}
        </div>
      )}
      {!user && list.length > 0 && (
        <p className="muted fav-note">Сохранено только в этом браузере. <button className="link" onClick={onLogin}>Войди</button>, чтобы не потерять.</p>
      )}
    </Sheet>
  )
}

export function LoginSheet({ forBooking, onLogin, onClose }) {
  return (
    <Sheet className="sheet-center" onClose={onClose}>
      <div className="sheet-head">
        <h2>{forBooking ? 'Войди, чтобы забронировать' : 'Вход'}</h2>
        <button className="icon-btn" aria-label="Закрыть" onClick={onClose}><ActionIcon kind="clear" /></button>
      </div>
      <p className="muted">{forBooking
        ? 'Бронь привяжем к номеру — по нему пришлём SMS и покажем её в «Бронированиях».'
        : 'Чтобы видеть свои бронирования и сохранить избранное. Подбирать машину можно и без входа.'}</p>
      <Login onLogin={onLogin} />
    </Sheet>
  )
}

/* ---------- Выбор места ---------- */

// Линейные иконки точек: штрих в тон тексту
const placeIcons = {
  'Аэропорт': <path d="M10.5 3.5c0-.8.7-1.5 1.5-1.5s1.5.7 1.5 1.5V9l7.5 4.5v2l-7.5-2.3v4.5l2.5 1.8v1.5L12 20l-4 1v-1.5l2.5-1.8v-4.5L3 15.5v-2L10.5 9z" />,
  'Вокзал': <><rect x="5" y="3" width="14" height="13" rx="3" /><path d="M5 10h14M9 13h.01M15 13h.01M8 16l-2 4M16 16l2 4M7 19h10" /></>,
  'Отель': <><path d="M3 19V5M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6" /><circle cx="7" cy="11" r="2" /></>,
  'Парковка': <><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M10 17V7h3a3 3 0 0 1 0 6h-3" /></>,
  'Адрес': <><path d="M4 11l8-7 8 7" /><path d="M6 9.5V20h12V9.5M10 20v-5h4v5" /></>,
  'Город': <><path d="M3 21h18M5 21V8l6-3v16M11 21V10h8v11" /><path d="M8 10h.01M8 14h.01M15 14h.01M15 17h.01" /></>,
  'Цель': <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  'Возврат': <path d="M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4" />,
  'Даты': <><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
}

function PlaceIcon({ type }) {
  return (
    <svg className="place-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {placeIcons[type]}
    </svg>
  )
}

export function PlacePicker({ query, group, onPick, onLater, onClose, onBack, localOnly = false }) {
  const [cityId, setCityId] = useState(query.cityId || Object.keys(cities)[0])
  const [text, setText] = useState('')
  const groupRefs = useRef({})
  const inputRef = useRef(null)

  useEffect(() => {
    if (group && group !== 'all') groupRefs.current[group]?.scrollIntoView({ block: 'start' })
  }, [group])

  const t = text.trim().toLowerCase()
  const plain = (x) => x.replace(/\u00a0/g, ' ').toLowerCase() // в данных неразрывные пробелы
  const points = locations.filter((l) => !isAddress(l) && (!localOnly || l.city === cityId))
  const items = t ? points.filter((l) => plain(`${l.name} ${cities[l.city].name}`).includes(t)) : points.filter((l) => l.city === cityId)
  const addrPlace = locations.find((l) => l.city === cityId && l.type === 'Адрес') ?? locations.find((l) => l.city === cityId && isAddress(l))
  const hints = (addressHints[cityId] ?? []).filter((a) => plain(a).includes(t))
  const addrs = t ? (hints.length ? hints : [text.trim()]) : []

  return (
    <Sheet className="sheet-full sheet-modal" onClose={onClose}>
      <div className="picker-head">
        <button className="icon-btn" aria-label="Назад" onClick={onBack ?? onClose}><Arrow dir="left" /></button>
        <h2>Куда привезти машину?</h2>
      </div>
      <input ref={inputRef} className="picker-search" autoFocus placeholder={onBack ? 'Аэропорт, вокзал или адрес' : 'Аэропорт, вокзал или адрес отеля / дома'} value={text} onChange={(e) => setText(e.target.value)} />
      {onBack ? (
        <div className="picker-city"><b>{cities[cityId].name}</b> · Привезём бесплатно</div>
      ) : <>
        <div className="picker-city">Привезём хоть к трапу, хоть к подъезду. Бесплатно</div>
        {!t && <div className="picker-city">Город: <b>{cities[cityId].name}</b></div>}
      </>}
      <div className={onBack ? 'picker-list picker-compact' : 'picker-list'}>
        {locationGroups.map((g) => {
          const list = items.filter((l) => l.type === g.type)
          if (!list.length) return null
          return (
            <div key={g.type} ref={(el) => { groupRefs.current[g.type] = el }}>
              <div className={`picker-group ${group === g.type ? 'active' : ''}`}>{g.label}</div>
              {list.map((l) => (
                <button key={l.id} className="picker-item" onClick={() => onPick(l)}>
                  <span className="picker-icon"><PlaceIcon type={g.type} /></span>
                  <span>{l.name}{t && <span className="muted"> · {cities[l.city].name}</span>}
                    <span className="picker-meet">{l.meet}</span></span>
                </button>
              ))}
            </div>
          )
        })}
        <div>
          <div className="picker-group">{t ? `Адреса · ${cities[cityId].name}` : 'Отель или дом'}</div>
          {t ? addrs.map((a) => (
            <button key={a} className="picker-item" onClick={() => onPick(addrPlace, a)}>
              <span className="picker-icon"><PlaceIcon type="Адрес" /></span>
              <span>{a}<span className="picker-meet">Привезём к подъезду или к дверям отеля</span></span>
            </button>
          )) : (
            <button className="picker-item" onClick={() => inputRef.current?.focus()}>
              <span className="picker-icon"><PlaceIcon type="Адрес" /></span>
              <span>Введи адрес<span className="picker-meet">Начни с улицы или названия отеля</span></span>
            </button>
          )}
        </div>
        {onLater && !t && (
          <button className="picker-item" onClick={onLater}>
            <span className="picker-icon"><PlaceIcon type="Даты" /></span>
            <span>Решу позже<span className="picker-meet">Выберешь на подборе, когда увидишь машину</span></span>
          </button>
        )}
        {!localOnly && <div ref={(el) => { groupRefs.current.cities = el }}>
          <div className="picker-group">Россия</div>
          {Object.entries(cities).filter(([id]) => id !== cityId || t).map(([id, c]) => (
            <button key={id} className="picker-item" onClick={() => { setCityId(id); setText('') }}>
              <span className="picker-icon"><PlaceIcon type="Город" /></span><span>{c.name}</span>
            </button>
          ))}
        </div>}
      </div>
    </Sheet>
  )
}

// Мобилка, первый шаг визарда: только город — точки выдачи следующей шторкой
function CityPicker({ onPick, onClose }) {
  return (
    <Sheet className="sheet-full sheet-modal" onClose={onClose}>
      <div className="picker-head">
        <button className="icon-btn" aria-label="Назад" onClick={onClose}><Arrow dir="left" /></button>
        <h2>Куда едешь?</h2>
      </div>
      <div className="picker-list">
        {Object.entries(cities).map(([id, c]) => (
          <button key={id} className="picker-item" onClick={() => onPick(id)}>
            <span className="picker-icon"><PlaceIcon type="Город" /></span>
            <span>{c.name}<span className="picker-meet">{cityHints[id]}</span></span>
          </button>
        ))}
      </div>
    </Sheet>
  )
}

/* ---------- Срок и цена ---------- */

const dayMs = 24 * 60 * 60 * 1000

function rentDays(q) {
  if (!q.dateFrom || !q.dateTo) return 1
  const from = new Date(`${q.dateFrom}T${q.timeFrom || '00:00'}`)
  const to = new Date(`${q.dateTo}T${q.timeTo || '00:00'}`)
  return Math.max(1, Math.ceil((to - from) / dayMs))
}

const isNow = (q) => q.mode === 'hours' && q.start === 'now'
const rentUnits = (q) => (q.mode === 'hours' ? { n: q.hours, unit: 'ч' } : { n: rentDays(q), unit: 'сут.' })
const unitsText = (q) => { const u = rentUnits(q); return `${u.n} ${u.unit}` }
const rentPrice = (car, q) => (q.mode === 'hours' ? car.pricePerHour * q.hours : car.pricePerDay * rentDays(q))
// Допы за сутки в почасовой аренде считаем как одни сутки
const extraCost = (x, q) => (x.per === 'day' ? x.price * (q.mode === 'hours' ? 1 : rentDays(q)) : x.price)
export const tripTotal = (car, q) => rentPrice(car, q) + extras.filter((x) => q.extraIds.includes(x.id)).reduce((s, x) => s + extraCost(x, q), 0)

const fmtDate = (d) => new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })

function whenText(q) {
  if (q.mode === 'hours') return `${q.start === 'now' ? 'сейчас' : `сегодня с ${q.start}`}, на ${q.hours} ч`
  return q.dateFrom && q.dateTo ? `${fmtDate(q.dateFrom)} ${q.timeFrom} — ${fmtDate(q.dateTo)} ${q.timeTo}` : 'даты не выбраны'
}

// Точки сервиса в городе — туда можно вернуть машину без доплаты
const servicePoints = (cityId) => locations.filter((l) => l.city === cityId && ['Аэропорт', 'Вокзал'].includes(l.type))
function returnText(q) {
  if (q.returnMode === 'free') return 'Где удобно, в зоне города'
  if (q.returnMode === 'point') return locations.find((l) => l.id === q.returnId)?.name ?? 'В любой нашей точке'
  return 'Где забрали'
}

function summary(q) {
  const loc = findPlace(q)
  return `${loc ? loc.name : 'Где заберёшь?'} · ${whenText(q)}`
}

const queryReady = (q) => q.locationId && (q.mode === 'hours' || (q.dateFrom && q.dateTo && q.dateTo >= q.dateFrom))

const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

// 'ok' | 'sold' — разобрали везде | 'place' — нет в этой точке
function availability(car, locationId) {
  if (car.stock === 0) return 'sold'
  if (carDetails[car.id].unavailableAt.includes(locationId)) return 'place'
  return 'ok'
}

// Ближайшие получасовые слоты сегодня — для почасовой аренды
function hourSlots() {
  const d = new Date()
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0)
  return Array.from({ length: 10 }, (_, i) => {
    const t = new Date(d.getTime() + i * 30 * 60 * 1000)
    return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`
  })
}

/* ---------- Подбор ---------- */

const cityPlans = (cityId) => plans.filter((p) => (p.city ? p.city === cityId : !p.cities || p.cities.includes(cityId)))

// Одна базовая цель (взаимоисключающие) + до двух уточнений «куда»
function togglePlanIds(ids, id) {
  const byId = (x) => plans.find((p) => p.id === x)
  const isLocal = (x) => byId(x)?.local
  // снимаем цель — уходят и её подсказки
  if (ids.includes(id)) return ids.filter((x) => x !== id && byId(x)?.goal !== id)
  if (!isLocal(id)) return [...ids.filter((x) => isLocal(x) && (!byId(x).goal || byId(x).goal === id)), id]
  const places = ids.filter(isLocal)
  const drop = places.length >= 2 ? places[0] : null // третье уточнение вытесняет самое раннее
  const next = [...ids.filter((x) => x !== drop), id]
  // место с целью (горнолыжка → «В горы») включает свою цель
  const goal = byId(id).goal
  if (!goal || next.includes(goal)) return next
  return [...next.filter((x) => isLocal(x) && (!byId(x).goal || byId(x).goal === goal)), goal]
}

// Обязательные параметры → главная машина сценария → основная четвёрка → остальной парк.
function pickCar(q, prefs = q.prefs) {
  return selectCars({ ...q, prefs }, plans, prefOptions, companions,
    (c) => availability(c, q.locationId) === 'ok' && inCity(c, q.cityId))
}

// Что изменилось при смене машины: + лучше, − хуже
function carDiff(prev, cur, q) {
  const out = []
  const dp = tripTotal(cur, q) - tripTotal(prev, q)
  if (dp) out.push({ good: dp < 0, text: `${dp > 0 ? '+' : '−'}${rub(Math.abs(dp))} за поездку` })
  if (prev.drive && cur.drive && prev.drive !== cur.drive) out.push({ good: cur.drive === 'полный', text: `${cur.drive} привод` })
  if (prev.gearbox && cur.gearbox && prev.gearbox !== cur.gearbox) out.push({ good: isAutomatic(cur), text: cur.gearbox })
  const num = (a, b, label, unit) => { if (!hasNumber(a) || !hasNumber(b)) return; const d = b - a; if (d) out.push({ good: d > 0, text: `${label} ${d > 0 ? '+' : '−'}${Math.abs(d)}${unit}` }) }
  num(prev.seats, cur.seats, 'мест', '')
  num(prev.trunk, cur.trunk, 'багажник', ' л')
  num(prev.clearance, cur.clearance, 'клиренс', ' мм')
  return out
}

/* ---------- Форма «где и когда» ---------- */

function SearchForm({ ref, query, setQuery, onSubmit, openPicker, layout = 'stack', submitLabel = 'Подобрать машину', submitDisabled, params, children }) {
  const [errors, setErrors] = useState({})
  const [paramsOpen, setParamsOpen] = useState(false)
  const pillRef = useRef(null)
  const submitRef = useRef(null)
  usePill(pillRef, query.mode)
  useWake(submitRef, submitDisabled)
  const [returnOpen, setReturnOpen] = useState(false)
  const [datesOpen, setDatesOpen] = useState(false)
  const [hoursOpen, setHoursOpen] = useState(false)
  const location = findPlace(query)
  const set = (patch) => { setQuery((q) => ({ ...q, ...patch })); setErrors({}) }

  const submit = (e) => {
    e.preventDefault()
    const err = {}
    if (!query.locationId) err.location = 'Выбери, где забрать машину'
    if (query.mode === 'days' && (!query.dateFrom || !query.dateTo)) err.dates = 'Укажи даты'
    else if (query.mode === 'days' && query.dateTo < query.dateFrom) err.dates = 'Возврат раньше получения'
    setErrors(err)
    if (Object.keys(err).length === 0) onSubmit(query)
  }

  return (
    <form ref={ref} className={`search search-${layout}`} onSubmit={submit} noValidate>
      <div className="mode-toggle" role="tablist" ref={pillRef}>
        {[['hours', 'Почасово'], ['days', 'Посуточно']].map(([m, label]) => (
          <button key={m} type="button" role="tab" aria-selected={query.mode === m}
            className={query.mode === m ? 'active' : ''} onClick={() => set({ mode: m })}>{label}</button>
        ))}
      </div>

      <div className={`search-fields ${query.returnMode !== 'same' ? 'has-return' : ''}`}>
        <div className={`field field-where ${errors.location ? 'has-error' : ''}`}>
          <span className="field-label">Где заберёшь</span>
          <button type="button" className="field-btn" onClick={() => openPicker('all')}>
            {location ? location.name : <span className="placeholder">Аэропорт, вокзал или адрес</span>}
          </button>
          {errors.location && <div className="error">{errors.location}</div>}
        </div>

        {query.returnMode !== 'same' && (
          <div className="field">
            <span className="field-label">Где вернёшь</span>
            <button type="button" className="field-btn" onClick={() => setReturnOpen(true)}>{returnText(query)}</button>
          </div>
        )}

        {query.mode === 'days' ? (
          <>
            <div className={`field ${errors.dates ? 'has-error' : ''}`}>
              <span className="field-label">Заберёшь</span>
              <button type="button" className="field-btn" onClick={() => setDatesOpen(true)}>
                {query.dateFrom ? `${fmtDay(query.dateFrom)}, ${query.timeFrom}` : <span className="placeholder">Дата и время</span>}
              </button>
              {errors.dates && <div className="error">{errors.dates}</div>}
            </div>
            <div className={`field ${errors.dates ? 'has-error' : ''}`}>
              <span className="field-label">Вернёшь</span>
              <button type="button" className="field-btn" onClick={() => setDatesOpen(true)}>
                {query.dateTo ? `${fmtDay(query.dateTo)}, ${query.timeTo}` : <span className="placeholder">Дата и время</span>}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <span className="field-label">Начало</span>
              <button type="button" className="field-btn" onClick={() => setHoursOpen(true)}>
                {query.start === 'now' ? 'Сейчас' : `Сегодня, ${query.start}`}
              </button>
            </div>
            <div className="field">
              <span className="field-label">На сколько</span>
              <button type="button" className="field-btn" onClick={() => setHoursOpen(true)}>
                {query.hours} {plural(query.hours, 'час', 'часа', 'часов')}
              </button>
            </div>
          </>
        )}
        {params && (
          <div className="field">
            <span className="field-label">Параметры</span>
            <button type="button" className="field-btn" onClick={() => setParamsOpen(true)}>
              {paramsText(query) || <span className="placeholder">Куда, с кем, что важно</span>}
            </button>
          </div>
        )}
        {layout === 'row' && <button ref={submitRef} type="submit" className="btn-primary btn-accent" disabled={submitDisabled}>{submitLabel}</button>}
      </div>

      <label className="return-check">
        <input type="checkbox" checked={query.returnMode !== 'same'}
          onChange={(e) => (e.target.checked ? setReturnOpen(true) : set({ returnMode: 'same', returnId: '' }))} />
        Вернуть в другом месте
      </label>

      {children}
      {layout !== 'row' && <button ref={submitRef} type="submit" className="btn-primary" disabled={submitDisabled}>{submitLabel}</button>}
      {datesOpen && <DatePicker query={query} onApply={(patch) => { set(patch); setDatesOpen(false) }} onClose={() => setDatesOpen(false)} />}
      {returnOpen && <ReturnPicker query={query} onApply={(patch) => { set(patch); setReturnOpen(false) }} onClose={() => setReturnOpen(false)} />}
      {paramsOpen && <ParamsPicker query={query} onApply={(patch) => { set(patch); setParamsOpen(false) }} onClose={() => setParamsOpen(false)} />}
      {hoursOpen && <HoursPicker query={query} location={location} onApply={(patch) => { set(patch); setHoursOpen(false) }} onClose={() => setHoursOpen(false)} />}
    </form>
  )
}

/* ---------- Выбор дат ---------- */

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fmtDay = (iso) => new Date(`${iso}T00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })
const timeSlots = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

// Параметры поездки до подбора: цель, с кем, требования к авто
const paramsText = (q) => [
  ...plans.filter((p) => q.planIds.includes(p.id)).map((p) => ({ label: p.label, place: p.local })),
  companions.find((c) => c.id === q.companion),
  ...prefOptions.filter((o) => q.prefs.includes(o.id)),
].filter(Boolean).map((t, i) => (i && !t.place ? t.label.toLowerCase() : t.label)).join(' · ') // места — с заглавной

export function ParamsPicker({ query, onApply, onClose }) {
  const [planIds, setPlanIds] = useState(query.planIds)
  const [companion, setCompanion] = useState(query.companion)
  const [prefs, setPrefs] = useState(query.prefs)
  const chip = (on, label, onClick) => (
    <button key={label} type="button" className={`chip ${on ? 'active' : ''}`} onPointerDown={rippleAt} onClick={onClick}>{label}</button>
  )
  return (
    <Sheet className="sheet-dates" onClose={onClose}>
      <h2 className="dates-title">Расскажи про поездку</h2>
      <div className="dates-scroll">
        <p className="muted">Можно пропустить. Но если скажешь «в горы с детьми», подберём точнее.</p>
        <div className="chips-label">Еду</div>
        <div className="chips">{cityPlans(query.cityId).filter((p) => !p.local).map((p) => chip(planIds.includes(p.id), p.label, () => setPlanIds(togglePlanIds(planIds, p.id))))}</div>
        <div className="chips-label">С кем</div>
        <div className="chips">{companions.map((c) => chip(companion === c.id, c.label, () => setCompanion(companion === c.id ? '' : c.id)))}</div>
        <div className="chips-label">Важно</div>
        <div className="chips">{prefOptions.map((o) => chip(prefs.includes(o.id), o.label, () => setPrefs(prefs.includes(o.id) ? prefs.filter((x) => x !== o.id) : [...prefs, o.id])))}</div>
      </div>
      <div className="dates-foot">
        <button type="button" className="btn-secondary" onClick={() => { setPlanIds([]); setCompanion(''); setPrefs([]) }}>Сбросить</button>
        <button type="button" className="btn-primary" onClick={() => onApply({ planIds, companion, prefs })}>Готово</button>
      </div>
    </Sheet>
  )
}

export function ReturnPicker({ query, onApply, onClose }) {
  const [mode, setMode] = useState(query.returnMode)
  const [id, setId] = useState(query.returnId)
  const location = findPlace(query)
  const points = servicePoints(location?.city ?? query.cityId)
  const opt = (m, title, hint, free) => (
    <button key={m} type="button" className={`row-cell ${mode === m ? 'on' : ''}`} onClick={() => setMode(m)}>
      <span className="row-text">
        <span className="plan-label">{title}</span>
        <span className="plan-hint">{hint}</span>
        {free && <span className="return-free">Без доплаты</span>}
      </span>
      {mode === m && <span className="row-arrow">✓</span>}
    </button>
  )
  return (
    <Sheet className="sheet-dates" onClose={onClose}>
      <h2 className="dates-title">Где вернуть машину</h2>
      <div className="dates-scroll">
        {opt('same', 'Где забрали', location?.name ?? 'Там же, где заберёшь')}
        {opt('point', 'В нашей точке', points.map((l) => l.name).join(', '), true)}
        {mode === 'point' && (
          <div className="chips return-points">
            {[{ id: '', name: 'Решу по дороге' }, ...points].map((l) => (
              <button key={l.id} type="button" className={`chip ${id === l.id ? 'active' : ''}`} onClick={() => setId(l.id)}>{l.name}</button>
            ))}
          </div>
        )}
        {opt('free', 'Где удобно', 'Как в каршеринге: оставь на любой парковке в зоне города и заверши аренду в SMS', true)}
      </div>
      <div className="dates-foot">
        <button type="button" className="btn-secondary" onClick={onClose}>Отмена</button>
        <button type="button" className="btn-primary" onClick={() => onApply({ returnMode: mode, returnId: mode === 'point' ? id : '' })}>Готово</button>
      </div>
    </Sheet>
  )
}

export function HoursPicker({ query, location, onApply, onClose, scheduledOnly = false }) {
  const [start, setStart] = useState(query.start)
  const [hours, setHours] = useState(query.hours)
  const starts = hourSlots().map((t) => [t, t])
  if (!scheduledOnly) starts.unshift(['now', `Сейчас${location ? ` · за ${location.etaMin || 5} мин` : ''}`])

  return (
    <Sheet className="sheet-dates" onClose={onClose}>
      <h2 className="dates-title">Когда и на сколько</h2>
      <div className="dates-scroll">
        <div className="chips-label">На сколько</div>
        <div className="chips">
          {[2, 4, 8, 12].map((h) => (
            <button key={h} type="button" className={`chip ${hours === h ? 'active' : ''}`} onClick={() => setHours(h)}>
              {h} {plural(h, 'час', 'часа', 'часов')}
            </button>
          ))}
        </div>
        <div className="chips-label">Начало, сегодня</div>
        <div className="chips">
          {starts.map(([v, label]) => (
            <button key={v} type="button" className={`chip ${start === v ? 'active' : ''}`} onClick={() => setStart(v)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="dates-foot">
        <button type="button" className="btn-secondary" onClick={onClose}>Отмена</button>
        <button type="button" className="btn-primary" onClick={() => onApply({ start, hours })}>Готово</button>
      </div>
    </Sheet>
  )
}

// Своё поле времени вместо системного select: ячейка + выпадающий список слотов
function TimeSelect({ label, value, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' })
    const onClick = (e) => !ref.current?.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])
  return (
    <div className="dates-time" ref={ref}>
      <button type="button" className="time-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{label}</span>
        <b><span key={value} className="swap-in">{value}</span><svg className="city-chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4.5l4 4 4-4" /></svg></b>
      </button>
      {open && (
        <div className="time-pop" role="listbox">
          {timeSlots.map((t) => (
            <button key={t} type="button" role="option" aria-selected={t === value} className="city-option" onClick={() => { onChange(t); setOpen(false) }}>
              {t}{t === value && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function DatePicker({ query, onApply, onClose }) {
  const [from, setFrom] = useState(query.dateFrom)
  const [to, setTo] = useState(query.dateTo)
  const [timeFrom, setTimeFrom] = useState(query.timeFrom)
  const [timeTo, setTimeTo] = useState(query.timeTo)
  const today = isoDay(new Date())
  const now = new Date()
  const months = [0, 1, 2].map((i) => new Date(now.getFullYear(), now.getMonth() + i, 1))

  // Первый клик — начало, второй — конец; клик раньше начала начинает заново
  const pick = (d) => {
    if (!from || to || d < from) { setFrom(d); setTo('') } else setTo(d)
  }
  const days = from && to ? Math.round((new Date(to) - new Date(from)) / 864e5) : 0

  return (
    <Sheet className="sheet-dates" onClose={onClose}>
      <h2 className="dates-title">Когда и надолго ли</h2>
      <div className="dates-times">
        <TimeSelect label="Время получения" value={timeFrom} onChange={setTimeFrom} />
        <TimeSelect label="Время возврата" value={timeTo} onChange={setTimeTo} />
      </div>
      <div className="dates-scroll">
        {months.map((m) => {
          const lead = (m.getDay() + 6) % 7
          const count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()
          return (
            <div key={m.getMonth()} className="month">
              <div className="month-name">{m.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '')}</div>
              <div className="month-grid">
                {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((w) => <span key={w} className="wd">{w}</span>)}
                {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
                {Array.from({ length: count }, (_, i) => {
                  const d = isoDay(new Date(m.getFullYear(), m.getMonth(), i + 1))
                  const edge = d === from || d === to
                  const inRange = from && to && d > from && d < to
                  const cls = ['day', d < today && 'past', d === today && 'today', inRange && 'in', edge && 'edge',
                    from && to && d === from && 'start', from && to && d === to && 'end'].filter(Boolean).join(' ')
                  return <button key={d} type="button" className={cls} disabled={d < today} onClick={() => pick(d)}>{i + 1}</button>
                })}
              </div>
            </div>
          )
        })}
      </div>
      <div className="dates-foot">
        <button type="button" className="btn-secondary" onClick={onClose}>Отмена</button>
        <button type="button" className="btn-primary" disabled={!days}
          onClick={() => onApply({ dateFrom: from, dateTo: to, timeFrom, timeTo })}>
          {days ? `Готово · ${days} ${plural(days, 'сутки', 'суток', 'суток')}` : 'Выбери возврат'}
        </button>
      </div>
    </Sheet>
  )
}

/* ---------- Визард подбора на лендинге (как у Airbnb) ---------- */

const plainText = (x) => x.replace(/ /g, ' ').toLowerCase() // в данных неразрывные пробелы
const cityHints = { sochi: 'Море, Красная Поляна, Абхазия', spb: 'Карелия, Выборг, Финский залив', msk: 'Дача, Суздаль, Золотое кольцо', kgd: 'Куршская коса и Балтика', mmk: 'Териберка и северное сияние', kzn: 'Свияжск и Раифа' }

// Пустое поле «Куда едешь»: города сменяют друг друга, как на барабане
function CityDrum() {
  const names = Object.values(cities).map((c) => c.name)
  const [i, setI] = useState(0)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return // без движения — первый город стоит
    const t = setInterval(() => setI((n) => (n + 1) % names.length), 2000)
    return () => clearInterval(t)
  }, [names.length])
  return <span className="drum" aria-hidden="true"><span key={i} className="drum-word">{names[i]}</span></span>
}

// Шаг «Город» (onCity) и шаг «Где забрать» (onPick без onCity) — один список точек, разные входы
function PlacePanel({ query, isReturn, text = '', type, onClearType, onPick, onReturn, onCity, onLater }) {
  const location = findPlace(query)
  const cityId = query.cityId
  const t = isReturn || !onCity ? '' : text.trim().toLowerCase()
  const row = (l, name = l.name, meet = l.meet, onClick = () => onPick(l)) => (
    <button key={l.id + name} type="button" className="wz-item" onClick={onClick}>
      <span className="wz-ico"><PlaceIcon type={l.type} /></span>
      <span><b>{name}</b><small>{meet}</small></span>
    </button>
  )
  if (t) {
    const foundCities = Object.entries(cities).filter(([, c]) => plainText(c.name).includes(t))
    const found = locations.filter((l) => !isAddress(l) && plainText(`${l.name} ${cities[l.city].name}`).includes(t))
    const city = location?.city ?? found[0]?.city ?? Object.keys(cities)[0]
    const addrPlace = locations.find((l) => l.city === city && l.type === 'Адрес') ?? locations.find((l) => l.city === city && isAddress(l))
    const hints = (addressHints[city] ?? []).filter((a) => plainText(a).includes(t))
    return (
      <>
        {foundCities.map(([id, c]) => (
          <button key={id} type="button" className="wz-item" onClick={() => onCity(id)}>
            <span className="wz-ico"><PlaceIcon type="Город" /></span><span><b>{c.name}</b><small>{cityHints[id]}</small></span>
          </button>
        ))}
        {found.length > 0 && <div className="wz-cap">Где заберёшь</div>}
        {found.map((l) => row(l, `${l.name} · ${cities[l.city].name}`))}
        <div className="wz-cap">Адрес · {cities[city].name}</div>
        {(hints.length ? hints : [text.trim()]).map((a) => row(addrPlace, a, 'Привезём к подъезду или к дверям отеля', () => onPick(addrPlace, a)))}
      </>
    )
  }
  if (isReturn) {
    const opt = (key, title, hint, onClick, on) => (
      <button key={key} type="button" className={`wz-item ${on ? 'on' : ''}`} onClick={onClick}>
        <span className="wz-ico"><PlaceIcon type={key === 'free' ? 'Адрес' : 'Город'} /></span><span><b>{title}</b><small>{hint}</small></span>
      </button>
    )
    return (
      <>
        {servicePoints(cityId).filter((l) => l.id !== query.locationId).map((l) => row(l, l.name, `${l.meet} · без доплаты`, () => onReturn({ returnMode: 'point', returnId: l.id })))}
        {opt('later', 'Решу по дороге', 'Точку возврата можно выбрать позже', () => onReturn({ returnMode: 'point', returnId: '' }), query.returnMode === 'point' && !query.returnId)}
        {opt('free', 'Где удобно', 'Как в каршеринге: на любой парковке в зоне города', () => onReturn({ returnMode: 'free', returnId: '' }), query.returnMode === 'free')}
      </>
    )
  }
  // Пришли с плитки «Машина там, где ты» — сразу точки этого типа, фильтр снимается чипом
  if (type) {
    const g = locationGroups.find((x) => x.type === type)
    return (
      <>
        <button type="button" className="wz-chip" onClick={onClearType}>{g.label}<span aria-hidden="true">✕</span></button>
        {locations.filter((l) => l.type === type && (!cityId || l.city === cityId)).map((l) => row(l, cityId ? l.name : `${l.name} · ${cities[l.city].name}`))}
      </>
    )
  }
  if (!onCity && cityId) {
    return (
      <>
        {locationGroups.flatMap((g) => locations.filter((l) => l.city === cityId && l.type === g.type)).map((l) => row(l))}
        {/* Место не обязательно: подбор идёт и без него, точку выберут на Э2 */}
        <button type="button" className="wz-item" onClick={onLater}>
          <span className="wz-ico"><PlaceIcon type="Даты" /></span><span><b>Решу позже</b><small>Выберешь на подборе, когда увидишь машину</small></span>
        </button>
      </>
    )
  }
  return (
    <>
      {Object.entries(cities).map(([id, c]) => (
        <button key={id} type="button" className="wz-item" onClick={() => onCity(id)}>
          <span className="wz-ico"><PlaceIcon type="Город" /></span><span><b>{c.name}</b><small>{cityHints[id]}</small></span>
        </button>
      ))}
    </>
  )
}

function DatesPanel({ query, set, onNext }) {
  const [offset, setOffset] = useState(0)
  const now = new Date()
  const today = isoDay(now)
  const { dateFrom: from, dateTo: to } = query
  // Первый клик — начало, второй — конец; клик раньше начала начинает заново
  const pick = (d) => (!from || to || d < from ? set({ dateFrom: d, dateTo: '' }) : set({ dateTo: d }))
  const days = from && to ? Math.round((new Date(to) - new Date(from)) / 864e5) : 0
  const month = (i) => {
    const m = new Date(now.getFullYear(), now.getMonth() + offset + i, 1)
    const lead = (m.getDay() + 6) % 7
    const count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate()
    return (
      <div key={i} className="wz-month">
        <div className="wz-month-head">
          <button type="button" disabled={!offset} onClick={() => setOffset(offset - 1)} aria-label="Раньше"><Arrow dir="left" chevron /></button>
          <span className="month-name">{m.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '')}</span>
          <button type="button" onClick={() => setOffset(offset + 1)} aria-label="Позже"><Arrow chevron /></button>
        </div>
        <div className="month-grid">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((w) => <span key={w} className="wd">{w}</span>)}
          {Array.from({ length: lead }, (_, k) => <span key={`e${k}`} />)}
          {Array.from({ length: count }, (_, k) => {
            const d = isoDay(new Date(m.getFullYear(), m.getMonth(), k + 1))
            const cls = ['day', d < today && 'past', d === today && 'today', from && to && d > from && d < to && 'in',
              (d === from || d === to) && 'edge', from && to && d === from && 'start', from && to && d === to && 'end'].filter(Boolean).join(' ')
            return <button key={d} type="button" className={cls} disabled={d < today} onClick={() => pick(d)}>{k + 1}</button>
          })}
        </div>
      </div>
    )
  }
  return (
    <>
      {/* Один месяц — две сетки цифр мешали смотреть (С8 №13) */}
      <div className="wz-cal">{month(0)}</div>
      <div className="wz-foot">
        <div className="wz-times">
          <TimeSelect label="Заберёшь" value={query.timeFrom} onChange={(v) => set({ timeFrom: v })} />
          <TimeSelect label="Вернёшь" value={query.timeTo} onChange={(v) => set({ timeTo: v })} />
          <span className="muted">{!from ? 'Выбери, когда заберёшь' : !to ? 'Теперь — день возврата' : `${days} ${plural(days, 'сутки', 'суток', 'суток')}`}</span>
        </div>
        <button type="button" className="btn-primary" disabled={!days} onClick={onNext}>Далее</button>
      </div>
    </>
  )
}

function HoursPanel({ query, set, onNext }) {
  const location = findPlace(query)
  const starts = [['now', `Сейчас${location ? ` · за ${location.etaMin || 5} мин` : ''}`], ...hourSlots().map((t) => [t, t])]
  const chip = (on, label, onClick) => <button key={label} type="button" className={`chip ${on ? 'active' : ''}`} onPointerDown={rippleAt} onClick={onClick}>{label}</button>
  return (
    <>
      <div className="chips-label">Начало, сегодня</div>
      <div className="chips">{starts.map(([v, label]) => chip(query.start === v, label, () => set({ start: v })))}</div>
      <div className="chips-label">На сколько</div>
      <div className="chips">{[2, 4, 8, 12].map((h) => chip(query.hours === h, `${h} ${plural(h, 'час', 'часа', 'часов')}`, () => set({ hours: h })))}</div>
      <div className="wz-foot"><span /><button type="button" className="btn-primary" onClick={onNext}>Далее</button></div>
    </>
  )
}

function ParamsPanel({ query, set, onSubmit }) {
  const chip = (on, label, onClick) => <button key={label} type="button" className={`chip ${on ? 'active' : ''}`} onPointerDown={rippleAt} onClick={onClick}>{label}</button>
  return (
    <>
      <div className="chips-label">Еду</div>
      <div className="chips">{cityPlans(query.cityId).filter((p) => !p.local).map((p) => chip(query.planIds.includes(p.id), p.label, () => set({ planIds: togglePlanIds(query.planIds, p.id) })))}</div>
      <div className="chips-label">С кем</div>
      <div className="chips">{companions.map((c) => chip(query.companion === c.id, c.label, () => set({ companion: query.companion === c.id ? '' : c.id })))}</div>
      <div className="chips-label">Важно</div>
      <div className="chips">{prefOptions.map((o) => chip(query.prefs.includes(o.id), o.label, () => set({ prefs: query.prefs.includes(o.id) ? query.prefs.filter((x) => x !== o.id) : [...query.prefs, o.id] })))}</div>
      <div className="wz-foot"><span className="muted">Можно пропустить. Но если скажешь «в горы с детьми», подберём точнее</span>
        <button type="button" className="btn-primary" onClick={onSubmit}>Подобрать машину</button></div>
    </>
  )
}

const mobileQuery = '(max-width: 743px)'
function useMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia(mobileQuery).matches)
  useEffect(() => {
    const mq = window.matchMedia(mobileQuery)
    const on = () => setMobile(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return mobile
}

// Полоса сегментов, панель выбранного шага раскрывается под ней.
// Одиночный выбор сразу ведёт дальше; даты и параметры — по кнопке
// Значение «Когда» — для визарда и липкой шапки
const wizardWhen = (query) => query.mode === 'hours'
  ? `${query.start === 'now' ? 'Сейчас' : `Сегодня, ${query.start}`} · ${query.hours} ч`
  : query.dateFrom ? `${fmtDay(query.dateFrom)}, ${query.timeFrom} — ${query.dateTo ? `${fmtDay(query.dateTo)}, ${query.timeTo}` : '…'}` : ''

export function Wizard({ ref, query, setQuery, step, setStep, placeType, setPlaceType, onSubmit }) {
  const [text, setText] = useState('')
  const barRef = useRef(null)
  const rootRef = useRef(null)
  const pillRef = useRef(null)
  usePill(pillRef, query.mode)
  const inputRef = useRef(null)
  const previousStep = useRef(null)
  const [panelLeft, setPanelLeft] = useState(0)
  const mobile = useMobile()
  const location = findPlace(query)
  const city = cities[query.cityId]
  const withReturn = query.returnMode !== 'same'
  const set = (patch) => setQuery((q) => ({ ...q, ...patch }))

  // Сначала только город; остальные ячейки появляются, когда он выбран
  const segs = ['city', city && 'place', city && withReturn && 'return', city && 'when', city && 'params'].filter(Boolean)
  const next = (id) => segs[segs.indexOf(id) + 1]
  const go = (id) => { setStep(id); if (id === 'city') inputRef.current?.focus() }

  // Одобренное превью: графитовый отклик и мягкая смена панелей без задержки шага.
  useEffect(() => {
    const previous = previousStep.current
    previousStep.current = step
    if (previous === step) return
    const reduced = reducedMotion()
    const animations = []
    const segment = previous && barRef.current?.querySelector(`[data-seg="${previous}"]`)
    if (segment && !reduced) animations.push(segment.animate(
      [{ backgroundColor: 'var(--surface-strong)' }, { backgroundColor: 'transparent' }],
      { duration: 260, easing: 'ease-out' },
    ))
    const panel = step && (mobile ? document.querySelector('.overlay .sheet') : rootRef.current?.querySelector('.wz-panel'))
    let savedAnimation
    if (panel) {
      savedAnimation = panel.style.animation
      panel.style.animation = 'none'
      animations.push(panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced ? 150 : 220, easing: 'ease-out' }))
    }
    return () => {
      animations.forEach((animation) => animation.cancel())
      if (panel) panel.style.animation = savedAnimation
    }
  }, [step, mobile])

  // Фильтр с плитки живёт, пока открыт шаг места
  useEffect(() => { if (step !== 'place' && step !== 'city') setPlaceType?.(null) }, [step, setPlaceType])
  // Пришли с плитки места без города — сначала город, потом его точки этого типа
  useEffect(() => { if (step === 'place' && !city) setStep('city') }, [step, city, setStep])

  // Панель закрывается кликом мимо и по Esc; шторки на мобилке закрываются сами
  useEffect(() => {
    if (!step || mobile) return
    const onClick = (e) => !rootRef.current?.contains(e.target) && setStep(null)
    const onKey = (e) => e.key === 'Escape' && setStep(null)
    document.addEventListener('mousedown', onClick)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onClick); window.removeEventListener('keydown', onKey) }
  }, [step, setStep, mobile])

  // Узкая панель — под своим сегментом, но не вылезает за полосу
  useEffect(() => {
    const updatePanelPosition = () => {
      const seg = barRef.current?.querySelector(`[data-seg="${step}"]`)
      if (seg) setPanelLeft(Math.max(0, Math.min(seg.offsetLeft, barRef.current.offsetWidth - 440)))
      if (step && barRef.current) {
        const top = barRef.current.getBoundingClientRect().bottom + 10
        rootRef.current?.style.setProperty('--wz-top', `${Math.round(top)}px`)
      }
    }
    updatePanelPosition()
    window.addEventListener('resize', updatePanelPosition)
    return () => window.removeEventListener('resize', updatePanelPosition)
  }, [step, withReturn, mobile])

  const pickCity = (id) => {
    setQuery((q) => changeCity(q, id))
    setText('')
    setStep('place')
  }
  const pickPlace = (l, address = '') => {
    setQuery((q) => ({ ...changeCity(q, l.city), locationId: l.id, address, returnId: findPlace(q)?.city === l.city ? q.returnId : '' }))
    setText('')
    setStep(withReturn ? 'return' : 'when')
  }
  // Место выдачи не обязательно: без него подбор идёт, точку выберут на Э2
  const missing = () => (!query.cityId ? 'city' : query.mode === 'days' && !(query.dateFrom && query.dateTo && query.dateTo > query.dateFrom) ? 'when' : null)
  const submit = () => { const m = missing(); if (m) go(m); else { setStep(null); onSubmit() } }

  const values = {
    place: location ? (query.address || location.name) : '',
    return: city ? returnText(query) : '',
    when: wizardWhen(query),
    params: paramsText(query),
  }
  const labels = { place: 'Где заберёшь', return: 'Где вернёшь', when: query.mode === 'days' ? 'Когда' : 'Начало · на сколько', params: 'Про поездку' }
  const placeholders = { place: 'Аэропорт, вокзал, адрес', return: 'Точка возврата', when: 'Даты и время', params: 'Куда, с кем, что важно' }
  const clears = { place: { locationId: '', address: '' }, params: { planIds: [], companion: '', prefs: [] } }
  // Справа в ячейке: «+» — пусто, «↗» — изменить, «×» — стереть (тот же штрих, что на Э2 и Э3)
  const clearIcon = <ActionIcon kind="clear" />
  const icons = { place: location?.type ?? 'Аэропорт', return: 'Возврат', when: 'Даты', params: 'Цель' }

  const cityValue = city ? city.name : text
  return (
    <div ref={(el) => { rootRef.current = el; if (ref) ref.current = el }} className="wizard">
      <div className="mode-toggle" role="tablist" ref={pillRef}>
        {[['hours', 'Почасово'], ['days', 'Посуточно']].map(([m, label]) => (
          <button key={m} type="button" role="tab" aria-selected={query.mode === m}
            className={query.mode === m ? 'active' : ''} onClick={() => set({ mode: m })}>{label}</button>
        ))}
      </div>
        <div ref={barRef} className={`wz-bar ${step ? 'has-active' : ''}`}>
          <label data-seg="city" data-i="0" className={`wz-seg wz-seg-city ${city ? 'filled' : ''} ${step === 'city' ? 'active' : ''}`}>
            <PlaceIcon type="Город" />
            <b>Куда едешь</b>
            <input ref={inputRef} value={cityValue} autoComplete="off" aria-label="Куда едешь"
              readOnly={mobile} onFocus={() => !mobile && step !== 'city' && setStep('city')}
              onClick={() => mobile && setStep('city')}
              onChange={(e) => { setText(e.target.value); if (city) set({ cityId: '', locationId: '', address: '' }) }} />
            {!cityValue && (step === 'city' ? <span className="drum"><span className="drum-word">Город или аэропорт</span></span> : <CityDrum />)}
            {city
              ? <button type="button" className="wz-clear" aria-label="Стереть город" onClick={() => { set({ cityId: '', locationId: '', address: '', returnId: '' }); go('city') }}>{clearIcon}</button>
              : <span className="wz-act"><ActionIcon kind="add" /></span>}
          </label>
          {segs.slice(1).map((id) => (
            <div key={id} data-seg={id} data-i={segs.indexOf(id)} className={`wz-seg wz-seg-${id} ${values[id] ? 'filled' : ''} ${step === id ? 'active' : ''}`}>
              <button type="button" className="wz-seg-btn" onClick={() => setStep(step === id ? null : id)}>
                <PlaceIcon type={icons[id]} />
                <b key={labels[id]} className="swap-in">{labels[id]}</b>
                <span key={values[id] || ''} className={`wz-val swap-in ${values[id] ? 'filled' : ''}`}>{values[id] || placeholders[id]}</span>
              </button>
              {values[id] && clears[id]
                ? <button type="button" className="wz-clear" aria-label="Стереть" onClick={() => { set(clears[id]); setStep(id) }}>{clearIcon}</button>
                : <span className="wz-act"><ActionIcon kind={values[id] ? 'open' : 'add'} /></span>}
            </div>
          ))}
          <button type="button" className="wz-go" aria-label="Подобрать машину" onClick={submit}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
            <span aria-hidden="true">Подобрать</span>
          </button>
          {step && !mobile && (
            <div className={`wz-panel ${step === 'when' && query.mode === 'hours' ? 'wz-panel-wide' : ''}`} style={step === 'when' && query.mode === 'hours' ? undefined : { left: panelLeft }} data-step={step} data-after={segs.indexOf(step)}>
              {step === 'city' && <PlacePanel query={query} text={text} onCity={pickCity} onPick={pickPlace} />}
              {step === 'place' && city && <PlacePanel key={query.cityId} query={query} type={placeType} onClearType={() => setPlaceType(null)} onPick={pickPlace} onLater={() => setStep(next('place'))} />}
              {step === 'return' && city && <PlacePanel isReturn query={query} onReturn={(p) => { set(p); setStep('when') }} />}
              {step === 'when' && (query.mode === 'days'
                ? <DatesPanel query={query} set={set} onNext={() => setStep(next('when'))} />
                : <HoursPanel query={query} set={set} onNext={() => setStep(next('when'))} />)}
              {step === 'params' && <ParamsPanel query={query} set={set} onSubmit={submit} />}
            </div>
          )}
      </div>
      {/* Мобилка: полноэкранные шторки по очереди — выбрал и сразу следующая */}
      {mobile && step === 'city' && <CityPicker onPick={pickCity} onClose={() => setStep(null)} />}
      {mobile && step === 'place' && city && <PlacePicker localOnly onBack={() => go('city')} query={query} group={placeType ?? 'all'} onPick={pickPlace} onLater={() => setStep(next('place'))} onClose={() => setStep(null)} />}
      {mobile && step === 'return' && <ReturnPicker query={query} onApply={(p) => { set(p); setStep('when') }} onClose={() => setStep(null)} />}
      {mobile && step === 'when' && (query.mode === 'days'
        ? <DatePicker query={query} onApply={(p) => { set(p); setStep(next('when')) }} onClose={() => setStep(null)} />
        : <HoursPicker query={query} location={location} onApply={(p) => { set(p); setStep(next('when')) }} onClose={() => setStep(null)} />)}
      {mobile && step === 'params' && <ParamsPicker query={query} onApply={(p) => { set(p); setStep(null) }} onClose={() => setStep(null)} />}
      {city && <label className="return-check">
        <input type="checkbox" checked={withReturn}
          onChange={(e) => { set(e.target.checked ? { returnMode: 'point', returnId: '' } : { returnMode: 'same', returnId: '' }); if (e.target.checked) setStep('return'); else if (step === 'return') setStep(null) }} />
        Вернуть в другом месте
      </label>}
    </div>
  )
}

/* ---------- Э1 Лендинг ---------- */

// Липкая шапка с поиском: въезжает сверху, когда визард ушёл за экран
function StickySearch({ shown, query, onOpen }) {
  const location = findPlace(query)
  const when = wizardWhen(query)
  const params = paramsText(query)
  const searchIcon = <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5L21 21" /></svg>
  const city = cities[query.cityId]
  const segs = [
    ['city', 'Куда едешь', city?.name, 'Город'],
    ['place', 'Где заберёшь', location?.name, 'Аэропорт, вокзал, адрес'],
    ['when', query.mode === 'days' ? 'Когда' : 'Начало · на\u00a0сколько', when, 'Даты и\u00a0время'],
    ['params', 'Про поездку', params, 'Куда, с\u00a0кем, что важно'],
  ]
  return (
    <div className={`sticky-search ${shown ? 'on' : ''}`} aria-hidden={!shown} inert={!shown}>
      <button type="button" className="logo ss-logo" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Наверх"><LogoMark /></button>
      <div className="ss-bar">
        {segs.map(([id, label, value, ph]) => (
          <button key={id} type="button" className="ss-seg" onClick={() => onOpen(id)}>
            <b>{label}</b><span className={value ? 'filled' : ''}>{value || ph}</span>
          </button>
        ))}
        <button type="button" className="wz-go ss-go" aria-label="Подобрать машину" onClick={() => onOpen(city ? 'when' : 'city')}>{searchIcon}<span aria-hidden="true">Подобрать</span></button>
      </div>
      <button type="button" className="ss-pill" onClick={() => onOpen('city')}>
        {searchIcon}
        <span><b>{[city?.name, location?.name].filter(Boolean).join(' · ') || 'Куда едешь'}</b><small>{[when || 'Даты и\u00a0время', params || 'параметры'].join(' · ')}</small></span>
      </button>
    </div>
  )
}


// Фон интро: до выбора города — Эльбрус, после — кадр города (пока первое фото его «Направлений», потом общий набор, plan.md §5)
const roadPhotos = { sochi: 'road-sochi.webp', spb: 'road-spb.webp', msk: 'road-msk.webp', kgd: 'road-kgd.webp', mmk: 'road-mmk.webp', kzn: 'road-kzn.webp' }
const heroPhoto = (cityId) => {
  if (roadPhotos[cityId]) return { '--hero-photo': `url(${import.meta.env.BASE_URL}places/${roadPhotos[cityId]})` }
  const first = cityId && cityPlans(cityId).find((p) => p.local)
  const img = first && placeImage(first.id).split('), ')[0]
  return img ? { '--hero-photo': `${img})` } : undefined
}

function Landing({ introDone, query, setQuery, onSubmit }) {
  const formRef = useRef(null)
  const videoRef = useRef(null)
  // Ролик стартует после интро, иначе машина уедет, пока его не видно
  useEffect(() => { if (introDone) videoRef.current?.play().catch(() => {}) }, [introDone, query.cityId])
  const [formVisible, setFormVisible] = useState(true)
  const [step, setStep] = useState(null) // открытый шаг визарда
  const [placeType, setPlaceType] = useState(null) // фильтр места с плитки «Машина там, где ты»

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setFormVisible(e.isIntersecting))
    io.observe(formRef.current)
    return () => io.disconnect()
  }, [])

  const scrollToForm = () => formRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
  // Липкая шапка: на мобилке шторка шага открывается поверх, на десктопе сначала едем к визарду
  const mobile = useMobile()
  const openStep = (id) => { if (mobile) setStep(id); else { scrollToForm(); setTimeout(() => setStep(id), 400) } }
  // Плитка места — тот же визард с отфильтрованным списком; поле «Куда» коротко подсвечиваем, чтобы было видно, куда перенесло
  const pickPlaceType = (type) => {
    setPlaceType(type)
    openStep('place')
    if (mobile || reducedMotion()) return
    const seg = formRef.current.querySelector('[data-seg="place"]') ?? formRef.current.querySelector('[data-seg="city"]')
    setTimeout(() => { seg.classList.add('flash'); setTimeout(() => seg.classList.remove('flash'), 800) }, 450)
  }

  // Допы выбранных планов кладём в запрос — их можно снять на Э3
  const submit = () => {
    setQuery((q) => ({ ...q, extraIds: union(q.extraIds, plans.filter((p) => q.planIds.includes(p.id)).flatMap((p) => p.extraIds ?? [])) }))
    onSubmit()
  }
  // Клик по месту в «Направлениях» — сразу на подбор с этим планом
  const pickPlan = (p) => {
    const ids = p.local && p.goal ? [p.goal, p.id] : [p.id]
    setQuery((q) => ({ ...q, planIds: ids, extraIds: union(q.extraIds, plans.filter((x) => ids.includes(x.id)).flatMap((x) => x.extraIds ?? [])) }))
    onSubmit()
  }

  return (
    <main className="landing">
      <section className={query.cityId ? 'hero' : 'hero hero--video'} style={heroPhoto(query.cityId)}>
        {/* Без города — ролик Эльбруса: играет один раз и замирает на последнем кадре */}
        {!query.cityId && <video ref={videoRef} className="hero-video" src={`${import.meta.env.BASE_URL}hero/elbrus.mp4`} poster={`${import.meta.env.BASE_URL}hero/elbrus.jpg`} muted playsInline preload="auto" />}
        <div className="hero-inner">
          <div className="hero-copy">
            <h1 className="hero-title">
              <span className="hero-title-line">Ты думаешь о поездке.</span>
              <span className="hero-title-line"><em>Про машину подумаем мы.</em></span>
            </h1>
          </div>
          <Wizard ref={formRef} query={query} setQuery={setQuery} step={step} setStep={setStep} placeType={placeType} setPlaceType={setPlaceType} onSubmit={submit} />
          <p className="hero-sub">{nb('Расскажи про поездку — посоветуем одну машину и объясним, почему она. Захочешь другую — подберём.')}</p>
        </div>
      </section>

      <Directions onPick={(cityId, p) => { setQuery((q) => changeCity(q, cityId)); pickPlan(p) }} />
      <WhereYouAre onPick={pickPlaceType} />

      <Promises />
      <Faq />

      <footer className="footer">
        <button className="logo" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="ON MOVE — наверх">
          <LogoMark />
        </button>
        <p>{nb('Учебный концепт сервиса аренды машин. Условия показаны как часть концепта.')}</p>
        <button className="back-top" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>Наверх<Arrow /></button>
      </footer>

      <StickySearch shown={!formVisible} query={query} onOpen={openStep} />
    </main>
  )
}

// Смена города: место получения и цели другого города сбрасываем
const changeCity = (q, cityId) => ({
  ...q, cityId,
  locationId: findPlace(q)?.city === cityId ? q.locationId : '',
  returnId: findPlace(q)?.city === cityId ? q.returnId : '',
  planIds: q.planIds.filter((id) => cityPlans(cityId).some((p) => p.id === id)),
})

// Фон-заглушка места, пока нет фото: свой градиент у каждого места, остальным — общий
const placeBg = {
  'sochi-ski': '#2e4a63,#8fb0c9 60%,#e9eef2', 'sochi-ritsa': '#123d3a,#2f7d72 55%,#8cc7b5', 'sochi-imereti': '#0f4c75,#3282b8 55%,#f3d9a4',
  'sochi-lagonaki': '#3b4a2a,#7a8f4e 55%,#d9d3a0', 'spb-karelia': '#1f3d36,#3f6f5f 55%,#9cc2b0', 'spb-vyborg': '#3a3550,#6c6487 55%,#c9bfd9',
  'spb-ladoga': '#22344a,#4d6d8f 55%,#d6c4a0', 'msk-ring': '#4a2a2a,#9a5b3c 55%,#e7c08a', 'msk-yakhroma': '#2d3a4f,#7f93ad 55%,#eef1f5',
  'msk-ikea': '#2f4a2b,#6d9a52 55%,#d8e6a8', 'kgd-spit': '#24425a,#5f8aa3 55%,#e8dcb8', 'kgd-castles': '#3a3030,#7a6658 55%,#c9b8a2',
  'kgd-coast': '#1f4d5c,#4f9aa8 55%,#f0e2c0', 'mmk-teriberka': '#1d2a3a,#4a6280 55%,#dfe7ef', 'mmk-aurora': '#0d1b2a,#1f4e5f 55%,#5fd3a0',
  'mmk-khibiny': '#2a3646,#7d8fa6 55%,#eef1f5', 'kzn-sviyazhsk': '#3b2f2a,#8a6a4f 55%,#e3cfa8', 'kzn-raifa': '#22382c,#4f7a5c 55%,#c9dcb8',
  'kzn-bolgar': '#3a3328,#8a7a5a 55%,#e6d8b0',
}
const placeGradient = (id) => `linear-gradient(160deg, ${placeBg[id] ?? '#2b3446,#56627a 55%,#a7a9b8'})`

// Фото мест — Wikimedia Commons: автор, лицензия, страница файла. Без фото остаётся градиент
const placePhoto = {
  'kgd-castles': ['ИМгорь', 'CC BY-SA 3.0', 'File:Замок_Прейсищ-Эйлау_(Багратионовск).jpg'],
  'kgd-coast': ['A.Savin', 'FAL', 'File:SvetlogorskRauschen_05-2017_img07_cableway.jpg'],
  'kgd-spit': ['A.Savin', 'FAL', 'File:Curonian_Spit_NP_05-2017_img04_aerial_view_at_Muellers_Height.jpg'],
  'kgd-yantarny': ['Alexander Grebenkov', 'CC BY 3.0', 'File:Yantarny,_Kaliningrad_Oblast_-_Sun_shines_through_clouds_on_the_beach.jpg'],
  'kzn-bolgar': ['Alexxx1979', 'CC BY-SA 4.0', 'File:Bolgar._Volga_River_P5181971_2200.jpg'],
  'kzn-raifa': ['Alexxx1979', 'CC BY-SA 4.0', 'File:Raifa_Bogoroditsky_Monastery._Raifskoye_Lake_P6200612_2410.jpg'],
  'kzn-sviyazhsk': ['A.Savin', 'FAL', 'File:View_of_Makaryevsky_Monastery_from_Sviyazhsk_Island_08-2016.jpg'],
  'mmk-khibiny': ['Ninara', 'CC BY 2.0', 'File:Kirovsk,_Russia_(21990875622).jpg'],
  'mmk-teriberka': ['Андрей Сачков', 'CC BY-SA 4.0', 'File:DJI_0200_Андрей_Сачков.jpg'],
  'msk-ikea': ['andreyss', 'CC BY 3.0', 'File:Private_russian_"dacha"_house_-_panoramio.jpg'],
  'msk-ring': ['Alexxx1979', 'CC BY-SA 4.0', 'File:Suzdal._Kamenka_River_P7140082_2350.jpg'],
  'msk-yakhroma': ['Bigdoc81', 'CC BY-SA 4.0', 'File:Sorochany_ski_resort_21.jpg'],
  'sochi-imereti': ['SKas', 'CC BY-SA 4.0', 'File:Sunset_in_Sochi.jpg'],
  'sochi-lagonaki': ['Alexxx1979', 'CC BY-SA 4.0', 'File:Krasnodar_Krai._Apsheronsky_District._Lago-Naki_P6111675_2575.jpg'],
  'sochi-ritsa': ['Alexxx1979', 'CC BY-SA 4.0', 'File:Abkhazia._Lake_Ritsa_P9100178_2600.jpg'],
  'sochi-ski': ['SKas', 'CC BY-SA 4.0', 'File:Autumn_in_the_Sochi_National_Park_near_Krasnaya_Polyana.JPG'],
  'spb-karelia': ['GAlexandrova', 'CC BY-SA 4.0', 'File:9814._Ruskeala._Italian_canyon.jpg'],
  'spb-ladoga': ['Sergey A. Demidov', 'CC BY 4.0', 'File:20210523_Lake_Ladoga_19.jpg'],
  'spb-vyborg': ['A.Savin', 'CC BY-SA 3.0', 'File:Vyborg_06-2012_Castle_06.jpg'],
}
const newPlacePhotos = {
  'mmk-teriberka': ['andreibas', 'Фотодженика', 'https://gorbilet.ru/blog/puteshestvija/beautiful-roads', `${import.meta.env.BASE_URL}places/mmk-teriberka.webp`],
  'sochi-ski': ['Ilnur Kalimullin', 'Unsplash', 'https://unsplash.com/photos/white-snow-covered-mountain-under-white-cloudy-sky-during-daytime-VMrNha7YKGc', `${import.meta.env.BASE_URL}places/sochi-ski.webp`],
  'mmk-khibiny': ['Slava Auchynnikau', 'Unsplash', 'https://unsplash.com/photos/the-sun-is-setting-over-a-snowy-landscape-gy6V59JqqSU', `${import.meta.env.BASE_URL}places/mmk-khibiny.webp`],
  'spb-ladoga': ['Michail Dementiev', 'Unsplash', 'https://unsplash.com/photos/an-aerial-view-of-islands-G_0vKsIdxyU', `${import.meta.env.BASE_URL}places/spb-ladoga.webp`],
  'mmk-aurora': ['Slava Auchynnikau', 'Unsplash', 'https://unsplash.com/photos/a-bright-green-aurora-bore-in-the-night-sky--p6KUnXkRIo', `${import.meta.env.BASE_URL}places/mmk-aurora.webp`],
  'kzn-bolgar': ['Mike1979 Russia', 'CC BY-SA 3.0', 'https://commons.wikimedia.org/wiki/File:Bolghar_White_Mosque_2024-07-12_1203.jpg', `${import.meta.env.BASE_URL}places/kzn-bolgar.webp`],
}
const placeImage = (id) => (newPlacePhotos[id] ? `url("${newPlacePhotos[id][3]}"), ` : placePhoto[id] ? `url(${import.meta.env.BASE_URL}places/${id}.webp), ` : '') + placeGradient(id)

// Направления: город → места, где важны и направление, и машина под него. Машину не называем — её показывает подбор
export function Promises() {
  return (
    <section className="section" id="promises">
      <h2>{nb('Сюрпризы пусть будут в поездке')}</h2>
      <div className="promises">
        {promises.map((p) => (
          <div key={p.title} className="promise">
            <div className="promise-value">{p.value}</div>
            <b>{p.title}</b>
            <p>{p.text}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

export function Faq() {
  return (
    <section className="section faq" id="faq">
      <div className="faq-grid">
        <div>
          <h2>{nb('Что обычно спрашивают')}</h2>
        </div>
        <div className="faq-list">
          {faq.map((f) => (
            <details key={f.q}><summary>{f.q}<ActionIcon kind="add" /></summary><p>{f.a}</p></details>
          ))}
        </div>
      </div>
    </section>
  )
}

export function Directions({ onPick }) {
  const drag = useDragScroll()
  const vf = useViewfinder('card')
  const [cityId, setCityId] = useState('sochi')
  const places = cityPlans(cityId).filter((p) => p.local).slice(0, 4)
  const fromPrice = (p) => Math.min(...cars.filter((c) => inCity(c, cityId) && p.test(c)).map((c) => cityPrice(c, cityId)))
  const goalLabel = (p) => plans.find((g) => g.id === p.goal)?.label
  const city = (id) => setCityId(id)
  return (
    <section className="dir" id="directions">
      <div className="section-top">
        <div>
          <h2>{nb('Хороший план — просто уехать')}</h2>
        </div>
        <p>{nb('От города до мест, ради которых ты приехал. Покажи, куда хочется, — найдём подходящую машину.')}</p>
      </div>
      <div className="dir-tabs" role="tablist" {...drag}>
        {Object.entries(cities).map(([id, c]) => (
          <button key={id} type="button" role="tab" aria-selected={id === cityId} className={`dir-tab ${id === cityId ? 'on' : ''}`} onClick={() => city(id)}>{c.name}</button>
        ))}
      </div>
      <div className="dir-places" key={cityId} ref={vf}>
        {places.slice(0, 3).map((p, i) => {
          const price = fromPrice(p)
          return (
            <button key={p.id} type="button" style={{ '--i': i }} className="dir-place" data-vf-item onClick={() => onPick(cityId, p)}>
              <span className="dir-place-photo" data-vf-target style={{ backgroundImage: placeImage(p.id) }} />
              <span className="dir-caption">
                {goalLabel(p) && <small>{goalLabel(p)}</small>}
                <b>{p.label}</b>
                <span className="dir-hint">{p.hint}</span>
                {Number.isFinite(price) && <span className="dir-price">от {rub(price)} в{' '}сутки</span>}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

// Ленту без полосы прокрутки мышью листаем перетаскиванием; клик после перетаскивания не срабатывает
function useDragScroll() {
  const drag = useRef(null)
  return {
    onPointerDown: (e) => {
      if (e.pointerType !== 'mouse') return
      drag.current = { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false }
    },
    onPointerMove: (e) => {
      const d = drag.current
      if (!d) return
      const dx = e.clientX - d.x
      if (Math.abs(dx) > 5) d.moved = true
      if (d.moved) e.currentTarget.scrollLeft = d.left - dx
    },
    onPointerUp: () => { setTimeout(() => { drag.current = null }) },
    onPointerLeave: () => { drag.current = null },
    onClickCapture: (e) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault() } },
  }
}

const whereCopy = {
  'Адрес': 'Подгоним к подъезду, вернуть можно там же',
  'Аэропорт': 'Ждём на парковке у терминала с табличкой',
  'Вокзал': 'Парковка у главного входа, пять минут пешком',
  'Отель': 'Подгоним ко входу и договоримся о парковке',
  'Парковка': 'Наш центр проката — забери сам, когда удобно',
}

// Как зовём точку в списке доставки: глаголом, а не типом места
const deliveryCopy = {
  'Аэропорт': 'Встретим в аэропорту',
  'Отель': 'Привезём к отелю',
  'Адрес': 'Подъедем по твоему адресу',
  'Вокзал': 'Ждём у вокзала',
  'Парковка': 'Заберёшь сам в центре проката',
}

// Доставка: пять равных точек старта — свобода выбрать, откуда начать. Клик уводит в визард с нужным типом места
export function WhereYouAre({ onPick }) {
  const order = ['Аэропорт', 'Вокзал', 'Отель', 'Адрес', 'Парковка']
  const list = useRef(null)
  // Иконки мест прорисовываются штрихом один раз, когда список въезжает в экран
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { list.current.classList.add('drawn'); io.disconnect() } }, { threshold: 0.2 })
    io.observe(list.current)
    return () => io.disconnect()
  }, [])
  return (
    <section className="delivery" id="delivery">
      <div className="delivery-grid">
        <div className="delivery-head">
          <h2>Машина там,<br />где ты</h2>
          <p>{nb('Начни поездку откуда удобно: с трапа, с перрона или от двери. Выбери точку — остальное подстроим.')}</p>
        </div>
        <ul className="delivery-list" ref={list}>
          {order.map((type, i) => (
            <li key={type} style={{ '--i': i }}>
              <button type="button" onClick={() => onPick(type)}>
                <PlaceIcon type={type} />
                <span className="delivery-text">
                  <b>{deliveryCopy[type]}</b>
                  {whereCopy[type] && <small>{nb(whereCopy[type])}</small>}
                </span>
                <span className="delivery-go"><Arrow /></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* ---------- Заставка «Подбираем машину» Э1 → Э2 ---------- */

// Показывает логику подбора по шагам, как в «Что учли», и уходит на Э2 сама или по клику
function PickingTile({ car, winner, tileRef }) {
  const studio = usePhoto(motionPhoto(car), winner ? 'high' : 'auto')
  const hero = usePhoto(winner ? mainPhoto(car) : null, 'high')
  return (
    <div ref={tileRef} className="pickgrid-tile photo-car"
      style={photoStyle(studio || previewPhoto(car))}>
      {winner && <span className="pickgrid-hero" style={{ ...photoStyle(hero), opacity: hero ? undefined : 0 }} />}
    </div>
  )
}

function Picking({ query, onDone }) {
  const { goal, car, fit, count } = pickCar(query)
  const pool = cars.filter((c) => availability(c, query.locationId) === 'ok' && inCity(c, query.cityId))
  const top = car ? [car, ...fit.filter((c) => c.id !== car.id)].slice(0, 9) : []
  const locationText = query.cityId && cities[query.cityId] ? `Смотрим, что есть ${cities[query.cityId].in}` : 'Смотрим доступные машины'
  const features = car && [car.model, car.drive && `${car.drive} привод`, hasNumber(car.clearance) && `клиренс ${car.clearance} мм`].filter(Boolean).join(' · ')
  const resultText = car ? features : 'Попробуй изменить параметры поездки'
  const caps = goal?.id === 'mountains' ? [
    ['Едешь в горы', locationText],
    ['Для гор нужен полный привод', 'Проверяем, у каких машин он есть'],
    ['Сверяем клиренс', `От 180 мм. С учётом твоих параметров подходят ${count} из ${pool.length}`],
    [car ? 'Нашли. Вот она' : 'Под всё сразу машины нет', resultText],
  ] : [
    ['Прикидываем, на чём бы поехали сами', locationText],
    [goal?.label || 'Учитываем твои планы', goal?.hint || 'Смотрим подходящие характеристики'],
    ['Сверяем характеристики', `С учётом параметров подходят ${count} из ${pool.length}`],
    [car ? 'Нашли. Вот она' : 'Под всё сразу машины нет', resultText],
  ]
  const [stage, setStage] = useState(0)
  const [fly, setFly] = useState(false)
  const tiles = useRef({})

  useEffect(() => {
    const W = innerWidth, H = innerHeight, phone = W < 744
    const cols = phone ? 6 : 10, rows = Math.max(1, Math.ceil(pool.length / cols)), gap = phone ? 4 : 8
    const target = document.querySelector('.pick-photo')?.getBoundingClientRect()
    const ratio = target ? target.width / target.height : 1.5
    const tw = Math.min((W * .9 - gap * (cols - 1)) / cols, ((H * .60 - gap * (rows - 1)) / rows) * ratio)
    const th = tw / ratio, ox = (W - (cols * tw + (cols - 1) * gap)) / 2
    const place = (el, x, y, scale = 1) => { if (el) el.style.transform = `translate(${x}px,${y}px) scale(${scale})` }
    pool.forEach((c, i) => {
      const el = tiles.current[c.id]
      el.style.width = `${tw}px`; el.style.height = `${th}px`
      place(el, ox + (i % cols) * (tw + gap), H * (phone ? .34 : .31) + Math.floor(i / cols) * (th + gap))
    })
    const timers = []
    const later = (fn, ms) => timers.push(setTimeout(fn, ms))
    let frame = null
    const aim = (id, pad, ms) => { const el = tiles.current[id]; if (el && frame) frame.to(el.getBoundingClientRect(), pad, ms) }
    const onKey = (event) => { if (event.key === 'Escape') onDone() }
    window.addEventListener('keydown', onKey)
    if (reducedMotion()) later(onDone, 200)
    else if (!car) { later(() => setStage(3), 700); later(onDone, 1800) }
    else {
      // Поиск как в заставке: рамка заходит издалека и неплотно наводится на пару машин, но не берёт
      const others = pool.filter((c) => c.id !== car.id)
      const decoys = [others[Math.floor(others.length * .3)], others[Math.floor(others.length * .7)]].filter(Boolean)
      later(() => { frame = flyFrame('card'); frame.to(new DOMRect(-80, -80, 40, 40), 0, 0); decoys[0] && aim(decoys[0].id, 14, 700) }, 500)
      later(() => decoys[1] && aim(decoys[1].id, 10, 600), 1300)
      later(() => {
        setStage(1)
        pool.filter((c) => !top.some((item) => item.id === c.id)).forEach((c, i) => {
          const el = tiles.current[c.id]
          el.style.transitionDelay = `${(i % 8) * 60}ms`
          el.classList.add('gone')
        })
      }, 1100)
      later(() => {
        setStage(2)
        const n = Math.min(3, top.length), scale = Math.min(W * .8 / (n * tw), H * .6 / (3 * th)) / 1.04, g = 10
        const cw = tw * scale, ch = th * scale, x = (W - (n * cw + (n - 1) * g)) / 2
        top.forEach((c, i) => place(tiles.current[c.id], x + (i % n) * (cw + g), H * (phone ? .35 : .31) + Math.floor(i / n) * (ch + g), scale))
      }, 2400)
      later(() => aim(car.id, 8, 400), 3300)
      later(() => {
        setStage(3); top.forEach((c) => tiles.current[c.id]?.classList.add(c.id === car.id ? 'win' : 'dim'))
        const r = tiles.current[car.id]?.getBoundingClientRect()
        if (r && frame) frame.to(r, 0, 160).then(() => frame.press(r))
      }, 3500)
      // Победитель сначала обводится, потом в нём проявляется главное фото — и уже с ним летит на Э2
      later(() => tiles.current[car.id]?.classList.add('reveal'), 3950)
      later(() => {
        setFly(true)
        const el = tiles.current[car.id], rect = document.querySelector('.pick-photo')?.getBoundingClientRect()
        top.filter((c) => c.id !== car.id).forEach((c) => tiles.current[c.id]?.classList.add('gone'))
        if (el && rect) place(el, rect.left, rect.top, rect.width / tw)
        // Рамка летит с машиной и садится в фокус главного фото Э2
        const photo = document.querySelector('.e2 .pick-photo')
        if (photo && frame) { frame.retarget('photo', 32); frame.to(lockRect(photo), 0, 850, 'cubic-bezier(.22,1,.36,1)') }
      }, 4400)
      later(onDone, 5300)
    }
    return () => { timers.forEach(clearTimeout); frame?.remove(); window.removeEventListener('keydown', onKey) }
  }, [])

  return createPortal(
    <div className={`pickgrid ${fly ? 'fly' : ''}`} role="status" aria-live="polite" onClick={onDone}>
      <div className="pickgrid-bg" />
      <div className="pickgrid-head">
        <strong>{stage < 2 ? pool.length : stage === 3 ? Number(Boolean(car)) : count}</strong>
        <div className="picking-caption" key={stage}><span>{caps[stage][0]}</span><small>{caps[stage][1]}</small></div>
      </div>
      {/* Все плитки — студийные кадры: победителя не видно заранее */}
      {pool.map((c) => <PickingTile key={c.id} car={c} winner={c.id === car?.id}
        tileRef={(el) => { tiles.current[c.id] = el }} />)}
      <button type="button" className="pickgrid-skip" onClick={(e) => { e.stopPropagation(); onDone() }}>Пропустить <small>Esc</small></button>
    </div>, document.body,
  )
}

/* ---------- Э2 Одна машина + переключатели ---------- */

const stockText = (n) => (n === 1 ? 'Осталась 1' : `Осталось ${n}`)
const goods = (prev, cur, q) => carDiff(prev, cur, q).filter((d) => d.good && !d.text.includes('₽')).map((d) => d.text)
// Плитка альтернативы словами друга: что выиграешь, что потеряешь и сколько это стоит за поездку
const cap = (t) => t[0].toUpperCase() + t.slice(1)
function tradeoff(base, c, q) {
  const plus = [], minus = []
  const num = (a, b, more, less, unit) => { if (!hasNumber(a) || !hasNumber(b) || a === b) return; (b > a ? plus : minus).push(`${b > a ? more : less} на\u00a0${Math.abs(b - a)}${unit}`) }
  num(base.clearance, c.clearance, 'клиренс выше', 'клиренс ниже', '\u00a0мм')
  num(base.trunk, c.trunk, 'багажник больше', 'багажник меньше', '\u00a0л')
  num(base.seats, c.seats, 'мест больше', 'мест меньше', '')
  if (base.drive && c.drive && base.drive !== c.drive) (c.drive === 'полный' ? plus : minus).push(`${c.drive} привод`)
  if (base.gearbox && c.gearbox && isAutomatic(base) !== isAutomatic(c)) (isAutomatic(c) ? plus : minus).push(isAutomatic(c) ? 'автомат' : 'механика')
  const d = tripTotal(c, q) - tripTotal(base, q)
  const head = d < 0 ? 'Подешевле' : plus.length ? cap(plus.shift()) : 'Классом повыше'
  const [good] = plus, [bad] = minus
  const text = good && bad ? `${cap(good)}, но\u00a0${bad}` : good || bad ? cap(good || bad) : 'По\u00a0характеристикам не\u00a0уступает'
  return { head, text, price: d ? `${d > 0 ? '+' : '−'}${rub(Math.abs(d))} за\u00a0поездку` : 'Та же цена за\u00a0поездку' }
}

function GalleryThumb({ path }) {
  const src = usePhoto(thumbnail(path))
  return <img src={src || undefined} alt="" />
}

function EnlargedPhoto({ path, fallback, alt }) {
  const original = usePhoto(originalPhoto(path), 'high')
  const [last, setLast] = useState(fallback)
  useLayoutEffect(() => {
    if (original) setLast(original)
  }, [original])
  return <img src={original || last || fallback || undefined} alt={alt} />
}

export function PickGallery({ car, prev, fav, lock, picking, deferThumbs }) {
  const photos = car.gallery.length ? car.gallery : [car.heroImage || car.image]
  const [active, setActive] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const detail = usePhoto(expanded ? null : detailPhoto(photos[active]), 'high')
  const studio = usePhoto(motionPhoto(car), 'high') || previewPhoto(car)
  const previous = prev && prev.id !== car.id ? decodedPhoto(mainPhoto(prev)) || decodedPhoto(motionPhoto(prev)) : null
  const [frame, setFrame] = useState({ src: detail || studio, before: previous })
  useLayoutEffect(() => {
    const next = detail || (frame.src === previewPhoto(car) && studio)
    if (next && next !== frame.src) setFrame({ src: next, before: frame.src })
  }, [detail, studio, car, frame.src])
  const change = (index) => setActive((index + photos.length) % photos.length)
  return (
    <div className="pick-gallery" style={{ visibility: picking ? 'hidden' : undefined }}>
      <div className="pick-photo photo-car" data-car={car.id} style={{ ...photoStyle(frame.src), backgroundSize: frame.src === studio ? 'contain' : undefined, aspectRatio: car.gallery.length ? '1372 / 960' : '1092 / 552' }}>
        {frame.before && <div key={frame.src} className="pick-photo-prev photo-car" style={photoStyle(frame.before)} />}
        {lock !== 'off' && <FocusLock key={car.id} still={lock === 'still'} />}
        <button type="button" className="pick-photo-open" onClick={() => setExpanded(true)} aria-label={`Увеличить фото ${car.model}`} />
        <FavToggle id={car.id} fav={fav} />
      </div>
      {photos.length > 1 && <div className="car-gallery-thumbs" role="group" aria-label={`Фотографии ${car.model}`}>
        {photos.map((src, i) => <button key={src} type="button" aria-label={`Фото ${i + 1}`} aria-pressed={i === active} onClick={() => setActive(i)}>
          {deferThumbs ? <img alt="" /> : <GalleryThumb path={src} />}
        </button>)}
      </div>}
      {expanded && <Sheet className="sheet-photo" onClose={() => setExpanded(false)}>
        <button type="button" className="photo-close" onClick={() => setExpanded(false)} aria-label="Закрыть"><ActionIcon kind="clear" /></button>
        <EnlargedPhoto path={photos[active]} fallback={frame.src} alt={`${car.model} — фото ${active + 1}`} />
        {photos.length > 1 && <div className="photo-controls"><button type="button" onClick={() => change(active - 1)} aria-label="Предыдущее фото"><Arrow dir="left" /></button><span>{active + 1} / {photos.length}</span><button type="button" onClick={() => change(active + 1)} aria-label="Следующее фото"><Arrow /></button></div>}
      </Sheet>}
    </div>
  )
}

function StudioPhoto({ car }) {
  const src = usePhoto(motionPhoto(car))
  return <img src={src || previewPhoto(car)} alt="" />
}

// «Ещё варианты под поездку»: три альтернативы и «Подобрать ещё» — куда идти, если эта машина не та
export function MoreCars({ car, query, items, onPick, onMore }) {
  const vf = useViewfinder('card')
  if (!items.length) return null
  return (
    <section className="more-cars">
      <h2>Ещё варианты под поездку</h2>
      <p className="muted">{nb(`Те же даты и цель. Нажми — сравним с ${car.model}.`)}</p>
      <div className="more-cars-grid" ref={vf}>
        {items.map(({ car: c }) => { const t = tradeoff(car, c, query); return (
          <button key={c.id} type="button" className="more-car" data-car={c.id} data-vf-item onClick={() => onPick(c.id)}>
            <span className="more-car-photo" data-vf-target><StudioPhoto car={c} /></span>
            <span className="more-car-body">
              <span className="more-car-model">{t.head} — {c.model}</span>
              {t.text && <span className="more-car-why">{t.text}</span>}
              <span className="muted">{t.price}</span>
            </span>
          </button>
        ) })}
        <button type="button" className="more-car more-car-ask" data-vf-item onClick={onMore}>
          <span className="more-car-photo" data-vf-target><ActionIcon kind="add" /></span>
          <span className="more-car-body">
            <span className="more-car-model">Подобрать ещё</span>
            <span className="muted">{nb('Поменяй цель, с кем едешь или что важно в машине')}</span>
          </span>
        </button>
      </div>
    </section>
  )
}

// Описание над параметрами: тип машины, цель, компания и где заберёшь — из того, что выбрал человек
const kindLines = {
  'Внедорожник': 'Настоящий внедорожник: ему всё равно, асфальт под колёсами или грунтовка после дождя.',
  'Кроссовер': 'Кроссовер, который одинаково спокойно едет по трассе и по просёлку.',
  'Седан': 'Седан для дороги: тихий на трассе и мягкий на неровностях.',
  'Лифтбек': 'Лифтбек с мягкой подвеской и большим багажником под заднюю дверь.',
}
const goalLines = {
  mountains: 'В горах держит дорогу на серпантине и не боится грунтовки к смотровым.',
  sea: 'Вдоль моря пробки, но на автомате они не утомляют.',
  city: 'В городе встанет в тесный карман у тротуара.',
  dacha: 'Грунтовку к даче после дождя проедет без нервов.',
  business: 'К встрече приедешь в чистой машине без оклейки.',
  highway: 'На трассе хватит мощности, чтобы спокойно обогнать фуру.',
}
export function carStory(car, { goal, companion, city, place }) {
  const people = {
    family: 'Сзади хватит места детскому креслу, а в багажник влезут чемоданы и коляска.',
    friends: `Сядут ${car.seats}, и сумки поместятся.`,
    two: 'Вдвоём просторно, заднее сиденье можно отдать под вещи.',
  }[companion?.id] ?? (hasNumber(car.trunk) ? `В багажник на ${car.trunk} л уйдут все сумки.` : null)
  const dest = place?.label ?? city?.routes?.[0]
  const pickup = city && `Заберёшь ${city.in} с полным баком${dest ? `, и можно сразу ехать: ${dest}` : ''}.`
  return [kindLines[car.kind] ?? `${car.model} — машина для дороги.`, goalLines[goal?.id], people, pickup].filter(Boolean).join(' ')
}

export function PickSpecs({ car, query, story, chosen, counting }) {
  const d = carDetails[car.id]
  const month = new Date(query.dateFrom || Date.now()).getMonth() + 1
  // Четыре главных цифры крупно, под каждой — что это даёт в поездке
  const hero = [
    car.drive === 'полный' && { num: '4×4', why: 'Полный привод — грунтовка не страшна' },
    hasNumber(car.clearance) && { num: car.clearance, unit: 'мм', why: 'Клиренс — бордюры и ямы проедешь' },
    hasNumber(car.trunk) && { num: car.trunk, unit: 'л', why: 'Багажник — влезут чемоданы' },
    hasNumber(car.range) && { num: car.range, unit: 'км', why: 'Запас хода — реже на заправку' },
    hasNumber(car.power) && { num: car.power, unit: 'л.с.', why: 'Мощность — обгон без нервов' },
    hasNumber(car.seats) && { num: car.seats, unit: 'мест', why: 'Места хватит всем' },
  ].filter(Boolean).slice(0, 4)
  const shown = hero.map((h) => h.unit ?? 'привод')
  const rows = [
    ['Тип', car.kind?.toLowerCase()], ['Привод', !shown.includes('привод') && car.drive], ['Клиренс', !shown.includes('мм') && d.clearance], ['Коробка', car.gearbox], ['Мест', !shown.includes('мест') && car.seats],
    ['Багажник', !shown.includes('л') && d.bags], ['Двигатель', car.engine], ['Расход', d.fuel], ['Запас хода', !shown.includes('км') && d.range], ['Топливо', car.fuelType],
    ...([3, 4, 10, 11].includes(month) ? [['Резина', d.winter ? 'уже зимняя, шипы' : 'летняя']] : []),
  ].filter(([, value]) => value != null && value !== '' && value !== false)
  return (
    <section className="pick-details">
      <h2 key={chosen ? 'chosen' : 'why'} className="swap-in">{chosen ? nb('Хороший выбор, и вот почему') : 'Почему именно эта машина'}</h2>
      {story && <p className="pick-story">{nb(story)}</p>}
      <div className="pick-figures">{hero.map((h) => <div key={h.why}><span className="pick-figure">{typeof h.num === 'number' ? <CountText key={`${car.id}-${counting}`} text={String(h.num)} /> : h.num}{h.unit && <small>{h.unit}</small>}</span><p>{nb(h.why)}</p></div>)}</div>
      <dl className="pick-details-list">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  )
}

// Смена машины из «Ещё вариантов»: рамка берёт карточку, фон гаснет, машина выходит в центр,
// там проверяем её под цель, потом она встаёт на место прежней. Пропуск — клик или Esc.
export function CarCheck({ car, goal, onSwap, onDone }) {
  const [step, setStep] = useState(-1)
  const [plate, setPlate] = useState(null)
  const done = useRef({ onSwap, onDone })
  done.current = { onSwap, onDone }
  useEffect(() => {
    preloadPhoto(mainPhoto(car), 'high')
    preloadPhoto(motionPhoto(car), 'high')
    let alive = true, swapped = false, fly = null, veil = null, photo = null
    const frame = flyFrame('card', 28)
    const overflow = document.body.style.overflow
    const swap = () => { if (!swapped) { swapped = true; done.current.onSwap() } }
    const cleanup = () => {
      alive = false
      frame.remove(); fly?.el.remove(); veil?.remove()
      if (photo) photo.style.visibility = ''
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', skip, true)
    }
    const skip = () => { if (!alive) return; cleanup(); swap(); window.scrollTo({ top: 0, behavior: 'instant' }); done.current.onDone() }
    const onKey = (event) => { if (event.key === 'Escape') skip() }
    const next = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    window.addEventListener('keydown', onKey)
    setTimeout(() => alive && window.addEventListener('pointerdown', skip, true))
    ;(async () => {
      const card = document.querySelector(`.more-car[data-car="${car.id}"] [data-vf-target]`)
      if (!card) return skip()
      // 1. Захват карточки
      const from = card.getBoundingClientRect()
      await frame.to(from, 10, 0)
      await frame.to(from, 6, 160)
      await frame.press(from, 6)
      if (!alive) return
      // 2. Фон гаснет, машина выходит в центр
      const studio = motionPhoto(car)
      fly = flyPhoto(from, `url("${decodedPhoto(studio) || previewPhoto(car)}")`, { contain: true })
      veil = document.createElement('div')
      veil.className = 'capture-veil'
      document.body.appendChild(veil)
      document.body.style.overflow = 'hidden'
      await veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'forwards' }).finished
      window.scrollTo({ top: 0, behavior: 'instant' })
      const w = Math.min(innerWidth - 32, 640), h = w * 9 / 16
      const mid = new DOMRect((innerWidth - w) / 2, Math.max(24, (innerHeight - h) / 2 - 48), w, h)
      await Promise.all([fly.move(from, mid, 450, 16, 16, 'cubic-bezier(.16, 1, .3, 1)'), frame.to(mid, 24, 450)])
      if (!alive) return
      // 3. Проверка под цель: рамка наводится неплотно и сходится
      setPlate({ left: mid.left, width: mid.width, top: mid.bottom + 16 })
      for (const [i, pad] of [[0, 16], [1, 10], [2, 4]]) {
        setStep(i)
        await Promise.all([frame.to(mid, pad, 600), frame.wait(750)])
        if (!alive) return
      }
      setStep(3)
      await frame.to(mid, 0, 160)
      await frame.press(mid)
      if (!alive) return
      // 4. Машина встаёт на место прежней, рамка садится в фокус главного фото
      swap()
      await next()
      photo = document.querySelector('.e2 .pick-photo')
      if (!photo || !alive) return skip()
      photo.style.visibility = 'hidden'
      const to = photo.getBoundingClientRect()
      const hero = getComputedStyle(photo).backgroundImage
      const shot = flyPhoto(mid, hero, { contain: photo.style.backgroundSize === 'contain' })
      shot.el.style.opacity = 0
      shot.move(mid, mid, 0)
      await shot.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'forwards' }).finished
      fly.el.remove(); fly = shot
      frame.retarget('photo', 32)
      veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, delay: 100, easing: 'ease-out', fill: 'forwards' })
      await Promise.all([fly.move(mid, to, 550), frame.to(lockRect(photo), 0, 550, 'cubic-bezier(.22,1,.36,1)')])
      if (!alive) return
      cleanup()
      done.current.onDone()
    })()
    return cleanup
  }, [])
  const mountain = goal?.id === 'mountains'
  const captions = mountain ? [
    ['Смотрим, подойдёт ли для гор', car.model],
    ['Проверяем полный привод', car.drive ? `${car.drive[0].toUpperCase() + car.drive.slice(1)} привод` : 'Данные о приводе не указаны'],
    ['Сверяем клиренс', hasNumber(car.clearance) ? `${car.clearance} мм · для гор нужно от 180 мм` : 'Данные о клиренсе не указаны'],
  ] : [
    ['Смотрим, подойдёт ли для поездки', car.model],
    [goal ? `Учитываем: ${goal.label.toLowerCase()}` : 'Сверяем характеристики', goal?.hint || carSummary(car)],
    ['Сверяем параметры', carSummary(car)],
  ]
  if (!plate || step < 0 || step > 2) return null
  return createPortal(
    <div className="car-check" style={plate} role="status" aria-live="polite">
      <div className="car-check-caption" key={step}><strong>{nb(captions[step][0])}</strong><span>{nb(captions[step][1])}</span></div>
      <span className="car-check-skip">Пропустить <small>Esc</small></span>
    </div>, document.body,
  )
}

export function E2({ picking, query, setQuery, fav, onBack, onPick, openPicker }) {
  const [prev, setPrev] = useState(null) // машина до последнего переключения
  const [pickedId, setPickedId] = useState(null) // выбрал из альтернатив вручную
  const [datesOpen, setDatesOpen] = useState(false)
  const [placeOpen, setPlaceOpen] = useState(false)
  const [continueToExtras, setContinueToExtras] = useState(false)
  const [check, setCheck] = useState(null) // id машины, которую проверяем на главном фото
  const [stillId, setStillId] = useState(null) // рамку фокуса привела сцена — без повторного захвата
  const res = pickCar(query)
  const { goal, places, companion, active, fit } = res
  const car = fit.find((c) => c.id === pickedId) ?? res.car
  const skipped = places.filter((p) => !car || !p.test(car))
  const location = findPlace(query)
  const [paramsOpen, setParamsOpen] = useState(false)

  const change = (patch) => {
    if (car) setPrev(car)
    setPickedId(null)
    setQuery((q) => ({ ...q, ...patch }))
  }
  const chooseNow = (id) => { setPrev(car); setPickedId(id); window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }) }
  const choose = (id) => {
    if (reducedMotion()) chooseNow(id)
    else setCheck(id)
  }
  const togglePref = (id) => change({ prefs: query.prefs.includes(id) ? query.prefs.filter((x) => x !== id) : [...query.prefs, id] })

  // Рекомендации сохраняют выбранную цель, спутников и локальные планы.
  // Минимум один вариант: если под места ничего нет — ослабляем фильтр, затем берём любые машины
  const strict = car ? fit.filter((c) => c.id !== car.id && places.every((p) => p.test(c))) : []
  const loose = car ? fit.filter((c) => c.id !== car.id) : []
  const alternatives = strict.length ? strict : loose.length ? loose : car ? cars.filter((c) => c.id !== car.id) : []
  // Внизу Э2 — три варианта под ту же поездку: сначала с явным плюсом, потом остальные по цене
  const moreCars = car ? [...alternatives.map((c) => ({ car: c, label: goods(car, c, query)[0] || (tripTotal(c, query) < tripTotal(car, query) ? `Дешевле на ${rub(tripTotal(car, query) - tripTotal(c, query))}` : null) }))]
    .sort((a, b) => Boolean(b.label) - Boolean(a.label)).slice(0, 3) : []

  const fixes = !car ? active.filter((o) => pickCar(query, query.prefs.filter((x) => x !== o.id)).car) : []

  const datesMissing = query.mode === 'days' && (!query.dateFrom || !query.dateTo || query.dateTo < query.dateFrom)
  const continueWith = (nextQuery) => {
    if (!nextQuery.locationId) { setPlaceOpen(true); return }
    if (nextQuery.mode === 'days' && (!nextQuery.dateFrom || !nextQuery.dateTo || nextQuery.dateTo < nextQuery.dateFrom)) { setDatesOpen(true); return }
    setContinueToExtras(false)
    const nextCar = pickCar(nextQuery).fit.find((candidate) => candidate.id === pickedId) ?? pickCar(nextQuery).car
    if (nextCar) onPick(nextCar.id)
  }
  const startExtras = () => { setContinueToExtras(true); continueWith(query) }
  const cells = () => (
    <div className="book-tiles cells-card">
      <TripTile icon="Цель" label="Про поездку" value={paramsText(query)} empty={!paramsText(query) && 'Можно уточнить'} onClick={() => setParamsOpen(true)} />
      <TripTile icon={location?.type ?? 'Адрес'} label="Где заберёшь" value={location && `${location.name}${query.returnMode !== 'same' ? ` · вернуть: ${query.returnMode === 'point' ? returnText(query) : returnText(query).toLowerCase()}` : ''}`} empty={!location && 'Выбери место'} onClick={() => setPlaceOpen(true)} />
      <TripTile icon="Даты" label="Когда" value={whenText(query)} empty={datesMissing && whenText(query)} onClick={() => setDatesOpen(true)} />
    </div>
  )

  return (
    <main className={`e2 ${check ? 'is-checking' : ''}`}>
      <button className="link-back" onClick={onBack}><Arrow dir="left" />На главную</button>

      <div className="e2-layout">
        <div className="e2-main">
          {car ? (
            <div className="pick-card">
              <div className="pick-heading">
                <h1 className="pick-title swap-in" key={car.id}>{car.model}</h1>
                {skipped.length > 0 && <div className="pick-reason">{skipped.map((item) => <div className="pick-route-note" key={item.id}>Не удалось учесть: {item.label.toLowerCase()}</div>)}</div>}
              </div>
              <PickGallery picking={picking} deferThumbs={picking || !!check} key={car.id} car={car} prev={prev} fav={fav} lock={check ? 'off' : stillId === car.id ? 'still' : 'on'} />
              <PickSpecs car={car} query={query} chosen={car.id === pickedId} counting={!check} story={carStory(car, { goal, companion, city: cities[location?.city ?? query.cityId], place: places.find((p) => p.test(car)) })} />
              <MoreCars car={car} query={query} items={moreCars} onPick={choose} onMore={() => setParamsOpen(true)} />
            </div>
          ) : (
            <div className="empty">
              <h2>Под всё сразу машины нет</h2>
              {fixes.length > 0 ? (
                <div className="avail-options">
                  {fixes.map((o) => <button key={o.id} className="btn-secondary btn-sm" onClick={() => togglePref(o.id)}>Убрать «{o.label}»</button>)}
                </div>
              ) : (
                <button className="btn-secondary" onClick={() => change({ prefs: [], planIds: [], companion: '' })}>Сбросить цели и теги</button>
              )}
            </div>
          )}

        </div>

        <aside className="e2-aside">
          {car && (
            <>
            {cells()}
            <div className="book-card">
              <div className="book-sum">
                <div className="price-big">{rub(tripTotal(car, query))}</div>
                <div className="muted">за {unitsText(query)}{query.extraIds.length ? ', с допами' : ''}{isNow(query) && location ? ` · подадим через ${location.etaMin + car.etaAdd} мин` : ''}</div>
              </div>
              <button className="btn-primary" onClick={startExtras}>Далее</button>
              <div className="book-note muted">✓ Бесплатная отмена за 48 ч</div>
            </div>
            </>
          )}

        </aside>
      </div>

      {check && <CarCheck key={check} car={cars.find((item) => item.id === check)} goal={goal}
        onSwap={() => { setPrev(car); setPickedId(check) }} onDone={() => { setStillId(check); setCheck(null) }} />}
      {paramsOpen && <ParamsPicker query={query} onApply={(patch) => { change(patch); setParamsOpen(false) }} onClose={() => setParamsOpen(false)} />}
      {placeOpen && <PlacePicker query={query} group="all" onClose={() => { setPlaceOpen(false); setContinueToExtras(false) }}
        onPick={(place, address = '') => { const next = { ...query, locationId: place.id, cityId: place.city, address }; setQuery(next); setPlaceOpen(false); if (continueToExtras) continueWith(next) }} />}
      {datesOpen && <DatePicker query={query} onClose={() => { setDatesOpen(false); setContinueToExtras(false) }}
        onApply={(patch) => { const next = { ...query, ...patch, mode: 'days' }; setQuery(next); setDatesOpen(false); if (continueToExtras) continueWith(next) }} />}

    </main>
  )
}

/* ---------- Э3 Машина, допы, калькулятор ---------- */

function ExtraControl({ x, query, toggle, card }) {
  const perLabel = (x) => (x.price === 0 ? 'бесплатно' : `${rub(x.price)}${x.per === 'day' ? ' / сутки' : ' за\u00a0аренду'}`)

  return (
    <label className={`extra ${card ? 'kit-extra' : ''} ${query.extraIds.includes(x.id) ? 'on' : ''}`}>
      <span className="extra-text"><span className="extra-name">{x.name}</span>
        {x.note && <span className="kit-note">{x.note}</span>}
        <span className="extra-price">{perLabel(x)}</span>
      </span>
      <input type="checkbox" role="switch" className="switch" checked={query.extraIds.includes(x.id)} onChange={() => toggle(x.id)} />
    </label>
  )
}

export function E3({ query, setQuery, carId, cameFrom, fav, onBack, onPickOther, openPicker, onBook }) {
  const car = cars.find((c) => c.id === carId)
  const d = carDetails[car.id]
  const location = findPlace(query)
  const city = cities[location?.city ?? query.cityId]
  const widgetRef = useRef(null)
  const [edit, setEdit] = useState(null) // 'when' | 'return' | 'goal'
  const [showBill, setShowBill] = useState(false)
  // Цель поездки: если машину открыли с главной, её ещё нет — предлагаем только цели под эту машину
  const goal = plans.find((p) => !p.local && query.planIds.includes(p.id))
  const tripPlans = plans.filter((p) => query.planIds.includes(p.id))
  const localGoal = tripPlans.find((p) => p.local)
  const suggestedIds = [...new Set(tripPlans.flatMap((p) => p.extraIds ?? []))]
  const suggested = extras.filter((x) => suggestedIds.includes(x.id))
  const otherExtras = extras.filter((x) => !suggestedIds.includes(x.id))
  const carGoals = cityPlans(location?.city ?? query.cityId).filter((p) => !p.local && p.test(car))
  const pickGoal = (p) => {
    setQuery((q) => ({ ...q, planIds: [p.id], extraIds: union(q.extraIds, p.extraIds ?? []) }))
    setEdit(null)
  }

  const ready = queryReady(query)
  const status = ready ? availability(car, query.locationId) : null
  const chosen = extras.filter((x) => query.extraIds.includes(x.id))
  const total = tripTotal(car, query)

  const placesHere = locations.filter((l) => l.city === (location?.city ?? query.cityId) && l.id !== query.locationId && !d.unavailableAt.includes(l.id))

  const toggle = (id) => setQuery((q) => ({ ...q, extraIds: q.extraIds.includes(id) ? q.extraIds.filter((x) => x !== id) : [...q.extraIds, id] }))
  const scrollToWidget = () => widgetRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
  const book = () => onBook()
  const extraControl = (x, card = false) => <ExtraControl key={x.id} x={x} query={query} toggle={toggle} card={card} />
  const contextTiles = (
    <div className="book-tiles">
      <TripTile img={`${import.meta.env.BASE_URL}${car.heroImage || car.image}`} label="Твоя машина" value={car.model} onClick={onPickOther} />
      <TripTile icon="Цель" label="Цель поездки" value={localGoal?.label || goal?.label} empty={!(localGoal || goal) && 'Выбери цель'} warn={goal && !goal.test(car)} onClick={() => setEdit('goal')} />
      {goal && !goal.test(car) && <div className="goal-warn">Для «{goal.label}» {car.model} так себе: нужен {goal.hint[0].toLowerCase() + goal.hint.slice(1)}.{' '}<button type="button" className="link" onClick={onPickOther}>Подобрать под цель</button></div>}
      <TripTile icon={location?.type ?? 'Адрес'} label="Где заберёшь" value={location?.name} empty={!location && 'Выбери место'} onClick={() => openPicker('all')} />
      <TripTile icon="Даты" label="Когда" value={whenText(query)} onClick={() => setEdit('when')} />
      <TripTile icon="Возврат" label="Где вернёшь" value={returnText(query)} onClick={() => setEdit('return')} />
    </div>
  )
  const bill = <dl className="bill">
    <dt>Аренда, {unitsText(query)}</dt><dd>{rub(rentPrice(car, query))}</dd>
    {chosen.map((x) => <Fragment key={x.id}><dt>{x.name}</dt><dd>{rub(extraCost(x, query))}</dd></Fragment>)}
    <dt>Подача и возврат</dt><dd className="bill-inc">включено</dd>
    <div className="bill-rule" />
    <dt>Залог, разморозим после возврата</dt><dd>{rub(d.deposit)}</dd>
    <div className="bill-rule" />
    <dt className="bill-sum">Всего с залогом</dt><dd className="bill-sum">{rub(total + d.deposit)}</dd>
  </dl>

  return (
    <main className="e3">
      <button className="link-back" onClick={onBack}><Arrow dir="left" />{cameFrom === 'e2' ? 'Сменить машину — допы сохранятся' : 'На главную'}</button>

      <div className="e3-layout">
        <div className="e3-mobile-context">{contextTiles}</div>
        <div className="e3-main">
          <div className="extras-intro">
            <h1>{goal ? `Всё для поездки ${goal.label.toLowerCase()}` : 'Всё для поездки'}</h1>
            <p>{suggested.length ? 'Собрали под твои планы. Можно поменять каждую деталь.' : 'Выбери допы, которые пригодятся в дороге.'}</p>
          </div>
          {suggested.length > 0 && <section className="kit-panel">
            <div className="kit-heading"><div><h2>Собрали для тебя</h2><p>{localGoal?.label || goal?.label}{ready ? ` · на ${unitsText(query)}` : ''}</p></div>
              <span className="kit-count">{suggested.filter((x) => query.extraIds.includes(x.id)).length} из {suggested.length} выбрано</span>
            </div>
            <div className="kit-grid">{suggested.map((x) => extraControl(x, true))}</div>
          </section>}
          <section className="e3-section e3-more-extras acc">
            <div className="extras-section-head"><div><h2>{suggested.length ? 'Дополнить поездку' : 'Допы для поездки'}</h2><p className="muted">Что ещё пригодится в дороге</p></div></div>
            {[['car', 'Для машины'], ['trip', 'Для поездки']].map(([g, title]) => {
              const items = otherExtras.filter((x) => x.group === g)
              return items.length > 0 && <details key={g} open><summary>{title}<ActionIcon kind="add" /></summary><div className="extras">{items.map((x) => extraControl(x))}</div></details>
            })}
          </section>
          <section className="e3-section e3-terms acc">
            <h2>Как всё устроено</h2>
            <details><summary>Как заберёшь машину<ActionIcon kind="add" /></summary><p>{location ? `${location.name}: ${location.meet}` : 'Выбери место получения'}. Встречает сотрудник — 10 минут. Вместе осматриваем машину, показываем допы и отдаём ключи.</p></details>
            <details><summary>Как вернуть и получить залог<ActionIcon kind="add" /></summary><p>{city?.dropoff}. {rentTerms.fuel}. Залог {rub(d.deposit)} — размораживаем на карте после осмотра.</p></details>
            <details><summary>Условия поездки<ActionIcon kind="add" /></summary><p>{query.extraIds.includes('unlimited') ? 'Пробег без ограничений' : rentTerms.mileage}. Водитель: {rentTerms.driver}. {city?.regions}. {rentTerms.insurance}</p></details>
          </section>
        </div>

        <aside className="e3-aside" ref={widgetRef}>
          <div className="e3-desktop-context">{contextTiles}</div>

          {status === 'place' && (
            <div className="avail no">
              <div>В точке «{location.name}» этой машины нет. Можно забрать здесь:</div>
              <div className="avail-options">
                {placesHere.map((l) => (
                  <button type="button" key={l.id} className="filter" onClick={() => setQuery((q) => ({ ...q, locationId: l.id, address: '' }))}>{l.name}</button>
                ))}
              </div>
            </div>
          )}
          {status === 'sold' && <div className="avail no">Эту машину разобрали</div>}

          {ready && <div className="book-sum-tile">
          {status === 'ok' && (
            <>
              <div className="price-head"><div className="price-big">{rub(total)}</div>
              <div className="muted">за {unitsText(query)}{chosen.length ? ', с допами' : ''}</div></div>
              {bill}
            </>
          )}
          <button className="btn-primary btn-book" disabled={status === 'sold' || status === 'place'}
            onClick={book}>Забронировать</button>
          {status === 'ok' && <div className="book-note muted">✓ Бесплатная отмена за 48 ч</div>}
          </div>}
          {edit === 'when' && (query.mode === 'hours'
            ? <HoursPicker query={query} location={location} onApply={(patch) => { setQuery((q) => ({ ...q, ...patch })); setEdit(null) }} onClose={() => setEdit(null)} />
            : <DatePicker query={query} onApply={(patch) => { setQuery((q) => ({ ...q, ...patch })); setEdit(null) }} onClose={() => setEdit(null)} />)}
          {edit === 'goal' && (
            <Sheet className="sheet-dates" onClose={() => setEdit(null)}>
              <h2 className="dates-title">Цель поездки</h2>
              <div className="dates-scroll">
                <p className="muted">Только цели, для которых подходит {car.model}</p>
                {carGoals.map((p) => (
                  <button key={p.id} type="button" className={`row-cell goal-option ${goal?.id === p.id ? 'on' : ''}`} onClick={() => pickGoal(p)}>
                    <span className="row-text"><span className="plan-label">{p.label}</span><span className="plan-hint">{p.hint}</span></span>
                    {goal?.id === p.id && <span className="row-arrow">✓</span>}
                  </button>
                ))}
                <p className="muted goal-other">Для других целей лучше другая машина — <button type="button" className="link" onClick={() => { setEdit(null); onPickOther() }}>подобрать под цель</button></p>
              </div>
            </Sheet>
          )}
          {edit === 'return' && <ReturnPicker query={query} onApply={(patch) => { setQuery((q) => ({ ...q, ...patch })); setEdit(null) }} onClose={() => setEdit(null)} />}

          {(status === 'sold' || status === 'place') && (
            <button className="btn-secondary" onClick={onPickOther}>Подобрать другую — допы сохранятся</button>
          )}
        </aside>
      </div>

      <div className="e3-bar">
        <button type="button" className="e3-bar-price" onClick={status === 'ok' ? () => setShowBill(true) : scrollToWidget}>
          <span className="price">{status === 'ok' ? rub(total) : `${rub(car.pricePerDay)} / сутки`}</span>
          <span className="muted">{status === 'ok' ? `за ${unitsText(query)} · расчёт` : status ? 'недоступна' : 'укажи, где и когда'}</span>
        </button>
        <button className="btn-primary" onClick={status === 'ok' ? book : scrollToWidget}>{status === 'ok' ? 'Забронировать' : 'Где и когда'}</button>
      </div>
      {showBill && <Sheet className="sheet-center e3-bill-sheet" onClose={() => setShowBill(false)}>
        <div className="sheet-head"><h2>Расчёт поездки</h2><button type="button" onClick={() => setShowBill(false)} aria-label="Закрыть"><ActionIcon kind="clear" /></button></div>
        <div className="price-big">{rub(total)}</div>{bill}
      </Sheet>}
    </main>
  )
}

/* ---------- Вход (для избранного) ---------- */

const banks = ['Сбер', 'Т-Банк', 'Альфа-Банк', 'ВТБ', 'Точка']
const bankClient = { phone: '+7 999 123-45-67', name: 'Иван Петров', birth: '12.04.1990' }

const fmtPhone = (digits) => {
  const d = digits.padEnd(10, '_')
  return `+7 ${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6, 8)}-${d.slice(8, 10)}`
}
export function Login({ onLogin }) {
  const [way, setWay] = useState('sms') // 'sms' | 'bank'
  const pillRef = useRef(null)
  usePill(pillRef, way)
  const [digits, setDigits] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [code, setCode] = useState('')
  const [resend, setResend] = useState(0)
  const [error, setError] = useState('')
  const [bankLoading, setBankLoading] = useState(null)

  useEffect(() => {
    if (resend <= 0) return
    const id = setTimeout(() => setResend((s) => s - 1), 1000)
    return () => clearTimeout(id)
  }, [resend])

  const onPhone = (e) => {
    let d = e.target.value.replace(/\D/g, '')
    if (d.startsWith('7') || d.startsWith('8')) d = d.slice(1)
    setDigits(d.slice(0, 10))
    setError('')
  }
  const sendCode = () => {
    if (digits.length < 10) { setError('Введи номер полностью'); return }
    setCodeSent(true); setResend(59)
  }
  const onCode = (e) => {
    const c = e.target.value.replace(/\D/g, '').slice(0, 4)
    setCode(c)
    if (c.length === 4) onLogin({ phone: fmtPhone(digits), viaBank: false })
  }
  const viaBank = (b) => {
    setBankLoading(b)
    setTimeout(() => onLogin({ phone: bankClient.phone, viaBank: true, bank: b }), 1000)
  }

  return (
    <div className="login">
      <div className="mode-toggle" ref={pillRef}>
        <button type="button" className={way === 'sms' ? 'active' : ''} onClick={() => setWay('sms')}>По SMS</button>
        <button type="button" className={way === 'bank' ? 'active' : ''} onClick={() => setWay('bank')}>Через банк</button>
      </div>

      {way === 'sms' ? (
        <>
          <div className={`field ${error ? 'has-error' : ''}`}>
            <label htmlFor="phone">Телефон</label>
            <input id="phone" inputMode="tel" placeholder="+7 ___ ___-__-__" value={digits ? fmtPhone(digits).replace(/[_ -]+$/, '') : ''}
              onChange={onPhone} disabled={codeSent} />
            {error && <div className="error">{error}</div>}
          </div>
          {!codeSent ? (
            <button type="button" className="btn-primary" onClick={sendCode}>Получить код</button>
          ) : (
            <div className="field">
              <label htmlFor="code">Код из SMS</label>
              <input id="code" inputMode="numeric" autoFocus placeholder="4 цифры, подойдёт любой" value={code} onChange={onCode} />
              <div className="muted">
                {resend > 0 ? `Отправить ещё раз через 0:${String(resend).padStart(2, '0')}` :
                  <button type="button" className="link-back" onClick={() => setResend(59)}>Отправить ещё раз</button>}
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="muted">Банк передаст имя и дату рождения — не придётся вводить вручную.</p>
          <div className="banks">
            {banks.map((b) => (
              <button type="button" key={b} className="btn-secondary" disabled={!!bankLoading} onClick={() => viaBank(b)}>
                {bankLoading === b ? 'Входим…' : b}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/* ---------- Подтверждение и детали поездки ---------- */

function BookingEditor({ booking, car, extrasOnly, onSave, onClose }) {
  const [draft, setDraft] = useState(booking.query)
  const [picker, setPicker] = useState(null)
  const back = () => setPicker(null)
  const apply = (patch) => { setDraft({ ...draft, ...patch }); back() }
  const place = findPlace(draft)
  const total = tripTotal(car, draft)
  const { from, to } = bookingTimes({ ...booking, query: draft })
  const toggle = (id) => setDraft({ ...draft, extraIds: draft.extraIds.includes(id)
    ? draft.extraIds.filter((x) => x !== id) : [...draft.extraIds, id] })
  const error = availability(car, draft.locationId) !== 'ok' ? 'Машина недоступна в этой точке. Выбери другую.'
    : from !== bookingTimes(booking).from && from <= Date.now() ? 'Выбери время получения в будущем.'
    : to <= from ? 'Вернуть машину нужно позже, чем забрать.' : null

  if (picker === 'place') return <PlacePicker query={draft} localOnly onClose={back}
    onPick={(l, address = '') => apply({ locationId: l.id, address })} />
  if (picker === 'when') return draft.mode === 'hours'
    ? <HoursPicker scheduledOnly query={draft} location={place} onApply={apply} onClose={back} />
    : <DatePicker query={draft} onApply={apply} onClose={back} />
  if (picker === 'return') return <ReturnPicker query={draft} onApply={apply} onClose={back} />

  return (
    <Sheet className={extrasOnly ? 'sheet-dates' : 'sheet-center booking-edit'} onClose={onClose}>
      <h2 className={extrasOnly ? 'dates-title' : ''}>{extrasOnly ? 'Допы для поездки' : 'Изменить бронь'}</h2>
      {extrasOnly ? <div className="dates-scroll">
        {extras.map((x) => <ExtraControl key={x.id} x={x} query={draft} toggle={toggle} />)}
      </div> : <div className="book-tiles">
        <TripTile label="Где заберёшь" icon={place.type} value={place.name} onClick={() => setPicker('place')} />
        <TripTile label="Когда" icon="Даты" value={whenText(draft)} onClick={() => setPicker('when')} />
        <TripTile label="Где вернёшь" icon="Возврат" value={returnText(draft)} onClick={() => setPicker('return')} />
      </div>}
      <div className="edit-total" aria-live="polite">
        {error ? <span className="error">{error}</span> : <><span>За поездку · {unitsText(draft)}</span><b>{rub(total)}</b></>}
      </div>
      <div className="dates-foot">
        <button className="btn-secondary" onClick={onClose}>Закрыть</button>
        <button className="btn-primary" disabled={!!error} onClick={() => {
          onSave({ ...booking, query: draft, total })
          onClose()
        }}>Сохранить</button>
      </div>
    </Sheet>
  )
}

export function Final({ booking, onHome, onBookings, onSave, onCancel, animate = false }) {
  const [edit, setEdit] = useState(null)
  const { query } = booking
  const car = cars.find((c) => c.id === booking.carId)
  const place = findPlace(query)
  const goal = plans.find((p) => p.local && query.planIds.includes(p.id)) || plans.find((p) => query.planIds.includes(p.id))
  const chosen = extras.filter((x) => query.extraIds.includes(x.id))
  const pickup = bookingTimes(booking).from + (isNow(query) ? (place.etaMin + car.etaAdd) * 60000 : 0)
  const start = new Date(pickup).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
  const meet = place.type === 'Адрес' && query.address ? 'Встретим у подъезда' : place.meet
  const close = () => setEdit(null)

  return (
    <main className={`final ${animate ? 'final-confirmation' : ''}`}>
      <nav className="final-actions">
        <button className="link-back" onClick={onHome}><Arrow dir="left" />На главную</button>
        <button className="link" onClick={onBookings}>Все бронирования</button>
      </nav>
      <div className="e3-layout">
        <div className="final-main">
          <div className="final-kick">✓ Бронь № {booking.id} подтверждена</div>
          <h1 className="final-title">Машина будет ждать тебя здесь</h1>
          <div className="final-place"><b>{start}</b> · {place.name}</div>
          <MeetingMap place={place} />
          <p className="final-meet">{meet}.</p>
          <section className="final-next">
            <h2>Что дальше</h2>
            <ol className="steps">
              <li><b>{pickup - booking.createdAt >= HOUR ? 'За час до встречи' : 'Перед встречей'}</b>
                <span>Пришлём SMS с точкой встречи. Возьми с собой права и карту для залога.</span>
                <div className="final-sms"><span>SMS · ON MOVE</span>{start}. {car.model}, {place.name}. {meet}.</div>
              </li>
              <li><b>На месте · 10 минут</b><span>Вместе осмотрим и сфотографируем машину. Акт пришлём на телефон.</span></li>
              <li><b>Можно ехать</b><span>Передадим ключи. Бак полный, всё для поездки готово.</span></li>
            </ol>
          </section>
        </div>
        <aside className="e3-aside">
          <div className="book-tiles">
            <TripTile img={import.meta.env.BASE_URL + (car.heroImage || car.image)} label="Твоя машина" value={car.model} />
            {goal && <TripTile icon="Цель" label="Цель поездки" value={goal.label} />}
            <TripTile icon={place.type} label="Где заберёшь" value={place.name} />
            <TripTile icon="Даты" label="Когда" value={whenText(query)} />
            <TripTile icon="Возврат" label="Где вернёшь" value={returnText(query)} />
          </div>
          <div className="book-sum-tile">
            {chosen.length > 0 && <div className="final-cost"><span>Аренда</span><b>{rub(rentPrice(car, query))}</b></div>}
            {chosen.map((x) => <div className="final-cost" key={x.id}><span>{x.name}</span><b>{rub(extraCost(x, query))}</b></div>)}
            <button className="final-extras" onClick={() => setEdit('extras')}>
              {chosen.length ? 'Добавить или убрать допы' : 'Добавить допы'}<ActionIcon kind="add" />
            </button>
            <div className="final-cost"><span>Итого за {unitsText(query)}</span><b className="price-big">{rub(booking.total)}</b></div>
          </div>
          <button className="btn-secondary" onClick={() => setEdit('trip')}>Изменить бронь</button>
          <button className="link trip-cancel-link" onClick={() => setEdit('cancel')}>Отменить бронь</button>
        </aside>
      </div>
      {edit === 'cancel' && <CancelBooking booking={booking} onClose={close} onCancel={(b) => { onCancel(b); onBookings() }} />}
      {(edit === 'trip' || edit === 'extras') && <BookingEditor booking={booking} car={car} extrasOnly={edit === 'extras'} onSave={onSave} onClose={close} />}
    </main>
  )
}

/* ---------- Бронирования ---------- */

const HOUR = 60 * 60 * 1000
// Начало и конец аренды по запросу брони
function bookingTimes(b) {
  const q = b.query
  if (q.mode === 'hours') {
    const from = q.start === 'now' ? b.createdAt : new Date(`${isoDay(new Date(b.createdAt))}T${q.start}`).getTime()
    return { from, to: from + q.hours * HOUR }
  }
  return { from: new Date(`${q.dateFrom}T${q.timeFrom}`).getTime(), to: new Date(`${q.dateTo}T${q.timeTo}`).getTime() }
}
function bookingStatus(b) {
  if (b.cancelled) return 'cancel'
  // В демо нет события передачи ключей. До конца аренды бронь ждёт выдачи.
  return Date.now() < bookingTimes(b).to ? 'up' : 'done'
}
const statusLabel = { up: 'Подтверждена', done: 'Завершена', cancel: 'Отменена' }

function CancelBooking({ booking: confirm, onCancel, onClose }) {
  return (
    <Sheet className="sheet-center" onClose={onClose}>
      <h2>Отменить бронь?</h2>
      <p className="muted">{cars.find((c) => c.id === confirm.carId).model}, {whenText(confirm.query)}. {bookingTimes(confirm).from - Date.now() > 48 * HOUR && 'Отмена бесплатная.'}</p>
      <div className="trips-confirm">
        <button className="btn-secondary" onClick={onClose}>Оставить</button>
        <button className="btn-primary" onClick={() => { onCancel(confirm); onClose() }}>Отменить бронь</button>
      </div>
    </Sheet>
  )
}

export function Bookings({ bookings, onHome, onShow, onRepeat, onCancel }) {
  const [confirm, setConfirm] = useState(null)
  const active = bookings.filter((b) => bookingStatus(b) === 'up')
  const past = bookings.filter((b) => ['done', 'cancel'].includes(bookingStatus(b)))
  const card = (b) => {
    const car = cars.find((c) => c.id === b.carId)
    const st = bookingStatus(b)
    return (
      <div key={b.id + b.createdAt} className={`trip ${st === 'done' || st === 'cancel' ? 'trip-past' : ''}`}>
        <div className="trip-photo photo-car" style={carPhoto(car)} />
        <div className="trip-body">
          <div className="trip-top"><b className="trip-model">{car.model}</b><span className={`trip-status trip-${st}`}>{statusLabel[st]}</span></div>
          <div className="trip-info">
            <div><span className="muted">Где · </span>{findPlace(b.query)?.name}</div>
            <div><span className="muted">Когда · </span>{whenText(b.query)}</div>
            <div><span className="muted">Вернуть · </span>{returnText(b.query)}</div>
          </div>
          <div className="trip-foot">
            <b className="trip-sum">{rub(b.total)}</b>
            {st === 'up' && <button className="btn-primary btn-sm" onClick={() => onShow(b)}>Где машина</button>}
            {st === 'up' && <button className="link trip-cancel-link" onClick={() => setConfirm(b)}>Отменить</button>}
            {(st === 'done' || st === 'cancel') && <button className="btn-secondary btn-sm" onClick={() => onRepeat(b)}>Повторить поездку</button>}
          </div>
        </div>
      </div>
    )
  }

  return (
    <main className="trips">
      <button className="link-back" onClick={onHome}><Arrow dir="left" />На главную</button>
      <h1>Бронирования</h1>
      {bookings.length === 0 ? (
        <div className="trips-empty">
          <b>Пока нет поездок</b>
          <p className="muted">Расскажи о планах — подберём машину</p>
          <button className="btn-primary btn-accent" onClick={onHome}>Подобрать машину</button>
        </div>
      ) : (
        <>
          {active.length > 0 && <><h2 className="trips-group">Предстоящие</h2>{active.map(card)}</>}
          {past.length > 0 && <><h2 className="trips-group">Прошлые</h2>{past.map(card)}</>}
        </>
      )}
      {confirm && <CancelBooking booking={confirm} onCancel={onCancel} onClose={() => setConfirm(null)} />}
    </main>
  )
}
