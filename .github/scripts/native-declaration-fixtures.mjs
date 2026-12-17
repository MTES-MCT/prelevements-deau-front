// Synthetic values only; no database or outbound requests.
export const nativeIds = {source: '16161616-1616-4616-8616-161616161601', declaration: '16161616-1616-4616-8616-161616161602'}
export const isNativeDeclarationFixture = (authorization = '') => authorization.startsWith('Bearer browser-test-native-declaration-')
const verifications = new Map()
const requests = new Map()
const mapRequests = new Map()
export const nativeReadingScenarios = [
  {name: 'summer-midnight', day: '2026-08-01', instant: '2026-07-31T20:00:00.000Z', dateLabel: '01/08/2026', exactLabel: '01/08/2026 00:00:00'},
  {name: 'winter-midnight', day: '2026-01-01', instant: '2025-12-31T20:00:00.000Z', dateLabel: '01/01/2026', exactLabel: '01/01/2026 00:00:00'},
  {name: 'summer-time', day: '2026-08-01', instant: '2026-08-01T00:01:23.000Z', dateLabel: '01/08/2026', exactLabel: '01/08/2026 04:01:23'},
  {name: 'winter-time', day: '2026-01-01', instant: '2026-01-01T00:01:23.000Z', dateLabel: '01/01/2026', exactLabel: '01/01/2026 04:01:23'}
]

const monthlyVolume = {
  value: '0', unit: 'm³', remark: 'Volume du mois',
  periodStart: '2025-12-31T20:00:00.000Z', periodEnd: '2026-01-31T20:00:00.000Z'
}

function nativeValues(chunk) {
  if (chunk.singleMeasurement) return [chunk.singleMeasurement]
  const volume = chunk.metadata.parameter === 'volume'
  return Array.from({length: chunk._count.chunkValues}, (_, i) => {
    const start = Date.UTC(2026, 0, 1, 0, 1, 23) + i * 3600000
    return volume
      ? {id: `volume-${i}`, periodStart: new Date(Date.UTC(2026, i, 0, 20)).toISOString(),
        periodEnd: new Date(Date.UTC(2026, i + 1, 0, 20)).toISOString(), value: i ? '42' : '0.123456789012345', unit: 'm³'}
      : {id: `temperature-${i}`, periodStart: new Date(start).toISOString(), periodEnd: new Date(start).toISOString(),
        value: i === 50 ? '999.000000000000001' : String(22 + Math.sin(i / 3)), unit: 'degrés Celsius', remark: 'Mesure originale'}
  })
}

export async function handleNativeDeclarationFixture(request, send) {
  const authorization = request.headers.authorization
  if (!isNativeDeclarationFixture(authorization)) return false
  const {pathname, searchParams} = new URL(request.url, 'http://127.0.0.1:3431')
  const respond = data => {send(200, data); return true}
  const role = authorization.includes('-ADMIN-') ? 'ADMIN' : authorization.includes('-DECLARANT-') ? 'DECLARANT' : 'INSTRUCTOR'
  const readingScenario = nativeReadingScenarios.find(scenario => authorization.includes(`-reading-${scenario.name}-`))
  if (!requests.has(authorization)) requests.set(authorization, [])
  if (!mapRequests.has(authorization)) mapRequests.set(authorization, [])
  if (pathname === '/api/__native-values-requests') return respond(requests.get(authorization))
  if (pathname === '/api/__native-map-requests') return respond(mapRequests.get(authorization))
  if (pathname === '/info' || pathname === '/api/info') return respond({role, declarantRole: 'PRELEVEUR', permissions: ['declaration.list', 'declaration.read'], user: {id: 'synthetic-user', email: 'native@example.test'}, expiresAt: new Date(Date.now() + 3600000).toISOString()})
  const declaration = {id: nativeIds.declaration, code: 'REUN01', type: 'aep-zre', dataSourceType: 'SPREADSHEET', processingStatus: 'COMPLETED', createdAt: '2026-10-19T12:00:00.000Z', declarant: {id: 'synthetic-user', socialReason: 'Régie synthétique'}, files: []}
  const source = {id: nativeIds.source, type: 'DECLARATION', status: 'COMPLETED', globalInstructionStatus: 'VALIDATED', metadata: {nativeTemporal: true},
    chunks: ['volume', 'température'].map((parameter, index) => ({id: `native-${index}`, instructionStatus: 'AUTOMATICALLY_VALIDATED', canReconcile: false,
      pointPrelevementId: 'synthetic-point', pointPrelevement: {id: 'synthetic-point', name: 'Forage synthétique', flowType: 'PRELEVEMENT'},
      metadata: {nativeTemporal: true, parameter, frequency: index ? 'instant' : '1 month', unit: index ? 'degrés Celsius' : 'm³'}, minDate: '2026-01-01', maxDate: '2026-01-31', _count: {chunkValues: index ? 51 : 1}, chunkValues: []}))}
  source.chunks[0].singleMeasurement = monthlyVolume
  if (authorization.includes('-no-values-')) {
    source.chunks = [{...source.chunks[1], _count: {chunkValues: 0}}]
  }
  if (authorization.includes('-periods-')) {
    declaration.type = 'template-file'
    declaration.files = [{id: 'file', filename: 'Périodes.xlsx'}]
    source.metadata = {}
    source.chunks = [{...source.chunks[0], metadata: {provider: 'template_file'}, singleMeasurement: null,
      _count: {chunkValues: 2}, chunkValues: [0, 1].map(i => ({
        id: 'volume-' + i, value: i ? '925000.3' : '0', unit: 'm³', metricTypeCode: 'volume', valueKind: 'DECLARED',
        periodStart: i ? '2026-01-10T00:00:00Z' : '2026-01-01T00:00:00Z',
        periodEnd: i ? '2026-01-31T00:00:00Z' : '2026-01-09T00:00:00Z'
      }))}]
  }
  if (authorization.includes('-verification-')) {
    source.metadata.provenance = 'DN'
    if (authorization.includes('-empty-')) {
      source.chunks = []
      source.globalInstructionStatus = 'TO_INSTRUCT'
    }
    declaration.files = [{id: 'file', filename: 'Historique.xlsx', validationReport: {version: '2.0.0', historical: true, total: 170, errors: [
      {severity: 'warning', code: 'DUPLICATE', sheet: 'Janvier', cell: 'B6', row: 6, count: 18, message: 'Date en double (18 occurrences, première indiquée)'},
      {severity: 'error', code: 'DATE', sheet: 'Mars', cell: 'B7', row: 7, count: 152, message: 'Date invalide (152 occurrences, première indiquée)'}
    ]}}]
    if (!verifications.has(authorization)) {
      verifications.set(authorization, {verificationStatus: 'A_CLARIFIER', verificationRevision: 1, verificationEvents: [
        {id: 'initial', action: 'IMPORT', status: 'A_CLARIFIER', occurredAt: '2026-10-19T13:00:00Z', author: 'Agent synthétique', origin: 'DN'}
      ]})
    }
    const verification = verifications.get(authorization)
    declaration.verificationStatus = verification.verificationStatus
    if (role !== 'DECLARANT') {
      Object.assign(declaration, verification, {canVerify: !authorization.includes('-observer-')})
    }
    if (pathname === `/api/declarations/${nativeIds.declaration}/verification` && request.method === 'POST') {
      if (!declaration.canVerify) {send(403, {message: 'Accès interdit'}); return true}
      const {revision, note, action} = await new Response(request).json()
      if (revision !== verification.verificationRevision) {send(409, {message: 'Vérification modifiée'}); return true}
      const previousStatus = verification.verificationStatus
      const status = {CLARIFY: 'A_CLARIFIER', VERIFY: 'VERIFIE', UNDO: 'A_CLARIFIER', NOTE: previousStatus}[action]
      verification.verificationStatus = status
      verification.verificationRevision++
      verification.verificationEvents.unshift({id: String(revision), action, note, status, previousStatus,
        occurredAt: '2026-10-20T14:00:00Z', author: 'Agent PE', origin: 'PE'})
      return respond({success: true, data: verification})
    }
    if (pathname === '/api/sources/me' && searchParams.has('verificationStatuses') && !searchParams.get('verificationStatuses').split(',').includes(declaration.verificationStatus)) {
      return respond({success: true, data: {items: [], pagination: {page: 1, pageSize: 25, total: 0}}})
    }
  }
  if (authorization.includes('-reset-')) {
    declaration.verificationStatus = 'NON_VERIFIE'
    if (role !== 'DECLARANT') {
      declaration.verificationEvents = [{id: 'reset', status: 'NON_VERIFIE', action: 'RESET', occurredAt: '2026-10-19T13:00:00Z'}]
    }
  }
  if (readingScenario) {
    source.chunks = [{...source.chunks[0], minDate: `${readingScenario.day}T00:00:00.000Z`, maxDate: `${readingScenario.day}T00:00:00.000Z`,
      singleMeasurement: {value: '1234', periodStart: readingScenario.instant, periodEnd: readingScenario.instant, unit: 'm³'},
      metadata: {nativeTemporal: true, parameter: 'index', frequency: 'instant', unit: 'm³'}, _count: {chunkValues: 1}}]
  }
  if (authorization.includes('-historical-replay-') || authorization.includes('-ordinary-replay-')) {
    declaration.files = [{id: 'synthetic-file', filename: 'Mesures.xlsx', url: 'https://127.0.0.1:3443/synthetic-file.xlsx'}]
    if (authorization.includes('-historical-replay-')) Object.assign(source.metadata, {provenance: 'DN', historicalAccepted: true})
  }
  if (authorization.includes('-association-warning-')) {
    for (const chunk of source.chunks) {
      chunk.instructionStatus = 'PENDING'
      chunk.exploitationId = null
      chunk.parsingInfo = {issues: [{code: 'EXPLOITATION_PERIOD_NOT_COVERED', severity: 'warning'}]}
    }
    source.chunks[1].instructionStatus = 'REJECTED'
    source.chunks[1].parsingInfo.issues.push({code: 'OVERLAPPING_SERIES', severity: 'error'})
  }
  if (authorization.includes('-readonly-map-')) {
    declaration.files = ['Janvier.xlsx', 'Complément.xlsx'].map(filename => ({id: filename, filename}))
    source.chunks[0].metadata.associatedPoints = ['12 | Source partagée']
    source.chunks[0].metadata.operatingRemark = 'Pompe arrêtée le 12 janvier'
    source.chunks[0].metadata.commentaire = 'Volume confirmé'
    declaration.comment = 'Dépôt synthétique\nDossier DN n°12345'
    source.chunks[0].metadata.totalWaterVolumeWithdrawn = 123.456
    source.chunks[1].nativeStats = {min: 0, avg: 18.5, max: 23}
    source.chunks[0].singleMeasurement = {...monthlyVolume, value: '123.456'}
    for (const chunk of source.chunks) {
      chunk.pointPrelevement.coordinates = {type: 'Point', coordinates: [55.5, -21]}
    }
    if (authorization.includes('-missing-point-')) {
      source.chunks[1].pointPrelevementId = null
      source.chunks[1].pointPrelevement = null
    }
  }
  if (authorization.includes('-detailed-')) {
    source.chunks[0]._count.chunkValues = 2
    source.chunks[0].maxDate = '2026-02-28'
    delete source.chunks[0].singleMeasurement
    source.nativeParameters = source.chunks.map(({metadata, pointPrelevement}) => ({
      parameter: metadata.parameter, unit: metadata.unit, flowType: pointPrelevement.flowType
    }))
    declaration.type = 'reunion_multi_param'
    declaration.declarationType = {name: 'Réunion – suivi détaillé'}
    declaration.files = [{id: 'file', filename: 'Suivi.xlsx', nativeColumns: [
      {sheet: 'Data | T=autre', column: 3, originalParameter: 'Index', hasValues: false, commentaire: 'Relève terrain mensuelle'}
    ]}]
    source.chunks.forEach((chunk, index) => {
      chunk.sourceFileIds = ['file']
      Object.assign(chunk.metadata, {sheet: 'Data | T=1 mois', column: index + 3, originalParameter: chunk.metadata.parameter})
    })
  }
  if (pathname === `/api/sources/${nativeIds.source}`) return respond({success: true, data: {...source, declaration}})
  if (pathname === `/api/declarations/${nativeIds.declaration}`) return respond({success: true, data: {...declaration, source}})
  if (pathname === `/api/declarations/${nativeIds.declaration}/available-points-prelevements`) {
    mapRequests.get(authorization).push(pathname)
    return respond({success: true, data: []})
  }
  if (pathname === '/api/sources/me') return respond({success: true, data: {items: [{...source, declaration}], pagination: {page: 1, pageSize: 25, total: 1}}})
  if (pathname.endsWith('/values') && pathname.startsWith(`/api/sources/${nativeIds.source}/chunks/`)) {
    requests.get(authorization).push(Object.fromEntries(searchParams))
    const chunk = source.chunks.find(item => item.id === pathname.split('/').at(-2))
    if (!chunk) {
      send(404, {message: 'Série inconnue'})
      return true
    }

    const rows = nativeValues(chunk)
    const total = rows.length
    if (searchParams.get('view') === 'chart') {
      if (chunk.metadata.parameter === 'température') {
        rows[0].remarkEnd = rows.at(-1).periodStart
        rows[0].remarkCount = total
        for (const row of rows.slice(1)) delete row.remark
      }
      return respond({success: true, data: {total, data: rows}})
    }
    const offset = searchParams.get('cursor') ? 50 : 0
    return respond({success: true, data: {total, nextCursor: total > offset + 50 ? 'last-49' : null,
      data: rows.slice(offset, offset + 50)}})
  }
  return false
}
