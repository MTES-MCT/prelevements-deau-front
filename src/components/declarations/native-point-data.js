'use client'

import {useId, useState, useSyncExternalStore} from 'react'
import dynamic from 'next/dynamic'
import {ClickAwayListener, Tooltip} from '@mui/material'
import NativeSeriesLabel, {getNativeSeriesLabel} from '@/components/declarations/native-series-label.js'
import NativeValuesPreview from '@/components/declarations/native-values-preview.js'
import {excludedSeriesExplanation, measurementUnit, seriesDateLabel} from '@/lib/file-measurements.js'
import {formatMeasurementValue} from '@/lib/measurement-format.js'
import {isVolumeMetricType} from '@/lib/declaration-index-readings.js'
import {reunionFileLabel} from '@/lib/declaration-file-report.js'
import {formatFrequencyLabel} from '@/utils/frequency.js'

const NativeChart = dynamic(() => import('./native-chart.js'), {
  ssr: false, loading: () => <p role='status'>Chargement du graphique…</p>
})
const subscribeToHydration = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false
const numbers = new Intl.NumberFormat('fr-FR')

function dateLabel(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date)
    ? date.slice(0, 10).split('-').reverse().join('/')
    : date
}

const location = column => [column.sheet, column.column && 'colonne ' + String.fromCharCode(64 + Number(column.column))].filter(Boolean).join(' · ')

export function ColumnDetails({column}) {
  const unit = measurementUnit({...column, parameter: column.originalParameter})
  const labels = [
    ['Emplacement', location(column)], ['Paramètre', column.originalParameter],
    ['Type de mesure', column.originalValueType], ['Fréquence', formatFrequencyLabel(column.frequency)],
    ['Unité', unit], ['Précision sur la mesure', column.detailPointSuivi], ['Profondeur (m)', column.profondeur],
    ['Début', dateLabel(column.dateDebut)], ['Fin', dateLabel(column.dateFin)],
    ['Commentaire sur la série', column.commentaire !== unit && column.commentaire ? column.commentaire : null]
  ]
  return (
    <dl className='m-0 grid gap-x-4 gap-y-1 bg-gray-50 p-3 text-sm sm:grid-cols-2'>
      {labels.filter(([, value]) => value != null && String(value).trim()).map(([label, value]) => (
        <div key={label} className='min-w-0 break-words'>
          <dt className='inline font-medium'>{label}</dt>{' · '}
          <dd className='m-0 inline whitespace-pre-line'>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ExtraColumns({file}) {
  const columns = file.nativeColumns?.filter(column => column.hasValues === false)
  if (!columns?.length) return null
  return (
    <details className='my-1'>
      <summary className='cursor-pointer text-sm font-medium text-[#000091]'>Paramètres sans mesure ({columns.length})</summary>
      {columns.map(column => <ColumnDetails key={location(column)} column={column} />)}
    </details>
  )
}

function FileLinks({files}) {
  if (!files.length) return null
  return (
    <div className='flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-sm'>
      <span className='text-gray-600'>{files.length === 1 ? 'Fichier source' : 'Fichiers sources'}</span>
      {files.map(file => {
        const name = reunionFileLabel(file.filename)
        const columns = file.nativeColumns?.filter(column => column.hasValues)
        return (
          <div key={file.id} className='flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 [&>details[open]]:w-full'>
            {file.url
              ? <a className='fr-link fr-link--sm fr-icon-download-line fr-link--icon-left break-all' download href={file.url}>{name}</a>
              : <span className='break-all'>{name}</span>}
            {columns?.length > 0 && (
              <details className='min-w-0'>
                <summary className='cursor-pointer font-medium text-[#000091]'>Onglets et colonnes du fichier</summary>
                <div className='mt-2 divide-y divide-gray-200'>
                  {columns.map(column => <ColumnDetails key={location(column)} column={column} />)}
                </div>
              </details>
            )}
          </div>
        )
      })}
    </div>
  )
}

const rowStyle = 'grid min-w-0 grid-cols-2 items-center gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)_6rem_9rem]'

function ExcludedSeriesBadge({chunk}) {
  const [trigger, setTrigger] = useState(null)
  const close = () => setTrigger(null)
  return (
    <ClickAwayListener onClickAway={close}>
      <Tooltip arrow describeChild disableTouchListener disableHoverListener={trigger === 'touch'} placement='top'
        title={<span className='text-sm'>{excludedSeriesExplanation(chunk)}</span>}
        open={Boolean(trigger)} onOpen={() => setTrigger(current => current ?? 'hover')} onClose={close}>
        <button type='button' className='cursor-help' onClick={event => setTrigger(event.nativeEvent.pointerType || 'click')} onBlur={close}>
          <span className='fr-badge fr-badge--sm fr-badge--warning'>Écartée</span>
        </button>
      </Tooltip>
    </ClickAwayListener>
  )
}

function SeriesRow({chunk, sourceId, files, open, onToggle, replaced}) {
  const chartId = useId()
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot)
  const series = getNativeSeriesLabel(chunk)
  const count = chunk._count?.chunkValues ?? chunk.chunkValues?.length ?? 0
  const metadata = chunk.nativeColumn ?? chunk.metadata
  const native = chunk.metadata.nativeTemporal
  const {parameter, frequency} = chunk.metadata
  const reading = count === 1 ? chunk.singleMeasurement ?? chunk.chunkValues?.[0] : null
  const unit = measurementUnit({...chunk.metadata, unit: reading?.unit ?? chunk.metadata.unit})
  const notes = [...new Set([metadata.commentaire, reading?.remark]
    .filter(note => note && note !== unit && note !== chunk.metadata.operatingRemark))]
  const dates = seriesDateLabel(chunk)
  const frequencyLabel = !native && isVolumeMetricType(parameter) ? 'Par période' : formatFrequencyLabel(frequency)
  return (
    <div className='min-w-0 border-t border-gray-200 px-4 py-3'>
      <div className={rowStyle}>
        <div className='col-span-2 min-w-0 md:col-span-1'>
          <NativeSeriesLabel series={series} />
          {!replaced && chunk.instructionStatus === 'REJECTED' && <ExcludedSeriesBadge chunk={chunk} />}
        </div>
        <div className='text-sm'>
          {count > 1 && frequencyLabel}
          {count > 0 && dates && <div className={count > 1 && frequencyLabel ? 'text-xs text-gray-600' : undefined}>{dates}</div>}
        </div>
        <div className='text-right text-sm tabular-nums'>
          {numbers.format(count)}<span className='md:hidden'> {count > 1 ? 'mesures' : 'mesure'}</span>
        </div>
        {count > 1 ? (
          <button type='button' className='fr-btn fr-btn--sm fr-btn--tertiary-no-outline fr-icon-line-chart-line fr-btn--icon-left col-span-2 justify-self-start md:col-span-1 md:justify-self-end'
            aria-expanded={open} aria-controls={chartId} disabled={!hydrated} onClick={onToggle}>
            {open ? 'Masquer' : 'Graphique'}
          </button>
        ) : (
          <div className='col-span-2 text-sm wrap-anywhere tabular-nums md:col-span-1 md:text-right'>
            {reading ? <strong>{formatMeasurementValue(reading.value, parameter, unit)}{unit && ' ' + unit}</strong>
              : count ? <NativeValuesPreview sourceId={sourceId} chunk={chunk} label='Afficher la mesure' />
                : <span className='text-gray-600'>Aucune mesure</span>}
          </div>
        )}
      </div>
      {files.length > 0 && <FileLinks files={files} />}
      {notes.map(note => <div key={note} className='mt-1 whitespace-pre-line break-words text-sm text-gray-700'>{note}</div>)}
      {count > 1 && (
        <div hidden={!open} id={chartId} className='mt-3'>
          {open && (
            <>
              <NativeChart sourceId={sourceId} chunk={chunk} series={series} rows={native ? undefined : chunk.chunkValues} />
              {native && <NativeValuesPreview sourceId={sourceId} chunk={chunk} label='Afficher les mesures en tableau' />}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function PointData({group, sourceId, files, title}) {
  const [active, setActive] = useState(null)
  const filesFor = chunk => files.filter(file => chunk.sourceFileIds?.includes(file.id))
  const common = files.filter(file => group.series.every(chunk => chunk.sourceFileIds?.includes(file.id)
    || (files.length === 1 && !chunk.sourceFileIds?.length)))
  const remarks = [...new Set(group.series.map(chunk => chunk.metadata?.operatingRemark).filter(Boolean))]
  const row = (chunk, replaced) => {
    const key = chunk.displayId ?? chunk.id
    return (
      <SeriesRow key={key} sourceId={sourceId} chunk={chunk} replaced={replaced}
        files={filesFor(chunk).filter(file => !common.includes(file))}
        open={active === key} onToggle={() => setActive(active === key ? null : key)} />
    )
  }
  return (
    <article className='min-w-0 border border-gray-300 bg-white'>
      <div className='flex flex-col gap-2 p-4'>
        {title}
        <FileLinks files={common} />
        {remarks.map(note => <div key={note} className='border-l-2 border-gray-300 pl-3 text-sm whitespace-pre-line break-words'><strong>Fonctionnement du point</strong> · {note}</div>)}
      </div>
      <div className={rowStyle + ' hidden bg-[#f6f6f6] px-4 py-2 text-sm font-medium md:grid'}>
        <span>Paramètre</span><span>Fréquence et période</span><span className='text-right'>Mesures</span>
      </div>
      {group.series.map(chunk => row(chunk, false))}
      {group.versions.length > 0 && (
        <details className='border-t border-gray-200'>
          <summary className='cursor-pointer px-4 py-2 text-sm text-gray-600'>Séries remplacées ({group.versions.length})</summary>
          <p className='fr-mb-1w px-4 text-sm text-gray-600'>Ces anciennes séries sont conservées pour consultation. Elles sont exclues des totaux.</p>
          {group.versions.map(chunk => row(chunk, true))}
        </details>
      )}
    </article>
  )
}

export default function NativePointData({groups, source, declaration, renderTitle}) {
  return (
    <div className='grid min-w-0 grid-cols-1 gap-4'>
      {groups.map(group => <PointData key={group.key} group={group} sourceId={source.id}
        title={renderTitle(group.series[0])} files={declaration.files ?? []} />)}
    </div>
  )
}
