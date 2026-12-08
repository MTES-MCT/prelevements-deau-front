'use client'

import {useEffect, useMemo, useState} from 'react'
import dynamic from 'next/dynamic'

import {useNearViewport} from '@/components/ui/deferred-render.js'
import DashboardVolumesChart from '@/components/dashboard/dashboard-volumes-chart.js'
import {zoneTypePresentations} from '@/components/zones/zone-types.js'
import {loadDashboardOriginComparison, loadDashboardTerritory} from '@/lib/dashboard-client.js'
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
    <>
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
              {(view.daily || view.monthlyFallback) && (
                <p className='fr-text--sm' role='status'>
                  {view.daily ? 'Volumes journaliers.' : 'Volumes mensuels. Le détail journalier est indisponible pour au moins une origine cochée sur cette période. Les valeurs couvrent chaque mois entier.'}
                </p>
              )}
              {/* Reserve the height of the plot and slider while the chart loads. */}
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
                  <p className='fr-mb-1v'>Volumes annuels sans répartition par mois</p>
                  <ul>
                    {undated.map(item => (
                      <li key={item.code}>{origins.find(origin => origin.code === item.code).label} · {volumeFormat.format(item.volumeWithoutMonthlyDetail)} m³</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className='sr-only'>
                <table>
                  <caption>Volumes par origine</caption>
                  <thead><tr><th scope='col'>Période</th>{visible.map(item => <th key={item.code} scope='col'>{item.label} (m³)</th>)}</tr></thead>
                  <tbody>{view.periods.map((date, i) => (
                    <tr key={date.getTime()}>
                      <th scope='row'>{(view.daily ? dayFormat : monthFormat).format(date)}</th>
                      {view.series.map(({id, data}) => <td key={id}>{data[i].y === null ? 'Sans donnée' : volumeFormat.format(data[i].y)}</td>)}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
    </>
  )
}

const comparisonZoneTypes = ['SAGE', 'PTGE', 'DEPARTEMENT']

function TerritoryComparison({data, selectedYear, zones, pageZoneId, showChart}) {
  const available = zones.filter(zone => comparisonZoneTypes.includes(zone.type))
  const [chosenId, setChosenId] = useState(null)
  const zone = available.find(item => item.id === chosenId)
    ?? available.find(item => item.isDashboardDefault)
    ?? available.find(item => item.id === pageZoneId)
    ?? available[0]
  const zoneId = zone?.id
  const {flowType} = data
  const usePageData = zoneId === pageZoneId
  const [response, setResponse] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const key = JSON.stringify([zoneId, flowType, selectedYear, attempt])
  useEffect(() => {
    if (!showChart || !zoneId || usePageData) return
    const controller = new AbortController()
    loadDashboardOriginComparison({zoneId, flowType, year: selectedYear}, {signal: controller.signal}).then(
      result => { if (!controller.signal.aborted) setResponse({key, result}) },
      error => { if (!controller.signal.aborted) setResponse({key, error: error.message}) }
    )
    return () => controller.abort()
  }, [showChart, zoneId, usePageData, flowType, selectedYear, key])

  const current = usePageData ? {result: data} : response?.key === key ? response : null
  return (
    <section aria-labelledby='dashboard-origin-comparison' className='mt-6 border border-gray-200 bg-white p-5 md:p-6'>
      <h3 className='fr-h3 fr-mb-2v' id='dashboard-origin-comparison'>Évolution des volumes par origine</h3>
      {zone ? (
        <>
          <div className='fr-select-group md:max-w-md'>
            <label className='fr-label' htmlFor='dashboard-comparison-zone'>Territoire des courbes</label>
            <select className='fr-select' id='dashboard-comparison-zone' disabled={available.length === 1} value={zoneId} onChange={event => setChosenId(event.target.value)}>
              {available.map(option => <option key={option.id} value={option.id}>{zoneTypePresentations[option.type].label} · {option.name}</option>)}
            </select>
          </div>
          {current?.error ? (
            <div role='alert'>
              <p>{current.error}</p>
              <button type='button' className='fr-btn fr-btn--secondary fr-btn--sm' onClick={() => setAttempt(n => n + 1)}>Réessayer</button>
            </div>
          ) : current?.result ? (
            <OriginComparison key={key} byOrigin={current.result.selectedYear === selectedYear ? current.result.byOrigin : []} origins={current.result.originOptions} showChart={showChart} year={selectedYear} />
          ) : <p role='status'>Chargement des courbes…</p>}
        </>
      ) : <p>Aucun SAGE, PTGE ou département accessible pour ces courbes.</p>}
    </section>
  )
}

const histogramTitles = {
  PRELEVEMENT: 'Volumes prélevés par usage',
  REJET: 'Volumes rejetés par usage'
}

function OriginHistogram({data, flow, year, yearControl, isLoading, onOriginChange}) {
  const withdrawn = flow === 'PRELEVEMENT'
  const chartKey = withdrawn ? 'withdrawn' : 'discharged'
  const id = `dashboard-${chartKey}-origin`
  const {originOptions, selectedOrigin} = data
  return (
    <DashboardVolumesChart
      chart={data.selectedYear === year ? data.charts?.[chartKey] : null}
      filterControls={(
        <div className='flex max-w-full flex-wrap items-end gap-x-4 gap-y-3'>
          {yearControl}
          <div className='fr-select-group fr-mb-0 min-w-0 max-w-full'>
            <label className='fr-label' htmlFor={id}>{withdrawn ? 'Origine du prélèvement' : 'Origine du rejet'}</label>
            <select className='fr-select' disabled={isLoading || !originOptions.length} id={id} value={selectedOrigin ?? ''} onChange={event => onOriginChange(event.target.value)}>
              {!selectedOrigin && <option value=''>Aucune origine disponible</option>}
              {originOptions.map(({code, label}) => <option key={code} value={code}>{label}</option>)}
            </select>
          </div>
        </div>
      )}
      selectedYear={year}
      subtitle='Volumes mensuels déclarés sur Partageons l’Eau pour l’origine sélectionnée, en m³.'
      title={histogramTitles[flow]}
    />
  )
}

export default function DashboardOriginVolumes({data, zones, pageZoneId, scope, zoneId, zoneCodes, isLoading, onOriginChange, onYearChange}) {
  const {containerRef, shouldRender} = useNearViewport('400px 0px')
  const otherFlow = data.flowType === 'REJET' ? 'PRELEVEMENT' : 'REJET'
  const [choice, setChoice] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState(null)
  const zonesKey = zoneCodes?.join(',')
  const {selectedYear} = data
  const chartKey = JSON.stringify([scope, zoneId, zonesKey, otherFlow, selectedYear])
  const otherOrigin = choice?.chartKey === chartKey ? choice.origin : 'auto'
  const key = JSON.stringify([chartKey, otherOrigin, attempt])
  useEffect(() => {
    const controller = new AbortController()
    const codes = zonesKey?.split(',').filter(Boolean)
    loadDashboardTerritory({
      zoneId, zoneCodes: codes, flowType: otherFlow, origin: otherOrigin, year: selectedYear,
      includePoints: false, sections: ['volumesByUsage']
    }, {signal: controller.signal}).then(result => {
      if (controller.signal.aborted) return
      const sameZones = codes ? (result.selectedZoneCodes ?? []).toSorted().join(',') === codes.toSorted().join(',')
        : result.selectedZoneId === zoneId
      if (result.scope !== scope || !sameZones) throw new Error('Le périmètre a changé. Rechargez le tableau de bord.')
      setResponse({key, chartKey, data: result.volumesByUsage})
    }).catch(error => { if (!controller.signal.aborted) setResponse({key, error: error.message}) })
    return () => controller.abort()
  }, [scope, zoneId, zonesKey, otherFlow, otherOrigin, selectedYear, key, chartKey])

  const current = response?.key === key ? response : null
  const other = response?.chartKey === chartKey ? response.data : null
  const yearOptions = [...new Set([...data.yearOptions, ...(other?.yearOptions ?? [])])].sort((a, b) => b - a)
  const year = selectedYear ?? other?.selectedYear
  const withdrawals = data.flowType === 'PRELEVEMENT' ? data : other
  function changeYear(event) {
    const value = Number(event.target.value)
    // Keep an available flow as the primary read: the API falls back to its latest year otherwise.
    onYearChange(value, data.yearOptions.includes(value) ? data.flowType : otherFlow)
  }
  const yearControl = (
    <div className='fr-select-group fr-mb-0'>
      <label className='fr-label' htmlFor='dashboard-volume-year'>Année</label>
      <select className='fr-select' disabled={isLoading || !yearOptions.length} id='dashboard-volume-year' value={year ?? ''} onChange={changeYear}>
        {!yearOptions.length && <option value=''>Aucune année disponible</option>}
        {yearOptions.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </div>
  )
  return (
    <div aria-busy={isLoading}>
      {['PRELEVEMENT', 'REJET'].map(flow => {
        const primary = flow === data.flowType
        const report = primary ? data : other
        if (report) return (
          <OriginHistogram
            key={flow}
            data={report}
            flow={flow}
            yearControl={flow === 'PRELEVEMENT' ? yearControl : null}
            year={year}
            isLoading={isLoading || (!primary && !current)}
            onOriginChange={primary ? onOriginChange : origin => setChoice({chartKey, origin})}
          />
        )
        return (
          <section key={flow} className='mt-6 border border-gray-200 bg-white p-5 md:p-6'>
            <div className='mb-3 flex flex-wrap items-start justify-between gap-4'>
              <h3 className='fr-h3'>{histogramTitles[flow]}</h3>
              {flow === 'PRELEVEMENT' && yearControl}
            </div>
            {current?.error ? (
              <div role='alert'>
                <p>{current.error}</p>
                <button type='button' className='fr-btn fr-btn--secondary fr-btn--sm' onClick={() => setAttempt(n => n + 1)}>Réessayer</button>
              </div>
            ) : <ChartLoading />}
          </section>
        )
      })}
      <div ref={containerRef}>
        {withdrawals && (
          <TerritoryComparison data={withdrawals} selectedYear={year} zones={zones} pageZoneId={pageZoneId} showChart={shouldRender} />
        )}
      </div>
    </div>
  )
}
