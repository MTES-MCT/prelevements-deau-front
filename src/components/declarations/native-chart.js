'use client'

import {useEffect, useState} from 'react'
import {BarChart} from '@mui/x-charts/BarChart'
import {LineChart} from '@mui/x-charts/LineChart'
import ChartRemarks from '@/components/declarations/chart-remarks.js'
import PeriodVolumesChart, {FileValuesTable} from '@/components/declarations/period-volumes-chart.js'
import {isVolumeMetricType} from '@/lib/declaration-index-readings.js'
import {fileChartPoints, formatFileDate, measurementAxis, nativePeriodLabel} from '@/lib/file-chart-data.js'
import {measurementUnit} from '@/lib/file-measurements.js'
import {formatMeasurementValue} from '@/lib/measurement-format.js'
import {formatNativeDate} from '@/lib/native-declaration.js'
import {getChunkValuesAction} from '@/server/actions/sources.js'

function MeasurementChart({chunk, series, rows, total, omittedRemarks = 0, native = false}) {
  const [host, setHost] = useState(null)
  const [remarkOpen, setRemarkOpen] = useState(false)
  const parameter = chunk.metadata.parameter
  const unit = series.unit ?? measurementUnit(chunk.metadata)
  const volume = isVolumeMetricType(parameter) || parameter === 'volume restitué'
  if (volume && !native) return <PeriodVolumesChart series={series} rows={rows} />

  const points = fileChartPoints(rows)
  if (!points.some(point => point.value !== null)) return <p className='fr-mb-0'>Aucune mesure disponible.</p>

  const times = points.map(point => point.date)
  const values = points.map(point => point.value)
  let minimum = volume ? 0 : Infinity
  let maximum = volume ? 0 : -Infinity
  for (const value of values) {
    if (value === null) continue
    minimum = Math.min(minimum, value)
    maximum = Math.max(maximum, value)
  }
  const span = times.at(-1) - times[0]
  const timeZone = native ? 'Indian/Reunion' : 'Europe/Paris'
  const year = new Intl.DateTimeFormat('fr-FR', {timeZone, year: 'numeric'})
  const tickLabel = new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    ...(span && span < 86_400_000
      ? {hour: '2-digit', minute: '2-digit', second: span < 60_000 ? '2-digit' : undefined}
      : {day: 'numeric', month: 'short', year: year.format(times[0]) !== year.format(times.at(-1)) ? '2-digit' : undefined})
  })
  const title = [series.label, series.detail].filter(Boolean).join(' · ')
  const annotated = points.some(point => point.row?.remark?.trim())
  const remarks = annotated && <ChartRemarks host={host} points={points} native={native} band={volume} onOpenChange={setRemarkOpen} />
  const zeroVolumes = volume && values.every(value => value === 0 || value === null)
  const chart = {
    title, height: 235, hideLegend: true, skipAnimation: true, grid: {horizontal: true},
    margin: {right: volume ? 20 : 42, ...(annotated && {top: 40})},
    slotProps: {tooltip: {
      trigger: remarkOpen ? 'none' : 'axis',
      sx: {maxWidth: '90vw', '& table caption, & table td': {whiteSpace: 'normal'}}
    }},
    yAxis: [{
      ...measurementAxis(minimum, maximum, unit),
      ...(zeroVolumes && {min: 0, max: 1, tickInterval: [0]})
    }]
  }
  const measurement = {
    data: values, label: series.label, color: series.color,
    valueFormatter: (value, {dataIndex}) => value == null ? '—'
      : formatMeasurementValue(points[dataIndex].row.value, parameter, unit)
  }
  const stride = Math.max(1, Math.ceil(points.length / 8))
  const tick = index => index % stride === 0 && points[index].row != null

  return (
    <figure className='m-0 min-w-0'>
      <figcaption className='sr-only'>{title}</figcaption>
      {total > rows.length && (
        <p className='fr-text--sm fr-mb-1w'>
          Aperçu de {rows.length.toLocaleString('fr-FR')} mesures sur {total.toLocaleString('fr-FR')}. Le tableau contient toutes les mesures.
        </p>
      )}
      {omittedRemarks > 0 && <p className='fr-text--sm fr-mb-1w'>Les autres remarques sont disponibles dans le tableau.</p>}
      <div className='relative' ref={annotated ? setHost : undefined}>
        {volume ? (
          <BarChart {...chart}
            renderer={points.length > 200 ? 'svg-batch' : 'svg-single'}
            xAxis={[{
              scaleType: 'band', data: points.map((_, index) => index), height: 45,
              tickInterval: tick, tickLabelMinGap: 12, tickPlacement: 'middle',
              valueFormatter: (index, {location}) => location === 'tick'
                ? tickLabel.format(times[index]) : nativePeriodLabel(points[index].row)
            }]}
            series={[{
              ...measurement, barLabelPlacement: 'outside',
              barLabel: zeroVolumes ? ({dataIndex, value}) => value === 0 && tick(dataIndex) ? '0' : null : undefined
            }]}
          >{remarks}</BarChart>
        ) : (
          <LineChart {...chart}
            xAxis={[{
              scaleType: 'utc', data: times, height: 45, tickLabelMinGap: 12,
              tickInterval: times.filter((_, index) => tick(index)),
              valueFormatter: (value, {location}) => location === 'tick'
                ? tickLabel.format(value) : native ? formatNativeDate(value) : formatFileDate(value)
            }]}
            series={[{
              ...measurement, curve: 'linear', connectNulls: false,
              showMark: points.length < 24 || (({index}) => values[index - 1] == null && values[index + 1] == null)
            }]}
          >{remarks}</LineChart>
        )}
      </div>
      {!native && <FileValuesTable rows={rows} series={series} parameter={parameter} />}
    </figure>
  )
}

function RemoteChart({chunk, sourceId, series}) {
  const [result, setResult] = useState(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    getChunkValuesAction({sourceId, chunkId: chunk.id, chart: true})
      .then(response => { if (current) setResult(response) })
      .catch(() => { if (current) setResult({success: false}) })
    return () => { current = false }
  }, [sourceId, chunk.id, attempt])

  if (!result) return <p role='status' className='fr-mb-0'>Chargement du graphique…</p>
  if (!result.success) return (
    <div role='alert'>
      Impossible de charger les mesures.
      <button type='button' className='fr-btn fr-btn--tertiary-no-outline fr-btn--sm' onClick={() => {
        setResult(null)
        setAttempt(n => n + 1)
      }}>Réessayer</button>
    </div>
  )
  return <MeasurementChart chunk={chunk} series={series} rows={result.data.data} total={result.data.total} omittedRemarks={result.data.omittedRemarks} native />
}

export default function NativeChart({chunk, sourceId, series, rows}) {
  if (rows !== undefined) return <MeasurementChart chunk={chunk} series={series} rows={rows} />
  return <RemoteChart key={sourceId + ':' + chunk.id} chunk={chunk} sourceId={sourceId} series={series} />
}
