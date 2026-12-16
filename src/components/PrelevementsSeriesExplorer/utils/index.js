/**
 * Utility functions for PrelevementsSeriesExplorer component
 */

import {
  addDays, differenceInCalendarDays, startOfDay, parseISO
} from 'date-fns'
import moment from 'moment'

import {parseQuarterDate} from '@/lib/format-date.js'
import {parseLocalDateTime} from '@/utils/time.js'

import {CALENDAR_STATUS_COLORS} from '../constants/colors.js'

/**
 * Color priority map for calendar aggregation
 * Lower number = higher priority (more important to display)
 * Priority order:
 * 1. Present (default blue - highest priority)
 * 2. No sampling (info blue)
 * 3. Not declared (grey - lowest priority)
 */
const COLOR_PRIORITY = {
  [CALENDAR_STATUS_COLORS.present]: 1,
  [CALENDAR_STATUS_COLORS.noSampling]: 2,
  [CALENDAR_STATUS_COLORS.notDeclared]: 3
}

function isRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(object, property) {
  return Object.hasOwn(object, property)
}

/**
 * Normalizes any supported series date into YYYY-MM-DD.
 *
 * The historical payload used `date`. Current ChunkValue payloads use
 * `periodStart`/`periodEnd`, and the backend series endpoints expose
 * `minDate`/`maxDate`. The chart/calendar layer accepts all these shapes so
 * pages remain compatible during schema transitions.
 *
 * @param {string|Date|null|undefined} value
 * @returns {string|null}
 */
export function normalizeSeriesDate(value) {
  if (!value) {
    return null
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()

    if (!trimmed) {
      return null
    }

    if (/^\d{4}-q[1-4]$/i.test(trimmed)) {
      return trimmed.toUpperCase()
    }

    const dateOnlyMatch = /^\d{4}-\d{2}-\d{2}/.exec(trimmed)
    if (dateOnlyMatch) {
      return dateOnlyMatch[0]
    }
  }

  const parsed = moment(value)

  if (!parsed.isValid()) {
    return null
  }

  return parsed.format('YYYY-MM-DD')
}

function toMomentDate(value) {
  const normalized = normalizeSeriesDate(value)
  if (!normalized || /^\d{4}-q[1-4]$/i.test(normalized)) {
    return null
  }

  const parsed = moment(normalized, 'YYYY-MM-DD', true)
  return parsed.isValid() ? parsed : null
}

/**
 * Resolve the metric name regardless of whether data comes from raw ChunkValue
 * rows or from the series metadata endpoints.
 * @param {object} series
 * @returns {string|null}
 */
export function getSeriesMetricTypeCode(series) {
  return series?.metricTypeCode ?? series?.parameter ?? series?.parameterLabel ?? null
}

function getSeriesBoundaryCandidates(series, boundary) {
  if (!series) {
    return []
  }

  const primaryBoundary = boundary === 'min' ? series.minDate : series.maxDate
  const fallbackBoundary = boundary === 'min' ? series.periodStart : series.periodEnd

  return [
    primaryBoundary,
    series.date,
    fallbackBoundary,
    series.periodEnd,
    series.periodStart
  ]
}

/**
 * Returns normalized min/max dates for any supported series/value shape.
 * @param {object} series
 * @returns {{minDate: string|null, maxDate: string|null}}
 */
export function getSeriesDateBounds(series) {
  const minDate = getSeriesBoundaryCandidates(series, 'min')
    .map(value => normalizeSeriesDate(value))
    .find(Boolean) ?? null

  const maxDate = getSeriesBoundaryCandidates(series, 'max')
    .map(value => normalizeSeriesDate(value))
    .find(Boolean) ?? minDate

  return {minDate, maxDate}
}

/**
 * Normalizes a series value entry to the shape consumed by aggregation.js.
 * It preserves sub-daily `values`, but flattens `{values: {value}}` and raw
 * ChunkValue `value` fields into a direct `value`.
 * @param {object} entry
 * @returns {object|null}
 */
export function normalizeSeriesValueEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return null
  }

  const date = normalizeSeriesDate(entry.date ?? entry.periodEnd ?? entry.periodStart)

  if (!date) {
    return null
  }

  const normalized = {
    ...entry,
    date
  }

  if (hasOwn(entry, 'value')) {
    delete normalized.values
    normalized.value = entry.value
    return normalized
  }

  if (isRecord(entry.values) && hasOwn(entry.values, 'value')) {
    delete normalized.values
    normalized.value = entry.values.value
    return normalized
  }

  return normalized
}

/**
 * Extract global min/max dates from series list
 * @param {Array} seriesList
 * @returns {{minDate: Date, maxDate: Date}|null}
 */
export function getGlobalDateBounds(seriesList) {
  if (!seriesList?.length) {
    return null
  }

  const dates = seriesList
    .flatMap(series => {
      const {minDate, maxDate} = getSeriesDateBounds(series)
      return [minDate, maxDate]
    })
    .map(value => toMomentDate(value))
    .filter(m => m && m.isValid())

  if (dates.length === 0) {
    return null
  }

  return {
    minDate: moment.min(dates).toDate(),
    maxDate: moment.max(dates).toDate()
  }
}

/**
 * Determines which color should take precedence based on priority
 * @param {Array<string>} colors - Array of color hex codes
 * @returns {string} The color with highest priority
 */
function selectPriorityColor(colors) {
  if (!colors || colors.length === 0) {
    return CALENDAR_STATUS_COLORS.present
  }

  // Filter out null/undefined
  const validColors = colors.filter(Boolean)

  if (validColors.length === 0) {
    return CALENDAR_STATUS_COLORS.present
  }

  // Find color with lowest priority number (highest priority)
  let bestColor = validColors[0]
  let bestPriority = COLOR_PRIORITY[validColors[0]] ?? 999

  for (const color of validColors) {
    const priority = COLOR_PRIORITY[color] ?? 999
    if (priority < bestPriority) {
      bestPriority = priority
      bestColor = color
    }
  }

  return bestColor
}

/**
 * Parses a date string (YYYY-MM-DD) into a Date at local midnight.
 * Returns null if the input cannot be parsed.
 * @param {string} dateString
 * @returns {Date|null}
 */
export function parseLocalDate(dateString) {
  // Handle quarter format YYYY-Q[1-4] (e.g., 2024-Q1, 2024-Q4)
  const quarterDate = parseQuarterDate(dateString)
  if (quarterDate) {
    return quarterDate
  }

  const parsed = parseLocalDateTime(dateString)
  if (!parsed) {
    return null
  }

  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 0, 0, 0, 0)
}

/**
 * Builds calendar data entries from series metadata and date range
 * Generates monthly calendar entries based on series minDate/maxDate
 * @param {Array} seriesList - Array of series with minDate/maxDate
 * @param {Object} dateRange - Date range with start and end
 * @param {Function} _formatFn - Function to format dates (unused, kept for API compatibility)
 * @param {Object} [statusColors=CALENDAR_STATUS_COLORS] - Color mapping for calendar statuses
 * @returns {Array} Calendar entries
 */
export function buildCalendarEntriesFromMetadata(seriesList, dateRange, _formatFn, statusColors = CALENDAR_STATUS_COLORS) {
  const calendars = []

  for (const serie of seriesList) {
    const {minDate, maxDate} = getSeriesDateBounds(serie)
    if (!minDate || !maxDate) {
      continue
    }

    // Generate calendar entries based on series date range
    const serieStart = parseLocalDate(minDate)
    const serieEnd = parseLocalDate(maxDate)

    if (!serieStart || !serieEnd) {
      continue
    }

    // Skip series completely outside requested date range
    if (serieEnd < dateRange.start || serieStart > dateRange.end) {
      continue
    }

    // Calculate intersection of serie range and requested range
    const start = new Date(Math.max(serieStart.getTime(), dateRange.start.getTime()))
    const end = new Date(Math.min(serieEnd.getTime(), dateRange.end.getTime()))

    // Generate monthly calendar entries
    let current = new Date(start.getFullYear(), start.getMonth(), 1)

    while (current <= end) {
      const monthIsoDate = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-01`

      calendars.push({
        date: monthIsoDate,
        color: serie.color ?? statusColors.present,
        status: 'present',
        parameter: getSeriesMetricTypeCode(serie)
      })

      // Move to first day of next month
      current = new Date(current.getFullYear(), current.getMonth() + 1, 1)
    }
  }

  return calendars
}

/**
 * Calculates selectable periods from series metadata
 * @param {Array} seriesList - Array of series with minDate/maxDate
 * @returns {Object} Selectable periods with years and months ranges
 */
export function calculateSelectablePeriodsFromSeries(seriesList) {
  const bounds = getGlobalDateBounds(seriesList)

  if (!bounds) {
    return {years: []}
  }

  const {minDate, maxDate} = bounds
  const minYear = minDate.getFullYear()
  const maxYear = maxDate.getFullYear()

  const years = []
  for (let year = minYear; year <= maxYear; year++) {
    years.push(year)
  }

  return {
    years,
    months: {start: minDate, end: maxDate}
  }
}

/**
 * Extracts default periods from series metadata when no default periods are provided
 * Returns period objects based on the min/max date range of all series
 * Logic:
 * - If date range spans multiple years: returns year periods for each year
 * - If date range is within a single year: returns month periods for each month
 * @param {Array} seriesList - Array of series with minDate/maxDate properties
 * @returns {Array<Object>} Array of period objects [{type: 'year', value: 2024}, ...] or [{type: 'month', year: 2024, month: 0}, ...]
 */
export function extractDefaultPeriodsFromSeries(seriesList) {
  const bounds = getGlobalDateBounds(seriesList)

  if (!bounds) {
    return []
  }

  const {minDate, maxDate} = bounds
  const minYear = minDate.getFullYear()
  const maxYear = maxDate.getFullYear()

  if (maxYear > minYear) {
    const periods = []
    for (let year = minYear; year <= maxYear; year++) {
      periods.push({type: 'year', value: year})
    }

    return periods
  }

  const periods = []
  const minMonth = minDate.getMonth()
  const maxMonth = maxDate.getMonth()

  for (let month = minMonth; month <= maxMonth; month++) {
    periods.push({
      type: 'month',
      year: minYear,
      month
    })
  }

  return periods
}

/**
 * Builds a complete date range with missing dates filled in
 * @param {Date[]} dates - Array of dates to fill gaps between
 * @returns {{allDates: Date[], indexMap: Map<number, number>}} Complete date range and mapping from original indices
 */
export function fillDateGaps(dates) {
  if (dates.length === 0) {
    return {allDates: [], indexMap: new Map()}
  }

  const startDate = startOfDay(dates[0])
  const endDate = startOfDay(dates.at(-1))
  const totalDays = differenceInCalendarDays(endDate, startDate)

  const allDates = Array.from({length: totalDays + 1}, (_, i) => addDays(startDate, i))

  // Create mapping from filled array index to original array index
  const indexMap = new Map()
  for (const [originalIdx, date] of dates.entries()) {
    // Calendar days keep the original index across 23- and 25-hour days.
    const filledIdx = differenceInCalendarDays(date, startDate)
    if (filledIdx >= 0 && filledIdx < allDates.length) {
      indexMap.set(filledIdx, originalIdx)
    }
  }

  return {allDates, indexMap}
}

/**
 * Converts period objects to date range
 * @param {Array<{type: string, year: number, month?: number, value?: number}>} periods - Selected periods
 * @returns {{start: Date, end: Date} | null} Date range or null if no periods
 */
export function periodsToDateRange(periods) {
  if (!periods || periods.length === 0) {
    return null
  }

  // Sort periods chronologically to ensure start/end calculation is correct
  const sortedPeriods = [...periods].sort((a, b) => {
    const yearA = a.type === 'year' ? a.value : a.year
    const yearB = b.type === 'year' ? b.value : b.year
    if (yearA !== yearB) {
      return yearA - yearB
    }

    const monthA = a.type === 'month' ? a.month : -1
    const monthB = b.type === 'month' ? b.month : -1
    return monthA - monthB
  })

  const firstPeriod = sortedPeriods[0]
  const lastPeriod = sortedPeriods.at(-1)

  let start
  if (firstPeriod.type === 'year') {
    start = new Date(firstPeriod.value, 0, 1)
  } else {
    start = new Date(firstPeriod.year, firstPeriod.month, 1)
  }

  let end
  if (lastPeriod.type === 'year') {
    end = new Date(lastPeriod.value, 11, 31)
  } else {
    end = new Date(lastPeriod.year, lastPeriod.month + 1, 0)
  }

  return {start, end}
}

/**
 * Formats date range for display
 * @param {Date} start - Start date
 * @param {Date} end - End date
 * @param {string} [locale='fr-FR'] - Locale for formatting
 * @returns {string} Formatted date range string
 */
export function formatDateRange(start, end, locale = 'fr-FR') {
  if (!start || !end) {
    return ''
  }

  const options = {year: 'numeric', month: 'long', day: 'numeric'}
  const formatter = new Intl.DateTimeFormat(locale, options)

  return `${formatter.format(start)} - ${formatter.format(end)}`
}

/**
 * Determines color for calendar entry based on data presence
 * Color logic matches CalendarGrid legend:
 * - Dark blue (#000091): has data values (present)
 * - Light blue (#8fb6fb): all values are 0 (no sampling)
 * - Grey (#cecece): no values or all null/undefined (not declared)
 *
 * @param {Object} entry - Calendar entry with values array: {date, values: [v1, v2, ...]}
 * @returns {string} Color hex code matching CALENDAR_STATUS_COLORS
 */
function determineEntryColor(entry) {
  const {color: entryColor} = entry

  if (entryColor) {
    return entryColor
  }

  // Internal format: {date, values: [v1, v2, ...]}
  if (entry.values && Array.isArray(entry.values)) {
    // Check if there are any non-null values
    const hasValues = entry.values.some(v => v !== null && v !== undefined)

    if (!hasValues) {
      // All null/undefined → grey (not declared)
      return CALENDAR_STATUS_COLORS.notDeclared
    }

    // Check if all non-null values are 0
    const nonNullValues = entry.values.filter(v => v !== null && v !== undefined)
    const allZero = nonNullValues.every(v => v === 0)

    if (allZero) {
      // All zeros → light blue (no sampling)
      return CALENDAR_STATUS_COLORS.noSampling
    }

    // Has non-zero values → dark blue (present)
    return CALENDAR_STATUS_COLORS.present
  }

  // Fallback to not declared
  return CALENDAR_STATUS_COLORS.notDeclared
}

/**
 * Groups calendar entries by year for year view (showing 12 months per year)
 * Returns one calendar per year with month entries in YYYY-MM format
 * @param {Array} values - Calendar values
 * @returns {Array<Array<{date: string, color: string}>>} One array per year
 */
function groupByYear(values) {
  const yearGroups = new Map()

  // Group entries by year and month
  for (const entry of values) {
    const date = parseISO(entry.date)
    const year = date.getFullYear()
    const month = date.getMonth()

    if (!yearGroups.has(year)) {
      yearGroups.set(year, new Map())
    }

    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
    const monthData = yearGroups.get(year)

    if (!monthData.has(monthKey)) {
      monthData.set(monthKey, [])
    }

    const color = determineEntryColor(entry)
    monthData.get(monthKey).push(color)
  }

  // Create one calendar per year with 12 month entries
  const yearCalendars = []
  for (const [year, monthData] of yearGroups) {
    const monthEntries = []

    // Generate all 12 months for the year
    for (let month = 0; month < 12; month++) {
      const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`
      const colors = monthData.get(monthKey)

      if (colors && colors.length > 0) {
        // Select color based on priority:
        // 1. Present (highest priority)
        // 2. No sampling
        // 3. Not declared (lowest priority)
        const dominantColor = selectPriorityColor(colors)

        monthEntries.push({
          date: monthKey,
          color: dominantColor
        })
      }
    }

    // Only add year calendar if it has at least one month with data
    if (monthEntries.length > 0) {
      yearCalendars.push(monthEntries)
    }
  }

  return yearCalendars
}

/**
 * Groups calendar entries by month for month view
 * @param {Array} values - Calendar values
 * @returns {Array<Array<{date: string, color: string}>>} Grouped by month
 */
function groupByMonth(values) {
  const monthGroups = new Map()

  for (const entry of values) {
    const date = parseISO(entry.date)
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

    if (!monthGroups.has(monthKey)) {
      monthGroups.set(monthKey, [])
    }

    const color = determineEntryColor(entry)

    monthGroups.get(monthKey).push({
      date: entry.date,
      color,
      ...entry
    })
  }

  return [...monthGroups.values()]
}

/**
 * Builds calendar data for CalendarGrid from time series values
 * Automatically detects the appropriate grouping mode:
 * - Multiple years → group by year (returns YYYY format for years view)
 * - Single year, multiple months → group by month (returns YYYY-MM-DD format for month view)
 *
 * @param {Array<{date: string, values?: Array<number|null>, color?: string}>} values - Time series values
 * @returns {Array<Array<{date: string, color?: string}>>} Calendar data grouped by period
 */
export function buildCalendarData(values) {
  if (!values || values.length === 0) {
    return []
  }

  // Detect unique years in the data
  const years = new Set()
  for (const entry of values) {
    const date = parseISO(entry.date)
    years.add(date.getFullYear())
  }

  // If multiple years, group by year for years view
  if (years.size > 1) {
    return groupByYear(values)
  }

  // Single year: group by month for month view
  return groupByMonth(values)
}

/**
 * Filters series data by selected parameters
 * @param {Array<{id: string, data: Array}>} series - All series
 * @param {Array<string>} selectedParams - Selected parameter IDs
 * @returns {Array<{id: string, data: Array}>} Filtered series
 */
export function filterSeriesByParameters(series, selectedParams) {
  if (!selectedParams || selectedParams.length === 0) {
    return []
  }

  return series.filter(s => selectedParams.includes(s.id))
}

/**
 * Extracts unique units from parameters
 * @param {Array<{parameter: string, unit: string}>} parameters - Available parameters
 * @returns {Array<string>} Unique units
 */
export function getUniqueUnits(parameters) {
  if (!parameters) {
    return []
  }

  return [...new Set(parameters.map(param => param.unit).filter(Boolean))]
}

/**
 * Validates parameter selection against unit constraints
 * @param {Array<string>} selectedParams - Selected parameter names
 * @param {Array<{parameter: string, unit: string}>} parameters - Available parameters
 * @param {number} [maxUnits=2] - Maximum number of different units allowed
 * @returns {{valid: boolean, message?: string}} Validation result
 */
export function validateParameterSelection(selectedParams, parameters, maxUnits = 2) {
  if (!selectedParams || selectedParams.length === 0) {
    return {valid: true}
  }

  const paramMap = new Map()
  for (const param of parameters) {
    paramMap.set(param.metricTypeCode, param)
  }

  const selectedUnits = new Set()

  for (const paramName of selectedParams) {
    const param = paramMap.get(paramName)
    if (param?.unit) {
      selectedUnits.add(param.unit)
    }
  }

  if (selectedUnits.size > maxUnits) {
    return {
      valid: false,
      message: `Maximum ${maxUnits} unités différentes autorisées`
    }
  }

  return {valid: true}
}

/**
 * Clamps a value between min and max
 * @param {number} value - Value to clamp
 * @param {number} min - Minimum value
 * @param {number} max - Maximum value
 * @returns {number} Clamped value
 */
export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max)
}

/**
 * Computes slider marks. Short ranges retain detailed dates; ranges longer
 * than a year use calendar-aligned years because exact boundaries are already
 * displayed next to the slider.
 * @param {Array<Date>} dates - Array of dates
 * @param {number} [maxMarks=5] - Maximum number of marks to display
 * @returns {Array<{value: number, label: string}>} Slider marks
 */
export function computeSliderMarks(dates, maxMarks = 5) {
  if (!dates || dates.length === 0) {
    return []
  }

  const firstDate = dates[0]
  const lastDate = dates.at(-1)
  const spanDays = (lastDate.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24)

  if (spanDays <= 365) {
    const crossesYear = firstDate.getFullYear() !== lastDate.getFullYear()
    const formatOptions = crossesYear
      ? {day: 'numeric', month: 'short', year: 'numeric'}
      : {day: 'numeric', month: 'short'}

    if (dates.length <= maxMarks) {
      return dates.map((date, index) => ({
        value: index,
        label: date.toLocaleDateString('fr-FR', formatOptions)
      }))
    }

    const step = Math.floor(dates.length / (maxMarks - 1))
    const marks = Array.from({length: maxMarks - 1}, (_, index) => {
      const dateIndex = index * step
      return {
        value: dateIndex,
        label: dates[dateIndex].toLocaleDateString('fr-FR', formatOptions)
      }
    })

    marks.push({
      value: dates.length - 1,
      label: lastDate.toLocaleDateString('fr-FR', formatOptions)
    })

    return marks
  }

  const yearMarks = dates
    .map((date, index) => ({date, index}))
    .filter(({date, index}) => (
      index > 0
      && index < dates.length - 1
      && date.getMonth() === 0
      && date.getDate() === 1
    ))
    .map(({date, index}) => ({
      value: index,
      label: String(date.getFullYear())
    }))

  if (yearMarks.length <= maxMarks) {
    return yearMarks
  }

  const lastIndex = yearMarks.length - 1
  const selectedIndices = new Set([0, lastIndex])
  for (let index = 1; index < maxMarks - 1; index++) {
    selectedIndices.add(Math.round((index * lastIndex) / (maxMarks - 1)))
  }

  return [...selectedIndices]
    .sort((first, second) => first - second)
    .map(index => yearMarks[index])
}

/**
 * Transforms series data structure to component-compatible format
 * Handles both sub-daily (array of time-value objects) and daily (single value) formats
 * @param {Array<Object>} seriesList - Array of series with metadata and values
 * @returns {Object} Transformed data with dailyValues and parameters
 */
export function transformSeriesToData(seriesList) {
  if (!seriesList || seriesList.length === 0) {
    return {dailyValues: [], dailyParameters: [], hasSubDaily: false}
  }

  // Collect all unique dates from all series
  const dateMap = new Map()
  const parameters = []
  let hasSubDaily = false

  for (const [seriesIdx, {series, values}] of seriesList.entries()) {
    if (!series || !values) {
      continue
    }

    hasSubDaily ||= series.hasSubDaily

    // Add parameter info
    parameters.push({
      parameter: getSeriesMetricTypeCode(series),
      unit: series.unit,
      color: series.color || '#0078f3',
      frequency: series.frequency,
      valueType: series.valueType
    })

    // Process values
    for (const rawDayEntry of values) {
      const dayEntry = normalizeSeriesValueEntry(rawDayEntry)
      if (!dayEntry) {
        continue
      }

      if (!dateMap.has(dayEntry.date)) {
        dateMap.set(dayEntry.date, {
          date: dayEntry.date,
          values: Array.from({length: seriesList.length}, () => null),
          subDailyValues: []
        })
      }

      const entry = dateMap.get(dayEntry.date)

      // Handle sub-daily values (array of {time, value, remark})
      if (Array.isArray(dayEntry.values)) {
        if (dayEntry.values.length === 0) {
          // Empty sub-daily array → null
          entry.values[seriesIdx] = null
        } else {
          // Calculate average of sub-daily values
          // Treat null values as 0 as per test requirements
          const validValues = dayEntry.values.map(v => v.value ?? 0)
          const sum = validValues.reduce((acc, val) => acc + val, 0)
          const average = sum / validValues.length
          entry.values[seriesIdx] = average
        }
      } else {
        // Single daily value
        entry.values[seriesIdx] = dayEntry.value ?? dayEntry.values ?? null
      }
    }
  }

  // Convert map to array and sort by date
  const dailyValues = [...dateMap.values()].sort((a, b) =>
    a.date.localeCompare(b.date))

  return {
    dailyValues,
    dailyParameters: parameters,
    hasSubDaily
  }
}
