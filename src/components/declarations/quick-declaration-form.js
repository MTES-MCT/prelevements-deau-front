'use client'

import {
  useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore
} from 'react'

import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {SegmentedControl} from '@codegouvfr/react-dsfr/SegmentedControl'

import {orderReunionEntries} from '@/lib/reunion-points.js'
import UsageCombobox, {compareUsageOptions, findUsageOptionById, formatUsageOptionLabel} from '@/components/form/usage-combobox.js'
import DateRangePicker from '@/components/ui/date-range-picker.js'
import {useAuth} from '@/contexts/auth-context.js'
import {getDeclarantTitleFromUser} from '@/lib/declarants.js'
import {countEditableNumberCharacters, formatNumberInput, getFormattedCaretPosition, normalizeNumberInput} from '@/lib/decimal-input.js'
import {getCountingCodeLabel, getExploitationEntryId, getQuickFormExploitationIds, withCountingCode} from '@/lib/exploitation-identity.js'
import {
  getPointFlowType,
  getPointFlowTypeColors,
  POINT_FLOW_TYPES
} from '@/lib/point-flow-types.js'
import {
  buildPointDisplayNames,
  getPointDisplayName,
  getPointTechnicalName,
  getPointUsageNameDraft,
  getQuickDeclarationPointId,
  MAX_POINT_USAGE_NAME_LENGTH,
  normalizePointUsageName,
  replacePointUsageName
} from '@/lib/quick-declaration-point-name.js'
import {
  buildQuickEditorDraft, getQuickCorrectionFormContext, getQuickDateErrors, getQuickEditorLabel,
  getQuickMeasureBadge, getQuickMeasurementDates, switchQuickRowValue
} from '@/lib/quick-declaration-draft.js'
import {formatQuickDate} from '@/lib/quick-declaration-review.js'
import {getMyDeclarationSubmissionSuccessURL} from '@/lib/urls.js'
import {getUsageParent, normalizeUsageOption} from '@/lib/water-uses.js'
import {getQuickDeclarationContextAction} from '@/server/actions/declarations.js'
import {editPointUsageNameAction} from '@/server/actions/points-prelevement.js'
import {formatNumber} from '@/utils/number.js'

import DeclarationWithdrawal from './declaration-withdrawal.js'
import QuickDeclarationMapPanel, {QuickDeclarationLayout} from './quick-declaration-map-panel.js'
import QuickDeclarationReview from './quick-declaration-review.js'

const subscribeToHydration = () => () => {}
const getClientSnapshot = () => true
const getServerSnapshot = () => false

const POINTS_CONTACT_EMAIL = 'contact@partageonsleau.beta.gouv.fr'
const POINTS_CONTACT_SUBJECT_SUFFIX = 'Modification sur mes points de prélèvements'
const QUICK_ALERT_CLASSES = {title: 'text-base!', description: 'fr-text--sm'}
const ENTRY_GRID_COLUMNS_CLASS_NAME = 'md:grid-cols-[minmax(190px,1fr)_96px_minmax(170px,220px)]'
const CORRECTION_GRID_COLUMNS_CLASS_NAME = 'md:grid-cols-[minmax(148px,1fr)_minmax(96px,112px)_minmax(116px,170px)_5.25rem]'
const MEASURE_BADGE_CLASSES = {
  'Ajouté': 'fr-badge--success',
  'Supprimé': 'fr-badge--error',
  'Modifié': 'fr-badge--info'
}

const QUICK_DECLARATION_MEASUREMENT_TYPES = Object.freeze({
  INDEX: 'INDEX',
  VOLUME: 'VOLUME'
})

const QUICK_DECLARATION_POINT_GROUPS = [
  {
    flowType: POINT_FLOW_TYPES.PRELEVEMENT,
    label: 'Points de prélèvement'
  },
  {
    flowType: POINT_FLOW_TYPES.REJET,
    label: 'Points de rejet'
  }
]
const QUICK_DECLARATION_POINT_FLOW_ORDER = Object.fromEntries(
  QUICK_DECLARATION_POINT_GROUPS.map((group, index) => [group.flowType, index])
)

const QUICK_DECLARATION_MEASUREMENT_SEGMENTS = [
  {
    value: QUICK_DECLARATION_MEASUREMENT_TYPES.INDEX,
    label: 'Relevé d’index',
    iconId: 'fr-icon-edit-line'
  },
  {
    value: QUICK_DECLARATION_MEASUREMENT_TYPES.VOLUME,
    label: 'Volume',
    iconId: 'fr-icon-drop-line'
  }
]

function getPreleveurId(preleveur) {
  return preleveur.id || preleveur.userId || preleveur.declarant?.userId
}

function getPointId(point) {
  return point?.formEntryId ?? getExploitationEntryId(point)
}

function getDeclarantContactName(declarant) {
  const firstName = declarant?.firstName ?? declarant?.user?.firstName
  const lastName = declarant?.lastName ?? declarant?.user?.lastName

  if (firstName || lastName) {
    return [lastName, firstName].filter(Boolean).join(' / ')
  }

  const title = getDeclarantTitleFromUser(declarant)
  return declarant?.socialReason || declarant?.declarant?.socialReason || (title === 'Non renseigné' ? '' : title)
}

function buildPointsContactMailto(declarantName) {
  const subject = `[${declarantName || 'Nom / prénom du déclarant'}] ${POINTS_CONTACT_SUBJECT_SUFFIX}`
  return `mailto:${POINTS_CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`
}

function normalizePointId(pointId) {
  if (pointId === null || pointId === undefined) {
    return null
  }

  return String(pointId)
}

function isPointIdEqual(pointId, otherPointId) {
  return normalizePointId(pointId) === normalizePointId(otherPointId)
}

function todayISO() {
  const today = new Date()
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
  return today.toISOString().slice(0, 10)
}

function formatDate(value) {
  if (!value) {
    return null
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return null
  }

  return new Intl.DateTimeFormat('fr-FR').format(date)
}

function classNames(...values) {
  return values.filter(Boolean).join(' ')
}

function hasDeclarationHistory(point) {
  const declarationsCount = Number(point.declarationsCount ?? point.declarationCount ?? 0)
  return Boolean(point.lastReading || point.lastDeclaration || declarationsCount > 0)
}

function comparePointsForEntry(pointA, pointB) {
  const flowTypeDifference = (QUICK_DECLARATION_POINT_FLOW_ORDER[getPointFlowType(pointA)] ?? 0)
    - (QUICK_DECLARATION_POINT_FLOW_ORDER[getPointFlowType(pointB)] ?? 0)

  if (flowTypeDifference !== 0) {
    return flowTypeDifference
  }

  const historyOrder = Number(hasDeclarationHistory(pointB)) - Number(hasDeclarationHistory(pointA))

  if (historyOrder !== 0) {
    return historyOrder
  }

  return getPointDisplayName(pointA).localeCompare(getPointDisplayName(pointB), 'fr', {sensitivity: 'base'})
}

function isCompleteNumberInput(value) {
  return value !== '' && !String(value).endsWith('.')
}

function getUsageNameFeedback(previousUsageName, nextUsageName) {
  if (previousUsageName === nextUsageName) {
    return null
  }

  if (!nextUsageName) {
    return 'Nom d’usage supprimé'
  }

  return previousUsageName ? 'Nom d’usage modifié' : 'Nom d’usage ajouté'
}

function getDefaultUsage(point) {
  return normalizeUsageOption(point.lastKnownUsage).value
    || normalizeUsageOption(point.usage).value
    || ''
}

function getInitialRow(point) {
  return {
    value: '',
    usageId: getDefaultUsage(point),
    usageName: point.usageName ?? ''
  }
}

function getRowState(rows, pointId) {
  const row = rows[pointId]

  if (!row) {
    return {
      value: '',
      usageId: '',
      usageName: '',
      usageSearch: undefined
    }
  }

  return {
    value: row.value ?? row.index ?? '',
    valueDrafts: row.valueDrafts,
    removed: row.removed ?? false,
    usageId: row.usageId ?? '',
    usageName: row.usageName ?? '',
    usageSearch: row.usageSearch
  }
}

function isIndexMeasurementType(measurementType) {
  return measurementType === QUICK_DECLARATION_MEASUREMENT_TYPES.INDEX
}

function getMeasurementInputLabel(measurementType) {
  return isIndexMeasurementType(measurementType) ? 'Index (m³)' : 'Volume (m³)'
}

function getMeasurementValueValidationLabel(measurementType) {
  return isIndexMeasurementType(measurementType) ? 'l’index' : 'le volume'
}

function getMeasurementEntryNoun(measurementType) {
  return isIndexMeasurementType(measurementType) ? 'relevé' : 'volume'
}

function getLastReadingLabel(point) {
  const {lastReading} = point

  if (!lastReading || lastReading.value === null || lastReading.value === undefined) {
    return null
  }

  const date = formatDate(lastReading.date)
  const unit = lastReading.unit || 'm³'

  return `${formatNumber(lastReading.value)} ${unit}${date ? ` au ${date}` : ''}`
}

function getInclusivePeriodEnd(periodStart, periodEnd, frequency) {
  if (!periodEnd) {
    return null
  }

  const end = new Date(periodEnd)

  if (Number.isNaN(end.getTime())) {
    return null
  }

  const start = new Date(periodStart)
  const dateOnlyFrequencies = new Set(['1 day', '1 week', '1 month', '1 quarter', '1 year'])

  if (!Number.isNaN(start.getTime()) && end > start && dateOnlyFrequencies.has(frequency)) {
    end.setUTCDate(end.getUTCDate() - 1)
  }

  return end
}

function getPeriodLabel({frequency, periodEnd, periodStart}) {
  const startLabel = formatDate(periodStart)
  const inclusiveEnd = getInclusivePeriodEnd(periodStart, periodEnd, frequency)
  const endLabel = inclusiveEnd ? formatDate(inclusiveEnd) : null

  if (startLabel && endLabel && startLabel !== endLabel) {
    return `${startLabel} au ${endLabel}`
  }

  return startLabel || endLabel
}

function getLastVolumePeriodLabel(point) {
  const lastVolume = getPointFlowType(point) === POINT_FLOW_TYPES.REJET
    ? point?.lastVolumePeriods?.discharged
    : point?.lastVolumePeriods?.withdrawn

  if (!lastVolume) {
    return null
  }

  const period = getPeriodLabel(lastVolume)
  const unit = lastVolume.unit || 'm³'
  const volumeLabel = lastVolume.value === null || lastVolume.value === undefined
    ? null
    : `${formatNumber(lastVolume.value)} ${unit}`

  return [
    period ? `Dernière période : ${period}` : null,
    volumeLabel
  ].filter(Boolean).join(' · ')
}

function buildUsageOptionsForPoint(point, globalUsageOptions) {
  const byValue = new Map()

  for (const usage of [
    point.lastKnownUsage,
    point.usage,
    ...(point.declarationUsageOptions ?? point.usageOptions ?? []),
    ...globalUsageOptions
  ]) {
    const option = normalizeUsageOption(usage)

    if (option.value) {
      byValue.set(option.value, {
        ...option,
        parentUsage: getUsageParent(usage)
      })
    }
  }

  return [...byValue.values()]
}

function getUsageSearchValue(row, usageOptions) {
  if (row.usageSearch !== undefined) {
    return row.usageSearch
  }

  const selectedUsage = findUsageOptionById(usageOptions, row.usageId)
  return selectedUsage ? formatUsageOptionLabel(selectedUsage) : ''
}

function getInitialPreleveurId(availablePreleveurs) {
  if (availablePreleveurs.length === 1) {
    return getPreleveurId(availablePreleveurs[0])
  }

  return ''
}

function isQuickDeclarationEnabledForCurrentDeclarant({
  declarantRole,
  quickDeclarationEnabled,
  selectedPreleveur
}) {
  if (quickDeclarationEnabled === false) {
    return false
  }

  if (declarantRole !== 'COLLECTEUR') {
    return true
  }

  return selectedPreleveur?.quickDeclarationEnabled !== false && selectedPreleveur?.canCreateQuickDeclaration !== false
}

function getTargetDeclarantUserId(shouldSelectPreleveur, selectedPreleveurId) {
  return shouldSelectPreleveur ? selectedPreleveurId : undefined
}

function canSubmitQuickDeclaration({
  context,
  entries,
  isContextLoading,
  isUsageNameSaving,
  validationErrors
}) {
  return !isContextLoading
    && !isUsageNameSaving
    && Boolean(context)
    && entries.length > 0
    && validationErrors.length === 0
}

function getSubmitButtonLabel(entriesCount, measurementType) {
  if (entriesCount > 0) {
    const noun = getMeasurementEntryNoun(measurementType)
    return `Soumettre ${entriesCount} ${noun}${entriesCount > 1 ? 's' : ''}`
  }

  return 'Soumettre'
}

function getEntryRowClassName({hasHistory, hasValue, isHighlighted, isCorrection}) {
  return classNames(
    'grid cursor-pointer grid-cols-1 gap-2 border-b border-r border-l-4 px-2 py-1.5 transition md:items-start',
    'border-b-gray-200 border-r-gray-200',
    isCorrection ? CORRECTION_GRID_COLUMNS_CLASS_NAME : ENTRY_GRID_COLUMNS_CLASS_NAME,
    hasValue && 'border-l-green-600 bg-green-50 shadow-xs',
    !hasValue && isHighlighted && 'border-l-blue-500 bg-blue-50',
    !hasValue && !isHighlighted && hasHistory && 'border-l-gray-400 bg-gray-50 hover:bg-gray-100',
    !hasValue && !isHighlighted && !hasHistory && 'border-l-transparent bg-white hover:bg-gray-50'
  )
}

function isQuickDeclarationRowControl(target) {
  return Boolean(target?.closest?.([
    'a',
    'button',
    'input',
    'label',
    'select',
    'textarea',
    '[role="button"]',
    '[role="combobox"]',
    '.fr-input-group',
    '.quick-declaration-usage-name-field'
  ].join(',')))
}

const QuickDeclarationToolbar = ({
  availablePreleveurs,
  dateHint,
  disableDates,
  inputsDisabled,
  isUsageNameSaving,
  maxReadingDate,
  measurementType,
  onPreleveurChange,
  periodEndDate,
  periodStartDate,
  readingDate,
  selectedPreleveurId,
  setMeasurementType,
  setPeriodEndDate,
  setPeriodStartDate,
  setReadingDate,
  shouldSelectPreleveur
}) => {
  const isIndexMeasurement = isIndexMeasurementType(measurementType)

  return (
    <div className='flex flex-col gap-3'>
      <div className='border border-gray-200 bg-white p-3 shadow-xs md:p-4'>
        <SegmentedControl
          className='quick-declaration-measurement-segmented fr-mb-2w'
          legend='Je souhaite déclarer'
          segments={QUICK_DECLARATION_MEASUREMENT_SEGMENTS.map(segment => ({
            iconId: segment.iconId,
            label: segment.label,
            nativeInputProps: {
              checked: measurementType === segment.value,
              disabled: inputsDisabled,
              onChange: () => setMeasurementType(segment.value)
            }
          }))}
        />

        <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 xl:flex xl:items-start'>
          {shouldSelectPreleveur && (
            <div className='fr-select-group fr-mb-0 min-w-[220px]'>
              <label className='fr-label' htmlFor='quick-preleveur'>Déclarant</label>
              <select
                id='quick-preleveur'
                className='fr-select'
                disabled={isUsageNameSaving}
                value={selectedPreleveurId}
                onChange={event => onPreleveurChange(event.target.value)}
              >
                <option value=''>Sélectionner un déclarant</option>
                {availablePreleveurs.map(preleveur => (
                  <option key={getPreleveurId(preleveur)} value={getPreleveurId(preleveur)}>
                    {getDeclarantTitleFromUser(preleveur)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isIndexMeasurement ? (
            <div className='fr-input-group fr-mb-0 min-w-[220px]'>
              <label className='fr-label' htmlFor='quick-reading-date'>
                Date du relevé d’index
              </label>
              <input
                id='quick-reading-date'
                className='fr-input'
                type='date'
                aria-describedby={dateHint ? 'quick-reading-date-hint' : undefined}
                disabled={disableDates}
                value={readingDate}
                max={maxReadingDate}
                onChange={event => setReadingDate(event.target.value)}
              />
              {dateHint && <p id='quick-reading-date-hint' className='fr-hint-text fr-mt-1v'>{dateHint}</p>}
            </div>
          ) : (
            <DateRangePicker
              disabled={disableDates}
              hint={dateHint}
              endDate={periodEndDate}
              maxDate={maxReadingDate}
              startDate={periodStartDate}
              onChange={({endDate, startDate}) => {
                setPeriodStartDate(startDate)
                setPeriodEndDate(endDate)
              }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

const QuickDeclarationStatusAlerts = ({
  context,
  contextError,
  isContextLoading,
  pointsCount,
  selectedPreleveur,
  selectedPreleveurId,
  shouldSelectPreleveur
}) => (
  <>
    {isContextLoading && (
      <Alert
        className='fr-mb-2w'
        severity='info'
        title='Chargement des points'
        description='Récupération des points de prélèvement.'
      />
    )}

    {contextError && (
      <Alert
        className='fr-mb-2w'
        severity='error'
        title='Impossible de charger les points'
        description='Réessayez plus tard ou déposez un fichier.'
      />
    )}

    {shouldSelectPreleveur && !selectedPreleveurId && (
      <Alert
        className='fr-mb-2w'
        severity='info'
        title='Sélectionnez un déclarant'
        description='La liste des points et la carte s’afficheront ensuite.'
      />
    )}

    {shouldSelectPreleveur && selectedPreleveur && (selectedPreleveur.quickDeclarationEnabled === false || selectedPreleveur.canCreateQuickDeclaration === false) && (
      <Alert
        className='fr-mb-2w'
        severity='info'
        title='Saisie rapide indisponible pour ce préleveur'
        description='Aucune exploitation n’est disponible pour la saisie rapide. Sélectionnez un autre préleveur.'
      />
    )}

    {context && pointsCount === 0 && (
      <Alert
        className='fr-mb-2w'
        severity='info'
        title='Aucun point à déclarer'
        description='Aucune exploitation n’est disponible pour la saisie rapide pour ce déclarant.'
      />
    )}
  </>
)

const UnsavedPreleveurChangeModal = ({
  close,
  confirm,
  open
}) => {
  if (!open) {
    return null
  }

  return (
    <div className='fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 px-4' role='presentation'>
      <div
        aria-labelledby='quick-declaration-change-preleveur-title'
        aria-modal='true'
        className='w-full max-w-lg bg-white p-6 shadow-lg'
        role='dialog'
      >
        <h2 id='quick-declaration-change-preleveur-title' className='fr-h4 fr-mb-2w'>
          Changer de déclarant ?
        </h2>
        <p className='fr-text--sm fr-mb-4w'>
          Les données saisies sur les points ne seront pas conservées si vous sélectionnez un autre déclarant.
        </p>
        <div className='flex flex-col gap-2 sm:flex-row sm:justify-end'>
          <button className='fr-btn fr-btn--secondary' type='button' onClick={close}>
            Continuer la saisie
          </button>
          <button className='fr-btn' type='button' onClick={confirm}>
            Changer de déclarant
          </button>
        </div>
      </div>
    </div>
  )
}

const QuickDeclarationEntryRow = ({
  activePointId,
  focusNextPoint,
  focusPoint,
  globalUsageOptions,
  handleValueChange,
  hoveredPointId,
  inputRefs,
  inputsDisabled,
  measurementType,
  onUsageNameSaved,
  onUsageNameSavingChange,
  point,
  row,
  setActivePointId,
  setHoveredPointId,
  updateRow
}) => {
  const pointId = getPointId(point)
  const hasValue = row.value !== ''
  const hasHistory = hasDeclarationHistory(point)
  const isIndexMeasurement = isIndexMeasurementType(measurementType)
  const correction = point.correction
  const [isEditingMeasure, setIsEditingMeasure] = useState(false)
  const valueReadOnly = Boolean(correction) && !isEditingMeasure
  const editLabel = correction && `Modifier la saisie de ${correction.label}`
  const original = correction?.original
  const badge = correction && getQuickMeasureBadge(original, row, measurementType, correction.originalType)
  const isConvertingMeasure = original && correction.originalType !== measurementType
  const showInitial = original && (isConvertingMeasure || badge || correction.showOriginalDates)
  const meter = correction && (point.compteurName || point.serialNumber)
  const lastReadingLabel = isIndexMeasurement && (!correction || !row.changed) ? getLastReadingLabel(point) : null
  const lastVolumePeriodLabel = isIndexMeasurement ? null : getLastVolumePeriodLabel(point)
  const physicalId = getQuickDeclarationPointId(point)
  const isHighlighted = [hoveredPointId, activePointId].some(id => isPointIdEqual(pointId, id) || (correction && isPointIdEqual(physicalId, id)))
  const usageOptions = buildUsageOptionsForPoint(point, globalUsageOptions).sort(compareUsageOptions)
  const usageSearchValue = getUsageSearchValue(row, usageOptions)
  const usageName = getPointUsageNameDraft(point, row)
  const technicalName = getPointTechnicalName(point)
  const pointName = getPointDisplayName(point, usageName)
  const hasDistinctUsageName = pointName !== technicalName
  const [isUsageNameEditing, setIsUsageNameEditing] = useState(false)
  const [isUsageNameSaving, setIsUsageNameSaving] = useState(false)
  const [usageNameDraft, setUsageNameDraft] = useState(usageName)
  const [usageNameFeedback, setUsageNameFeedback] = useState(null)
  const normalizedUsageNameDraft = normalizePointUsageName(usageNameDraft)
  const normalizedUsageName = normalizePointUsageName(usageName)
  const hasUsageNameChanged = normalizedUsageNameDraft !== normalizedUsageName
  const valueLabel = getMeasurementInputLabel(measurementType)
  const valueInputId = `quick-value-${pointId}`
  const usageInputId = `quick-usage-${pointId}`
  const usageNameInputId = `quick-usage-name-${pointId}`

  const startUsageNameEditing = () => {
    setUsageNameDraft(usageName)
    setUsageNameFeedback(null)
    setActivePointId(pointId)
    setIsUsageNameEditing(true)
  }

  const saveUsageName = async event => {
    event?.preventDefault()

    if (!hasUsageNameChanged || isUsageNameSaving) {
      return
    }

    setUsageNameFeedback(null)
    setIsUsageNameSaving(true)
    onUsageNameSavingChange(pointId, true)

    try {
      const result = await editPointUsageNameAction(getQuickDeclarationPointId(point), normalizedUsageNameDraft || null)

      if (!result?.success) {
        setUsageNameFeedback({
          severity: 'error',
          message: result?.error || 'Le nom d’usage n’a pas pu être enregistré.'
        })
        return
      }

      const savedUsageName = normalizePointUsageName(result.data?.usageName)
      onUsageNameSaved(getQuickDeclarationPointId(point), savedUsageName)
      setUsageNameDraft(savedUsageName)
      setIsUsageNameEditing(false)
      setUsageNameFeedback({
        severity: 'success',
        message: getUsageNameFeedback(normalizedUsageName, savedUsageName) || 'Nom d’usage enregistré'
      })
    } catch (error) {
      setUsageNameFeedback({
        severity: 'error',
        message: error?.message || 'Le nom d’usage n’a pas pu être enregistré.'
      })
    } finally {
      setIsUsageNameSaving(false)
      onUsageNameSavingChange(pointId, false)
    }
  }

  const cancelUsageNameEditing = () => {
    if (isUsageNameSaving) {
      return
    }

    setUsageNameDraft(usageName)
    setUsageNameFeedback(null)
    setIsUsageNameEditing(false)
  }

  useEffect(() => {
    if (usageNameFeedback?.severity !== 'success') {
      return undefined
    }

    const timeout = setTimeout(() => setUsageNameFeedback(null), 1800)
    return () => clearTimeout(timeout)
  }, [usageNameFeedback])

  return (
    <div
      key={pointId}
      role='listitem'
      data-point-id={physicalId}
      data-map-highlighted={isHighlighted}
      className={getEntryRowClassName({hasHistory, hasValue, isHighlighted, isCorrection: Boolean(correction)})}
      onClick={event => {
        if (!isQuickDeclarationRowControl(event.target)) {
          focusPoint(pointId)
        }
      }}
      onMouseEnter={() => setHoveredPointId(pointId)}
      onMouseLeave={() => setHoveredPointId(null)}
    >
      <div className='min-w-0 md:pt-1'>
        <div className='flex min-w-0 items-start gap-1'>
          <button
            type='button'
            className={classNames(
              'fr-link min-w-0 whitespace-normal break-words text-left text-xs leading-tight',
              hasValue ? 'font-bold' : 'font-medium'
            )}
            title={pointName}
            onClick={() => focusPoint(pointId)}
          >
            {pointName}
          </button>
          {!correction && !isUsageNameEditing && hasDistinctUsageName && (
            <button
              type='button'
              className='fr-icon-edit-line inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-gray-500 hover:bg-[var(--background-alt-blue-france-hover)] hover:text-[#000091] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0a76f6] [&::after]:![--icon-size:0.7rem] [&::before]:![--icon-size:0.7rem]'
              aria-label={`Modifier le nom d’usage de ${technicalName}`}
              title='Modifier le nom d’usage'
              onClick={startUsageNameEditing}
            />
          )}
        </div>
        {!correction && !isUsageNameEditing && (
          <div className='mt-0.5 flex min-h-5 min-w-0 items-center justify-between gap-2'>
            <div className='flex min-w-0 items-center gap-1'>
              {hasDistinctUsageName ? (
                <span
                  className='truncate text-[0.68rem] leading-tight text-gray-500'
                  title={`Nom technique : ${technicalName}`}
                >
                  Nom technique : {technicalName}
                </span>
              ) : (
                <button
                  type='button'
                  className='fr-icon-edit-line inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[0.68rem] leading-tight text-gray-500 hover:text-[#000091] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0a76f6] [&::after]:![--icon-size:0.68rem] [&::before]:![--icon-size:0.68rem]'
                  aria-label={`Ajouter un nom d’usage à ${technicalName}`}
                  title='Ajouter un nom d’usage'
                  onClick={startUsageNameEditing}
                >
                  Ajouter un nom d’usage
                </button>
              )}
            </div>
            {usageNameFeedback?.severity === 'success' && (
              <span
                className='inline-flex shrink-0 items-center gap-1 px-1 py-0.5 text-[0.64rem] font-medium leading-tight text-[#18753c]'
                role='status'
              >
                <span className='fr-icon-check-line text-[0.58rem]' aria-hidden='true' />
                {usageNameFeedback.message}
              </span>
            )}
          </div>
        )}
        {isUsageNameEditing && (
          <div className='min-w-0'>
            <form
              className='quick-declaration-usage-name-field'
              aria-busy={isUsageNameSaving}
              onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  cancelUsageNameEditing()
                }
              }}
              onSubmit={saveUsageName}
            >
              <label className='sr-only' htmlFor={usageNameInputId}>
                Nom d’usage facultatif pour {technicalName}
              </label>
              <input
                autoFocus
                id={usageNameInputId}
                className='quick-declaration-usage-name-input'
                type='text'
                disabled={isUsageNameSaving}
                maxLength={MAX_POINT_USAGE_NAME_LENGTH}
                value={usageNameDraft}
                placeholder='Ex. Forage de la source'
                onFocus={() => setActivePointId(pointId)}
                onChange={event => {
                  setUsageNameDraft(event.target.value)
                  setUsageNameFeedback(null)
                }}
                onKeyDown={event => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    cancelUsageNameEditing()
                  }
                }}
              />
              <button
                type='submit'
                className='fr-icon-check-line inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-[#000091] hover:bg-[var(--background-alt-blue-france-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0a76f6] disabled:cursor-not-allowed disabled:opacity-40 [&::after]:![--icon-size:0.78rem] [&::before]:![--icon-size:0.78rem]'
                aria-label='Enregistrer le nom d’usage'
                disabled={!hasUsageNameChanged || isUsageNameSaving}
                title='Enregistrer le nom d’usage'
              />
              <button
                type='button'
                className='fr-icon-close-line inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0a76f6] disabled:cursor-not-allowed disabled:opacity-40 [&::after]:![--icon-size:0.78rem] [&::before]:![--icon-size:0.78rem]'
                aria-label='Annuler la modification du nom d’usage'
                disabled={isUsageNameSaving}
                title='Annuler'
                onClick={cancelUsageNameEditing}
              />
            </form>
            {usageNameFeedback?.severity === 'error' && (
              <p className='fr-error-text fr-mb-0 mt-1 text-[0.68rem] leading-tight' role='alert'>
                {usageNameFeedback.message}
              </p>
            )}
          </div>
        )}
        {point.countingCode && <p className='fr-text--xs fr-mb-0 mt-1'>{getCountingCodeLabel(point)}</p>}
        {meter && <p className='fr-text--xs fr-mb-0 mt-1'>Compteur {meter}</p>}
        {showInitial && (
          <p className='fr-hint-text fr-mb-0 mt-1 text-[0.72rem] leading-tight'>
            {correction.originalType === 'INDEX' ? (
              <>Saisie initiale du {formatQuickDate(original.readingDate)} – <span className='inline-block'>Index (m³) : {formatNumberInput(original.value)}</span></>
            ) : (
              <>Saisie initiale du {formatQuickDate(original.periodStartDate)} au {formatQuickDate(original.periodEndDate)} – <span className='inline-block'>Volume : {formatNumberInput(original.value)} m³</span></>
            )}
          </p>
        )}
        {lastReadingLabel && (
          <p className='fr-hint-text fr-mb-0 mt-1 text-[0.72rem] leading-tight'>
            {correction ? 'Index précédent · ' : 'Dernier index : '}{lastReadingLabel}
          </p>
        )}
        {lastVolumePeriodLabel && (
          <p className='fr-hint-text fr-mb-0 mt-1 text-[0.72rem] leading-tight'>
            {lastVolumePeriodLabel}
          </p>
        )}
      </div>

      <div className='fr-input-group fr-mb-0 cursor-default'>
        <label className='fr-label md:hidden' htmlFor={valueInputId}>{valueLabel}</label>
        <div className='quick-declaration-field relative mt-1 md:mt-0'>
          <input
            ref={node => {
              if (node) {
                inputRefs.current[pointId] = node
              } else {
                delete inputRefs.current[pointId]
              }
            }}
            id={valueInputId}
            aria-label={`${valueLabel} — ${correction?.label ?? withCountingCode(pointName, point)}`}
            className={classNames(
              'fr-input quick-declaration-control text-right text-xs font-semibold tabular-nums',
              hasValue && 'bg-white',
              valueReadOnly && '!bg-transparent !bg-none !shadow-none'
            )}
            type='text'
            inputMode='decimal'
            disabled={inputsDisabled}
            readOnly={valueReadOnly}
            value={formatNumberInput(row.value)}
            placeholder={correction && (!isConvertingMeasure || row.removed) ? 'Aucune' : undefined}
            onFocus={() => setActivePointId(pointId)}
            onBlur={correction ? () => setIsEditingMeasure(false) : undefined}
            onChange={event => { if (!valueReadOnly) handleValueChange(pointId, event, row.value) }}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                focusNextPoint(pointId)
              }
            }}
          />
        </div>
      </div>

      <div className='fr-input-group fr-mb-0 cursor-default'>
        <label className='fr-label md:hidden' htmlFor={usageInputId}>Usage</label>
        <div className='quick-declaration-field quick-declaration-usage-field mt-1 md:mt-0'>
          <UsageCombobox
            id={usageInputId}
            options={usageOptions}
            readOnly={Boolean(correction)}
            placeholder={correction ? 'Non renseigné' : undefined}
            value={usageSearchValue}
            warning={usageSearchValue && !row.usageId ? 'Sélectionnez un usage proposé.' : null}
            onFocus={() => setActivePointId(pointId)}
            onUsageChange={changes => updateRow(pointId, changes)}
          />
        </div>
      </div>
      {correction && (
        <div className='flex flex-wrap items-center justify-end gap-1 md:flex-col md:items-end'>
          {badge && <span className={classNames('fr-badge fr-badge--sm fr-badge--no-icon', MEASURE_BADGE_CLASSES[badge])}>{badge}</span>}
          <Button
            type='button'
            className={classNames('shrink-0', isEditingMeasure && badge && 'invisible')}
            size='small'
            priority='tertiary no outline'
            iconId='fr-icon-edit-line'
            title={editLabel}
            disabled={inputsDisabled}
            nativeButtonProps={{'aria-label': editLabel, 'aria-controls': valueInputId}}
            onClick={() => {
              // Mobile keyboards need focus during this click, on an already editable input.
              inputRefs.current[pointId].readOnly = false
              setIsEditingMeasure(true)
              focusPoint(pointId)
            }}
          />
        </div>
      )}
    </div>
  )
}

const QuickDeclarationEntryList = ({
  activePointId,
  changedEntryIds,
  entryPoints,
  focusNextPoint,
  focusPoint,
  globalUsageOptions,
  handleValueChange,
  hoveredPointId,
  inputRefs,
  inputsDisabled,
  measurementType,
  onUsageNameSaved,
  onUsageNameSavingChange,
  rows,
  setActivePointId,
  setHoveredPointId,
  updateRow
}) => {
  const pointGroups = QUICK_DECLARATION_POINT_GROUPS
    .map(group => ({
      ...group,
      points: entryPoints.filter(point => getPointFlowType(point) === group.flowType)
    }))
    .filter(group => group.points.length > 0)

  return (
    <div className='md:mt-1 xl:max-h-[calc(100vh-18rem)] xl:overflow-auto'>
      <div className='border-t border-gray-200 md:border-t-0'>
        {pointGroups.map(group => {
          const colors = getPointFlowTypeColors(group.flowType)
          const headingId = `quick-declaration-${group.flowType.toLowerCase()}-heading`

          return (
            <section key={group.flowType} className='mt-2 first:mt-0' aria-labelledby={headingId}>
              <div
                className='px-2 py-2 text-center'
                style={{color: colors.textColor}}
              >
                <h3 id={headingId} className='fr-mb-0 whitespace-nowrap text-[0.7rem] font-semibold leading-none'>
                  {group.label}
                </h3>
              </div>

              <div
                className={classNames(
                  'hidden sticky top-0 z-10 gap-2 border-y border-gray-200 bg-white px-2 py-1 text-xs font-bold text-gray-600 md:grid',
                  group.points[0].correction ? CORRECTION_GRID_COLUMNS_CLASS_NAME : ENTRY_GRID_COLUMNS_CLASS_NAME
                )}
              >
                <div>Point</div>
                <div>{getMeasurementInputLabel(measurementType)}</div>
                <div>Usage</div>
                {group.points[0].correction && <div className='sr-only'>Action</div>}
              </div>

              <div role='list'>
                {group.points.map(point => {
                  const pointId = getPointId(point)

                  return (
                    <QuickDeclarationEntryRow
                      key={pointId}
                      activePointId={activePointId}
                      focusNextPoint={focusNextPoint}
                      focusPoint={focusPoint}
                      globalUsageOptions={globalUsageOptions}
                      handleValueChange={handleValueChange}
                      hoveredPointId={hoveredPointId}
                      inputRefs={inputRefs}
                      inputsDisabled={inputsDisabled}
                      measurementType={measurementType}
                      point={point}
                      row={{...getRowState(rows, pointId), changed: changedEntryIds?.has(point.id)}}
                      setActivePointId={setActivePointId}
                      setHoveredPointId={setHoveredPointId}
                      updateRow={updateRow}
                      onUsageNameSaved={onUsageNameSaved}
                      onUsageNameSavingChange={onUsageNameSavingChange}
                    />
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

const QuickDeclarationEntriesPanel = ({
  activePointId,
  comment,
  context,
  changedEntryIds,
  isCorrection,
  entryPoints,
  focusNextPoint,
  focusPoint,
  globalUsageOptions,
  handleValueChange,
  hasAnyValue,
  hoveredPointId,
  inputRefs,
  inputsDisabled,
  measurementType,
  onUsageNameSaved,
  onUsageNameSavingChange,
  review,
  pointsCount,
  rows,
  setActivePointId,
  setComment,
  setHoveredPointId,
  updateRow,
  validationErrors
}) => {
  if (!context || pointsCount === 0) {
    return null
  }

  return (
    <>
      <QuickDeclarationEntryList
        key={isCorrection ? measurementType : undefined}
        activePointId={activePointId}
        changedEntryIds={changedEntryIds}
        entryPoints={entryPoints}
        focusNextPoint={focusNextPoint}
        focusPoint={focusPoint}
        globalUsageOptions={globalUsageOptions}
        handleValueChange={handleValueChange}
        hoveredPointId={hoveredPointId}
        inputRefs={inputRefs}
        inputsDisabled={inputsDisabled}
        measurementType={measurementType}
        rows={rows}
        setActivePointId={setActivePointId}
        setHoveredPointId={setHoveredPointId}
        updateRow={updateRow}
        onUsageNameSaved={onUsageNameSaved}
        onUsageNameSavingChange={onUsageNameSavingChange}
      />

      {!isCorrection && (
        <div className='fr-input-group fr-mt-2w fr-mb-2w'>
          <label className='fr-label' htmlFor='quick-comment'>Commentaire facultatif</label>
          <textarea
            id='quick-comment'
            className='fr-input'
            rows={2}
            value={comment}
            onChange={event => setComment(event.target.value)}
          />
        </div>
      )}

      {hasAnyValue && validationErrors.length > 0 && (
        <Alert small classes={QUICK_ALERT_CLASSES} className='fr-mt-2w fr-mb-2w' severity='error' title='Saisie incomplète' description={validationErrors[0]} />
      )}
      {review}
      {!isCorrection && !hasAnyValue && <p className='fr-hint-text fr-mt-1w'>Saisissez au moins {isIndexMeasurementType(measurementType) ? 'un index' : 'un volume'} pour soumettre.</p>}
    </>
  )
}

const DeclarationMapPanel = ({
  activePointId,
  context,
  isCorrection,
  declaredPointIds,
  declarantName,
  entryPoints,
  focusRequestId,
  focusPoint,
  hoveredPointId,
  pointDisplayNames,
  pointsCount,
  selectedPointIds,
  setHoveredPointId
}) => {
  const mapPoints = useMemo(() => [...new Map(entryPoints.map(point => [getQuickDeclarationPointId(point), point])).values()], [entryPoints])
  if (!context || pointsCount === 0) return null

  const pointsContactMailto = buildPointsContactMailto(declarantName)
  const getPhysicalPointId = entryId => getQuickDeclarationPointId(entryPoints.find(point => getPointId(point) === entryId || getQuickDeclarationPointId(point) === entryId))
  const mapDisplayNames = Object.fromEntries(entryPoints.map(point => [getQuickDeclarationPointId(point), pointDisplayNames[getPointId(point)]]))
  const getEntryIdForPoint = pointId => {
    const countings = entryPoints.filter(point => getQuickDeclarationPointId(point) === pointId)
    // A shared marker cannot designate one historical meter over another.
    if (isCorrection && countings.length > 1) return pointId
    return getPointId(countings.find(point => getPointId(point) === activePointId) || countings[0])
  }

  return (
    <QuickDeclarationMapPanel
      skipLongTransitions
      fitAllInitially={isCorrection}
      contactHref={isCorrection ? undefined : pointsContactMailto}
      points={mapPoints}
      activePointId={getPhysicalPointId(activePointId)}
      hoveredPointId={getPhysicalPointId(hoveredPointId)}
      pointDisplayNames={mapDisplayNames}
      selectedPointIds={[...new Set(selectedPointIds.map(getPhysicalPointId).filter(Boolean))]}
      declaredPointIds={[...new Set(declaredPointIds.map(getPhysicalPointId).filter(Boolean))]}
      focusRequestId={focusRequestId}
      onHoverPoint={pointId => setHoveredPointId(pointId ? getEntryIdForPoint(pointId) : null)}
      onFocusPoint={pointId => focusPoint(getEntryIdForPoint(pointId))}
    />
  )
}

const QuickDeclarationForm = ({
  declaration,
  returnHref,
  availablePreleveurs = [],
  declarantRole,
  quickDeclarationEnabled = true,
  canCreateQuickDeclaration = true,
  onDirtyChange,
  onSubmitted
}) => {
  const {user} = useAuth()
  const correction = useMemo(() => declaration ? getQuickCorrectionFormContext(declaration) : null, [declaration])
  const hydrated = useSyncExternalStore(subscribeToHydration, getClientSnapshot, getServerSnapshot)
  const inputsDisabled = Boolean(correction) && !hydrated
  const initialPreleveurId = getInitialPreleveurId(availablePreleveurs)
  const [selectedPreleveurId, setSelectedPreleveurId] = useState(initialPreleveurId)
  const [context, setContext] = useState(correction?.context ?? null)
  const [contextError, setContextError] = useState(null)
  const [isContextLoading, setIsContextLoading] = useState(false)
  const maxReadingDate = useMemo(todayISO, [])
  const [measurementType, setMeasurementType] = useState(declaration?.measurementType ?? QUICK_DECLARATION_MEASUREMENT_TYPES.INDEX)
  const [readingDate, setReadingDate] = useState(correction?.initial.dates.readingDate ?? maxReadingDate)
  const [periodStartDate, setPeriodStartDate] = useState(correction?.initial.dates.periodStartDate ?? '')
  const [periodEndDate, setPeriodEndDate] = useState(correction?.initial.dates.periodEndDate ?? '')
  const [comment, setComment] = useState('')
  const [rows, setRows] = useState(correction?.rows ?? {})
  const [activePointId, setActivePointId] = useState(null)
  const [focusRequestId, setFocusRequestId] = useState(0)
  const [hoveredPointId, setHoveredPointId] = useState(null)
  const [usageNameSavingPointIds, setUsageNameSavingPointIds] = useState([])
  const [pendingPreleveurId, setPendingPreleveurId] = useState(null)
  const [preleveurChangeModalOpen, setPreleveurChangeModalOpen] = useState(false)
  const inputRefs = useRef({})

  const selectedPreleveur = useMemo(
    () => availablePreleveurs.find(preleveur => getPreleveurId(preleveur) === selectedPreleveurId) ?? null,
    [availablePreleveurs, selectedPreleveurId]
  )

  const shouldSelectPreleveur = !correction && declarantRole === 'COLLECTEUR'
  const quickEnabledForCurrentDeclarant = isQuickDeclarationEnabledForCurrentDeclarant({
    declarantRole,
    quickDeclarationEnabled,
    selectedPreleveur
  })
  const targetDeclarantUserId = getTargetDeclarantUserId(shouldSelectPreleveur, selectedPreleveurId)
  const contactDeclarantName = useMemo(
    () => getDeclarantContactName(shouldSelectPreleveur ? selectedPreleveur : user),
    [selectedPreleveur, shouldSelectPreleveur, user]
  )

  const points = useMemo(() => context?.points ?? [], [context?.points])
  const entryPoints = useMemo(
    () => orderReunionEntries([...points].sort(comparePointsForEntry), getPointDisplayName),
    [points]
  )
  const seriesOrder = useMemo(() => entryPoints.map(point => ({
    pointPrelevementId: getQuickDeclarationPointId(point),
    exploitationId: point.exploitationId ?? point.effectiveExploitationId,
    compteurId: point.compteurId
  })), [entryPoints])
  const globalUsageOptions = useMemo(
    () => (context?.usageOptions?.length > 0 ? context.usageOptions : []),
    [context?.usageOptions]
  )
  const pointsCount = points.length
  const selectedPointIds = useMemo(
    () => Object.entries(rows)
      .filter(([pointId]) => getRowState(rows, pointId).value !== '')
      .map(([pointId]) => pointId),
    [rows]
  )
  const declaredPointIds = useMemo(
    () => points
      .filter(point => hasDeclarationHistory(point))
      .map(point => getPointId(point)),
    [points]
  )
  const pointDisplayNames = useMemo(
    () => buildPointDisplayNames(points, rows, getPointId),
    [points, rows]
  )
  const seriesLabels = useMemo(() => Object.fromEntries(entryPoints.map(point => {
    if (point.correction) {
      const series = point.exploitationId || point.effectiveExploitationId || point.pointPrelevementId
      return [point.compteurId ? `${series}/${point.compteurId}` : series, getQuickEditorLabel(point)]
    }
    return [getPointId(point), withCountingCode(pointDisplayNames[getPointId(point)], point)]
  })), [entryPoints, pointDisplayNames])

  useEffect(() => {
    if (correction) return undefined
    let ignore = false

    const loadContext = async () => {
      setIsContextLoading(false)
      setContext(null)
      setContextError(null)
      setActivePointId(null)
      setHoveredPointId(null)

      if (shouldSelectPreleveur && !selectedPreleveurId) {
        return
      }

      if (!canCreateQuickDeclaration || !quickEnabledForCurrentDeclarant) {
        return
      }

      setIsContextLoading(true)

      try {
        const result = await getQuickDeclarationContextAction({declarantUserId: targetDeclarantUserId})

        if (ignore) {
          return
        }

        if (!result?.success || !result.data?.success) {
          throw new Error(result?.error || result?.data?.message || 'Impossible de charger la saisie rapide.')
        }

        const payload = result.data.data

        setContext(payload)
        setRows(previous => Object.fromEntries((payload.points ?? []).map(point => {
          const pointId = getPointId(point)
          return [pointId, previous[pointId] ?? getInitialRow(point)]
        })))
      } catch (error) {
        console.error(error)
        setContextError(error?.message || 'Impossible de charger la saisie rapide.')
      } finally {
        if (!ignore) {
          setIsContextLoading(false)
        }
      }
    }

    loadContext()

    return () => {
      ignore = true
    }
  }, [
    correction,
    canCreateQuickDeclaration,
    quickEnabledForCurrentDeclarant,
    selectedPreleveurId,
    shouldSelectPreleveur,
    targetDeclarantUserId
  ])

  const updateRow = useCallback((pointId, changes) => {
    setRows(previous => ({
      ...previous,
      [pointId]: {
        ...getRowState(previous, pointId),
        ...changes
      }
    }))
  }, [])

  const handleUsageNameSaved = useCallback((pointId, usageName) => {
    const normalizedUsageName = normalizePointUsageName(usageName)

    setContext(previous => previous
      ? {
        ...previous,
        points: replacePointUsageName(previous.points, pointId, normalizedUsageName)
      }
      : previous)
    setRows(previous => {
      const next = {...previous}
      for (const point of points.filter(point => getQuickDeclarationPointId(point) === pointId)) {
        const entryId = getPointId(point)
        next[entryId] = {...getRowState(previous, entryId), usageName: normalizedUsageName}
      }

      return next
    })
  }, [points])

  const handleUsageNameSavingChange = useCallback((pointId, isSaving) => {
    setUsageNameSavingPointIds(previous => isSaving
      ? [...new Set([...previous, pointId])]
      : previous.filter(savedPointId => savedPointId !== pointId))
  }, [])

  const focusPoint = useCallback(pointId => {
    setActivePointId(pointId)
    setFocusRequestId(current => current + 1)
    setHoveredPointId(pointId)

    const input = inputRefs.current[pointId]
    if (input) {
      input.focus({preventScroll: true})
    }
  }, [])

  const focusNextPoint = useCallback(pointId => {
    const currentIndex = entryPoints.findIndex(point => isPointIdEqual(getPointId(point), pointId))

    if (currentIndex < 0) {
      return
    }

    const nextPoint = entryPoints[currentIndex + 1]

    if (nextPoint) {
      focusPoint(getPointId(nextPoint))
    }
  }, [entryPoints, focusPoint])

  const handleValueChange = useCallback((pointId, event, previousValue) => {
    const editableCharactersCount = countEditableNumberCharacters(
      event.target.value,
      event.target.selectionStart ?? event.target.value.length
    )
    const value = normalizeNumberInput(event.target.value)
    if (correction && value === '' && (event.target.value !== '' || previousValue === '')) return

    updateRow(pointId, {value, removed: Boolean(correction) && value === ''})

    requestAnimationFrame(() => {
      const input = inputRefs.current[pointId]

      if (!input || document.activeElement !== input) {
        return
      }

      const position = getFormattedCaretPosition(formatNumberInput(value), editableCharactersCount)
      input.setSelectionRange(position, position)
    })
  }, [correction, updateRow])

  const {entries, validationErrors, correctionDraft} = useMemo(() => {
    if (correction) {
      const fixedRows = entryPoints.map(point => ({...point, value: getRowState(rows, getPointId(point)).value, removed: getRowState(rows, getPointId(point)).removed}))
      const draft = buildQuickEditorDraft(declaration, fixedRows, measurementType, {readingDate, periodStartDate, periodEndDate}, maxReadingDate)
      return {entries: draft.payload?.entries ?? [], validationErrors: draft.errors, correctionDraft: draft}
    }
    const nextEntries = []
    const nextValidationErrors = getQuickDateErrors(measurementType, {periodEndDate, periodStartDate, readingDate}, maxReadingDate)
    const valueValidationLabel = getMeasurementValueValidationLabel(measurementType)

    for (const point of entryPoints) {
      const pointId = getPointId(point)
      const row = getRowState(rows, pointId)
      const pointName = withCountingCode(getPointDisplayName(point, getPointUsageNameDraft(point, row)), point)
      const hasValue = row.value !== ''
      const hasCompleteValue = isCompleteNumberInput(row.value)
      const hasUsage = Boolean(row.usageId)

      if (hasValue) {
        const numericValue = Number(row.value)

        if (!hasCompleteValue || !Number.isFinite(numericValue) || numericValue < 0) {
          nextValidationErrors.push(`${pointName} : ${valueValidationLabel} doit être un nombre positif ou nul.`)
        }

        if (!hasUsage) {
          nextValidationErrors.push(`${pointName} : l’usage est requis si ${valueValidationLabel} est renseigné.`)
        }

        if (hasUsage && hasCompleteValue && Number.isFinite(numericValue) && numericValue >= 0) {
          nextEntries.push({
            pointPrelevementId: getQuickDeclarationPointId(point),
            ...(point.exploitationId ? {exploitationId: point.exploitationId} : {}),
            value: numericValue,
            usageId: row.usageId
          })
        }
      }
    }

    return {
      entries: nextEntries,
      validationErrors: nextValidationErrors
    }
  }, [correction, declaration, entryPoints, maxReadingDate, measurementType, periodEndDate, periodStartDate, readingDate, rows])

  const hasAnyValue = useMemo(
    () => Object.values(rows).some(row => (row.value ?? row.index ?? '') !== ''),
    [rows]
  )
  const isUsageNameSaving = usageNameSavingPointIds.length > 0

  const hasUnsavedQuickDeclarationData = useMemo(() => (
    hasAnyValue
    || isUsageNameSaving
    || comment.trim() !== ''
    || measurementType !== QUICK_DECLARATION_MEASUREMENT_TYPES.INDEX
    || readingDate !== maxReadingDate
    || periodStartDate !== ''
    || periodEndDate !== ''
  ), [comment, hasAnyValue, isUsageNameSaving, maxReadingDate, measurementType, periodEndDate, periodStartDate, readingDate])

  useEffect(() => {
    onDirtyChange?.(correctionDraft?.changed ?? hasUnsavedQuickDeclarationData)
  }, [correctionDraft?.changed, hasUnsavedQuickDeclarationData, onDirtyChange])

  const applyPreleveurChange = useCallback(nextPreleveurId => {
    setSelectedPreleveurId(nextPreleveurId)
    setRows({})
  }, [])

  const handlePreleveurChange = useCallback(nextPreleveurId => {
    if (nextPreleveurId === selectedPreleveurId) {
      return
    }

    if (hasAnyValue) {
      setPendingPreleveurId(nextPreleveurId)
      setPreleveurChangeModalOpen(true)
      return
    }

    applyPreleveurChange(nextPreleveurId)
  }, [applyPreleveurChange, hasAnyValue, selectedPreleveurId])

  const closePreleveurChangeModal = useCallback(() => {
    setPendingPreleveurId(null)
    setPreleveurChangeModalOpen(false)
  }, [])

  const confirmPreleveurChange = useCallback(() => {
    applyPreleveurChange(pendingPreleveurId ?? '')
    setPendingPreleveurId(null)
    setPreleveurChangeModalOpen(false)
  }, [applyPreleveurChange, pendingPreleveurId])

  const canSubmit = canSubmitQuickDeclaration({
    context,
    entries,
    isContextLoading,
    isUsageNameSaving,
    validationErrors
  })
  const submitButtonLabel = correction ? 'Valider les modifications' : getSubmitButtonLabel(entries.length, measurementType)
  const creationPayload = useMemo(() => !correction && canSubmit ? {
    declarantUserId: targetDeclarantUserId,
    measurementType,
    ...getQuickMeasurementDates(measurementType, {readingDate, periodStartDate, periodEndDate}),
    comment,
    formExploitationIds: getQuickFormExploitationIds(entryPoints),
    entries
  } : null, [correction, canSubmit, comment, entries, entryPoints, measurementType, periodEndDate, periodStartDate, readingDate, targetDeclarantUserId])
  const payload = correction ? correctionDraft.payload : creationPayload
  const changedEntryIds = useMemo(() => correctionDraft && new Set(correctionDraft.reviewEntries.map(entry => entry.id)), [correctionDraft])
  const isConverting = correction && measurementType !== declaration.measurementType
  const needsCommonDate = correction?.initial.requiresDateSelection && !isConverting && hasAnyValue
    && (measurementType === 'INDEX' ? !readingDate : !periodStartDate || !periodEndDate)
  let dateHint
  if (needsCommonDate) {
    dateHint = measurementType === 'INDEX'
      ? 'Les relevés initiaux ont des dates différentes. Choisissez la date commune à tous les points.'
      : 'Les volumes initiaux couvrent des périodes différentes. Choisissez la période commune à tous les points.'
  }

  const changeMeasurementType = nextType => {
    if (measurementType === nextType) return
    setRows(previous => Object.fromEntries(Object.entries(previous).map(([id, row]) => [
      id, switchQuickRowValue(row, measurementType, nextType, Boolean(declaration))
    ])))
    setMeasurementType(nextType)
  }

  const showSubmittedDeclaration = saved => {
    if (correction) {
      const url = new URL(returnHref, window.location.origin)
      url.searchParams.set('updated', '1')
      window.location.assign(url.toString())
      return
    }
    onSubmitted?.()
    window.location.assign(getMyDeclarationSubmissionSuccessURL(saved))
  }

  if (declaration?.entries.length === 0) return <p>Cette déclaration ne contient plus de mesure active.</p>

  return (
    <div className='fr-mt-1w fr-mb-2w'>
      <QuickDeclarationLayout
        toolbar={(
          <>
            <QuickDeclarationToolbar
              availablePreleveurs={availablePreleveurs}
              inputsDisabled={inputsDisabled}
              disableDates={inputsDisabled || (Boolean(correction) && !isConverting && !hasAnyValue)}
              dateHint={dateHint}
              isUsageNameSaving={isUsageNameSaving}
              maxReadingDate={maxReadingDate}
              measurementType={measurementType}
              periodEndDate={periodEndDate}
              periodStartDate={periodStartDate}
              readingDate={readingDate}
              selectedPreleveurId={selectedPreleveurId}
              setMeasurementType={changeMeasurementType}
              setPeriodEndDate={setPeriodEndDate}
              setPeriodStartDate={setPeriodStartDate}
              setReadingDate={setReadingDate}
              shouldSelectPreleveur={shouldSelectPreleveur}
              onPreleveurChange={handlePreleveurChange}
            />

            {isConverting && (
              <Alert small classes={QUICK_ALERT_CLASSES} className='fr-mb-2w' severity='info'
                title={measurementType === 'INDEX' ? 'Vous passez cette déclaration en index.' : 'Vous passez cette déclaration en volumes.'}
                description={measurementType === 'INDEX'
                  ? 'Vérifiez que chaque valeur reportée correspond à l’index lu sur le compteur à la date choisie. Effacez la valeur pour retirer la mesure de ce point.'
                  : 'Choisissez la période et vérifiez que chaque valeur reportée correspond au volume de cette période. Effacez la valeur pour retirer la mesure de ce point.'} />
            )}
            <QuickDeclarationStatusAlerts
              context={context}
              contextError={contextError}
              isContextLoading={isContextLoading}
              pointsCount={pointsCount}
              selectedPreleveur={selectedPreleveur}
              selectedPreleveurId={selectedPreleveurId}
              shouldSelectPreleveur={shouldSelectPreleveur}
            />
          </>
        )}
        map={(
          <DeclarationMapPanel
            isCorrection={Boolean(correction)}
            activePointId={activePointId}
            context={context}
            declaredPointIds={declaredPointIds}
            declarantName={contactDeclarantName}
            entryPoints={entryPoints}
            focusRequestId={focusRequestId}
            focusPoint={focusPoint}
            hoveredPointId={hoveredPointId}
            pointDisplayNames={pointDisplayNames}
            pointsCount={pointsCount}
            selectedPointIds={selectedPointIds}
            setHoveredPointId={setHoveredPointId}
          />
        )}
      >
        <QuickDeclarationEntriesPanel
          activePointId={activePointId}
          comment={comment}
          changedEntryIds={changedEntryIds}
          isCorrection={Boolean(correction)}
          inputsDisabled={inputsDisabled}
          context={context}
          entryPoints={entryPoints}
          focusNextPoint={focusNextPoint}
          focusPoint={focusPoint}
          globalUsageOptions={globalUsageOptions}
          handleValueChange={handleValueChange}
          hasAnyValue={hasAnyValue}
          hoveredPointId={hoveredPointId}
          inputRefs={inputRefs}
          measurementType={measurementType}
          pointsCount={pointsCount}
          rows={rows}
          setActivePointId={setActivePointId}
          setComment={setComment}
          setHoveredPointId={setHoveredPointId}
          review={correctionDraft?.withdraw ? (
            <DeclarationWithdrawal declaration={declaration} returnHref={returnHref} />
          ) : (
            <QuickDeclarationReview
              declarationId={declaration?.id}
              cancelHref={correction ? returnHref : undefined}
              originalDates={correction ? {type: declaration.measurementType, ...getQuickMeasurementDates(declaration.measurementType, correction.initial.dates)} : null}
              payload={payload}
              seriesLabels={seriesLabels}
              seriesOrder={seriesOrder}
              submitLabel={submitButtonLabel}
              reviewEntries={correctionDraft?.reviewEntries ?? entries.map(entry => ({
                pointPrelevementId: entry.pointPrelevementId,
                exploitationId: entry.exploitationId,
                before: null,
                after: {type: measurementType, value: entry.value, ...getQuickMeasurementDates(measurementType, {readingDate, periodStartDate, periodEndDate})}
              }))}
              onSaved={showSubmittedDeclaration}
            />
          )}
          updateRow={updateRow}
          validationErrors={validationErrors}
          onUsageNameSaved={handleUsageNameSaved}
          onUsageNameSavingChange={handleUsageNameSavingChange}
        />
      </QuickDeclarationLayout>

      <UnsavedPreleveurChangeModal
        open={preleveurChangeModalOpen}
        close={closePreleveurChangeModal}
        confirm={confirmPreleveurChange}
      />
    </div>
  )
}

export default QuickDeclarationForm
