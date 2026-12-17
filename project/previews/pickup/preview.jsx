import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Wizard, emptyQuery } from '../../../src/App.jsx'
import '../../../src/styles.css'
import './preview.css'

const variants = ['Воздушный список', 'Минимум линий', 'Компактный список']
const params = new URLSearchParams(location.search)
const selected = Number(params.get('show'))
const variant = Number(params.get('v'))
document.body.dataset.variant = variant

function Demo() {
  const [query, setQuery] = useState({ ...emptyQuery, cityId: params.get('city') || 'mmk' })
  const [step, setStep] = useState('place')
  const [placeType, setPlaceType] = useState(null)
  return <Wizard {...{query, setQuery, step, setStep, placeType, setPlaceType}} onSubmit={() => setStep(null)} />
}

function Compare() {
  const [city, setCity] = useState(params.get('city') || 'mmk')
  return <main className="compare">
    <nav>{selected > 0 && <a href={'?city=' + city}>← Все варианты</a>}{[['mmk','Мурманск'], ['msk','Москва']].map(([id, name]) =>
      <button key={id} aria-pressed={city === id} onClick={() => setCity(id)}>{name}</button>)}</nav>
    <section>{variants.map((name, i) => {
      if (selected && selected !== i + 1) return null
      const url = '?v=' + (i + 1) + '&city=' + city
      return <article key={name}>
        <a href={'?show=' + (i + 1) + '&city=' + city}>{i + 1}. {name} ↗</a>
        <iframe title={name} src={url} />
      </article>
    })}</section>
  </main>
}

createRoot(document.getElementById('root')).render(variant ? <Demo /> : <Compare />)
