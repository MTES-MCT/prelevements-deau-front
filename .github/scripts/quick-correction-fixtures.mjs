import {createHash, randomUUID} from 'node:crypto'
import {getFixtureImpersonation} from './impersonation-fixture.mjs'

export const ids = {
  declaration: '26000000-0000-4000-8000-000000000001',
  source: '26000000-0000-4000-8000-000000000002',
  user: '26000000-0000-4000-8000-000000000003',
  row: '26000000-0000-4000-8000-000000000004',
  usage: '26000000-0000-4000-8000-000000000005',
  point: '26000000-0000-4000-8000-000000000006',
  exploitation: '26000000-0000-4000-8000-000000000007',
  secondExploitation: '26000000-0000-4000-8000-000000000008',
  secondPoint: '26000000-0000-4000-8000-000000000009',
  secondRow: '26000000-0000-4000-8000-000000000010'
}

const sessions = new Map()
export const isQuickCorrectionFixture = (authorization = '') => authorization.startsWith('Bearer browser-test-quick-correction-')
const pointName = 'Forage des Prés'
const original = {id: ids.row, pointName, countingCode: '001', compteurName: 'C-101', usageId: ids.usage, value: 125, readingDate: '2026-09-12',
  pointPrelevementId: ids.point, exploitationId: ids.exploitation}
const countings = [ids.exploitation, ids.secondExploitation].map((exploitationId, index) => ({
  pointPrelevementId: ids.point, exploitationId, pointName, countingCode: index ? '002' : '001', usageId: ids.usage,
  usageLabel: 'Irrigation', compteurName: null, compteurId: null
}))

async function recordRequest(request, state, path) {
  const parts = []
  for await (const part of request) parts.push(part)
  const body = JSON.parse(Buffer.concat(parts))
  state.requests.push({method: request.method, path, body})
  return body
}

function measure(row, type, october) {
  if (!row) return null
  const {value, readingDate, periodStartDate, periodEndDate} = row
  if (type === 'VOLUME') return {type, value, periodStartDate, periodEndDate}
  const previousReading = october && row.exploitationId === ids.exploitation
    ? {date: '2026-10-22', value: 212858}
    : {date: '2026-09-01', value: row.exploitationId === ids.exploitation ? 100 : 0}
  return {type, value, readingDate, previousReading, computedVolume: value >= previousReading.value ? value - previousReading.value : null}
}

export async function handleQuickCorrectionFixture(request, send) {
  const authorization = request.headers.authorization
  if (!isQuickCorrectionFixture(authorization)) return false
  const {pathname} = new URL(request.url, 'http://localhost')
  const role = authorization.includes('-ADMIN-') ? 'ADMIN' : authorization.includes('-INSTRUCTOR-') ? 'INSTRUCTOR' : 'DECLARANT'
  const declarantRole = authorization.includes('-collector-') ? 'COLLECTEUR' : 'PRELEVEUR'
  const isFile = authorization.includes('-file-')
  const isCampaign = authorization.includes('-campaign-')
  const isTelemetry = authorization.includes('-telemetry-')
  const multipoint = authorization.includes('-multi-')
  const mixedDates = authorization.includes('-legacy-')
  const volumePair = authorization.includes('-multi-volumes-')
  const october = authorization.includes('-october-')
  const secondValue = authorization.includes('-zero-') ? 0 : volumePair ? 1500 : 230
  const first = october ? {...original, value: 213785, readingDate: '2026-10-27'} : original
  const formEntries = multipoint ? [countings[0], {...countings[1], pointPrelevementId: ids.secondPoint, pointName: 'Puits du Moulin', flowType: volumePair ? 'REJET' : 'PRELEVEMENT'}] : authorization.includes('-fixed-') ? countings : [countings[0]]
  const initialEntries = multipoint ? [first, {...formEntries[1], id: ids.secondRow, value: secondValue,
    readingDate: mixedDates ? '2026-09-13' : first.readingDate}] : [first]
  const startingEntries = volumePair ? formEntries.map((slot, index) => ({...slot, id: index ? ids.secondRow : ids.row,
    value: index ? secondValue : 2217, periodStartDate: '2026-09-01', periodEndDate: '2026-09-07'})) : initialEntries
  const state = sessions.get(authorization) ?? {revision: 0, measurementType: volumePair ? 'VOLUME' : 'INDEX', entries: startingEntries, requests: []}
  sessions.set(authorization, state)
  const respond = (status, value) => {send(status, value); return true}
  if (pathname === '/api/__quick-correction') return respond(200, state)
  if (['/info', '/api/info'].includes(pathname)) return respond(200, {role, declarantRole, permissions: [],
    impersonation: getFixtureImpersonation(authorization, ids.user),
    user: {id: ids.user, email: 'correction@example.test'}, expiresAt: new Date(Date.now() + 3600000).toISOString()})
  const base = `/api/declarations/${ids.declaration}`
  if (isFile && request.method === 'GET' && pathname === `${base}/available-points-prelevements`) {
    return respond(200, {success: true, data: []})
  }
  const sourcePath = `/api/sources/${ids.source}`
  const common = {id: ids.declaration, sourceId: ids.source, code: 'PE-2026', createdAt: october ? '2026-10-28T00:00:00Z' : '2026-09-13T00:00:00Z'}
  const denied = role !== 'DECLARANT' || authorization.includes('-collector-denied-')
  if ((pathname === `${base}/withdrawal/preview` && request.method === 'POST') || (pathname === base && request.method === 'DELETE')) {
    if (denied || isFile || isCampaign || isTelemetry) return respond(403, {message: 'Droits insuffisants.'})
    const body = await recordRequest(request, state, pathname)
    if (request.method === 'DELETE') {
      if (!state.withdrawalToken || body.previewToken !== state.withdrawalToken) return respond(409, {message: 'Aperçu périmé.'})
      state.withdrawnAt = october ? '2026-10-29T12:00:00Z' : '2026-09-22T12:00:00Z'
      return respond(200, {success: true, data: {id: ids.declaration, withdrawnAt: state.withdrawnAt}})
    }
    state.withdrawalToken = randomUUID()
    const series = state.entries.map(row => {
      const before = measure(row, state.measurementType, october)
      const period = {periodStartDate: before.previousReading?.date ?? before.periodStartDate,
        periodEndDate: before.readingDate ?? before.periodEndDate, before: before.computedVolume ?? before.value, after: null}
      return {pointName: row.pointName, countingCode: row.countingCode, compteurName: row.compteurName,
        flowType: row.flowType ?? 'PRELEVEMENT', before, after: null, status: 'REMOVED', periods: [period], warnings: []}
    })
    return respond(200, {success: true, data: {previewToken: state.withdrawalToken, series, changes: series.flatMap(row => row.periods)}})
  }
  if (state.withdrawnAt && pathname === base) {
    return respond(200, {success: true, data: {...common, processingStatus: 'WITHDRAWN', withdrawnAt: state.withdrawnAt, files: []}})
  }
  if (pathname === base || pathname === sourcePath) {
    if (isCampaign || isTelemetry) {
      const metadata = isCampaign ? {manualQuickDeclaration: true, collectionCampaignId: 'campagne'} : {}
      const source = {id: ids.source, type: isCampaign ? 'DECLARATION' : 'API', status: 'COMPLETED', metadata, chunks: []}
      const declaration = {...common, dataSourceType: isCampaign ? 'MANUAL' : 'API', processingStatus: 'COMPLETED', files: []}
      return respond(200, {success: true, data: pathname === base ? {...declaration, source} : {...source, declaration}})
    }
    if (isFile) {
      const declaration = {...common, dataSourceType: 'SPREADSHEET', processingStatus: 'COMPLETED',
        files: [{id: '26000000-0000-4000-8000-000000000011', name: 'declaration.xlsx'}]}
      const source = {id: ids.source, type: 'DECLARATION', status: 'COMPLETED', metadata: {}, chunks: []}
      return respond(200, {success: true, data: pathname === base ? {...declaration, source} : {...source, declaration}})
    }
    const declaration = {...common, dataSourceType: 'MANUAL', type: 'quick-declaration', processingStatus: 'COMPLETED', files: []}
    const source = {id: ids.source, type: 'DECLARATION', status: 'COMPLETED', globalInstructionStatus: 'VALIDATED',
      metadata: {manualQuickDeclaration: true, measurementType: state.measurementType, entriesCount: state.entries.length,
        quickModifiedAt: state.revision ? '2026-09-20T00:00:00Z' : null}, chunks: []}
    return respond(200, {success: true, data: pathname === base ? {...declaration, source} : {...source, declaration}})
  }
  if (pathname !== `${base}/quick` && pathname !== `${base}/quick/preview` && pathname !== '/api/declarations/quick/contact') return false
  if (isFile || isCampaign || isTelemetry || state.withdrawnAt) return respond(404, {message: 'Saisie en ligne introuvable.'})
  if (denied) return respond(403, {message: 'Droits insuffisants.'})
  if (request.method === 'GET') {
    const emptyEntries = state.entries.length ? formEntries.filter(slot => !state.entries.some(row => row.exploitationId === slot.exploitationId)) : []
    const mapPoints = state.entries.length ? [...new Map(formEntries.map(slot => [slot.pointPrelevementId, {
      id: slot.pointPrelevementId, pointPrelevementId: slot.pointPrelevementId, name: slot.pointName, flowType: slot.flowType ?? 'PRELEVEMENT',
      coordinates: {type: 'Point', coordinates: slot.pointPrelevementId === ids.point ? [2.02, 46.12] : [2.06, 46.11]}
    }])).values()] : []
    return respond(200, {success: true, data: {...common, revision: state.revision, supportsReceiptRowOrder: true,
      measurementType: state.measurementType, entries: state.entries, emptyEntries, mapPoints}})
  }
  const body = await recordRequest(request, state, pathname)
  if (pathname.endsWith('/contact')) return respond(200, {success: true})
  const {previewToken: supplied, ...draft} = body
  if (draft.entries.some(input => !formEntries.some(slot => slot.exploitationId === input.exploitationId && slot.pointPrelevementId === input.pointPrelevementId))) {
    return respond(403, {message: 'Ce comptage ne figure pas sur le formulaire initial.'})
  }
  const previewToken = createHash('sha256').update(JSON.stringify(draft)).digest('hex')
  const dates = draft.measurementType === 'INDEX' ? {readingDate: draft.readingDate}
    : {periodStartDate: draft.periodStartDate, periodEndDate: draft.periodEndDate}
  if (draft.entries.length && Object.values(dates).some(date => !date)
    || draft.entries.some(row => ['readingDate', 'periodStartDate', 'periodEndDate'].some(key => key in row))) {
    return respond(400, {message: 'Les dates sont attendues sur la déclaration.'})
  }
  if (pathname.endsWith('/preview')) {
    const day = draft.readingDate
    const changes = []
    const warnings = []
    const series = []
    for (const available of formEntries) {
      const previous = state.entries.find(row => row.exploitationId === available.exploitationId)
      const current = draft.entries.find(row => row.exploitationId === available.exploitationId)
      if (!previous && !current) continue
      if (current && ['2026-09-09', '2026-09-10'].includes(day)) {
        warnings.push({code: 'INDEX_ABOVE_NEXT', pointName: available.pointName, pointPrelevementId: available.pointPrelevementId,
          exploitationId: available.exploitationId, readingDate: day, value: current.value, neighborDate: '2026-09-11',
          neighborValue: 100, message: 'Index supérieur au relevé suivant (100 m³ le 11/09/2026).'})
      }
      const before = measure(previous, state.measurementType, october)
      const after = measure(current && {...current, ...dates}, draft.measurementType, october)
      series.push({pointName: available.pointName, countingCode: available.countingCode, compteurName: previous?.compteurName ?? null,
        flowType: available.flowType ?? 'PRELEVEMENT', before, after, status: !after ? 'REMOVED' : !before ? 'ADDED' : 'MODIFIED',
        periods: [], warnings: warnings.filter(warning => warning.exploitationId === available.exploitationId)})
      const measurement = current ? dates : previous
      changes.push({pointName: available.pointName, exploitationId: available.exploitationId, pointPrelevementId: available.pointPrelevementId,
        periodStartDate: measurement.readingDate ?? measurement.periodStartDate,
        periodEndDate: measurement.readingDate ?? measurement.periodEndDate,
        before: before?.computedVolume ?? before?.value ?? null, after: after?.computedVolume ?? after?.value ?? null})
    }
    // The API can return the affected points in a different order from the form.
    return respond(200, {success: true, data: {previewToken, changes, warnings: warnings.reverse(), series}})
  }
  if (supplied !== previewToken) return respond(409, {message: 'Aperçu périmé.'})
  const entries = draft.entries.map(row => {
    const available = formEntries.find(entry => entry.exploitationId === row.exploitationId)
    const originalRow = state.entries.find(entry => entry.id === row.id)
    return {...available, ...row, ...dates, compteurName: originalRow?.compteurName ?? null, id: row.id ?? randomUUID()}
  })
  Object.assign(state, {entries, measurementType: draft.measurementType, revision: state.revision + 1})
  return respond(200, {success: true, data: {...common, revision: state.revision}})
}
