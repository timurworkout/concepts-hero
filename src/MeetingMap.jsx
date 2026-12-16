export default function MeetingMap({ place }) {
  const sochi = place.id === 'aer'
  const building = place.type === 'Аэропорт' ? 'Терминал' : place.type === 'Адрес' ? 'Дом' : place.type

  return <div className="final-map">
    <svg viewBox="0 0 640 320" preserveAspectRatio="xMidYMid slice" role="img" aria-label={`Схема встречи. ${place.meet}`}>
      <defs>
        <pattern id="bays" width="18" height="32" patternUnits="userSpaceOnUse">
          <path d="M1 0v32" stroke="white" strokeWidth="2"/>
        </pattern>
      </defs>
      <rect width="640" height="320" fill="#e1ece6"/>
      <g fill="none" stroke="white" strokeWidth="21">
        <path d="M-20 87H660M-20 288H660M128 87Q90 87 90 125V245Q90 288 128 288M515 87Q552 87 552 125V245Q552 288 515 288M-10 135Q52 135 52 190V340M600 0V205Q600 245 670 245"/>
      </g>
      <path d="M120 0H520V35H455V52H185V35H120Z" fill="#bcced0"/>
      <rect x="123" y="115" width="394" height="146" rx="14" fill="#cedbde"/>
      {[126,205].map(y => <rect key={y} x="139" y={y} width="360" height="38" fill="url(#bays)"/>)}
      <g fontSize="16" fontWeight="700" fill="var(--ink)" textAnchor="middle">
        <text x="320" y="32">{building}</text>
        <text x="171" y="191">{sochi && 'P1'}</text>
        <path d="M278 52V184H320V224" stroke="var(--ink)" strokeWidth="3" strokeDasharray="3 7" strokeLinecap="round" fill="none"/>
        <circle cx="320" cy="224" r="22" fill="var(--green)" opacity=".55"/>
        <circle cx="320" cy="224" r="10" stroke="var(--ink)" strokeWidth="4" fill="var(--green)"/>
        <path fill="var(--ink)" d="M310 142h116q12 0 12 12v23q0 12-12 12h-98l-8 9-8-9h-2q-12 0-12-12v-23q0-12 12-12"/>
        <text x="368" y="171" fill="white">{sochi ? 'P1 · 2-й ряд' : 'Встреча'}</text>
      </g>
    </svg>
  </div>
}
