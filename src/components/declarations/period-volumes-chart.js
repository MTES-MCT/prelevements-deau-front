import {memo, useMemo, useState} from 'react'
import {ChartsContainer, ChartsGrid, ChartsXAxis, ChartsYAxis} from '@mui/x-charts'
import {useDrawingArea, useXScale, useYScale} from '@mui/x-charts/hooks'
import {formatFileDate, measurementAxis, volumeTimeline} from '@/lib/file-chart-data.js'
import {measurementUnit} from '@/lib/file-measurements.js'
import {formatMeasurementValue} from '@/lib/measurement-format.js'

const pageSize = 200

export const FileValuesTable = memo(function FileValuesTable({rows, series, parameter, periods = false}) {
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(false)
  const withRemarks = rows.some(row => row.remark?.trim())
  const pages = Math.ceil(rows.length / pageSize)
  return (
    <details className='mt-2' onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className='cursor-pointer text-sm font-medium text-[#000091]'>Afficher les mesures en tableau</summary>
      {open && <div key={page} className='mt-2 max-h-80 overflow-auto border border-gray-200'>
        <table className='w-full text-left text-sm tabular-nums'>
          <caption className='sr-only'>{series.label}</caption>
          <thead className='sticky top-0 bg-gray-50 text-xs uppercase text-gray-600'>
            <tr>
              <th scope='col' className='p-2 font-medium'>{periods ? 'Début' : 'Date du relevé'}</th>
              {periods && <th scope='col' className='p-2 font-medium'>Fin</th>}
              <th scope='col' className='p-2 text-right font-medium'>{series.label}</th>
              {withRemarks && <th scope='col' className='p-2 font-medium'>Remarque</th>}
            </tr>
          </thead>
          <tbody className='divide-y divide-gray-100'>
            {rows.slice(page * pageSize, (page + 1) * pageSize).map(row => (
              <tr key={row.id}>
                <td className='p-2'>{formatFileDate(row.periodStart ?? row.periodEnd)}</td>
                {periods && <td className='p-2'>{formatFileDate(row.displayEnd ?? row.periodEnd)}</td>}
                <td className='p-2 text-right'>{formatMeasurementValue(row.value, parameter ?? row.metricTypeCode, series.unit ?? row.unit)}</td>
                {withRemarks && <td className='p-2 break-words'>{row.remark || '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      {open && pages > 1 && <div className='mt-2 flex flex-wrap items-center gap-2'>
        <button type='button' className='fr-btn fr-btn--sm fr-btn--secondary' disabled={!page} onClick={() => setPage(page - 1)}>Précédent</button>
        <span role='status' className='text-sm'>Page {page + 1} sur {pages}</span>
        <button type='button' className='fr-btn fr-btn--sm fr-btn--secondary' disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Suivant</button>
      </div>}
    </details>
  )
})

const day = 86_400_000

function periodText({periodStart, periodEnd, displayEnd}) {
  const from = formatFileDate(periodStart)
  const to = formatFileDate(displayEnd ?? periodEnd)
  return from === to ? 'Le ' + from : 'Du ' + from + ' au ' + to
}

const Columns = memo(function Columns({periods, color, onSelect}) {
  const x = useXScale()
  const y = useYScale()
  const {left, top, width, height} = useDrawingArea()
  const [from, to] = x.domain()
  const baseline = y(0)
  return periods.map(({row, middle, volume, index, count, spacing, label}, i) => {
    const gap = Math.min(width, spacing * width / (to - from)) / count
    const position = x(new Date(middle))
    const slot = Math.min(86, gap, 2 * Math.min(position - left, left + width - position) / count)
    const barWidth = Math.max(1, slot * (slot < 3 ? 1 : 0.72))
    const center = position + (index + (1 - count) / 2) * slot
    const zero = volume === 0
    const barHeight = zero ? 0 : Math.max(1, Math.abs(y(volume) - baseline))
    const yTop = volume >= 0 ? baseline - barHeight : baseline
    const text = zero || periods.length <= 12 ? label : ''
    const labelWidth = text.length * 7.5
    const print = text && gap >= labelWidth + 8 && center - left >= labelWidth / 2 && left + width - center >= labelWidth / 2
    return (
      <g key={row.id} className='cursor-crosshair' onPointerEnter={() => onSelect(i)} onPointerDown={() => onSelect(i)}
        onPointerLeave={event => { if (event.pointerType === 'mouse') onSelect(null) }}>
        <rect x={center - barWidth / 2} width={barWidth} y={zero ? baseline - 2 : yTop}
          data-row-id={row.id} data-volume={volume} height={zero ? 4 : barHeight} fill={color} rx={zero ? 2 : 1} />
        {print && <text x={center} y={yTop - 8} fontSize={12} fontWeight={600} fill='currentColor' textAnchor='middle'>{text}</text>}
        <rect x={center - slot / 2} y={top} width={Math.max(slot, 0)} height={height + 5} fill='transparent' />
      </g>
    )
  })
})

export default function PeriodVolumesChart({rows, series}) {
  const [active, setActive] = useState(null)
  const unit = series.unit ?? measurementUnit(rows[0])
  const timeline = useMemo(() => {
    const data = volumeTimeline(rows)
    for (const period of data.periods) {
      if (data.periods.length <= 12 || !period.volume) period.label = volumeLabel(period.row, unit)
    }
    return data
  }, [rows, unit])
  const {periods, minimum, maximum, start, end} = timeline
  if (!periods.length) return <p className='fr-mb-0'>Aucune mesure disponible.</p>

  const first = periods[0].middle
  const last = periods.at(-1).middle
  const padding = Math.max(day / 2, (end - start) / Math.max(28, periods.length))
  const span = (end - start) / day
  const dates = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC', month: 'short',
    day: span < 130 ? 'numeric' : undefined,
    year: new Date(start).getUTCFullYear() === new Date(end).getUTCFullYear() ? undefined : '2-digit'
  })
  const zeroOnly = minimum === maximum
  const selected = periods[active]
  function navigate(event) {
    if (event.key === 'Escape') return setActive(null)
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? periods.length - 1
      : (active ?? 0) + (event.key === 'ArrowRight' ? 1 : -1)
    setActive(Math.min(periods.length - 1, Math.max(0, next)))
  }

  return (
    <figure className='m-0 min-w-0'>
      <figcaption className='sr-only'>{series.label} par période de déclaration</figcaption>
      <div role='group' aria-label='Volumes par période. Utilisez les flèches gauche et droite pour lire les mesures.'
        className='relative tabular-nums' tabIndex={0} onKeyDown={navigate}
        onFocus={() => setActive(current => current ?? 0)} onBlur={() => setActive(null)}
        onPointerLeave={event => { if (event.pointerType !== 'touch') setActive(null) }}>
        <ChartsContainer
          disableAxisListener disableKeyboardNavigation
          series={[]} height={246} margin={{top: 28, right: 24}}
          xAxis={[{
            scaleType: 'utc', height: 45, min: new Date(Math.min(start, first - padding)), max: new Date(Math.max(end, last + padding)),
            tickMinStep: (span < 130 ? 1 : 28) * day, tickLabelMinGap: 12, valueFormatter: date => dates.format(date)
          }]}
          yAxis={[{
            ...measurementAxis(minimum, maximum, unit), min: minimum, max: maximum,
            ...(zeroOnly && {max: 1, tickInterval: [0]})
          }]}>
          <ChartsGrid horizontal />
          <ChartsXAxis />
          <ChartsYAxis />
          <Columns periods={periods} color={series.color} onSelect={setActive} />
        </ChartsContainer>
        <div role='status' className='pointer-events-none absolute inset-x-0 top-0 flex justify-center'>
          {selected && <div className='max-w-full rounded border border-gray-200 bg-white px-3 py-2 text-sm shadow-sm'>
            {periodText(selected.row)} · <strong>{volumeLabel(selected.row, unit)}</strong>
            {selected.row.remark && <div className='break-words'>{selected.row.remark}</div>}
          </div>}
        </div>
      </div>
      <FileValuesTable rows={rows} series={series} parameter='volume' periods />
    </figure>
  )
}

function volumeLabel(row, unit) {
  return formatMeasurementValue(row.value, 'volume', unit) + (unit ? '\u00a0' + unit : '')
}
