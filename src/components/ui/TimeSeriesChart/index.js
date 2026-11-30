/**
 * @file TimeSeriesChart Component
 * @description Advanced time series chart component with dual Y-axis support, thresholds,
 * conditional coloring, metadata annotations, and interactive tooltips.
 * Based on MUI X Charts (Community Edition).
 */

'use client'

import {
  useCallback, useEffect, useMemo, useRef, useState
} from 'react'

import {fr} from '@codegouvfr/react-dsfr'
import {Box, Typography} from '@mui/material'
import {useTheme} from '@mui/material/styles'
import {
  ChartsReferenceLine,
  ChartsLegend,
  ChartsDataProvider,
  ChartsSurface,
  ChartsTooltipContainer,
  ChartsXAxis,
  ChartsYAxis,
  ChartsGrid,
  ChartsAxisHighlight,
  LinePlot,
  AreaPlot,
  MarkPlot
} from '@mui/x-charts'
import {useAxesTooltip} from '@mui/x-charts/ChartsTooltip'
import {useDrawingArea, useXScale, useYScale} from '@mui/x-charts/hooks'

import CompactAlert from '@/components/ui/CompactAlert/index.js'
import {parseFrequency} from '@/utils/frequency-parsing.js'

import buildComposedSeries, {buildSeriesElementStyles} from './build-composed-series.js'
import {isPointInDrawingArea} from './drawing-area.js'
import {
  AXIS_LEFT_ID,
  AXIS_RIGHT_ID,
  DECIMATION_TARGET,
  MAX_POINTS_BEFORE_DECIMATION,
  X_AXIS_ID,
  axisFormatterFactory,
  buildAnnotations,
  buildSeriesModel,
  buildTimelineXAxis,
  buildTimelineTicks,
  calendarCoordinateToDate,
  collectAxisTooltipRows,
  getTimelineAxisValue,
  getSharedTooltipNature,
  getDateFormatForFrequency
} from './util.js'

const CHART_HEIGHT = 360
const CHART_MARGIN = {
  top: 48, right: 36, bottom: 12, left: 36
}

// Axis sizes are measured by MUI. Use the remaining plot width, not the full
// container, to select date ticks (including after resizing or toggling a series).
const ChartWidthObserver = ({onWidthChange}) => {
  const {width} = useDrawingArea()
  useEffect(() => {
    onWidthChange(width)
  }, [onWidthChange, width])
  return null
}

const TimeSeriesTooltip = props => {
  const axes = useAxesTooltip({directions: ['x']})
  const current = axes?.find(axis => axis.axisId === X_AXIS_ID)

  return (
    <ChartsTooltipContainer trigger='axis'>
      {current && (
        <AxisTooltipContent
          {...props}
          axisValue={current.axisValue}
          dataIndex={current.dataIndex}
          axis={current.mainAxis}
        />
      )}
    </ChartsTooltipContainer>
  )
}

/**
 * @typedef {Object} DataPoint
 * @property {Date} x - Timestamp of the data point
 * @property {number|null} y - Value at this point (null for missing data)
 * @property {Object} [meta] - Optional metadata for this point
 * @property {string} [meta.comment] - Comment or note about this data point
 * @property {string} [meta.natureLabel] - Label describing the point comment
 * @property {string} [meta.detail] - Secondary information displayed below the value
 * @property {string} [meta.alert] - Alert message for this point if an alert is triggered
 */

/**
 * @typedef {Object} ThresholdPoint
 * @property {Date} x - Timestamp for this threshold value
 * @property {number} y - Threshold value at this time
 */

/**
 * @typedef {Object} Series
 * @property {string} id - Unique identifier for the series
 * @property {string} label - Display label for the series
 * @property {'left'|'right'} axis - Which Y-axis to use ('left' or 'right')
 * @property {string} color - Color for the line (hex or CSS color)
 * @property {DataPoint[]} data - Array of data points
 * @property {number|ThresholdPoint[]} [threshold] - Static threshold value or dynamic threshold array
 */

/**
 * Custom hook to build and memoize the chart model
 * @param {Object} params - Chart model parameters
 * @param {Series[]} params.series - Array of series to display
 * @param {string} params.locale - Locale for formatting (e.g., 'fr-FR', 'en-US')
 * @param {Object} params.theme - MUI theme object
 * @param {boolean} params.exposeAllMarks - Whether to expose all data point marks
 * @param {Object} params.options - Additional options including frequency
 * @returns {Object} Chart model with processed series, axes, and annotations
 */

const useChartModel = ({series, locale, theme, exposeAllMarks, options}) => useMemo(
  () => buildSeriesModel({
    series,
    locale,
    theme,
    exposeAllMarks,
    ...options
  }),
  [series, locale, theme, exposeAllMarks, options]
)

/**
 * Custom Tooltip Content Component
 * Displays rich information about data points on hover:
 * - Full datetime label (always includes date and time)
 * - Parameter values with color indicators
 * - Metadata (comments, alerts, synthetic points)
 * @param {Date|number|string} props.axisValue - The value on the x-axis
 * @param {number} props.dataIndex - Index of the data point
 * @param {Array} props.series - Array of series data
 * @param {Object} props.axis - Axis configuration
 * @param {Function} props.getPointMeta - Function to retrieve metadata for a point
 * @param {Function} props.getSegmentOrigin - Function to retrieve segment origin data
 * @param {Function} props.getXAxisDate - Function returning the true date for the tooltip label
 * @param {Object} props.translations - Translation strings
 * @param {string} props.locale - Locale string for date formatting
 * @returns {JSX.Element|null} Tooltip content or null if no data
 */
const AxisTooltipContent = ({axisValue, dataIndex, series, axis, getPointMeta, getSegmentOrigin, getXAxisDate, translations: t, locale, frequency}) => {
  // Tooltip formatter always shows year, shows time only for 6h or less aggregation
  const tooltipDateFormatter = useMemo(() => {
    const parsed = parseFrequency(frequency)

    // For 6h or less aggregations (hour ≤ 6, minute, second), show date+time with year
    if (parsed && (parsed.unit === 'minute' || parsed.unit === 'second')) {
      const formatter = new Intl.DateTimeFormat(locale, {
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
      return value => formatter.format(value instanceof Date ? value : new Date(value))
    }

    if (parsed && parsed.unit === 'hour' && parsed.value <= 6) {
      const formatter = new Intl.DateTimeFormat(locale, {
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      })
      return value => formatter.format(value instanceof Date ? value : new Date(value))
    }

    // For daily or longer aggregations, use frequency formatter but ensure year is shown
    // Day/week aggregations: show dd/MM/yyyy
    if (parsed && (parsed.unit === 'day' || parsed.unit === 'week')) {
      const formatter = new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      })
      return value => formatter.format(value instanceof Date ? value : new Date(value))
    }

    // For month, quarter, year - use the frequency-based formatter (already includes year)
    const formatter = getDateFormatForFrequency(frequency, locale)
    return value => formatter.format(value instanceof Date ? value : new Date(value))
  }, [locale, frequency])

  // Resolve axis value before early return to respect Hooks rules
  const resolvedAxisValue = useMemo(() => {
    if (typeof getXAxisDate === 'function') {
      const value = getXAxisDate(axisValue, dataIndex)
      if (value) {
        return value
      }
    }

    return axisValue
  }, [axisValue, dataIndex, getXAxisDate])

  if (dataIndex === null || dataIndex === undefined) {
    return null
  }

  const rows = collectAxisTooltipRows({
    series,
    dataIndex,
    getPointMeta,
    getSegmentOrigin,
    translations: t
  })
  const sharedNature = getSharedTooltipNature(rows)
  const sharedNatureLabel = sharedNature
    ? rows.find(row => row.nature)?.natureLabel || 'Nature des données'
    : null

  if (rows.length === 0) {
    return null
  }

  const rowTooltipDates = rows.map(row => row.tooltipDate).filter(Boolean)
  const sharedRowTooltipDate = rowTooltipDates.length === rows.length
    && rowTooltipDates.every(date => date.getTime() === rowTooltipDates[0].getTime())
    ? rowTooltipDates[0]
    : null
  const tooltipAxisValue = sharedRowTooltipDate ?? resolvedAxisValue
  const forceDateFormatting = tooltipAxisValue instanceof Date
    || (typeof tooltipAxisValue === 'number' && Number.isFinite(tooltipAxisValue))
  const defaultFormatter = value => value?.toString?.() ?? ''
  const axisFormatter = forceDateFormatting
    ? () => tooltipDateFormatter(tooltipAxisValue)
    : (axis?.valueFormatter || defaultFormatter)

  return (
    <Box
      sx={{
        p: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        backgroundColor: 'background.paper',
        borderRadius: 1,
        minWidth: 260,
        maxWidth: 380
      }}
    >
      {axisValue !== undefined && (
        <Typography sx={{fontWeight: 'bold'}}>{axisFormatter(tooltipAxisValue ?? axisValue)}</Typography>
      )}
      <Box
        component='ul'
        sx={{
          display: 'flex', flexDirection: 'column', gap: 0.5, listStyle: 'none', m: 0, p: 0
        }}
      >
        {rows.map(row => (
          <Box
            key={row.id}
            component='li'
            sx={{
              display: 'grid',
              gridTemplateColumns: '10px minmax(0, 1fr) auto',
              columnGap: 1,
              rowGap: 0.25,
              alignItems: 'baseline',
              py: 0.5
            }}
          >
            <Box
              aria-hidden='true'
              component='span'
              sx={{
                backgroundColor: row.color, borderRadius: '50%', height: 10, mt: '5px', width: 10
              }}
            />
            <Typography variant='body2' sx={{overflowWrap: 'anywhere'}}>{row.label}</Typography>
            <Typography variant='body2' sx={{fontWeight: 600, whiteSpace: 'nowrap'}}>{row.value}</Typography>
            {!sharedNature && row.nature && (
              <Typography color='text.secondary' sx={{fontSize: 12, gridColumn: '2 / -1'}}>
                {row.natureLabel ? `${row.natureLabel} : ` : ''}{row.nature}
              </Typography>
            )}
            {row.detail && (
              <Typography color='text.secondary' sx={{fontSize: 12, gridColumn: '2 / -1'}}>{row.detail}</Typography>
            )}
            {row.syntheticLabel && (
              <Typography color='text.secondary' sx={{fontSize: 12, gridColumn: '2 / -1'}}>{row.syntheticLabel}</Typography>
            )}
            {row.alert && (
              <Box sx={{gridColumn: '2 / -1'}}><CompactAlert alertType='error' label={row.alert} /></Box>
            )}
          </Box>
        ))}
      </Box>
      {sharedNature && (
        <Box
          sx={{
            borderTop: '1px solid', borderColor: 'divider', display: 'flex', gap: 1, justifyContent: 'space-between', pt: 1
          }}
        >
          <Typography color='text.secondary' sx={{fontSize: 12}}>{sharedNatureLabel}</Typography>
          <Typography sx={{fontSize: 12, fontWeight: 500, textAlign: 'right'}}>{sharedNature}</Typography>
        </Box>
      )}
    </Box>
  )
}

/**
 * SVG overlay component to render metadata annotations on the chart
 * Displays interactive circles for data points with metadata
 * Annotations are pre-filtered to only include those for configured axes
 * Point colors indicate metadata type:
 * - Red for alerts
 * - Blue for comments
 * - Gray for other metadata
 * @param {Object} props - Component props
 * @param {Array} props.annotations - Array of annotation objects with position and metadata
 * @param {Function} props.getXAxisValue - Project a real date to the configured X-axis value
 * @param {Function} [props.onPointClick] - Callback when an annotation is clicked
 * @returns {JSX.Element|null} SVG group with annotations or null if no annotations
 */
const ChartAnnotations = ({annotations, getXAxisValue, onPointClick}) => {
  const drawingArea = useDrawingArea()
  const xScale = useXScale(X_AXIS_ID)

  // Always call hooks unconditionally (React rules requirement)
  // Since annotations are pre-filtered, we know these axes exist
  const yLeftScale = useYScale(AXIS_LEFT_ID)
  const yRightScale = useYScale(AXIS_RIGHT_ID)

  const yScaleByAxis = {
    [AXIS_LEFT_ID]: yLeftScale,
    [AXIS_RIGHT_ID]: yRightScale
  }

  if (annotations.length === 0 || !drawingArea || !xScale) {
    return null
  }

  /**
   * Determines the fill color of the annotation point based on metadata
   * @param {Object} meta - Metadata object
   * @returns {string} Color code for the point fill
   */
  const getPointFillColor = meta => {
    if (meta?.alert) {
      return '#dc2626' // Red for alerts
    }

    if (meta?.comment) {
      return '#2563eb' // Blue for comments
    }

    return '#6b7280' // Gray for other metadata
  }

  /**
   * Choose a shape for the annotation marker based on metadata.
   * Comments or alerts use a square to differentiate from segment markers (circles).
   */
  const getPointShape = meta => (meta?.comment || meta?.alert ? 'square' : 'circle')

  return (
    <g>
      {annotations.map(annotation => {
        const yScale = yScaleByAxis[annotation.axisId]
        // Check if axis scale exists and is a function
        // useYScale returns undefined if the axis is not configured
        if (!yScale || typeof yScale !== 'function') {
          return null
        }

        let x
        let y

        // Safely call the scale functions with try-catch for added safety
        try {
          x = xScale(getXAxisValue(annotation.x))
          y = yScale(annotation.y)
        } catch {
          return null
        }

        if (!isPointInDrawingArea({x, y}, drawingArea)) {
          return null
        }

        const handleActivate = () => {
          if (onPointClick) {
            onPointClick(annotation.seriesId, {
              x: annotation.originalPoint.x,
              y: annotation.originalPoint.y,
              meta: annotation.originalPoint.meta
            })
          }
        }

        const pointFillColor = getPointFillColor(annotation.originalPoint.meta)
        const pointShape = getPointShape(annotation.originalPoint.meta)

        return (
          <g
            key={`${annotation.seriesId}-${annotation.index}`}
            className={onPointClick ? 'cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-offset-2 focus:ring-blue-500' : undefined}
            role={onPointClick ? 'button' : 'presentation'}
            tabIndex={onPointClick ? 0 : undefined}
            transform={`translate(${x}, ${y})`}
            onClick={handleActivate}
            onKeyDown={event => {
              if (!onPointClick) {
                return
              }

              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                handleActivate()
              }
            }}
          >
            {pointShape === 'square' ? (
              <>
                <rect x={-6} y={-6} width={12} height={12} fill='var(--app-chart-marker-background, white)' stroke={annotation.color} strokeWidth={2} />
                <rect x={-3} y={-3} width={6} height={6} fill={pointFillColor} />
              </>
            ) : (
              <>
                <circle r={6} fill='var(--app-chart-marker-background, white)' stroke={annotation.color} strokeWidth={2} />
                <circle r={2.5} fill={pointFillColor} />
              </>
            )}
          </g>
        )
      })}
    </g>
  )
}

const ChartBackgroundBands = ({bands}) => {
  const drawingArea = useDrawingArea()
  const yScale = useYScale(AXIS_LEFT_ID)

  if (!drawingArea || !yScale || bands.length === 0) {
    return null
  }

  return (
    <g aria-hidden='true' pointerEvents='none'>
      {bands.map(band => {
        const firstY = yScale(band.minimum)
        const secondY = yScale(band.maximum)
        if (!Number.isFinite(firstY) || !Number.isFinite(secondY)) {
          return null
        }

        const top = Math.max(drawingArea.top, Math.min(firstY, secondY))
        const bottom = Math.min(drawingArea.top + drawingArea.height, Math.max(firstY, secondY))

        return (
          <rect
            key={`${band.minimum}-${band.maximum}`}
            fill={band.color}
            height={Math.max(0, bottom - top)}
            width={drawingArea.width}
            x={drawingArea.left}
            y={top}
          />
        )
      })}
    </g>
  )
}

/**
 * Helper function to create initial visibility state for all series
 * @param {Series[]} series - Array of series
 * @returns {Object} Object mapping series IDs to visibility state (all true by default)
 */
const getInitialVisibility = series => Object.fromEntries(series.map(item => [item.id, true]))

/**
 * Default translation strings (French)
 * @constant
 */
const DEFAULT_TRANSLATIONS = {
  interpolatedPoint: 'Point interpolé',
  noDataAvailable: 'Aucune donnée disponible.',
  decimationWarning: 'Les données ont été décimées pour préserver les performances d\'affichage.',
  chartAriaLabel: 'Graphique séries temporelles'
}

/**
 * TimeSeriesChart Component
 *
 * Displays multiple time series on a single chart with support for:
 * - Dual Y-axes (left and right) for series with different units
 * - Static and dynamic thresholds with conditional coloring
 * - Metadata annotations (comments, tags, alerts)
 * - Interactive tooltips with comprehensive information
 * - Legend toggle to show/hide series
 * - Synthetic points for threshold crossings
 *
 * @component
 * @example
 * ```jsx
 * <TimeSeriesChart
 *   series={[
 *     {
 *       id: 'temperature',
 *       label: 'Température (°C)',
 *       axis: 'left',
 *       color: '#2563eb',
 *       data: [
 *         { x: new Date('2024-01-01'), y: 18.5 },
 *         { x: new Date('2024-01-02'), y: 19.2, meta: { alert: true } }
 *       ],
 *       threshold: 20
 *     },
 *     {
 *       id: 'humidity',
 *       label: 'Humidité (%)',
 *       axis: 'right',
 *       color: '#16a34a',
 *       data: [
 *         { x: new Date('2024-01-01'), y: 65 },
 *         { x: new Date('2024-01-02'), y: 70 }
 *       ],
 *       threshold: [
 *         { x: new Date('2024-01-01'), y: 60 },
 *         { x: new Date('2024-01-02'), y: 68 }
 *       ]
 *     }
 *   ]}
 *   locale="fr-FR"
 *   onPointClick={(seriesId, point) => {
 *     console.log(`Clicked ${seriesId}:`, point)
 *   }}
 *   translations={{
 *     interpolatedPoint: 'Interpolated point',
 *     noDataAvailable: 'No data available.',
 *     decimationWarning: 'Data has been decimated to preserve display performance.',
 *     chartAriaLabel: 'Time series chart'
 *   }}
 * />
 * ```
 *
 * @param {Object} props - Component props
 * @param {Series[]} props.series - Array of series to display. Each series must have id, label, axis, color, and data
 * @param {string} [props.locale='fr-FR'] - Locale for date/number formatting (e.g., 'fr-FR', 'en-US')
 * @param {Function} [props.onPointClick] - Callback when a data point with metadata is clicked: (seriesId, point) => void
 * @param {Object} [props.translations] - Translation strings for UI text
 * @param {string} [props.translations.interpolatedPoint='Point interpolé'] - Label for interpolated points
 * @param {string} [props.translations.noDataAvailable='Aucune donnée disponible.'] - Message when no data is available
 * @param {string} [props.translations.decimationWarning='Les données ont été décimées...'] - Warning message for decimated data
 * @param {string} [props.translations.chartAriaLabel='Graphique séries temporelles'] - ARIA label for the chart
 * @param {boolean} [props.enableThresholds=true] - Enable threshold processing (segmentation, threshold lines)
 * @param {boolean} [props.enableAnnotations=true] - Enable metadata annotations overlay
 * @param {boolean} [props.enableDecimation=true] - Enable automatic data decimation for large datasets
 * @param {number} [props.decimationTarget=DECIMATION_TARGET] - Target number of points after decimation
 * @param {number} [props.maxPointsBeforeDecimation=MAX_POINTS_BEFORE_DECIMATION] - Point count that triggers decimation warning
 * @param {number} [props.height=360] - Chart height in pixels
 * @param {string} [props.tooltipFrequency] - Frequency used to format tooltip dates, when different from the axis frequency
 * @param {Array<{y: number, color?: string}>} [props.referenceLines] - Horizontal reference lines
 * @param {Array<{minimum: number, maximum: number, color: string}>} [props.backgroundBands] - Horizontal background bands on the left axis
 * @param {boolean} [props.allowQuarterlyTicks=true] - Allow T1/Q1-style labels on medium-long ranges
 *
 * @returns {JSX.Element} Rendered time series chart
 */
const TimeSeriesChart = ({
  series,
  locale,
  onPointClick,
  translations = DEFAULT_TRANSLATIONS,
  enableThresholds = true,
  enableAnnotations = true,
  enableDecimation = true,
  decimationTarget = DECIMATION_TARGET,
  maxPointsBeforeDecimation = MAX_POINTS_BEFORE_DECIMATION,
  frequency = null,
  tooltipFrequency = frequency,
  timelineFrequency = frequency,
  timelineRange = null,
  includeZero = true,
  reverseYAxis = false,
  showLegend = true,
  visibilityModel,
  onVisibilityModelChange,
  yAxisLabel = null,
  yAxisMin = null,
  yAxisMax = null,
  referenceLines = [],
  backgroundBands = [],
  allowQuarterlyTicks = true,
  height = CHART_HEIGHT
}) => {
  // Validate that frequency is provided (required for date formatting)
  if (!frequency) {
    throw new Error('TimeSeriesChart: frequency prop is required for proper date formatting')
  }

  const t = {...DEFAULT_TRANSLATIONS, ...translations}
  const theme = useTheme()
  const [internalVisibility, setInternalVisibility] = useState(() => getInitialVisibility(series))
  const visibility = visibilityModel ?? internalVisibility
  const containerRef = useRef(null)
  const [containerWidth, setContainerWidth] = useState(null)
  const [timelineAvailableWidth, setTimelineAvailableWidth] = useState(0)

  useEffect(() => {
    if (visibilityModel === undefined) {
      setInternalVisibility(previous => ({
        ...getInitialVisibility(series),
        ...previous
      }))
    }
  }, [series, visibilityModel])

  useEffect(() => {
    const node = containerRef.current
    if (!node) {
      return
    }

    const updateWidth = () => setContainerWidth(node.clientWidth || 0)
    updateWidth()

    if (typeof ResizeObserver === 'undefined') {
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', updateWidth)
        return () => window.removeEventListener('resize', updateWidth)
      }

      return undefined
    }

    const observer = new ResizeObserver(entries => {
      const entry = entries[0]
      if (entry) {
        setContainerWidth(entry.contentRect.width)
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const chartOptions = useMemo(() => ({
    enableThresholds,
    enableDecimation,
    decimationTarget,
    maxPointsBeforeDecimation,
    timelineFrequency,
    timelineRange,
    includeZero,
    reverseYAxis,
    yAxisLabel,
    yAxisMin,
    yAxisMax,
    visibilityModel: visibility
  }), [enableThresholds, enableDecimation, decimationTarget, maxPointsBeforeDecimation, timelineFrequency, timelineRange, includeZero, reverseYAxis, visibility, yAxisLabel, yAxisMin, yAxisMax])

  const chartModel = useChartModel({
    series,
    locale,
    theme,
    exposeAllMarks: Boolean(onPointClick),
    options: chartOptions
  })

  const xAxisDateFormatter = useMemo(
    () => axisFormatterFactory(locale, chartModel.xAxisDates, frequency),
    [chartModel.xAxisDates, locale, frequency]
  )
  const timelineTicks = useMemo(() => buildTimelineTicks({
    xAxisDates: chartModel.xAxisDates,
    pointBySeries: chartModel.pointBySeries,
    availableWidth: timelineAvailableWidth,
    locale,
    frequency,
    timelineRange,
    allowQuarterlyTicks
  }), [allowQuarterlyTicks, chartModel.pointBySeries, chartModel.xAxisDates, frequency, locale, timelineAvailableWidth, timelineRange])
  const xAxisTimeline = useMemo(() => [buildTimelineXAxis({
    xAxisDates: chartModel.xAxisDates,
    timelineTicks,
    fallbackFormatter: xAxisDateFormatter
  })], [chartModel.xAxisDates, timelineTicks, xAxisDateFormatter])
  const getXAxisValue = useCallback(
    value => getTimelineAxisValue(value, timelineTicks.axisMode),
    [timelineTicks.axisMode]
  )

  const yAxis = useMemo(() => chartModel.yAxis, [chartModel.yAxis])

  const getTooltipXAxisDate = useCallback((axisValue, dataIndex) => {
    const hasValidIndex = typeof dataIndex === 'number'
      && dataIndex >= 0
      && dataIndex < chartModel.xAxisDates.length
    if (hasValidIndex) {
      return chartModel.xAxisDates[dataIndex]
    }

    if (axisValue instanceof Date) {
      return axisValue
    }

    if (timelineTicks.axisMode === 'calendar') {
      return calendarCoordinateToDate(Number(axisValue))
    }

    if (Number.isInteger(axisValue)
      && axisValue >= 0
      && axisValue < chartModel.xAxisDates.length) {
      return chartModel.xAxisDates[axisValue]
    }

    if (typeof axisValue === 'number' && Number.isFinite(axisValue)) {
      return new Date(axisValue)
    }

    const numericValue = Number(axisValue)
    if (Number.isInteger(numericValue)
      && numericValue >= 0
      && numericValue < chartModel.xAxisDates.length) {
      return chartModel.xAxisDates[numericValue]
    }

    return null
  }, [chartModel.xAxisDates, timelineTicks.axisMode])

  const handleLegendClick = useCallback((event, item) => {
    event.preventDefault()
    const nextVisibility = {
      ...visibility,
      [item.seriesId]: visibility[item.seriesId] === false
    }

    if (visibilityModel === undefined) {
      setInternalVisibility(nextVisibility)
    }

    onVisibilityModelChange?.(nextVisibility)
  }, [onVisibilityModelChange, visibility, visibilityModel])

  const filteredSegments = useMemo(
    () => chartModel.segmentSeries.filter(segment => visibility[segment.originalId] !== false),
    [chartModel.segmentSeries, visibility]
  )

  const filteredThresholds = useMemo(
    () => chartModel.dynamicThresholdSeries.filter(threshold => visibility[threshold.originalId] !== false),
    [chartModel.dynamicThresholdSeries, visibility]
  )

  const resolveSeriesColor = useCallback(
    (originalId, baseColor) => (visibility[originalId] === false ? theme.palette.grey[400] : baseColor),
    [visibility, theme.palette.grey]
  )

  const {composedSeries} = useMemo(() => buildComposedSeries({
    stubSeries: chartModel.stubSeries,
    segmentSeries: filteredSegments,
    dynamicThresholdSeries: filteredThresholds,
    resolveSeriesColor
  }), [
    chartModel.stubSeries,
    filteredSegments,
    filteredThresholds,
    resolveSeriesColor
  ])

  const annotations = useMemo(() => {
    if (!enableAnnotations) {
      return []
    }

    const allAnnotations = buildAnnotations({
      pointBySeries: chartModel.pointBySeries,
      metaBySeries: chartModel.metaBySeries,
      visibility,
      theme
    })

    // Filter annotations to only keep those whose axis is configured
    // This prevents errors when rendering annotations for non-existent axes
    const configuredAxisIds = new Set(yAxis.map(axis => axis.id))
    return allAnnotations.filter(annotation => configuredAxisIds.has(annotation.axisId))
  }, [chartModel.pointBySeries, chartModel.metaBySeries, visibility, theme, yAxis, enableAnnotations])

  const seriesElementStyles = useMemo(() => buildSeriesElementStyles({
    composedSeries,
    dynamicThresholdSeries: chartModel.dynamicThresholdSeries
  }), [chartModel.dynamicThresholdSeries, composedSeries])

  const leftAxis = useMemo(
    () => yAxis.find(item => item.position === 'left' && item.hasData) ?? null,
    [yAxis]
  )
  const rightAxis = useMemo(
    () => yAxis.find(item => item.position === 'right' && item.hasData) ?? null,
    [yAxis]
  )
  // An empty side still needs room for the first/last centered date label.
  const chartMargin = useMemo(() => ({
    ...CHART_MARGIN,
    ...(leftAxis && {left: 12}),
    ...(rightAxis && {right: 12})
  }), [leftAxis, rightAxis])

  const getPointMeta = useCallback((seriesId, index) => chartModel.metaBySeries.get(seriesId)?.[index] ?? null, [chartModel.metaBySeries])

  const getSegmentOrigin = useCallback((seriesId, index) => chartModel.pointBySeries.get(seriesId)?.[index] ?? null, [chartModel.pointBySeries])

  const handleMarkClick = useCallback((event, item) => {
    if (!onPointClick) {
      return
    }

    const originalId = chartModel.segmentToOriginal.get(item.seriesId) ?? item.seriesId
    const point = chartModel.pointBySeries.get(originalId)?.[item.dataIndex]
    if (!point || point.synthetic) {
      return
    }

    onPointClick(originalId, {
      x: point.x,
      y: point.y,
      meta: point.meta
    })
  }, [chartModel.pointBySeries, chartModel.segmentToOriginal, onPointClick])

  if (chartModel.xAxisDates.length === 0) {
    return (
      <div className='p-6 border rounded-md bg-gray-50 text-gray-700 text-sm'>{t.noDataAvailable}</div>
    )
  }

  return (
    <div className='flex flex-col gap-3'>
      <div ref={containerRef} className='w-full'>
        {containerWidth ? (
          <div role='figure' aria-label={t.chartAriaLabel}>
            <ChartsDataProvider
              width={containerWidth}
              height={height}
              series={composedSeries}
              xAxis={xAxisTimeline}
              yAxis={yAxis}
              margin={chartMargin}
            >
              <ChartWidthObserver onWidthChange={setTimelineAvailableWidth} />
              <div style={{position: 'relative', height}}>
                <ChartsSurface sx={seriesElementStyles}>
                  <ChartBackgroundBands bands={backgroundBands} />
                  <ChartsGrid horizontal vertical />
                  <ChartsXAxis axisId={X_AXIS_ID} />
                  {leftAxis && <ChartsYAxis axisId={leftAxis.id} />}
                  {rightAxis && <ChartsYAxis axisId={rightAxis.id} />}
                  <ChartsAxisHighlight x='line' y='line' />
                  <AreaPlot />
                  <LinePlot />
                  <MarkPlot
                    slotProps={{
                      mark: {
                        shape: 'circle'
                      }
                    }}
                    onItemClick={handleMarkClick}
                  />
                  {chartModel.staticThresholds.map(threshold => (
                    <ChartsReferenceLine
                      key={`${threshold.axisId}-${threshold.value}`}
                      y={threshold.value}
                      yAxisId={threshold.axisId}
                      lineStyle={{stroke: threshold.color, strokeDasharray: '4 4'}}
                    />
                  ))}
                  {referenceLines.map(referenceLine => (
                    <ChartsReferenceLine
                      key={`reference-${referenceLine.y}`}
                      y={referenceLine.y}
                      yAxisId={AXIS_LEFT_ID}
                      lineStyle={{
                        stroke: referenceLine.color || theme.palette.grey[400],
                        strokeDasharray: '4 4'
                      }}
                    />
                  ))}
                  {annotations.length > 0 && (
                    <ChartAnnotations
                      annotations={annotations}
                      getXAxisValue={getXAxisValue}
                      onPointClick={onPointClick}
                    />
                  )}
                </ChartsSurface>
                {showLegend && (
                  <ChartsLegend
                    direction='horizontal'
                    sx={{
                      position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)', justifyContent: 'center', width: '100%'
                    }}
                    onItemClick={handleLegendClick}
                  />
                )}
                <TimeSeriesTooltip
                  series={composedSeries}
                  getPointMeta={getPointMeta}
                  getSegmentOrigin={getSegmentOrigin}
                  getXAxisDate={getTooltipXAxisDate}
                  translations={t}
                  locale={locale}
                  frequency={tooltipFrequency}
                />
              </div>
            </ChartsDataProvider>
          </div>
        ) : (
          <Box sx={{height}} />
        )}
      </div>

      {chartModel.didDecimate && (
        <div className='text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-sm px-3 py-2 gap-2 inline-flex items-center'>
          <span aria-hidden className={fr.cx('fr-icon-warning-line')} />
          {t.decimationWarning}
        </div>
      )}
    </div>
  )
}

export {DEFAULT_TRANSLATIONS}
export default TimeSeriesChart
