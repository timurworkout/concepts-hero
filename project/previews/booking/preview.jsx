import { useState } from 'react'
import MeetingMap from '../../../src/MeetingMap.jsx'
import { createRoot } from 'react-dom/client'
import { Bookings, Final, Header, LogoMark, emptyQuery, tripTotal } from '../../../src/App.jsx'
import { cars, extras, locations, rub } from '../../../src/data.js'
import '../../../src/styles.css'
import './preview.css'

const variant = location.pathname.split('/').pop().split('.')[0]
const query = { ...emptyQuery, cityId: 'sochi', locationId: 'aer', planIds: ['mountains'], dateFrom: '2027-11-12', dateTo: '2027-11-15', timeFrom: '10:00', timeTo: '10:00', extraIds: ['child-seat', 'box'] }
const car = cars.find(c => c.id === 'tank-300')
const place = locations.find(l => l.id === query.locationId)
const chosen = extras.filter(x => query.extraIds.includes(x.id))
const photo = <img className="vehicle" alt={car.model} src={import.meta.env.BASE_URL + car.heroImage} />
const status = <div className="confirmed">✓ Подтверждена <span>· Бронь № 4821</span></div>
const title = <h1>Машина будет ждать тебя здесь</h1>
const tiles = <div className="times">
  {['Заберёшь','Вернёшь'].map((label,i) => <div className="book-tile" key={label}>
    <div className="cell-text"><span className="cell-label">{label}</span><b>{i ? '15' : '12'} ноября, 10:00</b></div>
  </div>)}
</div>

function Summary() {
  return <section className="book-sum-tile summary">
    {variant !== 'car' && photo}
    <div><small>Твоя машина</small><h2>{car.model}</h2></div>
    {tiles}
    <div><small>Допы</small>{chosen.map(x => x.name).join(' · ')}</div>
    <div className="sum"><span>Итого за 3 дня</span><strong className="price-big">{rub(tripTotal(car, query))}</strong></div>
  </section>
}

const meeting = <section className="meeting">
  <h2>12 ноября, 10:00</h2>
  <strong>{place.name}</strong>
  <div className="diagram"><MeetingMap place={place} /></div>
  <p>{place.meet}.</p>
</section>
const next = <section className="after">
  <div><h2>Что дальше</h2>За час до встречи пришлём SMS. На месте вместе осмотрим машину и передадим ключи. Заложи 10 минут.</div>
  <div className="message"><small>SMS · ON MOVE</small>12 ноября в 10:00 тебя ждёт {car.model}. {place.name}, парковка P1, 2-й ряд. Встретим с табличкой.</div>
</section>

function BookingDemo() {
  const [trip, setTrip] = useState({ id: '4821', query, carId: car.id, createdAt: Date.now(), total: tripTotal(car, query) })
  const [list, setList] = useState(false)
  const home = () => location.assign(import.meta.env.BASE_URL)
  const cancel = () => setTrip({ ...trip, cancelled: true })
  const showList = () => { setList(true); window.scrollTo(0, 0) }
  return <>
    <Header user={{ phone: '+7 900 000-00-00' }} favs={[]} onHome={home} onFavs={home} onLogout={home}
      bookingsCount={trip.cancelled ? 0 : 1} onBookings={showList} />
    {list ? <Bookings bookings={[trip]} onShow={() => setList(false)} onHome={home} onCancel={cancel} onRepeat={home} />
      : <Final booking={trip} onHome={home} onBookings={showList} onCancel={cancel} onSave={setTrip} animate />}
  </>
}

function Preview() {
  if (variant === 'map') return <BookingDemo />
  return <main className={'sample ' + variant}>
    <header><span className="logo"><LogoMark /></span>{variant !== 'car' && status}</header>
    {variant === 'car' && <>
      <div className="cover">{photo}{status}<h1>{car.model} за тобой</h1></div>
      <div className="pair"><div>{title}{meeting}</div><Summary /></div>
    </>}
    {variant === 'ticket' && <div className="pass">
      <div className="strip">{title}</div>
      <div className="pair">{meeting}<Summary /></div>
    </div>}
    {next}
    <footer><span className="btn-secondary">Все бронирования</span><span className="link">На главную</span><small>Здесь концепт заканчивается</small></footer>
  </main>
}
createRoot(document.getElementById('root')).render(<Preview />)
