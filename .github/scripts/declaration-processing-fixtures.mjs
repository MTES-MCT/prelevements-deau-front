import {createHash} from 'node:crypto'
import {documentUploadErrors as antivirusErrors} from './document-upload-fixtures.mjs'
import {getFixtureImpersonation} from './impersonation-fixture.mjs'

// Synthetic state, isolated by test token. No real database, file, job or mail.
export const declarationProcessingIds = {
  declaration: '15151515-1515-4515-8515-151515151501',
  source: '15151515-1515-4515-8515-151515151502',
  user: '15151515-1515-4515-8515-151515151503'
}
const sessions = new Map()
export const isDeclarationProcessingFixture = (authorization = '') => authorization.startsWith('Bearer browser-test-declaration-processing-')

function quickDeclarationDetail(scenario, withSource) {
  const isVolume = scenario === 'volume'
  const readingDate = '2026-07-10'
  const periodStartDate = '2026-06-12'
  const period = isVolume ? {periodStartDate, periodEndDate: readingDate} : {readingDate}
  const metadata = {measurementType: isVolume ? 'VOLUME' : 'INDEX', ...period}
  const declaration = {
    id: declarationProcessingIds.declaration, code: 'RAPIDE', dataSourceType: 'MANUAL', type: 'quick-declaration',
    processingStatus: 'COMPLETED', createdAt: '2026-07-11T09:00:00.000Z', files: []
  }
  const index = {
    id: 'index-actuel', valueKind: 'DECLARED', metricTypeCode: 'index', unit: 'm³', value: '1525',
    periodStart: readingDate + 'T00:00:00.000Z', periodEnd: readingDate + 'T00:15:00.000Z'
  }
  const volume = {
    id: 'volume', metricTypeCode: 'volume', unit: 'm³',
    valueKind: isVolume ? 'DECLARED' : 'COMPUTED', value: isVolume ? '83' : scenario === 'zero' ? '0' : '25',
    periodStart: periodStartDate + (isVolume ? 'T00:00:00.000Z' : 'T00:15:00.000Z'),
    periodEnd: isVolume ? '2026-07-11T00:00:00.000Z' : index.periodEnd
  }
  const prior = {...index, id: 'index-précédent', value: scenario === 'zero' ? '1525' : '1500',
    periodStart: periodStartDate + 'T00:00:00.000Z', periodEnd: periodStartDate + 'T00:15:00.000Z'}
  const earlier = {...index, id: 'index-historique', value: '1450',
    periodStart: '2026-06-01T00:00:00.000Z', periodEnd: '2026-06-01T00:15:00.000Z'}
  const earlierVolume = {...volume, id: 'volume-historique', value: '10',
    periodStart: '2026-05-25T00:15:00.000Z', periodEnd: earlier.periodEnd}
  const indexes = scenario === 'first' ? [index] : scenario === 'computed' ? [index, prior, earlier] : [index, prior]
  const chunk = {
    id: 'saisie-rapide', pointPrelevementId: 'point-test', pointPrelevement: {id: 'point-test', name: 'Forage des prés'},
    exploitationId: 'exploitation-test', preleveurUserId: declarationProcessingIds.user, flowType: 'PRELEVEMENT', instructionStatus: 'VALIDATED',
    minDate: isVolume ? periodStartDate : readingDate, maxDate: readingDate, metadata: {quickDeclaration: true, ...metadata},
    chunkValues: isVolume ? [volume] : scenario === 'first' ? [index] : [index, volume],
    quickReadingHistory: {
      indexes: isVolume ? [earlier] : indexes,
      volumes: scenario === 'first' ? [] : scenario === 'computed' ? [earlierVolume, volume] : [volume]
    }
  }
  if (scenario === 'intermediate') {
    const nextIndex = {...index, id: 'index-suivant', value: '1567',
      periodStart: '2026-08-08T00:00:00.000Z', periodEnd: '2026-08-08T00:15:00.000Z'}
    chunk.quickReadingHistory.following = {
      indexes: [nextIndex],
      volumes: [{...volume, id: 'volume-suivant', value: '42', periodStart: index.periodEnd, periodEnd: nextIndex.periodEnd}]
    }
  }
  const source = {id: declarationProcessingIds.source, type: 'DECLARATION', status: 'COMPLETED',
    globalInstructionStatus: 'VALIDATED', metadata: {manualQuickDeclaration: true, ...metadata}, chunks: [chunk]}
  return withSource ? {...declaration, source} : {...source, declaration}
}

export async function handleDeclarationProcessingFixture(request, send) {
  const authorization = request.headers.authorization
  if (!isDeclarationProcessingFixture(authorization)) return false
  const {pathname} = new URL(request.url, 'http://127.0.0.1:3431')
  const respond = (status, data) => {send(status, data); return true}
  const role = authorization.includes('-admin-') ? 'ADMIN' : authorization.includes('-instructor-') ? 'INSTRUCTOR' : 'DECLARANT'
  if (!sessions.has(authorization)) {
    sessions.set(authorization, {processingStatus: 'FAILED', sourceStatus: 'PENDING', reads: []})
  }
  const state = sessions.get(authorization)
  if (pathname === '/api/__declaration-processing-state') {
    if (request.method === 'POST') {
      state.releasePreparation?.()
      state.releaseUpload?.()
      delete state.releasePreparation
      delete state.releaseUpload
    } else if (request.method === 'PATCH') {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString())
      state.processingStatus = body.processingStatus
      state.sourceStatus = body.sourceStatus
    }
    return respond(200, state)
  }
  if (pathname === '/info' || pathname === '/api/info') {
    return respond(200, {
      role, declarantRole: 'PRELEVEUR', permissions: [], impersonation: getFixtureImpersonation(authorization, declarationProcessingIds.user),
      user: {id: declarationProcessingIds.user, email: 'declaration@example.test'},
      expiresAt: new Date(Date.now() + 3600000).toISOString()
    })
  }
  const declarationPath = `/api/declarations/${declarationProcessingIds.declaration}`
  const sourcePath = `/api/sources/${declarationProcessingIds.source}`
  if (authorization.includes('-depot-')) {
    if (pathname === '/api/declarations/allowed-types') return respond(200, {
      success: true, data: [{code: 'reunion_multi_param', name: 'Réunion — suivi des prélèvements'}, {code: 'reunion_camion_citerne', name: 'Réunion – camion citerne'}],
      meta: {declarantRole: 'PRELEVEUR', canCreateQuickDeclaration: true}
    })
    if (pathname === '/api/declarations/quick/context') return respond(200, {success: true, data: {points: [], usageOptions: []}})
    if (pathname === '/api/declarations/prepare-upload' && request.method === 'POST') {
      let bytes = 0
      for await (const chunk of request) bytes += chunk.length
      state.preparations ??= []
      const preparation = {bytes, finished: false}
      state.preparations.push(preparation)
      if (authorization.includes('-depot-lent-')) {
        await new Promise(resolve => { state.releasePreparation = resolve })
      }
      preparation.finished = true
      return respond(authorization.includes('-depot-unavailable-') ? 503 : 204)
    }
    if (pathname === '/api/declarations/validate-files' && request.method === 'POST') {
      const form = await new Response(request, {headers: {'Content-Type': request.headers['content-type']}}).formData()
      const files = form.getAll('files')
      if (files.length !== 1 || form.get('fileTypes') !== form.get('type')) return respond(400, {message: 'Envoi invalide'})
      const filename = files[0].name
      state.checked ??= []
      state.checked.push(filename)
      if (filename === 'indisponible.xlsx') return respond(503, {message: 'Erreur interne'})
      const errors = []
      if (filename === 'avertissement.xlsx' || filename === 'erreur.xlsx') {
        errors.push({severity: 'warning', message: 'Date en double', code: 'DUPLICATE', sheet: 'Janvier', row: 3, cell: 'B3'})
      }
      if (filename === 'erreur.xlsx') {
        for (let row = 10; row <= 69; row++) {
          errors.push({severity: 'error', message: 'Valeur incorrecte', code: 'VALUE', sheet: 'Février', row, cell: 'C' + row})
        }
      }
      const validationReport = {errors, version: '2.0.0'}
      return respond(200, {success: true, data: {files: [{filename, validationReport}]}})
    }
    if (pathname === '/api/declarations' && request.method === 'POST') {
      const form = await new Response(request, {headers: {'Content-Type': request.headers['content-type']}}).formData()
      const files = await Promise.all(form.getAll('files').map(async file => ({
        name: file.name, sha256: createHash('sha256').update(Buffer.from(await file.arrayBuffer())).digest('hex')
      })))
      state.uploads ??= []
      state.uploads.push({type: form.get('type'), comment: form.get('comment'), fileTypes: form.getAll('fileTypes'), files})
      if (authorization.includes('-depot-lent-') && state.uploads.length === 1) {
        await new Promise(resolve => { state.releaseUpload = resolve })
      }
      const error = Object.entries(antivirusErrors).find(([name]) => authorization.includes(`-depot-${name}-`))?.[1]
      if (error && state.uploads.length === 1) return respond(error.code, error)
      state.receipt = {
        id: declarationProcessingIds.declaration, code: 'DEPOT01', dataSourceType: 'SPREADSHEET', type: form.get('type'),
        createdAt: '2026-10-19T12:00:00.000Z', processingStatus: 'QUEUED',
        files: files.map((file, i) => ({id: `file-${i}`, filename: file.name, type: form.get('type')}))
      }
      return respond(201, {success: true, data: state.receipt})
    }
    if (pathname === declarationPath) return respond(state.receipt ? 200 : 404, {success: Boolean(state.receipt), data: state.receipt})
  }
  if (authorization.includes('-withdrawal-')) {
    const file = 'declaration-synthetique.xlsx'
    const empty = authorization.includes('-withdrawal-empty-')
    const quick = empty || authorization.includes('-withdrawal-quick-')
    const quickSource = quick ? quickDeclarationDetail('computed', true).source : null
    const forbidden = role !== 'DECLARANT' || authorization.includes('-withdrawal-other-')
    const declaration = {
      id: declarationProcessingIds.declaration, code: 'TEST123', type: quick ? 'quick-declaration' : 'gespoint',
      dataSourceType: quick ? 'MANUAL' : 'SPREADSHEET', createdAt: '2021-01-02T00:00:00.000Z',
      withdrawnAt: state.withdrawnAt, processingStatus: state.withdrawnAt ? 'WITHDRAWN' : quick ? 'COMPLETED' : 'FAILED',
      canWithdrawFile: !forbidden && !quick && !state.withdrawnAt,
      files: quick || state.withdrawnAt ? [] : [{id: 'file', filename: file, url: '/synthetic-file.xlsx'}],
      processingEvents: state.withdrawnAt ? [{status: 'WITHDRAWN', createdAt: state.withdrawnAt, metadata: {files: quick ? [] : [file]}}] : [],
      source: empty ? {...quickSource, metadata: {manualQuickDeclaration: true, entriesCount: 0}, chunks: []} : quickSource
    }
    if (pathname === declarationPath && request.method === 'GET') return respond(200, {success: true, data: declaration})
    if (pathname === `${declarationPath}/quick`) {
      return !forbidden && quick && !state.withdrawnAt
        ? respond(200, {success: true, data: {entries: empty ? [] : [{id: 'index-actuel', value: 1525}]}}) : respond(403, {message: 'Accès refusé.'})
    }
    if (pathname === `${declarationPath}/withdrawal/preview`) {
      if (forbidden) return respond(403, {message: 'Accès refusé.'})
      state.previews = (state.previews ?? 0) + 1
      if (authorization.includes('-withdrawal-timeout-') && state.previews === 1) return respond(504, {message: 'Gateway timeout'})
      const changes = empty ? [] : [{periodStartDate: '2021-01-01', periodEndDate: '2021-01-02',
        before: state.conflict ? 7 : 0, after: null, pointName: 'Forage des prés'}]
      return respond(200, {success: true, data: {previewToken: `check-${state.previews}`, changes,
        ...(quick ? {series: empty ? [] : [{pointName: 'Forage des prés', flowType: 'PRELEVEMENT', status: 'REMOVED',
          before: {type: 'INDEX', value: 1525, readingDate: '2026-07-10'}, after: null, periods: [], warnings: []}]}
          : {files: [file], measurements: state.conflict ? 2 : 1})}})
    }
    if (pathname === declarationPath && request.method === 'DELETE') {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const {previewToken} = JSON.parse(Buffer.concat(chunks).toString())
      if (forbidden) return respond(403, {message: 'Accès refusé.'})
      state.confirmations = [...(state.confirmations ?? []), previewToken]
      if ((!state.conflict && authorization.includes('-withdrawal-conflict-')) || previewToken !== `check-${state.previews}`) {
        state.conflict = true
        return respond(409, {message: 'Les données ont changé.'})
      }
      state.withdrawnAt = '2026-09-11T09:30:00Z'
      return respond(200, {success: true, data: {id: declaration.id, withdrawnAt: state.withdrawnAt}})
    }
    if (pathname === '/api/declarations/me/feed') return respond(200, {success: true, data: [{id: declaration.id,
      declaration, source: declaration.source, url: `/mes-declarations/${declaration.id}`}], meta: {pagination: {hasNext: false}}})
  }
  if (pathname === declarationPath || pathname === sourcePath) {
    state.reads.push(pathname)
    const quickScenario = ['computed', 'zero', 'first', 'volume', 'intermediate'].find(name => authorization.includes(`-quick-${name}-`))
    if (quickScenario) return respond(200, {success: true, data: quickDeclarationDetail(quickScenario, pathname === declarationPath)})
    const declaration = {
      id: declarationProcessingIds.declaration, code: 'TEST123', dataSourceType: 'SPREADSHEET',
      type: 'gespoint', declarationType: {name: 'Fichier synthétique'}, createdAt: '2026-10-19T12:00:00.000Z',
      processingStatus: state.processingStatus,
      processingError: 'Prisma P2028 /private/internal/transaction.js synthetic technical detail',
      processingEvents: [{status: state.processingStatus, message: 'Internal SQL synthetic technical detail', createdAt: '2026-10-19T12:01:00.000Z'}],
      declarant: {id: declarationProcessingIds.user, socialReason: 'Préleveur synthétique'},
      files: [{id: 'synthetic-file', filename: 'declaration-synthetique.xlsx', type: 'gespoint', url: '/synthetic-file.xlsx'}]
    }
    const source = {
      id: declarationProcessingIds.source, type: 'DECLARATION', status: state.sourceStatus,
      globalInstructionStatus: 'VALIDATED', createdAt: declaration.createdAt,
      metadata: {totalWaterVolumeWithdrawn: 123456},
      chunks: [{
        id: 'old-chunk', pointPrelevementId: 'old-point', canReconcile: true,
        pointPrelevement: {id: 'old-point', name: 'Ancien point à ne pas afficher', flowType: 'PRELEVEMENT'},
        minDate: '2025-01-01', maxDate: '2025-12-31'
      }]
    }
    return respond(200, {success: true, data: pathname === sourcePath ? {...source, declaration} : {...declaration, source}})
  }
  if (pathname === `${declarationPath}/available-points-prelevements`) {
    state.reads.push(pathname)
    return respond(200, {success: true, data: []})
  }
  return false
}
