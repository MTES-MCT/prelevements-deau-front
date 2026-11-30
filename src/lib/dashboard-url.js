const FILTER_KEYS = ['zoneId', 'zones', 'periodType', 'period', 'year', 'origin', 'flowType', 'waterBodyTypes', 'waterBodyType']

export function readLegacyDashboardHash(location) {
  if (!location.hash.startsWith('#dashboard?')) return null
  const query = new URLSearchParams(location.search)
  // A query URL is authoritative; resource controls may still use the fragment.
  if (FILTER_KEYS.some(key => query.has(key))) return null
  const hash = new URLSearchParams(location.hash.slice('#dashboard?'.length))
  return FILTER_KEYS.some(key => hash.has(key)) ? location.hash : null
}

export function buildDashboardLocation(location, {period, periodType, origin, flowType, waterBodyTypes, year, zoneCodes}) {
  const query = new URLSearchParams(location.search)
  for (const key of FILTER_KEYS) query.delete(key)
  if (zoneCodes?.length) query.set('zones', zoneCodes.join(','))
  if (periodType) query.set('periodType', periodType)
  if (period) query.set('period', period)
  if (year) query.set('year', String(year))
  if (origin) query.set('origin', origin)
  if (flowType) query.set('flowType', flowType)
  if (!origin && Array.isArray(waterBodyTypes)) query.set('waterBodyTypes', waterBodyTypes.length ? waterBodyTypes.join(',') : '__none__')
  let hash = location.hash
  if (hash.startsWith('#dashboard?')) {
    const parameters = new URLSearchParams(hash.slice('#dashboard?'.length))
    for (const key of FILTER_KEYS) parameters.delete(key)
    hash = parameters.size ? `#dashboard?${parameters}` : ''
  }
  return `${location.pathname}${query.size ? `?${query}` : ''}${hash}`
}

export function removeDashboardZoneFromLocation(location) {
  const query = new URLSearchParams(location.search)
  query.delete('zoneId')
  query.delete('zones')
  let hash = location.hash
  if (hash.startsWith('#dashboard?')) {
    const parameters = new URLSearchParams(hash.slice('#dashboard?'.length))
    parameters.delete('zoneId')
    parameters.delete('zones')
    hash = parameters.size ? `#dashboard?${parameters}` : ''
  }
  return `${location.pathname}${query.size ? `?${query}` : ''}${hash}`
}
