/**
 * Custom hook for managing timeline and range slider
 */

import {
  useMemo, useState, useEffect, useCallback, useRef
} from 'react'

import {format, addDays, differenceInCalendarDays, parseISO, startOfDay} from 'date-fns'
import moment from 'moment'
import {isSampleInCalendarRange} from './utils/exact-reading-range.js'

import {
  clamp,
  computeSliderMarks,
  fillDateGaps
} from './utils/index.js'

/**
 * Hook for managing timeline display and range selection
 *
 * @param {Array} timelineSamples - Timeline samples with timestamp precision
 * @param {boolean} showRangeSlider - Whether slider is enabled
 * @param {{start: Date|null, end: Date|null}} [rangeOverride] - Optional explicit date range for the slider
 * @param {Object} [options] - Calendar dates restored when switching metrics and their commit callback
 * @returns {Object} Timeline state and handlers
 */
export function useTimeline(timelineSamples, showRangeSlider, rangeOverride = null, {zoomRange, onZoomChange} = {}) {
  // Collect unique day strings from samples to figure out the continuous day range.
  const dayDates = useMemo(() => {
    // Don't generate dense timeline if there are no samples - this prevents expensive
    // computation during data loading transitions when the map is temporarily empty
    if (!Array.isArray(timelineSamples) || timelineSamples.length === 0) {
      return []
    }

    if (rangeOverride?.start && rangeOverride?.end && rangeOverride.end >= rangeOverride.start) {
      // These days are already consecutive. Don't expand them a second time
      // or compute an unused index for every day of a multi-decade permit.
      const days = []
      let current = rangeOverride.start
      while (current <= rangeOverride.end) {
        days.push(startOfDay(current))
        current = addDays(current, 1)
      }

      return days
    }

    const uniqueDates = new Set()
    for (const sample of timelineSamples) {
      if (sample?.date) {
        uniqueDates.add(sample.date)
      }
    }

    const baseDates = [...uniqueDates]
      .sort()
      .map(date => moment(date).toDate())
      .filter(Boolean)
    return fillDateGaps(baseDates).allDates
  }, [rangeOverride?.end, rangeOverride?.start, timelineSamples])

  // Slider works on boundaries: [start, exclusive end]. We duplicate the last day + 1 midnight to allow midnight→midnight ranges.
  const sliderDates = useMemo(() => {
    if (dayDates.length === 0) {
      return []
    }

    const expanded = [...dayDates]
    const lastDay = dayDates.at(-1)
    expanded.push(addDays(lastDay, 1))

    return expanded
  }, [dayDates])

  // Track if this is the initial mount to only initialize range once
  const isInitialMount = useRef(true)

  // Range indices refer to positions within sliderDates, not the raw timelineSamples.
  const [rangeIndices, setRangeIndices] = useState([0, 0])
  const [committedRangeIndices, setCommittedRangeIndices] = useState([0, 0])

  // Initialize range on first mount only, preserve user selection afterwards
  useEffect(() => {
    if (sliderDates.length > 0) {
      if (isInitialMount.current) {
        // Offsets change when another parameter starts on a different day.
        // Persist inclusive calendar dates, never millisecond offsets across DST.
        const initialRange = zoomRange ? [
          differenceInCalendarDays(parseISO(zoomRange.start), sliderDates[0]),
          differenceInCalendarDays(parseISO(zoomRange.end), sliderDates[0]) + 1
        ] : [0, sliderDates.length - 1]
        setRangeIndices(initialRange)
        setCommittedRangeIndices(initialRange)
        isInitialMount.current = false
      } else {
        // Adjust indices if they're out of bounds after data changes
        setRangeIndices(prev => {
          const maxIndex = sliderDates.length - 1
          return [
            Math.min(prev[0], maxIndex),
            Math.min(prev[1], maxIndex)
          ]
        })

        setCommittedRangeIndices(prev => {
          const maxIndex = sliderDates.length - 1
          return [
            Math.min(prev[0], maxIndex),
            Math.min(prev[1], maxIndex)
          ]
        })
      }
    }
    // If sliderDates is empty (during transitions), preserve existing indices
    // instead of resetting to [0, 0]. This prevents losing user's selection
    // when parameters change and timelineSamples is temporarily reconstructed.
  }, [sliderDates, zoomRange])

  // Visible date range is inclusive of start and exclusive of end, but expressed in day precision.
  const visibleDateRange = useMemo(() => {
    if (sliderDates.length === 0 || dayDates.length === 0) {
      return []
    }

    // Protect against stale rangeIndices
    const maxIndex = sliderDates.length - 1
    const safeStartIdx = Math.min(rangeIndices[0], maxIndex)
    const safeEndIdx = Math.min(rangeIndices[1], maxIndex)

    const rangeStart = sliderDates[safeStartIdx]
    const rangeEnd = sliderDates[safeEndIdx]

    if (!rangeStart || !rangeEnd || rangeEnd <= rangeStart) {
      return []
    }

    return dayDates.filter(date => date >= rangeStart && date < rangeEnd)
  }, [dayDates, sliderDates, rangeIndices])

  const visibleSelectedRange = useMemo(() => {
    if (sliderDates.length === 0) {
      return null
    }

    // Protect against stale rangeIndices
    const maxIndex = sliderDates.length - 1
    const safeStartIdx = Math.min(rangeIndices[0], maxIndex)
    const safeEndIdx = Math.min(rangeIndices[1], maxIndex)

    const start = sliderDates[safeStartIdx]
    const endBoundary = sliderDates[safeEndIdx]

    if (!start || !endBoundary || endBoundary <= start) {
      return null
    }

    const end = addDays(endBoundary, -1)

    return {start, end}
  }, [rangeIndices, sliderDates])

  const committedSelectedRange = useMemo(() => {
    if (sliderDates.length === 0) {
      return null
    }

    // Protect against stale committedRangeIndices
    const maxIndex = sliderDates.length - 1
    const safeStartIdx = Math.min(committedRangeIndices[0], maxIndex)
    const safeEndIdx = Math.min(committedRangeIndices[1], maxIndex)

    const start = sliderDates[safeStartIdx]
    const endBoundary = sliderDates[safeEndIdx]

    if (!start || !endBoundary || endBoundary <= start) {
      return null
    }

    const end = addDays(endBoundary, -1)

    return {start, end}
  }, [committedRangeIndices, sliderDates])

  const sliderMarks = useMemo(() => {
    if (sliderDates.length === 0) {
      return []
    }

    const dayMarks = computeSliderMarks(dayDates)
    return dayMarks
      .map(mark => {
        const dayDate = dayDates[mark.value]
        if (!dayDate) {
          return null
        }

        const sliderIndex = sliderDates.findIndex(date => date.getTime() === dayDate.getTime())
        if (sliderIndex === -1) {
          return null
        }

        return {
          value: sliderIndex,
          label: mark.label
        }
      })
      .filter(Boolean)
  }, [dayDates, sliderDates])

  // Filter samples by the currently selected window using their timestamp boundaries.
  const visibleSamples = useMemo(() => {
    if (sliderDates.length === 0 || !Array.isArray(timelineSamples)) {
      return []
    }

    // Protect against stale rangeIndices that may be out of bounds
    // This can happen when timelineSamples changes before the useEffect adjusts rangeIndices
    const maxIndex = sliderDates.length - 1
    const safeStartIdx = Math.min(rangeIndices[0], maxIndex)
    const safeEndIdx = Math.min(rangeIndices[1], maxIndex)

    const startDate = sliderDates[safeStartIdx]
    const endDate = sliderDates[safeEndIdx]

    if (!startDate || !endDate) {
      return []
    }

    // If indices are invalid (start >= end after clamping), return empty to avoid showing all data
    if (startDate >= endDate) {
      return []
    }

    return timelineSamples.filter(sample => isSampleInCalendarRange(sample, startDate, endDate))
  }, [sliderDates, rangeIndices, timelineSamples])

  const totalDates = sliderDates.length
  const maxIndex = Math.max(totalDates - 1, 0)
  // Minimum width of the window: 1 step → a full day when sliderDates include the +1 day boundary.
  const minSteps = totalDates > 1 ? 1 : 0

  const computeNextRange = useCallback((previous, newValue, activeThumb) => {
    let [start, end] = newValue.map(value => clamp(Math.round(value), 0, maxIndex))

    if (start > end) {
      if (activeThumb === 0) {
        start = end
      } else if (activeThumb === 1) {
        end = start
      } else {
        start = Math.min(start, end)
        end = Math.max(start, end)
      }
    }

    if (minSteps > 0 && end - start < minSteps) {
      if (activeThumb === 0) {
        const adjustedStart = clamp(start, 0, maxIndex - minSteps)
        start = adjustedStart
        end = Math.min(maxIndex, adjustedStart + minSteps)
      } else if (activeThumb === 1) {
        const adjustedEnd = clamp(end, minSteps, maxIndex)
        end = adjustedEnd
        start = clamp(adjustedEnd - minSteps, 0, maxIndex - minSteps)
      } else {
        const adjustedStart = clamp(previous[0], 0, maxIndex - minSteps)
        start = adjustedStart
        end = Math.min(maxIndex, adjustedStart + minSteps)
      }
    }

    return [
      clamp(start, 0, maxIndex),
      clamp(end, 0, maxIndex)
    ]
  }, [maxIndex, minSteps])
  const handleRangeChange = useCallback((event, newValue, activeThumb) => {
    if (!Array.isArray(newValue) || totalDates <= 1) {
      return
    }

    setRangeIndices(previous => computeNextRange(previous, newValue, activeThumb))
  }, [computeNextRange, totalDates])

  const handleRangeChangeCommitted = useCallback((event, newValue, activeThumb) => {
    if (!Array.isArray(newValue) || totalDates <= 1) {
      return
    }

    const next = computeNextRange(rangeIndices, newValue, activeThumb)
    setRangeIndices(next)
    setCommittedRangeIndices(next)
    const [start, end] = next
    onZoomChange?.(start === 0 && end === maxIndex ? null : {
      start: format(sliderDates[start], 'yyyy-MM-dd'),
      end: format(sliderDates[end - 1], 'yyyy-MM-dd')
    })
  }, [computeNextRange, maxIndex, onZoomChange, rangeIndices, sliderDates, totalDates])

  const handleCalendarDayClick = useCallback(value => {
    if (!value?.date || !showRangeSlider || dayDates.length === 0 || sliderDates.length <= 1) {
      return
    }

    const clickedDate = value.date

    // Detect the date format based on length and content
    // YYYY-MM-DD (day), YYYY-MM (month), or YYYY (year)
    let dayStartIndex = -1
    let dayEndIndex = -1

    switch (clickedDate.length) {
      case 10: {
        // Day format: YYYY-MM-DD
        dayStartIndex = dayDates.findIndex(d => format(d, 'yyyy-MM-dd') === clickedDate)
        dayEndIndex = dayStartIndex
        break
      }

      case 7: {
        // Month format: YYYY-MM
        // Find all dates within this month
        const [year, month] = clickedDate.split('-').map(Number)
        dayStartIndex = dayDates.findIndex(d =>
          d.getFullYear() === year && d.getMonth() === month - 1
        )

        if (dayStartIndex !== -1) {
          // Find the last date of this month in allDates
          let lastIndex = dayStartIndex
          while (
            lastIndex + 1 < dayDates.length
            && dayDates[lastIndex + 1].getFullYear() === year
            && dayDates[lastIndex + 1].getMonth() === month - 1
          ) {
            lastIndex++
          }

          dayEndIndex = lastIndex
        }

        break
      }

      case 4: {
        // Year format: YYYY
        const year = Number(clickedDate)
        dayStartIndex = dayDates.findIndex(d => d.getFullYear() === year)

        if (dayStartIndex !== -1) {
          // Find the last date of this year in allDates
          let lastIndex = dayStartIndex
          while (
            lastIndex + 1 < dayDates.length
            && dayDates[lastIndex + 1].getFullYear() === year
          ) {
            lastIndex++
          }

          dayEndIndex = lastIndex
        }

        break
      }

      default: {
        break
      }
    }

    if (dayStartIndex === -1 || dayEndIndex === -1) {
      return
    }

    const sliderStartIndex = dayStartIndex
    const sliderEndIndex = Math.min(sliderDates.length - 1, dayEndIndex + 1)

    if (sliderStartIndex === sliderEndIndex) {
      return
    }

    const nextRange = [sliderStartIndex, sliderEndIndex]
    setRangeIndices(nextRange)
    setCommittedRangeIndices(nextRange)
  }, [dayDates, showRangeSlider, sliderDates])

  return {
    allDates: sliderDates,
    rangeIndices,
    committedRangeIndices,
    visibleSelectedRange,
    committedSelectedRange,
    visibleDateRange,
    visibleSamples,
    sliderMarks,
    handleRangeChange,
    handleRangeChangeCommitted,
    handleCalendarDayClick
  }
}
