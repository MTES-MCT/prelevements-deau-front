/**
 * ChartWithRangeSlider Component
 *
 * Combines time series chart with range refinement slider
 */

'use client'

import {useMemo, useCallback} from 'react'

import {Box, Slider, Typography} from '@mui/material'
import {addDays} from 'date-fns'
import {fr} from 'date-fns/locale'

import TimeSeriesChart from '@/components/ui/TimeSeriesChart/index.js'

import SelectedVolumeTotalsSummary from './selected-volume-totals-summary.js'

import {
  formatSliderMark,
  formatSliderRange,
  formatSliderValue
} from './formatters.js'

const DEFAULT_MIN_CHART_HEIGHT = 360

/**
 * @param {Object} props - Component props
 * @param {Array} props.series - Chart series data passed to `TimeSeriesChart`
 * @param {string} props.locale - Locale identifier for formatting
 * @param {boolean} props.showRangeSlider - Toggle for the range slider visibility
 * @param {React.ReactNode} [props.emptyPeriod] - Optional empty state with a return to the full history
 * @param {Array<Date>} props.allDates - Complete array of dates for the slider
 * @param {[number, number]} props.rangeIndices - Current range boundaries
 * @param {Array<string>} [props.sliderThumbLabels] - Accessible names for the start and end thumbs
 * @param {Array<Object>} props.sliderMarks - Slider marks configuration
 * @param {string} props.rangeLabel - Label displayed above the slider
 * @param {Function} props.onRangeChange - Slider change handler, receives same args as MUI `Slider` onChange
 * @param {Function} [props.onRangeChangeCommitted] - Slider change handler for release (MUI `onChangeCommitted`)
 * @param {number} [props.minChartHeight=DEFAULT_MIN_CHART_HEIGHT] - Minimum height for the chart container
 * @param {Object} [props.timeSeriesChartProps] - Additional props forwarded to `TimeSeriesChart`
 * @param {string} [props.frequency] - Frequency for linear X-axis timeline (e.g., '1 day', '15 minutes')
 * @param {Object} [props.timelineRange] - Date range for timeline bounds ({ start: Date, end: Date })
 * @param {boolean} [props.allowQuarterlyTicks=false] - Allow T1/Q1-style labels on medium-long ranges
 * @param {Array<Object>} [props.volumeTotals] - Selected-period volume totals and their loading states
 */
const ChartWithRangeSlider = ({
  series,
  locale,
  showRangeSlider,
  allDates,
  emptyPeriod,
  rangeIndices,
  sliderMarks,
  sliderThumbLabels,
  rangeLabel,
  onRangeChange,
  onRangeChangeCommitted,
  minChartHeight = DEFAULT_MIN_CHART_HEIGHT,
  timeSeriesChartProps,
  frequency = null,
  timelineRange = null,
  allowQuarterlyTicks = false,
  volumeTotals = []
}) => {
  const resolvedChartProps = useMemo(() => {
    if (!timeSeriesChartProps) {
      return {
        locale,
        frequency,
        timelineRange,
        allowQuarterlyTicks
      }
    }

    const {
      series: _ignoredSeries,
      locale: overrideLocale,
      frequency: overrideFrequency,
      timelineRange: overrideTimelineRange,
      allowQuarterlyTicks: overrideAllowQuarterlyTicks,
      ...otherProps
    } = timeSeriesChartProps
    return {
      locale: overrideLocale ?? locale,
      frequency: overrideFrequency ?? frequency,
      timelineRange: overrideTimelineRange ?? timelineRange,
      allowQuarterlyTicks: overrideAllowQuarterlyTicks ?? allowQuarterlyTicks,
      ...otherProps
    }
  }, [allowQuarterlyTicks, locale, timeSeriesChartProps, frequency, timelineRange])

  const handleSliderChange = useCallback((event, value, activeThumb) => {
    onRangeChange?.(event, value, activeThumb)
  }, [onRangeChange])

  const resolveDisplayDate = useCallback((idx, thumbIndex) => {
    const date = allDates[idx]
    if (!date) {
      return date
    }

    // The right thumb always points to an exclusive boundary (day+1).
    if (thumbIndex === 1) {
      return addDays(date, -1)
    }

    return date
  }, [allDates])

  const hasChartData = series.length > 0
  const displayedVolumeTotals = hasChartData
    ? volumeTotals
    : volumeTotals.filter(total => total.status !== 'error')
  const selectedRangeLabel = useMemo(() => {
    const start = resolveDisplayDate(rangeIndices[0], 0)
    const end = resolveDisplayDate(rangeIndices[1], 1)

    if (!start || !end || end < start) {
      return null
    }

    return formatSliderRange(start, end)
  }, [rangeIndices, resolveDisplayDate])

  return (
    <Box className='flex flex-col gap-4'>
      {hasChartData ? (
        <Box sx={{minHeight: minChartHeight}}>
          <TimeSeriesChart
            series={series}
            {...resolvedChartProps}
          />
        </Box>
      ) : (
        <Box sx={{
          minHeight: minChartHeight,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
        >
          {emptyPeriod || (
            <Typography variant='body2' color='text.secondary'>
              Aucune donnée disponible sur la période sélectionnée
            </Typography>
          )}
        </Box>
      )}

      {showRangeSlider && allDates.length > 1 && (
        <Box sx={{px: 2}}>
          <Box sx={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1,
            mb: 3
          }}
          >
            <Typography variant='caption'>
              {rangeLabel}
            </Typography>
            <Box sx={{display: 'flex', flexDirection: 'column', gap: 0.5}}>
              {selectedRangeLabel && (
                <Typography variant='caption' color='text.secondary'>
                  Période affichée :{' '}
                  <Box component='span' sx={{color: 'text.primary', fontWeight: 600}}>
                    {selectedRangeLabel}
                  </Box>
                </Typography>
              )}
              <SelectedVolumeTotalsSummary totals={displayedVolumeTotals} locale={locale} />
            </Box>
          </Box>
          <Slider
            disableSwap
            getAriaLabel={sliderThumbLabels ? index => sliderThumbLabels[index] : undefined}
            getAriaValueText={(idx, thumbIndex) => formatSliderValue(resolveDisplayDate(idx, thumbIndex), frequency, locale)}
            marks={sliderMarks}
            max={allDates.length - 1}
            min={0}
            slotProps={{
              valueLabel: {
                locale: fr
              }
            }}
            step={1}
            value={rangeIndices}
            valueLabelDisplay='auto'
            valueLabelFormat={(idx, thumbIndex) => formatSliderMark(resolveDisplayDate(idx, thumbIndex), frequency, locale)}
            onChange={handleSliderChange}
            onChangeCommitted={onRangeChangeCommitted}
          />
        </Box>
      )}
      {!showRangeSlider && <SelectedVolumeTotalsSummary totals={displayedVolumeTotals} locale={locale} />}
    </Box>
  )
}

export default ChartWithRangeSlider
