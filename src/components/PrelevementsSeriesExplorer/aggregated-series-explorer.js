'use client'

import {
  useCallback, useEffect, useMemo, useRef, useState
} from 'react'

import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {Box, Typography} from '@mui/material'

import DistributedVolumeRuleInfo from '@/components/PrelevementsSeriesExplorer/distributed-volume-rule-info.js'
import {buildDailyAndTimelineData, hasEstimatedExactVolumes} from '@/components/PrelevementsSeriesExplorer/utils/aggregation.js'
import {includeExactReadingBounds} from '@/components/PrelevementsSeriesExplorer/utils/exact-reading-range.js'
import CalendarGrid from '@/components/ui/CalendarGrid/index.js'
import PeriodSelectorHeader from '@/components/ui/PeriodSelectorHeader/index.js'
import {formatFrequencyLabel} from '@/utils/frequency.js'
import {normalizeString} from '@/utils/string.js'
import {parseLocalDateTime} from '@/utils/time.js'

import ChartWithRangeSlider from './chart-with-range-slider.js'
import {
  FALLBACK_PARAMETER_COLOR,
  PARAMETER_COLOR_MAP
} from './constants/colors.js'
import {
  getParameterMetadata, MAX_DIFFERENT_UNITS,
  DEFAULT_TRANSLATIONS
} from './constants/parameters.js'
import {formatPeriodLabel, getViewTypeLabel} from './formatters.js'
import LoadingState from './loading-state.js'
import ParameterOperatorsSelector from './parameter-operators-selector.js'
import ParameterSelector from './parameter-selector.js'
import {useChartSeries} from './use-chart-series.js'
import {useSelectedVolumeTotals} from './use-selected-volume-totals.js'
import {useTimeline} from './use-timeline.js'
import {
  aggregationDateOverlapsRange
} from './utils/aggregation-date.js'
import {
  buildCalendarData,
  calculateSelectablePeriodsFromSeries,
  extractDefaultPeriodsFromSeries,
  periodsToDateRange
} from './utils/index.js'
import {
  formatValueTypeLabel,
  normalizeUnitLabel,
  normalizeValueType,
  resolveKnownValueType
} from './utils/parameter-display.js'
import {
  chooseDisplayResolution,
  resolutionToFrequency
} from './utils/time-bucketing.js'

const DEFAULT_PARAMETER = 'volume'

function isDefaultParameterOption(option) {
  const value = String(option?.value ?? '').toLocaleLowerCase('fr-FR')
  return value === DEFAULT_PARAMETER || value.startsWith(`${DEFAULT_PARAMETER}:`)
}

/**
 * FrequencyBadges Component
 * Displays frequency information for selected parameters with aggregation indicators
 *
 * @param {Object} props - Component props
 * @param {Array<Object>} props.badges - Array of badge objects
 * @param {string} props.badges[].parameter - Parameter name
 * @param {string} props.badges[].frequency - Current frequency (may be aggregated)
 * @returns {JSX.Element} Frequency badges display
 */
const FrequencyBadges = ({badges, showDistributedVolumeRule = false}) => {
  if (!badges || badges.length === 0) {
    return null
  }

  return (
    <>
      <Box sx={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 0.75
      }}
      >
        <Typography
          variant='caption'
          sx={{
            color: 'text.secondary',
            fontStyle: 'italic',
            fontSize: '0.75rem'
          }}
        >
          Résolution d’affichage :
        </Typography>
        {showDistributedVolumeRule && <DistributedVolumeRuleInfo />}
      </Box>
      <Box sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 1
      }}
      >
        {badges.map(({parameter, frequency}) => (
          <Box
            key={`${parameter}-${frequency}`}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              px: 1,
              py: 0.5,
              borderRadius: 1,
              backgroundColor: 'action.hover'
            }}
          >
            <Typography
              variant='caption'
              sx={{
                color: 'text.secondary',
                fontWeight: 600
              }}
            >
              {parameter} :{' '}
            </Typography>
            <Typography
              variant='caption'
              sx={{
                color: 'text.secondary'
              }}
            >
              {frequency === 'instantaneous' ? 'Relevés exacts' : formatFrequencyLabel(frequency) ?? frequency}
            </Typography>
          </Box>
        ))}
      </Box>
    </>
  )
}

const ParameterOptionContent = ({label, unitLabel, color}) => (
  <div className='selector-option-content'>
    <div className='selector-option-header' style={color ? {justifyContent: 'flex-start'} : undefined}>
      {color && <span aria-hidden='true' className='inline-block h-2.5 w-2.5 shrink-0 rounded-full' style={{backgroundColor: color}} />}
      <span className='selector-option-label'>{label}</span>
    </div>
    {unitLabel && (
      <span className='selector-option-unit'>{unitLabel}</span>
    )}
  </div>
)

const buildNormalizedOption = ({
  value,
  label,
  unit,
  valueType,
  metricTypeCode,
  flowType,
  color,
  disabled = false,
  disabledReason,
  title,
  content
}) => {
  const normalizedUnit = normalizeUnitLabel(unit)
  const normalizedValueType = normalizeValueType(valueType)
  const resolvedLabel = label ?? value

  return {
    value,
    label: resolvedLabel,
    unit: normalizedUnit,
    valueType: normalizedValueType,
    metricTypeCode,
    flowType,
    color,
    disabled: Boolean(disabled),
    disabledReason,
    title,
    content: content ?? (
      <ParameterOptionContent
        label={resolvedLabel}
        unitLabel={normalizedUnit}
        color={color}
      />
    )
  }
}

const normalizeParameterOptions = options => {
  if (!options) {
    return []
  }

  return options
    .map(option => {
      if (!option) {
        return null
      }

      if (typeof option === 'string') {
        const metadata = getParameterMetadata(option)
        return buildNormalizedOption({
          value: option,
          label: option,
          unit: metadata?.unit,
          valueType: metadata?.valueType ?? metadata?.type
        })
      }

      if (typeof option === 'object') {
        const value = option.value ?? option.parameter ?? option.label
        if (!value) {
          return null
        }

        const metadata = getParameterMetadata(value)
        return buildNormalizedOption({
          value,
          label: option.label ?? option.parameter ?? value,
          unit: option.unit ?? metadata?.unit,
          valueType: option.valueType ?? metadata?.valueType ?? metadata?.type,
          metricTypeCode: option.metricTypeCode,
          flowType: option.flowType,
          color: option.color,
          disabled: option.disabled,
          disabledReason: option.disabledReason,
          title: option.title,
          content: option.content
        })
      }

      return null
    })
    .filter(Boolean)
}

/**
 * Determines the current view type based on selected periods.
 * Returns 'years' if multiple years are selected or if any period has type 'year',
 * otherwise returns 'months'.
 *
 * @param {Array} selectedPeriods - Array of period objects with properties {type, value, year}
 * @param {string} defaultInitialViewType - Default view type to return when no periods are selected
 * @returns {string} View type: 'years' or 'months'
 */
function determineCurrentViewType(selectedPeriods, defaultInitialViewType) {
  if (!selectedPeriods || selectedPeriods.length === 0) {
    return defaultInitialViewType
  }

  const years = new Set()
  for (const period of selectedPeriods) {
    if (period.type === 'year') {
      years.add(period.value)
    } else if (period.type === 'month') {
      years.add(period.year)
    }
  }

  if (years.size > 1) {
    return 'years'
  }

  const hasYearType = selectedPeriods.some(p => p.type === 'year')
  return hasYearType ? 'years' : 'months'
}

export const filterValuesByDateRange = (values, dateRange) => {
  if (!Array.isArray(values) || values.length === 0) {
    return []
  }

  if (!dateRange?.start || !dateRange?.end) {
    return values
  }

  return values.filter(entry => {
    if (!entry?.date) {
      return false
    }

    return aggregationDateOverlapsRange(entry.date, dateRange)
  })
}

const AggregatedSeriesExplorer = ({
  series,
  parameters,
  selectedParameters: selectedParametersProp,
  defaultParameters,
  temporalOperatorOptionsByParameter,
  selectedTemporalOperators: selectedTemporalOperatorsProp,
  defaultTemporalOperators,
  onFiltersChange,
  onDisplayResolutionChange,
  onParameterOptionsOpen,
  parameterOptionsLoading = false,
  parameterOptionsError,
  defaultPeriods,
  selectablePeriods: providedSelectablePeriods,
  defaultInitialViewType = 'years',
  translations: customTranslations,
  showPeriodSelector = true,
  showCalendar = true,
  showChart = true,
  showRangeSlider = true,
  locale = 'fr-FR',
  timeSeriesChartProps,
  legendLabels,
  isLoading = false,
  pendingParameters = [],
  parameterErrors,
  error = null,
  chartWidthPx = 1200,
  seriesOptions = null,
  dateRangeOverride = null,
  sliderRange,
  zoomRange,
  onZoomChange,
  getVolumeValuesForRange
}) => {
  const t = {...DEFAULT_TRANSLATIONS, ...customTranslations}

  const parameterOptionsNormalized = useMemo(
    () => normalizeParameterOptions(parameters),
    [parameters]
  )

  const handleParametersChange = useCallback(parameters => {
    onFiltersChange?.({parameters})
  }, [onFiltersChange])

  // Derive default parameters from props or metadata
  const derivedDefaultParameters = useMemo(() => {
    if (defaultParameters && Array.isArray(defaultParameters) && defaultParameters.length > 0) {
      return defaultParameters
    }

    const volumeParam = parameterOptionsNormalized.find(option => isDefaultParameterOption(option))
    if (volumeParam) {
      return [volumeParam.value]
    }

    // Fallback to first available parameter
    if (parameterOptionsNormalized.length > 0) {
      return [parameterOptionsNormalized[0].value]
    }

    return []
  }, [defaultParameters, parameterOptionsNormalized])

  // Manage selected parameters as an array
  const [currentParameters, setCurrentParameters] = useState(() => {
    if (selectedParametersProp && Array.isArray(selectedParametersProp)) {
      return selectedParametersProp
    }

    return derivedDefaultParameters
  })

  // Update when props or metadata change
  useEffect(() => {
    if (selectedParametersProp && Array.isArray(selectedParametersProp)) {
      setCurrentParameters(selectedParametersProp)
    }
  }, [selectedParametersProp])

  const parameterOptionMap = useMemo(
    () => new Map(parameterOptionsNormalized.map(option => [option.value, option])),
    [parameterOptionsNormalized]
  )

  const handleParameterSelection = useCallback(newSelection => {
    if (!Array.isArray(newSelection) || newSelection.length === 0) {
      return
    }

    const filteredSelection = newSelection.filter(value => value !== null && value !== undefined)
    if (filteredSelection.length === 0) {
      return
    }

    const selectedUnits = new Set(
      filteredSelection
        .map(paramValue => parameterOptionMap.get(paramValue)?.unit)
        .filter(Boolean)
    )

    if (selectedUnits.size > MAX_DIFFERENT_UNITS) {
      return
    }

    setCurrentParameters(filteredSelection)
    handleParametersChange(filteredSelection)
  }, [parameterOptionMap, handleParametersChange])

  // Build parameter options with disabled state based on unit constraints
  // Group by valueType and put volume first.
  const parameterOptions = useMemo(() => {
    const selectedUnits = new Set(
      currentParameters
        .map(paramValue => parameterOptionMap.get(paramValue)?.unit)
        .filter(Boolean)
    )

    const maxUnitsReached = selectedUnits.size >= MAX_DIFFERENT_UNITS

    const optionsWithDisabled = parameterOptionsNormalized.map(option => {
      const isEnabled = !maxUnitsReached
        || currentParameters.includes(option.value)
        || selectedUnits.has(option.unit)

      return {
        ...option,
        disabled: !isEnabled
      }
    })

    const groupedByValueType = new Map()

    for (const option of optionsWithDisabled) {
      const valueTypeLabel = option.metricTypeCode === 'index'
        ? 'Index'
        : formatValueTypeLabel(option.valueType) ?? 'Non spécifié'
      if (!groupedByValueType.has(valueTypeLabel)) {
        groupedByValueType.set(valueTypeLabel, [])
      }

      groupedByValueType.get(valueTypeLabel).push(option)
    }

    const sortedValueTypes = [...groupedByValueType.keys()].sort()

    return sortedValueTypes.map(valueTypeLabel => {
      const options = groupedByValueType.get(valueTypeLabel)

      options.sort((a, b) => {
        const aIsDefault = isDefaultParameterOption(a)
        const bIsDefault = isDefaultParameterOption(b)

        if (aIsDefault && !bIsDefault) {
          return -1
        }

        if (!aIsDefault && bIsDefault) {
          return 1
        }

        return a.label.localeCompare(b.label, 'fr')
      })

      return {
        label: valueTypeLabel,
        options
      }
    })
  }, [parameterOptionsNormalized, currentParameters, parameterOptionMap])

  // Series is expected to be a Map of parameter -> series data
  const seriesMap = useMemo(() => {
    if (series instanceof Map) {
      return series
    }

    return new Map()
  }, [series])

  const metadataList = useMemo(() => {
    // If we have a Map of series, extract all metadata
    if (seriesMap.size > 0) {
      const metaList = []
      for (const paramSeries of seriesMap.values()) {
        if (paramSeries?.metadata) {
          metaList.push(paramSeries.metadata)
        }
      }

      return metaList
    }

    return []
  }, [seriesMap])

  const selectablePeriods = useMemo(
    () => providedSelectablePeriods ?? calculateSelectablePeriodsFromSeries(metadataList),
    [metadataList, providedSelectablePeriods]
  )

  // Track if this is the initial mount to only initialize periods once
  const isInitialMount = useRef(true)

  const initialPeriods = useMemo(() => {
    if (defaultPeriods && defaultPeriods.length > 0) {
      return defaultPeriods
    }

    return extractDefaultPeriodsFromSeries(metadataList)
  }, [defaultPeriods, metadataList])

  const [selectedPeriods, setSelectedPeriods] = useState(initialPeriods)

  // Only initialize periods on first mount, preserve user selection afterwards
  useEffect(() => {
    if (isInitialMount.current && initialPeriods) {
      setSelectedPeriods(initialPeriods)
      isInitialMount.current = false
    }
  }, [initialPeriods])

  const handlePeriodChangeInternal = useCallback(periods => {
    setSelectedPeriods(periods)
    onFiltersChange?.({periods})
  }, [onFiltersChange])

  const dateRange = useMemo(() => {
    const periodRange = periodsToDateRange(selectedPeriods)
    if (!dateRangeOverride?.start && !dateRangeOverride?.end) {
      return periodRange
    }

    const parseBound = value => {
      if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value
      }

      return parseLocalDateTime(value)
    }

    return {
      start: parseBound(dateRangeOverride.start) ?? periodRange?.start ?? null,
      end: parseBound(dateRangeOverride.end) ?? periodRange?.end ?? null
    }
  }, [dateRangeOverride?.end, dateRangeOverride?.start, selectedPeriods])

  // The slider must also cover the previous zoom. Data buckets, including
  // partial weeks, stay clipped to the actual history of this selection.
  const timelineRange = useMemo(() => sliderRange ? {
    start: parseLocalDateTime(sliderRange.start) ?? dateRange?.start,
    end: parseLocalDateTime(sliderRange.end) ?? dateRange?.end
  } : dateRange, [dateRange, sliderRange])

  // Build parameter map from current selection and series metadata
  const parameterMap = useMemo(() => {
    const map = new Map()
    // Cache resolveKnownValueType calls to avoid repeated lookups
    const valueTypeCache = new Map()

    const getCachedValueType = valueType => {
      if (!valueType) {
        return null
      }

      if (valueTypeCache.has(valueType)) {
        return valueTypeCache.get(valueType)
      }

      const resolved = resolveKnownValueType(valueType)
      valueTypeCache.set(valueType, resolved)
      return resolved
    }

    for (const paramValue of currentParameters) {
      const paramSeries = seriesMap.get(paramValue)
      const metadata = getParameterMetadata(paramValue)
      const optionMetadata = parameterOptionMap.get(paramValue)

      // Use series metadata if available, otherwise use static metadata
      const meta = paramSeries?.metadata ?? {}
      const parameterLabel = optionMetadata?.label ?? meta.label ?? paramValue
      const normalizedKey = normalizeString(parameterLabel)
      const color = meta.color
        ?? optionMetadata?.color
        ?? PARAMETER_COLOR_MAP.get(normalizedKey)
        ?? FALLBACK_PARAMETER_COLOR
      const frequency = meta.frequency
        ?? meta.aggregationFrequency
        ?? metadata?.frequency
        ?? null

      const resolvedMetaValueType = getCachedValueType(meta.valueType)
      const resolvedOptionValueType = getCachedValueType(optionMetadata?.valueType)
      const resolvedMetadataValueType = getCachedValueType(metadata?.valueType ?? metadata?.type)

      map.set(paramValue, {
        parameterId: paramValue,
        metricTypeCode: meta.metricTypeCode ?? optionMetadata?.metricTypeCode ?? paramValue.split(':')[0],
        parameter: parameterLabel,
        parameterLabel,
        unit: meta.unit ?? optionMetadata?.unit ?? metadata?.unit ?? '',
        color,
        frequency,
        valueType: resolvedMetaValueType
          ?? resolvedOptionValueType
          ?? resolvedMetadataValueType
          ?? null,
        readingSeries: meta.readingSeries === true,
        // Native precision is a maximum, not a request to pad every label with zeros.
        minimumFractionDigits: meta.nativeTemporal === true ? 0 : undefined,
        precision: meta.precision ?? metadata?.precision ?? 0
      })
    }

    return map
  }, [seriesMap, currentParameters, parameterOptionMap])

  const selectedParams = useMemo(
    () => currentParameters,
    [currentParameters]
  )

  const hasUnverified = currentParameters.some(parameter => seriesMap.get(parameter)?.metadata?.hasUnverifiedDeclarations)
  const nativeWarnings = [...new Set(currentParameters.map(parameter => seriesMap.get(parameter)?.metadata?.warning).filter(Boolean))]

  const hasDistributedData = useMemo(
    () => currentParameters.some(parameter =>
      seriesMap.get(parameter)?.metadata?.distribution?.applied === true),
    [currentParameters, seriesMap]
  )

  const estimatedExactVolumes = useMemo(
    () => hasEstimatedExactVolumes(seriesMap, currentParameters),
    [seriesMap, currentParameters]
  )

  const loadedValues = useMemo(() => {
    if (currentParameters.length === 0) {
      return {}
    }

    const result = {}

    for (const param of currentParameters) {
      const paramSeries = seriesMap.get(param)
      if (paramSeries) {
        const values = paramSeries.values ?? []
        const filtered = filterValuesByDateRange(values, dateRange)
        result[param] = filtered
      }
    }

    return result
  }, [currentParameters, seriesMap, dateRange])

  const {
    dailyValues,
    timelineSamples
  } = useMemo(() => buildDailyAndTimelineData({
    loadedValues,
    selectedParams,
    dateRange
  }), [dateRange, loadedValues, selectedParams])

  const {
    allDates,
    rangeIndices,
    visibleSelectedRange,
    committedSelectedRange,
    visibleSamples,
    sliderMarks,
    handleRangeChange,
    handleRangeChangeCommitted,
    handleCalendarDayClick
  } = useTimeline(timelineSamples, showRangeSlider, timelineRange, {zoomRange, onZoomChange})

  const volumeTotals = useSelectedVolumeTotals({
    parameters: parameterOptionsNormalized,
    selectedParameters: currentParameters,
    seriesMap,
    fullRange: dateRange,
    selectedRange: visibleSelectedRange,
    committedRange: committedSelectedRange,
    isLoading,
    pendingParameters,
    parameterErrors,
    error,
    getVolumeValuesForRange
  })

  // Calculate display resolution based on visible range
  const displayResolution = useMemo(() => {
    if (visibleSamples.length < 2) {
      return null
    }

    const firstSample = visibleSamples[0]
    const lastSample = visibleSamples.at(-1)

    if (!firstSample?.timestamp || !lastSample?.timestamp) {
      return null
    }

    const start = firstSample.timestamp instanceof Date
      ? firstSample.timestamp
      : new Date(firstSample.timestamp)
    const end = lastSample.timestamp instanceof Date
      ? lastSample.timestamp
      : new Date(lastSample.timestamp)

    return chooseDisplayResolution(start, end, chartWidthPx)
  }, [visibleSamples, chartWidthPx])

  // When fetching, only consider the last committed slider position to avoid re-fetching on drag
  const fetchDisplayResolution = useMemo(() => {
    if (!committedSelectedRange?.start || !committedSelectedRange?.end) {
      return null
    }

    return chooseDisplayResolution(
      committedSelectedRange.start,
      committedSelectedRange.end,
      chartWidthPx
    )
  }, [chartWidthPx, committedSelectedRange?.end, committedSelectedRange?.start])

  const fetchDisplayFrequency = useMemo(
    () => fetchDisplayResolution ? resolutionToFrequency(fetchDisplayResolution) : null,
    [fetchDisplayResolution]
  )

  // Resolution to show to the user: prefer the resolution used for fetching (authoritative),
  // fall back to the on-the-fly estimation from visible samples.
  const displayResolutionForUI = useMemo(
    () => fetchDisplayResolution ?? displayResolution,
    [displayResolution, fetchDisplayResolution]
  )

  const displayFrequency = useMemo(
    () => displayResolutionForUI ? resolutionToFrequency(displayResolutionForUI) : null,
    [displayResolutionForUI]
  )

  // Build a map of parameter name -> availableFrequencies from seriesOptions
  const paramAvailableFrequenciesMap = useMemo(() => {
    const map = new Map()
    if (seriesOptions?.parameters) {
      for (const param of seriesOptions.parameters) {
        const parameterId = param.id ?? param.name
        if (parameterId && param.availableFrequencies) {
          map.set(parameterId, param.availableFrequencies)
        }
      }
    }

    return map
  }, [seriesOptions])

  const frequencyBadges = useMemo(() => {
    if (selectedParams.length === 0) {
      return []
    }

    const badges = []

    for (const param of selectedParams) {
      const paramMeta = parameterMap.get(param)
      const frequency = paramMeta?.frequency
      if (!frequency) {
        continue
      }

      // Get available frequencies for this specific parameter from seriesOptions
      const availableFrequencies = paramAvailableFrequenciesMap.get(param) ?? []

      badges.push({
        parameter: paramMeta.parameter ?? paramMeta.parameterLabel ?? param,
        frequency,
        availableFrequencies
      })
    }

    return badges
  }, [parameterMap, selectedParams, paramAvailableFrequenciesMap])

  // Notify parent of resolution change
  const lastSentFrequencyRef = useRef(null)
  useEffect(() => {
    if (!fetchDisplayFrequency) {
      return
    }

    if (lastSentFrequencyRef.current === fetchDisplayFrequency) {
      return
    }

    lastSentFrequencyRef.current = fetchDisplayFrequency
    onDisplayResolutionChange?.(fetchDisplayFrequency)
  }, [fetchDisplayFrequency, onDisplayResolutionChange])

  const {series: chartSeries, smallestFrequency} = useChartSeries({
    showChart,
    timelineSamples,
    visibleSamples,
    selectedParams,
    parameterMap
  })

  const calendarData = useMemo(() => {
    if (!showCalendar || dailyValues.length === 0) {
      return []
    }

    return buildCalendarData(dailyValues)
  }, [dailyValues, showCalendar])

  const periodLabel = useMemo(
    () => formatPeriodLabel(selectedPeriods, t.periodLabel),
    [selectedPeriods, t.periodLabel]
  )

  const viewTypeLabel = useMemo(
    () => getViewTypeLabel(selectedPeriods),
    [selectedPeriods]
  )

  const currentViewType = useMemo(() => determineCurrentViewType(selectedPeriods, defaultInitialViewType), [selectedPeriods, defaultInitialViewType])

  const resetZoom = () => {
    if (allDates.length > 1) handleRangeChangeCommitted(null, [0, allDates.length - 1])
    else onZoomChange(null)
  }
  const emptyPeriod = onZoomChange && !error && !isLoading && !pendingParameters.length && !parameterErrors?.size && (
    <Box className='flex flex-col items-center gap-2'>
      <Typography role='status' variant='body2' color='text.secondary'>Aucune donnée sur cette période</Typography>
      {zoomRange && <Button priority='secondary' size='small' onClick={resetZoom}>Voir toute la période</Button>}
    </Box>
  )

  // Render chart content based on loading/error/data state
  const renderChartSection = () => {
    if (!showChart) {
      return null
    }

    // Always show the chart if we already have data, even while a new fetch is running.
    const canDisplayChart = !error && allDates.length > 0

    if (canDisplayChart) {
      return (
        <Box sx={{minHeight: 360, position: 'relative'}}>
          {(frequencyBadges.length > 0 || displayResolutionForUI) && (
            <Box sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: frequencyBadges.length > 0 ? 'space-between' : 'flex-end',
              gap: 1,
              mb: 1
            }}
            >
              {frequencyBadges.length > 0 ? (
                <FrequencyBadges
                  badges={frequencyBadges}
                  showDistributedVolumeRule={hasDistributedData}
                />
              ) : (
                <Box sx={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 0.75
                }}
                >
                  <Typography
                    variant='caption'
                    sx={{
                      color: 'text.secondary',
                      fontStyle: 'italic',
                      fontSize: '0.75rem'
                    }}
                  >
                    Résolution d’affichage : {formatFrequencyLabel(displayFrequency) ?? displayResolutionForUI}
                  </Typography>
                  {hasDistributedData && <DistributedVolumeRuleInfo />}
                </Box>
              )}
            </Box>
          )}
          {!isLoading && !error && hasUnverified && (
            <p className='fr-text--sm fr-mb-1w'>
              Certaines mesures proviennent de déclarations non vérifiées ou à clarifier.
            </p>
          )}
          {nativeWarnings.map(warning => <p key={warning} className='fr-text--sm fr-mt-1w'>{warning}</p>)}
          <ChartWithRangeSlider
            allDates={allDates}
            emptyPeriod={emptyPeriod}
            frequency={smallestFrequency}
            locale={locale}
            rangeIndices={rangeIndices}
            rangeLabel={t.rangeLabel}
            series={chartSeries}
            showRangeSlider={showRangeSlider}
            sliderMarks={sliderMarks}
            timeSeriesChartProps={timeSeriesChartProps}
            timelineRange={includeExactReadingBounds(committedSelectedRange, visibleSamples)}
            volumeTotals={volumeTotals}
            onRangeChange={handleRangeChange}
            onRangeChangeCommitted={handleRangeChangeCommitted}
          />

          {isLoading && (
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: theme => theme.palette.mode === 'dark'
                  ? 'rgba(0, 0, 0, 0.8)'
                  : 'rgba(255, 255, 255, 0.8)',
                pointerEvents: 'all'
              }}
            >
              <LoadingState message={t.loadingData} />
            </Box>
          )}
        </Box>
      )
    }

    return (
      <Box sx={{
        minHeight: 360,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}
      >
        {isLoading && (
          <LoadingState message={t.loadingData} />
        )}

        {!isLoading && error && (
          <Alert severity='error' description={error} />
        )}

        {!isLoading && !error && allDates.length === 0 && (
          emptyPeriod || <Alert severity='info' description={t.noDataMessage} />
        )}
      </Box>
    )
  }

  // Only show "no data available" message if there are no parameters available from API
  // If we have parameters but seriesMap is empty, it means data is loading or user hasn't selected any
  if (!isLoading && (!parameters || parameters.length === 0)) {
    return (
      <Box className='flex flex-col gap-4'>
        <Alert severity='info' description='Aucune donnée agrégée disponible' />
      </Box>
    )
  }

  return (
    <Box className='flex flex-col gap-6'>
      {showPeriodSelector && (
        <PeriodSelectorHeader
          periodLabel={periodLabel}
          viewTypeLabel={viewTypeLabel}
          defaultInitialViewType={defaultInitialViewType}
          currentViewType={currentViewType}
          defaultSelectedPeriods={selectedPeriods}
          selectablePeriods={selectablePeriods}
          onSelectionChange={handlePeriodChangeInternal}
        />
      )}

      {showCalendar && calendarData.length > 0 && (
        <Box>
          <CalendarGrid
            calendars={calendarData}
            legendLabels={legendLabels}
            onClick={handleCalendarDayClick}
          />
        </Box>
      )}

      <Box sx={{display: 'flex', flexDirection: 'column', gap: 2}}>
        <ParameterSelector
          label={t.parameterLabel}
          hint={t.parameterHint}
          placeholder={t.parameterPlaceholder}
          value={currentParameters}
          options={parameterOptions}
          onChange={handleParameterSelection}
          onOpen={onParameterOptionsOpen}
          loading={parameterOptionsLoading}
          error={parameterOptionsError}
        />

        <ParameterOperatorsSelector
          parameters={currentParameters}
          temporalOperatorOptionsByParameter={temporalOperatorOptionsByParameter}
          defaultTemporalOperators={defaultTemporalOperators}
          selectedTemporalOperators={selectedTemporalOperatorsProp}
          parameterOptionMap={parameterOptionMap}
          placeholder={t.operatorPlaceholder}
          onChange={parameterTemporalOperators => onFiltersChange?.({parameterTemporalOperators})}
        />
      </Box>

      {estimatedExactVolumes && <Alert severity='info' description='Pour cet affichage, certains volumes sont répartis entre les périodes à titre estimatif. Les données source conservent leurs périodes exactes.' />}
      {!isLoading && pendingParameters.length > 0 && (
        <Typography role='status' variant='body2' color='text.secondary'>
          Chargement : {pendingParameters.map(id => parameterOptionMap.get(id)?.label ?? id).join(', ')}…
        </Typography>
      )}
      {!error && parameterErrors?.size > 0 && <Alert severity='warning' description={
        [...parameterErrors].map(([id, failure]) => `${parameterOptionMap.get(id)?.label ?? id} : ${failure.message}`).join(' ')
      } />}
      {renderChartSection()}
    </Box>
  )
}

export default AggregatedSeriesExplorer
