import React from 'react'
import { createRoot } from 'react-dom/client'
import App from '../../../src/App.jsx'
import '../../../src/styles.css'
import './preview.css'

const variant = new URLSearchParams(location.search).get('variant') || '1'
document.body.dataset.variant = variant
createRoot(document.getElementById('root')).render(<App />)

const switcher = document.createElement('nav')
switcher.className = 'preview-switcher'
switcher.setAttribute('aria-label', 'Варианты первого экрана')
switcher.innerHTML = ['Кино', 'Поиск', 'Видоискатель'].map((name, i) => `<a href="?variant=${i + 1}" ${variant == i + 1 ? 'aria-current="page"' : ''}>0${i + 1} ${name}</a>`).join('')
document.body.append(switcher)

