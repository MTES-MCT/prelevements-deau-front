import originLabels from './point-origins.json' with {type: 'json'}

export const POINT_KINDS = Object.freeze({
  PHYSIQUE: 'PHYSIQUE',
  FICTIF: 'FICTIF'
})

export const pointKindLabels = Object.freeze({
  [POINT_KINDS.PHYSIQUE]: 'Physique',
  [POINT_KINDS.FICTIF]: 'Fictif'
})

export const pointKindOptions = Object.entries(pointKindLabels).map(([value, label]) => ({
  value,
  label
}))

export const pointOriginLabels = Object.freeze(originLabels)

const historicalOrigins = new Set(['NAPPE', 'NAPPE_ACCOMPAGNEMENT'])
const nationalOriginOptions = Object.entries(pointOriginLabels)
  .filter(([value]) => !historicalOrigins.has(value))
  .map(([value, label]) => ({value, label}))

export function getPointOriginOptions(currentOrigin) {
  if (historicalOrigins.has(currentOrigin)) {
    return [...nationalOriginOptions, {value: currentOrigin, label: pointOriginLabels[currentOrigin]}]
  }

  return nationalOriginOptions
}

export const pointWithdrawalTypeLabels = Object.freeze({
  LITTORAL: 'Littoral',
  CONTINENTAL: 'Continental',
  SOUTERRAIN: 'Souterrain',
  STOCKAGE: 'Stockage'
})

export const pointWithdrawalTypeOptions = Object.entries(pointWithdrawalTypeLabels)
  .map(([value, label]) => ({value, label}))
