import {isIndexMetricType, isVolumeMetricType} from './declaration-index-readings.js'
import {measurementUnit} from './file-measurements.js'
import {formatMeasurementValue, getMeasurementPrecision} from './measurement-format.js'
import {POINT_FLOW_TYPES} from './point-flow-types.js'

const fallbackFormat = new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 2})

export function getNativeSeriesSummary({metadata, nativeStats, _count, flowType, pointPrelevement}) {
  if (!metadata?.nativeTemporal || _count?.chunkValues === 0) return ''

  const {parameter} = metadata
  if (isVolumeMetricType(parameter) && _count?.chunkValues > 0 && metadata.totalWaterVolume === 0) {
    const flow = flowType ?? pointPrelevement?.flowType
    if (flow === POINT_FLOW_TYPES.PRELEVEMENT) return '0\u00a0m³ prélevés'
    if (flow === POINT_FLOW_TYPES.REJET) return '0\u00a0m³ rejetés'
  }
  if (!nativeStats) return ''
  const {first, last, avg, min, max} = nativeStats
  const unit = measurementUnit(metadata)
  const suffix = unit ? `\u00a0${unit}` : ''
  const index = isIndexMetricType(parameter)
  // Limit derived statistics (not raw measurements) when no precision is specified.
  const useFallback = !index && getMeasurementPrecision(parameter, unit) === undefined
  const format = value => (useFallback ? fallbackFormat.format(value) : formatMeasurementValue(value, parameter, unit)) + suffix
  if (index) {
    if (![first, last].every(Number.isFinite)) return ''
    if (_count?.chunkValues === 1) return `Index relevé\u00a0${format(first)}`
    return `Premier index\u00a0${format(first)} · Dernier index\u00a0${format(last)}`
  }

  if (![avg, min, max].every(Number.isFinite)) return ''
  if (_count?.chunkValues === 1) return `Valeur\u00a0${format(avg)}`
  return `Moyenne\u00a0${format(avg)} · Min.\u00a0${format(min)} · Max.\u00a0${format(max)}`
}
