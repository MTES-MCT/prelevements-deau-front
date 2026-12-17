import {
  FALLBACK_PARAMETER_COLOR,
  getParameterFlowColor,
  PARAMETER_COLOR_MAP
} from '@/components/PrelevementsSeriesExplorer/constants/colors.js'
import {POINT_FLOW_TYPES} from '@/lib/point-flow-types.js'
import {fileParameterFlow, measurementUnit} from '@/lib/file-measurements.js'
import {formatMeasurementValue} from '@/lib/measurement-format.js'
import {normalizeString} from '@/utils/string.js'

function parameterLabel(parameter, flow) {
  let name = typeof parameter === 'string' ? parameter.trim() : ''
  if (name === 'volume' || name === 'débit') {
    if (flow === POINT_FLOW_TYPES.PRELEVEMENT) name += ' prélevé'
    if (flow === POINT_FLOW_TYPES.REJET) name += ' rejeté'
  }
  if (name === 'index') {
    if (flow === POINT_FLOW_TYPES.PRELEVEMENT) name = 'Index de prélèvement'
    if (flow === POINT_FLOW_TYPES.REJET) name = 'Index de rejet'
  }
  if (name !== 'pH') name = name.charAt(0).toUpperCase() + name.slice(1)
  const color = getParameterFlowColor(parameter, flow) ?? PARAMETER_COLOR_MAP.get(normalizeString(name)) ?? FALLBACK_PARAMETER_COLOR
  return {name, color}
}

export function getNativeSeriesLabel(chunk) {
  const {nativeTemporal, parameter, associatedPoints} = chunk.metadata ?? {}
  const flow = chunk.flowType ?? chunk.pointPrelevement?.flowType
  if (!nativeTemporal && !chunk.displayId) return null
  const {name, color} = parameterLabel(parameter, flow)
  const unit = measurementUnit(chunk.metadata)
  const {detailPointSuivi, profondeur} = chunk.nativeColumn ?? chunk.metadata
  const shared = Array.isArray(associatedPoints)
    ? associatedPoints.filter(point => typeof point === 'string' && point.trim())
    : []
  return {
    label: name && unit ? `${name} (${unit})` : name,
    unit,
    detail: [detailPointSuivi, profondeur != null && String(profondeur).trim() ? `Profondeur ${profondeur} m` : null].filter(Boolean).join(' · '),
    color,
    sharedLabel: shared.length ? `Suivi commun avec ${shared.join(' · ')}` : ''
  }
}

const priority = new Map(['Volume prélevé', 'Volume rejeté', 'Index', 'Index de prélèvement', 'Index de rejet', 'Débit prélevé', 'Débit rejeté', 'Débit réservé', 'Débit restitué']
  .map((label, index) => [label, index]))

export function NativeParameters({parameters, source, declarationType, compact = false}) {
  const labels = new Map()
  for (const item of parameters ?? []) {
    const {parameter} = item
    const flowType = fileParameterFlow(parameter, item.flowType, declarationType)
    const {name, color} = parameterLabel(parameter, flowType)
    const unit = measurementUnit(item)
    if (name) labels.set([name, unit].join('|'), {name, color, unit, parameter, flowType})
  }
  if (!labels.size) return null
  const sorted = [...labels.values()].sort((a, b) =>
    (priority.get(a.name) ?? 99) - (priority.get(b.name) ?? 99) || a.name.localeCompare(b.name, 'fr'))
  const single = sorted.length === 1 ? sorted[0] : null
  const total = single?.parameter === 'volume' && single.unit === 'm³' && single.flowType && parameters.every(item => item.flowType)
    ? source?.metadata?.[single.flowType === POINT_FLOW_TYPES.REJET ? 'totalWaterVolumeDischarged' : 'totalWaterVolumeWithdrawn']
    : null
  return (
    <div className={compact ? 'mt-2' : 'border-t border-gray-100 pt-4'}>
      {!compact && <h2 className='fr-text--xs fr-mb-2v font-semibold uppercase text-gray-500'>Paramètres déclarés</h2>}
      <ul aria-label='Paramètres déclarés' className={`fr-raw-list flex flex-wrap items-center gap-y-1 text-gray-700 ${compact ? 'gap-x-3 text-xs' : 'gap-x-4 text-sm'}`}>
        {sorted.map(({name, color, unit}) => (
          <li key={name + '|' + unit} className='flex min-w-0 items-center gap-1.5'>
            <span className='h-2 w-2 shrink-0 rounded-full' aria-hidden='true' style={{backgroundColor: color}} />
            <span>{name}{Number.isFinite(total)
              ? <> · <strong className='whitespace-nowrap'>{formatMeasurementValue(total, 'volume', unit)} {unit}</strong></>
              : unit && <span className='whitespace-nowrap text-gray-600'> ({unit})</span>}</span>
          </li>
        ))}
      </ul>
    </div>
  )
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
      {series.detail && <div className='text-sm text-gray-700'>{series.detail}</div>}
      {series.sharedLabel && <div className='break-words text-sm text-gray-700'>{series.sharedLabel}</div>}
    </>
  )
}

export default NativeSeriesLabel
