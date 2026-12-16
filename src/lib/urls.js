export function getDeclarationsURL() {
  return '/declarations'
}

export function getDeclarationURL(sourceId) {
  return `/declarations/${sourceId}`
}

export function getDeclarantsURL() {
  return '/declarants'
}

export function getDeclarantId(declarant) {
  return declarant?.userId || declarant?.id || declarant?.user?.id
}

export function getDeclarantURL(declarant) {
  return `/declarants/${getDeclarantId(declarant)}`
}

export function getPreleveursURL() {
  return '/preleveurs'
}

export function getPreleveurURL(declarant) {
  return `/preleveurs/${getDeclarantId(declarant)}`
}

export function getPointsPrelevementURL() {
  return '/points-prelevement'
}

export function getMyDeclarationsURL() {
  return '/mes-declarations'
}

export function getMyDeclarationURL(declaration) {
  return `/mes-declarations/${declaration.id}`
}

export function getMyDeclarationSubmissionSuccessURL(declaration) {
  return `${getMyDeclarationURL(declaration)}?submitted=1`
}

export function getMyTelemetrySourceURL(source) {
  return `/mes-declarations/sources/${source.id}`
}

export function getPointPrelevementURL(point, {edit = false, searchParams = {}} = {}) {
  const pathname = `/points-prelevement/${point.id}${edit ? '/edit' : ''}`
  const query = new URLSearchParams()
  for (const [key, values] of Object.entries(searchParams)) {
    for (const value of Array.isArray(values) ? values : [values]) {
      if (value !== undefined) query.append(key, value)
    }
  }
  return query.size ? `${pathname}?${query}` : pathname
}

const missingPointsPath = '/tableau-de-bord/points-sans-declaration'
const missingPointFilters = new Set(['zoneId', 'zones', 'periodType', 'period', 'q', 'usageId', 'page', 'pageSize'])

export function getMissingPointsReturnURL(value) {
  if (value === missingPointsPath) return missingPointsPath
  const prefix = missingPointsPath + '?'
  if (typeof value !== 'string' || !value.startsWith(prefix)) return null

  const filters = new URLSearchParams()
  for (const [key, val] of new URLSearchParams(value.slice(prefix.length))) {
    if (missingPointFilters.has(key)) filters.set(key, val)
  }
  return filters.size ? `${missingPointsPath}?${filters}` : missingPointsPath
}

export function getNewExploitationURL(params) {
  const url = '/exploitations/new'
  if (params) {
    const query = new URLSearchParams(params).toString()
    return `${url}?${query}`
  }

  return url
}
