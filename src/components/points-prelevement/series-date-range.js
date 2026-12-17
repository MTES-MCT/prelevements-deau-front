import {normalizeDate} from '@/utils/time.js'

const toTimestamp = value => {
  if (!value) {
    return null
  }

  const timestamp = new Date(normalizeDate(value)).getTime()
  return Number.isNaN(timestamp) ? null : timestamp
}

const getParameterId = parameter => parameter?.id
  ?? parameter?.metricTypeCode
  ?? parameter?.code
  ?? parameter?.name

/**
 * Resolve the date range for the parameters currently displayed.
 * Exploitation bounds limit the measurements without adding empty years.
 */
export const resolveSelectedParametersDateRange = ({
  endDate = null,
  parameters = [],
  selectedParameters = [],
  startDate = null
} = {}) => {
  const selectedParameterIds = new Set(selectedParameters.filter(Boolean))
  const collectBounds = onlySelected => {
    let resolvedStart = null
    let resolvedStartTimestamp = null
    let resolvedEnd = null
    let resolvedEndTimestamp = null

    for (const parameter of parameters) {
      if (onlySelected && !selectedParameterIds.has(getParameterId(parameter))) {
        continue
      }

      const minTimestamp = toTimestamp(parameter.minDate)
      if (minTimestamp !== null && (resolvedStartTimestamp === null || minTimestamp < resolvedStartTimestamp)) {
        resolvedStart = parameter.minDate
        resolvedStartTimestamp = minTimestamp
      }

      const maxTimestamp = toTimestamp(parameter.maxDate)
      if (maxTimestamp !== null && (resolvedEndTimestamp === null || maxTimestamp > resolvedEndTimestamp)) {
        resolvedEnd = parameter.maxDate
        resolvedEndTimestamp = maxTimestamp
      }
    }

    return {start: resolvedStart, end: resolvedEnd}
  }

  const selectedBounds = collectBounds(true)
  const fallbackBounds = selectedBounds.start || selectedBounds.end
    ? selectedBounds
    : collectBounds(false)

  const lower = toTimestamp(startDate)
  const upper = toTimestamp(endDate)
  const first = toTimestamp(fallbackBounds.start)
  const last = toTimestamp(fallbackBounds.end)
  if ((lower !== null && last !== null && lower > last)
    || (upper !== null && first !== null && upper < first)
    || (lower !== null && upper !== null && lower > upper)) {
    // Wholly disjoint: keep the exploitation window so the API cannot return
    // measurements outside it. A single bound gives a one-day empty window.
    return {start: startDate ?? endDate, end: endDate ?? startDate}
  }

  return {
    start: lower === null || (first !== null && first > lower) ? fallbackBounds.start : startDate,
    end: upper === null || (last !== null && last < upper) ? fallbackBounds.end : endDate
  }
}

// When the newly selected metric has a shorter history, keep the user's dates
// reachable on the slider without expanding the scope sent to the API.
export function includeSelectedDates(bounds, selectedDates) {
  if (!selectedDates) return bounds
  return {
    start: !bounds.start || selectedDates.start < normalizeDate(bounds.start) ? selectedDates.start : bounds.start,
    end: !bounds.end || selectedDates.end > normalizeDate(bounds.end) ? selectedDates.end : bounds.end
  }
}
