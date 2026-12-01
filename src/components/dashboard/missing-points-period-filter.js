import {useMemo, useState} from 'react'
import {missingPointsPeriodOptions} from '@/lib/missing-points-period.js'

export default function MissingPointsPeriodFilter({type, period, latestPeriod}) {
  const [year, setYear] = useState(period.slice(0, 4))
  const [part, setPart] = useState(period.slice(-2))
  const options = useMemo(() => missingPointsPeriodOptions(type, Number(year), latestPeriod), [type, year, latestPeriod])
  const selected = options.find(option => option.value === part) ?? options.at(-1)

  return <>
    <div className='fr-input-group fr-mb-0'>
      <label className='fr-label' htmlFor='missing-year'>Année</label>
      <input className='fr-input' id='missing-year' name='periodYear' type='number' inputMode='numeric' required
        min={1} max={Number(latestPeriod.slice(0, 4))} value={year} onChange={event => setYear(event.target.value)} />
    </div>
    <div className='fr-select-group fr-mb-0'>
      <label className='fr-label' htmlFor='missing-period'>{type === 'week' ? 'Semaine' : 'Mois'}</label>
      <select className='fr-select' id='missing-period' name='periodPart' required disabled={!options.length}
        value={selected?.value ?? ''} onChange={event => setPart(event.target.value)}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  </>
}
