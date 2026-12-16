import {
  FALLBACK_PARAMETER_COLOR,
  getParameterFlowColor,
  PARAMETER_COLOR_MAP
} from '@/components/PrelevementsSeriesExplorer/constants/colors.js'
import {POINT_FLOW_TYPES} from '@/lib/point-flow-types.js'
import {normalizeString} from '@/utils/string.js'

export function getNativeSeriesLabel(chunk) {
  const {nativeTemporal, parameter, unit, associatedPoints} = chunk.metadata ?? {}
  if (!nativeTemporal) return null

  const flow = chunk.flowType ?? chunk.pointPrelevement?.flowType
  let name = typeof parameter === 'string' ? parameter.trim() : ''
  if (name === 'volume' || name === 'débit') {
    if (flow === POINT_FLOW_TYPES.PRELEVEMENT) name += ' prélevé'
    if (flow === POINT_FLOW_TYPES.REJET) name += ' rejeté'
  }
  if (name !== 'pH') name = name.charAt(0).toUpperCase() + name.slice(1)

  const shared = Array.isArray(associatedPoints)
    ? associatedPoints.filter(point => typeof point === 'string' && point.trim())
    : []
  return {
    label: name && unit ? `${name} (${unit})` : name,
    color: getParameterFlowColor(parameter, flow) ?? PARAMETER_COLOR_MAP.get(normalizeString(name)) ?? FALLBACK_PARAMETER_COLOR,
    sharedLabel: shared.length ? `Suivi commun avec ${shared.join(' · ')}` : ''
  }
}

const NativeSeriesLabel = ({series}) => {
  if (!series) return null
  return (
    <>
      {series.label && (
        <div className='flex items-center gap-1.5 break-words text-sm font-medium text-gray-900'>
          <span aria-hidden='true' className='h-2.5 w-2.5 shrink-0 rounded-full' style={{backgroundColor: series.color}} />
          {series.label}
        </div>
      )}
      {series.sharedLabel && <div className='break-words text-sm text-gray-700'>{series.sharedLabel}</div>}
    </>
  )
}

export default NativeSeriesLabel
