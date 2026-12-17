'use client'

import {
  useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore
} from 'react'

import Alert from '@codegouvfr/react-dsfr/Alert'
import {Badge} from '@codegouvfr/react-dsfr/Badge'
import Button from '@codegouvfr/react-dsfr/Button'
import Checkbox from '@codegouvfr/react-dsfr/Checkbox'
import Input from '@codegouvfr/react-dsfr/Input'
import {Tab, Tabs} from '@mui/material'
import {useSearchParams} from 'next/navigation'

import ExportSearchFilter from '@/components/export/export-search-filter.js'
import AgencyExportForm from '@/components/export/agency-export-form.js'
import ExportFormHeader from '@/components/export/export-form-header.js'
import GroupedMultiselect from '@/components/ui/GroupedMultiselect/index.js'
import {ZONE_ICONS} from '@/components/zones/zone-icons.js'
import {zoneTypePresentations} from '@/components/zones/zone-types.js'
import {
  agencyCampaignPeriod,
  buildSandreZoneOptions,
  getSandreZoneFilterLabels
} from '@/lib/data-export-filters.js'
import {
  createDataExportAction,
  deleteDataExportAction,
  getDataExportDownloadAction,
  listDataExportsAction
} from '@/server/actions/exports.js'

const REFRESH_INTERVAL_MS = 4000
const SUBMITTING_ID = 'submitting'
const isRunningExport = item => ['PENDING', 'PROCESSING'].includes(item.status)
const subscribeToHydration = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

const statusConfig = {
  PENDING: {
    label: 'En attente',
    severity: 'info'
  },
  PROCESSING: {
    label: 'En cours',
    severity: 'info'
  },
  COMPLETED: {
    label: 'Disponible',
    severity: 'success'
  },
  FAILED: {
    label: 'Échec',
    severity: 'error'
  }
}

function padDatePart(value) {
  return String(value).padStart(2, '0')
}

function formatDateInput(date) {
  return [
    date.getFullYear(),
    padDatePart(date.getMonth() + 1),
    padDatePart(date.getDate())
  ].join('-')
}

function startOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1)
}

function addDays(date, days) {
  const result = new Date(date)
  result.setDate(result.getDate() + days)

  return result
}

function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, date.getDate())
}

function buildPeriodPresets(today) {
  const previousMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1)
  const previousMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0)

  return [
    {
      label: 'Mois en cours',
      startDate: formatDateInput(startOfMonth(today)),
      endDate: formatDateInput(today)
    },
    {
      label: '30 derniers jours',
      startDate: formatDateInput(addDays(today, -29)),
      endDate: formatDateInput(today)
    },
    {
      label: 'Mois précédent',
      startDate: formatDateInput(previousMonthStart),
      endDate: formatDateInput(previousMonthEnd)
    },
    {
      label: '3 derniers mois',
      startDate: formatDateInput(addMonths(today, -3)),
      endDate: formatDateInput(today)
    },
    {
      label: 'Année en cours',
      startDate: `${today.getFullYear()}-01-01`,
      endDate: formatDateInput(today)
    }
  ]
}

function sortOptions(options) {
  return [...options].sort((a, b) =>
    String(a.sortLabel || a.content || '').localeCompare(String(b.sortLabel || b.content || ''), 'fr', {
      sensitivity: 'base'
    })
  )
}

function buildUsageOptions(usages = []) {
  const roots = usages.filter(usage => usage.kind === 'USAGE')

  return [
    {
      label: 'Usages principaux',
      options: sortOptions(roots.map(usage => ({
        value: usage.id,
        content: usage.label,
        title: usage.label
      })))
    }
  ]
}

function buildZoneOptions(zones = []) {
  return [
    {
      label: 'Zones',
      options: sortOptions(zones.map(zone => {
        const presentation = zoneTypePresentations[zone.type] ?? {
          className: 'border-gray-300 bg-gray-100 text-gray-700',
          iconClassName: ZONE_ICONS.mapPin2,
          label: zone.type
        }

        return {
          value: zone.id,
          label: zone.label || zone.name,
          sortLabel: zone.name,
          title: zone.label || zone.name,
          content: (
            <span className='flex min-w-0 flex-1 items-center justify-between gap-2'>
              <span className='truncate'>{zone.name}</span>
              <span className={`inline-flex shrink-0 items-center gap-1 border px-1.5 py-0.5 text-xs font-medium ${presentation.className}`}>
                <span
                  className={`${presentation.iconClassName} [&::after]:![--icon-size:0.72rem] [&::before]:![--icon-size:0.72rem]`}
                  aria-hidden='true'
                />
                {presentation.label}
              </span>
            </span>
          )
        }
      }))
    }
  ]
}

function buildWaterBodyTypeOptions(waterBodyTypes = []) {
  return [
    {
      label: 'Types de milieu du point',
      options: sortOptions(waterBodyTypes.map(waterBodyType => ({
        value: waterBodyType.value,
        content: waterBodyType.label,
        title: waterBodyType.label
      })))
    }
  ]
}

function buildOptionLabelMap(groups = []) {
  const labels = new Map()

  for (const group of groups) {
    for (const option of group.options || []) {
      labels.set(option.value, option.label || option.content || option.title || option.value)
    }
  }

  return labels
}

function buildUsageLabelMap(usages = []) {
  return new Map(usages.map(usage => [usage.id, usage.label]))
}

function formatDateTime(value) {
  if (!value) {
    return 'Non renseigné'
  }

  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(new Date(value))
}

function formatDateRange(filters = {}) {
  if (filters.kind === 'agence-eau') {
    const scope = filters.onlyWithAgencyPointId ? ' · Points avec identifiant Agence de l’eau uniquement' : ''
    return `Campagne ${filters.year} · ${agencyCampaignPeriod(filters.year)}${scope}`
  }

  if (!filters.startDate && !filters.endDate) {
    return 'Période non renseignée'
  }

  if (filters.startDate && filters.endDate) {
    return `${filters.startDate} - ${filters.endDate}`
  }

  return filters.startDate ? `Depuis ${filters.startDate}` : `Jusqu’au ${filters.endDate}`
}

function formatExportCount(exportItem) {
  if (exportItem.status === 'COMPLETED') {
    const rowCount = exportItem.rowCount ?? 0
    const unit = exportItem.filters?.kind === 'agence-eau' ? 'compteur' : 'ligne'
    return `${rowCount} ${unit}${rowCount === 1 ? '' : 's'}`
  }

  return 'Nombre de lignes à venir'
}

function getArrayFilter(filters, key) {
  return Array.isArray(filters?.[key]) ? filters[key] : []
}

function formatSelectedFilterValues(values, labelMap) {
  const labels = values.map(value => labelMap.get(value) || value)
  const visibleLabels = labels.slice(0, 2)
  const hiddenCount = Math.max(0, labels.length - visibleLabels.length)

  if (hiddenCount === 0) {
    return visibleLabels.join(', ')
  }

  return `${visibleLabels.join(', ')} + ${hiddenCount}`
}

function formatSelectedFilterLabels(labels) {
  const visibleLabels = labels.slice(0, 2)
  const hiddenCount = Math.max(0, labels.length - visibleLabels.length)

  if (hiddenCount === 0) {
    return visibleLabels.join(', ')
  }

  return `${visibleLabels.join(', ')} + ${hiddenCount}`
}

function buildExportFilterSummary(item, optionLabelMaps) {
  const usageIds = getArrayFilter(item.filters, 'usageIds')
  const zoneIds = getArrayFilter(item.filters, 'zoneIds')
  if (item.filters?.kind === 'agence-eau') {
    return [{
      label: 'Zones',
      value: zoneIds.length > 0 ? formatSelectedFilterValues(zoneIds, optionLabelMaps.agencyZone) : 'Toutes les zones accessibles'
    }]
  }

  const pointIds = getArrayFilter(item.filters, 'pointIds')
  const preleveurIds = getArrayFilter(item.filters, 'preleveurIds')
  const parameters = getArrayFilter(item.filters, 'metricTypeCodes')
  const waterBodyTypes = getArrayFilter(item.filters, 'waterBodyTypes')
  const sandreZoneLabels = getSandreZoneFilterLabels(item.filters, optionLabelMaps.sandreZone)

  return [
    ...(pointIds.length ? [{label: 'Points', value: pointIds.length}] : []),
    ...(preleveurIds.length ? [{label: 'Préleveurs', value: preleveurIds.length}] : []),
    ...(parameters.length ? [{label: 'Paramètres', value: formatSelectedFilterLabels(parameters)}] : []),
    ...(item.filters?.includeMeterReadings === true ? [{label: 'Index des compteurs', value: 'Inclus'}] : []),
    {
      label: 'Usages',
      value: usageIds.length > 0
        ? formatSelectedFilterValues(usageIds, optionLabelMaps.usage)
        : 'Tous'
    },
    {
      label: 'Zones',
      value: zoneIds.length > 0
        ? formatSelectedFilterValues(zoneIds, optionLabelMaps.zone)
        : 'Toutes accessibles'
    },
    {
      label: 'Zones SANDRE',
      value: sandreZoneLabels.length > 0
        ? formatSelectedFilterLabels(sandreZoneLabels)
        : 'Toutes'
    },
    {
      label: 'Milieux des points',
      value: waterBodyTypes.length > 0
        ? formatSelectedFilterValues(waterBodyTypes, optionLabelMaps.waterBodyType)
        : 'Tous'
    }
  ]
}

const ExportStatusBadge = ({status}) => {
  const config = statusConfig[status] ?? {
    label: status,
    severity: 'info'
  }

  return (
    <Badge noIcon small severity={config.severity}>
      {config.label}
    </Badge>
  )
}

const ExportGenerationFeedback = ({
  items,
  downloadingId,
  onCloseAll,
  onDismiss,
  onDownload
}) => {
  if (items.length === 0) {
    return null
  }

  const runningCount = items.filter(isRunningExport).length
  const sending = items.some(item => item.status === 'SUBMITTING')

  return (
    <aside
      className='fixed bottom-4 left-4 right-4 z-[1000] border border-gray-200 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.18)] sm:left-auto sm:w-[26rem]'
      aria-atomic='true'
      aria-live='polite'
      role='status'
    >
      <div className='flex items-start justify-between gap-3 border-b border-gray-200 px-4 py-3'>
        <div>
          <p className='fr-mb-0 font-semibold text-gray-900'>Suivi des exports</p>
          {!sending && (
            <p className='fr-text--xs fr-mb-0 text-gray-600'>
              {runningCount > 0
                ? `${runningCount} fichier${runningCount > 1 ? 's' : ''} en préparation`
                : 'Tous les traitements sont terminés'}
            </p>
          )}
        </div>

        <button
          type='button'
          className='fr-btn fr-btn--tertiary-no-outline fr-btn--sm fr-icon-close-line fr-btn--icon-left shrink-0'
          aria-label='Masquer le suivi des exports'
          onClick={onCloseAll}
        />
      </div>

      <div className='max-h-[min(60vh,28rem)] overflow-y-auto'>
        {items.map(item => {
          const isRunning = isRunningExport(item)
          const isSending = item.status === 'SUBMITTING'
          const isCompleted = item.status === 'COMPLETED'
          let title = 'Échec de la génération'
          let description = item.errorMessage || 'Le fichier n’a pas pu être généré.'
          let iconClassName = 'fr-icon-error-warning-line text-[#ce0500]'

          if (isSending) {
            title = 'Envoi de la demande…'
            description = null
          } else if (isRunning) {
            title = item.status === 'PENDING' ? 'Export en attente' : 'Génération en cours'
            description = 'Le fichier est en cours de préparation.'
          } else if (isCompleted) {
            title = 'Export prêt'
            description = `${formatExportCount(item)} disponible${item.rowCount === 1 ? '' : 's'}.`
            iconClassName = 'fr-icon-check-line text-[#18753c]'
          }

          return (
            <div key={item.id} className='flex items-start gap-3 border-b border-gray-100 px-4 py-3 last:border-b-0'>
              {isRunning || isSending ? (
                <span
                  className='mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-[#000091] border-t-transparent'
                  aria-hidden='true'
                />
              ) : (
                <span
                  className={`${iconClassName} mt-0.5 shrink-0 [&::after]:![--icon-size:1.25rem] [&::before]:![--icon-size:1.25rem]`}
                  aria-hidden='true'
                />
              )}

              <div className='min-w-0 flex-1'>
                <p className='fr-text--sm fr-mb-0 font-semibold text-gray-900'>{title}</p>
                {description && <p className='fr-text--xs fr-mb-0 text-gray-700'>{description}</p>}
                <p className='fr-text--xs fr-mb-0 text-gray-600'>{formatDateRange(item.filters)}</p>

                {isCompleted && (
                  <div className='mt-2'>
                    <Button
                      size='small'
                      disabled={downloadingId === item.id}
                      onClick={() => onDownload(item)}
                    >
                      {downloadingId === item.id ? 'Téléchargement...' : 'Télécharger'}
                    </Button>
                  </div>
                )}
              </div>

              <button
                type='button'
                className='fr-btn fr-btn--tertiary-no-outline fr-btn--sm fr-icon-close-line fr-btn--icon-left shrink-0'
                aria-label={`Masquer le suivi de l’export ${formatDateRange(item.filters)}`}
                onClick={() => onDismiss(item.id)}
              />
            </div>
          )
        })}
      </div>
    </aside>
  )
}

const ExportHistoryItem = ({
  item,
  optionLabelMaps,
  onDelete,
  onDownload,
  deleting,
  downloading
}) => {
  const filterSummary = buildExportFilterSummary(item, optionLabelMaps)

  return (
    <div className='border border-gray-200 bg-white p-3 md:p-4'>
      <div className='flex flex-col gap-3 md:flex-row md:items-start md:justify-between'>
        <div className='flex flex-col gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <h3 className='fr-mb-0 text-base font-bold text-gray-900'>
              {item.fileName || (item.filters?.kind === 'agence-eau' ? 'Export annuel Agence de l’eau' : 'Export de données')}
            </h3>
            <ExportStatusBadge status={item.status} />
          </div>

          <p className='fr-text--sm fr-mb-0 text-gray-700'>
            {formatDateRange(item.filters)} · {formatExportCount(item)}
          </p>

          <div className='flex flex-wrap gap-2'>
            {filterSummary.map(filter => (
              <span
                key={filter.label}
                className='inline-flex max-w-full items-center gap-1 bg-gray-100 px-2 py-1 text-xs text-gray-700'
              >
                <span className='font-medium text-gray-900'>{filter.label}</span>
                <span className='truncate'>{filter.value}</span>
              </span>
            ))}
          </div>

          <p className='fr-text--xs fr-mb-0 text-gray-600'>
            Demandé le {formatDateTime(item.createdAt)}
          </p>
        </div>

        <div className='flex shrink-0 flex-wrap gap-2'>
          {item.status === 'COMPLETED' && (
            <Button
              className='whitespace-nowrap'
              size='small'
              priority='secondary'
              disabled={downloading || deleting}
              onClick={() => onDownload(item)}
            >
              Télécharger
            </Button>
          )}

          {!['PENDING', 'PROCESSING'].includes(item.status) && (
            <Button
              className='whitespace-nowrap'
              size='small'
              priority='tertiary no outline'
              disabled={downloading || deleting}
              onClick={() => onDelete(item)}
            >
              {deleting ? 'Suppression...' : 'Supprimer'}
            </Button>
          )}
        </div>
      </div>

      {item.status === 'FAILED' && item.errorMessage && (
        <div className='mt-3'>
          <Alert small severity='error' description={item.errorMessage} />
        </div>
      )}
    </div>
  )
}

const exportTypes = [
  {value: 'volumes', label: 'Données brutes de suivi'},
  {value: 'agence-eau', label: 'Export annuel Agence de l’eau'}
]

function ExportTypePanel({value, selected, hasTabs, children}) {
  if (!hasTabs) return children

  return (
    <div role='tabpanel' id={`export-panel-${value}`} aria-labelledby={`export-tab-${value}`} hidden={value !== selected}>
      {children}
    </div>
  )
}

const ExportForm = ({
  optionsPromise,
  historyPromise,
  canExportAgency,
  canExportVolumes
}) => {
  const [optionsResult, setOptionsResult] = useState(null)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const availableOptions = optionsResult?.success ? optionsResult.data : null
  const options = availableOptions ?? {}
  const agency = canExportAgency ? options.agency : null
  const hasTabs = canExportVolumes && Boolean(agency)
  const searchParams = useSearchParams()
  const kind = !canExportVolumes || (agency && searchParams.get('type') === 'agence-eau') ? 'agence-eau' : 'volumes'
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot)
  const [exports, setExports] = useState([])
  const [pointIds, setPointIds] = useState([])
  const [preleveurIds, setPreleveurIds] = useState([])
  const [metricTypeCodes, setMetricTypeCodes] = useState([])
  const canIncludeIndexes = !metricTypeCodes.length || metricTypeCodes.includes('index')
  const [selectedUsageIds, setSelectedUsageIds] = useState([])
  const [selectedZoneIds, setSelectedZoneIds] = useState([])
  const [selectedSandreZoneIds, setSelectedSandreZoneIds] = useState([])
  const [selectedWaterBodyTypes, setSelectedWaterBodyTypes] = useState([])
  const [includeMeterReadings, setIncludeMeterReadings] = useState(true)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [error, setError] = useState(null)
  const [historyError, setHistoryError] = useState(null)
  const [submission, setSubmission] = useState(null)
  const submitting = Boolean(submission)
  const submitLock = useRef(false)
  const historyVersion = useRef(0)
  const [downloadingId, setDownloadingId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [feedbackExportIds, setFeedbackExportIds] = useState([])

  // Both reads start on the server after authorization. Neither blocks the other.
  useEffect(() => {
    let active = true
    const reject = error => {
      if (active) setLoadError(error)
    }

    optionsPromise.then(result => {
      if (active) setOptionsResult(result)
    }, reject)
    historyPromise.then(result => {
      if (!active || historyVersion.current !== 0) return
      setHistoryLoading(false)
      if (!result.success) {
        setHistoryError(result.error || 'Impossible de charger l’historique des exports.')
        return
      }

      // An export can be created before the initial history response arrives.
      const items = result.data?.items ?? []
      setExports(current => [...current, ...items.filter(item => !current.some(row => row.id === item.id))])
      setFeedbackExportIds(ids => [...new Set([...ids, ...items.filter(isRunningExport).map(item => item.id)])])
    }, reject)
    return () => {
      active = false
    }
  }, [historyPromise, optionsPromise])

  const todayDate = useMemo(() => formatDateInput(new Date()), [])
  const periodPresets = useMemo(() => buildPeriodPresets(new Date()), [])
  const usageOptions = useMemo(() => buildUsageOptions(options.usages), [options.usages])
  const zoneOptions = useMemo(() => buildZoneOptions(options.zones), [options.zones])
  const agencyZoneOptions = useMemo(() => buildZoneOptions(agency?.zones), [agency?.zones])
  const sandreZoneOptions = useMemo(
    () => buildSandreZoneOptions(options.sandreZones),
    [options.sandreZones]
  )
  const waterBodyTypeOptions = useMemo(
    () => buildWaterBodyTypeOptions(options.waterBodyTypes),
    [options.waterBodyTypes]
  )
  const optionLabelMaps = useMemo(() => ({
    usage: buildUsageLabelMap(options.usages),
    zone: buildOptionLabelMap(zoneOptions),
    agencyZone: buildOptionLabelMap(agencyZoneOptions),
    sandreZone: buildOptionLabelMap(sandreZoneOptions),
    waterBodyType: buildOptionLabelMap(waterBodyTypeOptions)
  }), [options.usages, sandreZoneOptions, zoneOptions, agencyZoneOptions, waterBodyTypeOptions])
  const hasRunningExport = exports.some(isRunningExport)
  const feedbackExports = feedbackExportIds
    .map(exportId => exportId === SUBMITTING_ID ? submission : exports.find(item => item.id === exportId))
    .filter(Boolean)

  const refreshExports = useCallback(async () => {
    const version = ++historyVersion.current
    const result = await listDataExportsAction().catch(() => ({success: false}))
    if (version !== historyVersion.current) return
    setHistoryLoading(false)
    if (result.success) {
      setExports(result.data?.items ?? [])
      setHistoryError(null)
    } else {
      setHistoryError(result.error || 'Impossible de mettre à jour l’historique des exports.')
    }
  }, [])

  useEffect(() => {
    if (!hasRunningExport || submitting) {
      return undefined
    }

    let active = true
    const poll = async () => {
      await refreshExports()
      if (active) timer = setTimeout(poll, REFRESH_INTERVAL_MS)
    }
    let timer = setTimeout(poll, REFRESH_INTERVAL_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [hasRunningExport, refreshExports, submitting])

  const applyPeriodPreset = preset => {
    setStartDate(preset.startDate)
    setEndDate(preset.endDate)
    setError(null)
  }

  const handleVolumeSubmit = async event => {
    event.preventDefault()
    setError(null)

    if (!startDate || !endDate) {
      setError('Sélectionnez une date de début et une date de fin.')
      return
    }

    if (startDate > endDate) {
      setError('La date de début doit être antérieure ou égale à la date de fin.')
      return
    }

    if (startDate > todayDate || endDate > todayDate) {
      setError('La période exportée ne peut pas inclure de date future.')
      return
    }

    await submitExport({
      startDate,
      endDate,
      ...(pointIds.length > 0 && {pointIds}),
      ...(preleveurIds.length > 0 && {preleveurIds}),
      ...(metricTypeCodes.length > 0 && {metricTypeCodes}),
      usageIds: selectedUsageIds,
      zoneIds: selectedZoneIds,
      sandreZoneIds: selectedSandreZoneIds,
      waterBodyTypes: selectedWaterBodyTypes,
      ...(options.canExportMeterReadings === true ? {includeMeterReadings: canIncludeIndexes && includeMeterReadings} : {})
    })
  }

  const submitExport = async filters => {
    if (submitLock.current) return
    submitLock.current = true
    setError(null)
    setSubmission({id: SUBMITTING_ID, status: 'SUBMITTING', filters})
    setFeedbackExportIds(ids => [SUBMITTING_ID, ...ids])
    try {
      const result = await createDataExportAction(filters)
      if (result.success && result.data?.id) {
        if (historyVersion.current > 0) historyVersion.current++
        setFeedbackExportIds(ids => ids.map(id => id === SUBMITTING_ID ? result.data.id : id))
        setExports(currentExports => [
          result.data,
          ...currentExports.filter(item => item.id !== result.data.id)
        ])
      } else {
        setError(result.error || 'Impossible de créer l’export.')
      }
    } catch {
      setError('Impossible de confirmer la demande. Vérifiez l’historique avant de réessayer.')
    } finally {
      submitLock.current = false
      setSubmission(null)
      setFeedbackExportIds(ids => ids.filter(id => id !== SUBMITTING_ID))
    }
  }

  const handleDownload = async item => {
    setDownloadingId(item.id)
    setError(null)
    setHistoryError(null)

    try {
      const result = await getDataExportDownloadAction(item.id)

      if (result.success && result.data?.downloadUrl) {
        const downloadLink = document.createElement('a')
        downloadLink.href = result.data.downloadUrl
        downloadLink.rel = 'noopener noreferrer'
        document.body.append(downloadLink)
        downloadLink.click()
        downloadLink.remove()
      } else {
        setHistoryError(result.error || 'Impossible de télécharger cet export.')
      }
    } finally {
      setDownloadingId(null)
    }
  }

  const handleDelete = async item => {

    const confirmed = window.confirm(
      `Supprimer l’export « ${item.fileName || (item.filters?.kind === 'agence-eau' ? 'Export annuel Agence de l’eau' : 'Export de données')} » ?\n\nLe fichier ne sera plus disponible au téléchargement.`
    )

    if (!confirmed) {
      return
    }

    setDeletingId(item.id)
    setError(null)
    setHistoryError(null)

    try {
      const result = await deleteDataExportAction(item.id)

      if (result.success) {
        if (historyVersion.current > 0) historyVersion.current++
        setExports(currentExports => currentExports.filter(exportItem => exportItem.id !== item.id))
        setFeedbackExportIds(currentIds => currentIds.filter(exportId => exportId !== item.id))
      } else {
        await refreshExports()
        setHistoryError(result.error || 'Impossible de supprimer cet export.')
      }
    } finally {
      setDeletingId(null)
    }
  }

  if (loadError) throw loadError
  return (
    <div className='flex flex-col gap-8'>
      <section className='border border-gray-200 bg-white p-4 md:p-5'>
        {error && <Alert className='fr-mb-3w' small severity='error' description={error} />}
        {hasTabs && (
          <Tabs
            aria-label='Type d’export'
            className='fr-mb-3w border-b border-[var(--border-default-grey)]'
            value={kind}
            selectionFollowsFocus
            onChange={(_event, value) => {
              const url = new URL(window.location.href)
              url.searchParams.set('type', value)
              window.history.replaceState(null, '', url)
              setError(null)
            }}
          >
            {exportTypes.map(({value, label}) => (
              <Tab
                key={value}
                id={`export-tab-${value}`}
                aria-controls={`export-panel-${value}`}
                value={value}
                label={label}
                disabled={!hydrated || submitting}
                sx={{minWidth: 0, flex: {xs: 1, sm: '0 1 auto'}, textTransform: 'none'}}
              />
            ))}
          </Tabs>
        )}
        {!optionsResult && <p className='fr-mb-0' role='status'>Chargement des paramètres d’export…</p>}
        {optionsResult && (!availableOptions || (!canExportVolumes && !agency)) && (
          <Alert small severity='error' description={optionsResult.error || 'Les paramètres de cet export sont indisponibles.'} />
        )}
        {agency && (
          <ExportTypePanel value='agence-eau' selected={kind} hasTabs={hasTabs}>
            <AgencyExportForm agency={agency} zoneOptions={agencyZoneOptions} hydrated={hydrated} submitting={submitting} onSubmit={submitExport} />
          </ExportTypePanel>
        )}
        {canExportVolumes && availableOptions && (
          <ExportTypePanel value='volumes' selected={kind} hasTabs={hasTabs}>
            <form className='flex flex-col gap-4' onSubmit={handleVolumeSubmit}>
              <fieldset disabled={!hydrated} className='m-0 flex min-w-0 flex-col gap-4 border-0 p-0'>
                <ExportFormHeader kind='volumes' title='Paramètres de l’export'>
                  Téléchargez un fichier Excel contenant les données brutes de suivi (index, volumes, débits…) des points de prélèvement de votre territoire, pour la période de votre choix.
                </ExportFormHeader>

                <div className='flex flex-col gap-2'>
                  <p className='fr-text--sm fr-mb-0 font-medium text-gray-700'>
                    Périodes prédéfinies
                  </p>

                  <div className='flex flex-wrap gap-2'>
                    {periodPresets.map(preset => (
                      <button
                        key={preset.label}
                        type='button'
                        className='fr-tag'
                        onClick={() => applyPeriodPreset(preset)}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
                  <Input
                    label='Date de début *'
                    nativeInputProps={{
                      max: todayDate,
                      type: 'date',
                      value: startDate,
                      required: true,
                      onChange: event => setStartDate(event.target.value)
                    }}
                  />

                  <Input
                    label='Date de fin *'
                    nativeInputProps={{
                      max: todayDate,
                      type: 'date',
                      value: endDate,
                      required: true,
                      onChange: event => setEndDate(event.target.value)
                    }}
                  />
                </div>

                <div className='flex flex-col gap-4 border-t border-gray-200 pt-4'>
                  <div>
                    <h2 className='fr-h5 fr-mb-1w'>
                      Filtres facultatifs
                    </h2>
                    <p className='fr-text--sm fr-mb-0 text-gray-700'>
                      Sans filtre, toutes les données brutes accessibles sur la période sont incluses.
                    </p>
                  </div>

                  <div className='grid min-w-0 items-end gap-4 md:grid-cols-2'>
                    <ExportSearchFilter filter='points' label='Points de prélèvement' placeholder='Tous les points'
                      value={pointIds} onChange={setPointIds} />
                    <ExportSearchFilter filter='preleveurs' label='Préleveurs' placeholder='Tous les préleveurs'
                      value={preleveurIds} onChange={setPreleveurIds} />
                    <GroupedMultiselect
                      searchable
                      showCheckboxes
                      label='Paramètres de mesure'
                      placeholder='Tous les paramètres'
                      options={(options.parameters ?? []).map(item => ({...item, content: item.label}))}
                      value={metricTypeCodes}
                      onChange={setMetricTypeCodes}
                    />
                    <GroupedMultiselect
                      label='Usages'
                      placeholder='Tous les usages'
                      options={usageOptions}
                      value={selectedUsageIds}
                      onChange={setSelectedUsageIds}
                    />

                    <GroupedMultiselect
                      label='Zones'
                      placeholder='Toutes les zones accessibles'
                      options={zoneOptions}
                      value={selectedZoneIds}
                      onChange={setSelectedZoneIds}
                    />

                    <GroupedMultiselect
                      searchable
                      label='Zones hydrologiques SANDRE'
                      hint='Les points situés dans au moins une des zones sélectionnées seront inclus.'
                      placeholder='Toutes les zones hydrologiques SANDRE'
                      options={sandreZoneOptions}
                      value={selectedSandreZoneIds}
                      onChange={setSelectedSandreZoneIds}
                    />

                    <GroupedMultiselect
                      label='Type de milieu du point'
                      placeholder='Tous les types de milieu'
                      options={waterBodyTypeOptions}
                      value={selectedWaterBodyTypes}
                      onChange={setSelectedWaterBodyTypes}
                    />

                  </div>

                  {options.canExportMeterReadings === true && canIncludeIndexes && (
                    <Checkbox
                      options={[{
                        label: 'Inclure les index des compteurs (nouvel onglet)',
                        nativeInputProps: {
                          checked: includeMeterReadings,
                          onChange: event => setIncludeMeterReadings(event.target.checked)
                        }
                      }]}
                    />
                  )}
                </div>

                <div>
                  <Button type='submit' disabled={submitting}>
                    {submitting ? 'Demande en cours...' : 'Créer l’export'}
                  </Button>
                </div>
              </fieldset>
            </form>
          </ExportTypePanel>
        )}
      </section>

      <section className='flex flex-col gap-3'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <h2 className='fr-h4 fr-mb-0'>
            Historique des exports
          </h2>
          {hasRunningExport && (
            <span className='fr-text--sm fr-mb-0 text-gray-600'>
              Mise à jour automatique en cours
            </span>
          )}
        </div>

        {historyError && (
          <Alert
            small
            severity='error'
            description={historyError}
          />
        )}

        {historyLoading && <p className='fr-mb-0' role='status'>Chargement de l’historique…</p>}
        {exports.length === 0 && !historyLoading && !historyError && (
          <div className='border border-gray-200 bg-white p-5 md:p-6'>
            <Alert
              small
              severity='info'
              description='Aucun export demandé pour le moment.'
            />
          </div>
        )}
        {exports.length > 0 && (
          <div className='flex flex-col gap-3'>
            {exports.map(item => (
              <ExportHistoryItem
                key={item.id}
                item={item}
                optionLabelMaps={optionLabelMaps}
                deleting={deletingId === item.id}
                downloading={downloadingId === item.id}
                onDelete={handleDelete}
                onDownload={handleDownload}
              />
            ))}
          </div>
        )}
      </section>

      <ExportGenerationFeedback
        items={feedbackExports}
        downloadingId={downloadingId}
        onCloseAll={() => setFeedbackExportIds([])}
        onDismiss={exportId => setFeedbackExportIds(currentIds =>
          currentIds.filter(currentId => currentId !== exportId))}
        onDownload={handleDownload}
      />
    </div>
  )
}

export default ExportForm
