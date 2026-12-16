import {formatMeasurementValue} from './measurement-format.js'
import {formatNumber} from '../utils/number.js'

export function getDeclarationVolumeLabel(source, separator = ' · ') {
  const {nativeTemporal, totalWaterVolumeWithdrawn, totalWaterVolumeDischarged} = source?.metadata ?? {}
  const formatVolume = value => nativeTemporal ? formatMeasurementValue(value, 'volume', 'm³') : formatNumber(value)
  const labels = []

  if (typeof totalWaterVolumeWithdrawn === 'number' && totalWaterVolumeWithdrawn > 0) {
    labels.push(`${formatVolume(totalWaterVolumeWithdrawn)} m³ prélevés`)
  }
  if (typeof totalWaterVolumeDischarged === 'number' && totalWaterVolumeDischarged > 0) {
    labels.push(`${formatVolume(totalWaterVolumeDischarged)} m³ rejetés`)
  }
  return labels.join(separator)
}
