'use client'

import {useMemo, useState} from 'react'
import dynamic from 'next/dynamic'

import {useNearViewport} from '@/components/ui/deferred-render.js'
import DashboardVolumesChart from '@/components/dashboard/dashboard-volumes-chart.js'
import {getOriginChartWindow, getYearDates} from '@/lib/dashboard-origin-volumes.js'

const ChartLoading = () => <p className='fr-mb-0' role='status'>Chargement du graphique…</p>
const ChartWithRangeSlider = dynamic(
  () => import('@/components/PrelevementsSeriesExplorer/chart-with-range-slider.js'),
  {ssr: false, loading: ChartLoading}
)
const THUMB_LABELS = ['Début de la période', 'Fin de la période']
const VOLUME_CHART_PROPS = {
  // The supplied grid contains every calendar month/day in the visible range.
  timelineFrequency: null, enableThresholds: false, showLegend: false, yAxisLabel: 'Volume (m³)', translations: {chartAriaLabel: 'Évolution des volumes par origine'}
}
const volumeFormat = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 3})
const monthFormat = new Intl.DateTimeFormat('fr-FR', {month: 'long', year: 'numeric'})
const dayFormat = new Intl.DateTimeFormat('fr-FR', {day: 'numeric', month: 'short', year: 'numeric'})

function OriginComparison({origins, byOrigin, year, showChart}) {
  const dates = useMemo(() => getYearDates(year), [year])
  const [range, setRange] = useState([0, dates.length - 1])
  const [hidden, setHidden] = useState(() => new Set())
  const visible = useMemo(() => origins.filter(({code}) => !hidden.has(code)), [hidden, origins])
  const view = useMemo(() => dates.length > 1 ? getOriginChartWindow(visible, byOrigin, dates, range) : null,
    [visible, byOrigin, dates, range])
  const undated = byOrigin.filter(item => visible.some(({code}) => code === item.code) && item.volumeWithoutMonthlyDetail != null)

  function toggle(code) {
    setHidden(previous => {
      const next = new Set(previous)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })
  }

  function changeRange(_event, [start, end], thumb) {
    // The right thumb is an exclusive boundary, so a one-day window spans one interval.
    if (start < end) setRange([start, end])
    else if (thumb === 0) setRange([end - 1, end])
    else setRange([start, start + 1])
  }

  return (
    <section aria-labelledby='dashboard-origin-comparison' className='mt-6 border border-gray-200 bg-white p-5 md:p-6'>
      <h3 className='fr-h3 fr-mb-2v' id='dashboard-origin-comparison'>Évolution des volumes par origine</h3>
      <p className='fr-text--sm'>
        Chaque courbe montre les volumes déclarés pour une origine. Une même eau peut être comptée à plusieurs points, notamment lors d’un transfert entre deux retenues.
      </p>
      {origins.length > 0 && (
        <fieldset className='mb-3'>
          <legend className='fr-label mb-2'>Origines à afficher</legend>
          <div className='flex flex-wrap gap-x-6 gap-y-2'>
            {origins.map(({code, label, color}) => (
              <label key={code} className='flex cursor-pointer items-center gap-2'>
                <input checked={!hidden.has(code)} type='checkbox' onChange={() => toggle(code)} />
                <span aria-hidden='true' className='inline-block h-1 w-5 rounded' style={{backgroundColor: color}} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {origins.length === 0 ? <p>Aucune origine du prélèvement sur ce territoire.</p>
        : visible.length === 0 ? <p role='status'>Sélectionnez au moins une origine du prélèvement.</p>
          : !view ? <p>Aucun volume déclaré sur ce territoire.</p> : (
            <>
              <p className='fr-text--sm' role='status'>
                {view.daily ? 'Volumes journaliers.' : view.monthlyFallback
                  ? 'Volumes mensuels. Le détail journalier est indisponible pour au moins une origine cochée sur cette période. Les valeurs couvrent chaque mois entier.'
                  : 'Volumes mensuels. Resserrez la période à 31 jours ou moins pour consulter le détail journalier disponible.'}
              </p>
              {/* Keep the table control below both the 360 px plot and its range controls
                  while the renderer is downloading or initializing. */}
              <div className='min-h-[calc(360px+10rem)] md:min-h-[calc(360px+8rem)]'>
                {showChart ? (
                  <ChartWithRangeSlider
                    showRangeSlider
                    allDates={dates}
                    frequency={view.daily ? '1 day' : '1 month'}
                    locale='fr-FR'
                    rangeIndices={range}
                    rangeLabel='Période affichée'
                    series={view.series.some(item => item.data.some(point => point.y != null)) ? view.series : []}
                    sliderMarks={[]}
                    sliderThumbLabels={THUMB_LABELS}
                    timeSeriesChartProps={VOLUME_CHART_PROPS}
                    onRangeChange={changeRange}
                  />
                ) : <ChartLoading />}
              </div>
              {undated.length > 0 && (
                <div className='fr-text--sm'>
                  <p className='fr-mb-1v'>Volumes de l’année sans détail mensuel, hors courbes</p>
                  <ul>
                    {undated.map(item => (
                      <li key={item.code}>{origins.find(origin => origin.code === item.code).label} · {volumeFormat.format(item.volumeWithoutMonthlyDetail)} m³</li>
                    ))}
                  </ul>
                </div>
              )}
              <details className='mt-4'>
                <summary className='cursor-pointer text-[#000091]'>Afficher le tableau de données</summary>
                <div className='fr-table fr-table--bordered mt-2 overflow-x-auto'>
                  <table>
                    <caption className='sr-only'>Volumes par origine</caption>
                    <thead><tr><th scope='col'>Période</th>{visible.map(item => <th key={item.code} scope='col'>{item.label} (m³)</th>)}</tr></thead>
                    <tbody>{view.periods.map((date, i) => (
                      <tr key={date.getTime()}>
                        <th scope='row'>{(view.daily ? dayFormat : monthFormat).format(date)}</th>
                        {view.series.map(({id, data}) => <td key={id}>{data[i].y === null ? 'Sans donnée' : volumeFormat.format(data[i].y)}</td>)}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </details>
            </>
          )}
    </section>
  )
}

export default function DashboardOriginVolumes({data, isLoading, onFlowChange, onOriginChange, onYearChange}) {
  const {containerRef, shouldRender} = useNearViewport('400px 0px')
  const {originOptions, flowType, selectedOrigin, selectedYear, yearOptions} = data
  const withdrawn = flowType !== 'REJET'
  const chart = withdrawn ? data.charts?.withdrawn : data.charts?.discharged
  return (
    <div aria-busy={isLoading}>
      <div className='mt-6 flex flex-wrap items-end gap-x-8 gap-y-3'>
        <fieldset className='mb-0' disabled={isLoading}>
          <legend className='fr-label mb-2'>Type de volume</legend>
          <div className='flex gap-4'>
            {[['PRELEVEMENT', 'Prélèvements'], ['REJET', 'Rejets']].map(([code, label]) => (
              <label key={code} className='flex items-center gap-2'>
                <input checked={flowType === code} name='dashboard-volume-flow' type='radio' onChange={() => onFlowChange(code)} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className='fr-select-group mb-0'>
          <label className='fr-label' htmlFor='dashboard-volume-year'>Année</label>
          <select className='fr-select' disabled={isLoading || !yearOptions.length} id='dashboard-volume-year' value={selectedYear ?? ''} onChange={event => onYearChange(Number(event.target.value))}>
            {!yearOptions.length && <option value=''>Aucune année disponible</option>}
            {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </div>
      </div>
      <DashboardVolumesChart
        chart={chart}
        filterControls={(
          <div className='fr-select-group mb-0 md:max-w-sm'>
            <label className='fr-label' htmlFor='dashboard-volume-origin'>Origine du prélèvement</label>
            <select className='fr-select' disabled={isLoading || !originOptions.length} id='dashboard-volume-origin' value={selectedOrigin ?? ''} onChange={event => onOriginChange(event.target.value)}>
              {!selectedOrigin && <option value=''>Aucune origine disponible</option>}
              {originOptions.map(({code, label}) => <option key={code} value={code}>{label}</option>)}
            </select>
          </div>
        )}
        selectedYear={selectedYear}
        subtitle='Volumes mensuels déclarés sur Partageons l’Eau pour l’origine sélectionnée, en m³.'
        title={withdrawn ? 'Volumes prélevés par sous-usage' : 'Volumes rejetés par sous-usage'}
      />
      <div ref={containerRef}>
        <OriginComparison key={`${flowType}-${selectedYear}`} byOrigin={data.byOrigin} origins={originOptions} showChart={shouldRender} year={selectedYear} />
      </div>
    </div>
  )
}
