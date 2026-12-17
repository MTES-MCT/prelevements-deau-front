import {randomUUID} from 'node:crypto'
import {json} from 'node:stream/consumers'
import {readFile} from 'node:fs/promises'
import {isChartSeriesFixture, handleChartSeriesFixtureRequest} from './chart-series-fixtures.mjs'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createServer, request as proxyRequest} from 'node:http'
import {createServer as createSecureServer} from 'node:https'
import {tmpdir} from 'node:os'
import {resolve, sep, extname, join} from 'node:path'
import {createPublicStatsFixture} from '../../src/test/public-stats-fixture.js'
import {getDashboardFixtureRole, handleDashboardFixtureRequest} from './dashboard-fixtures.mjs'
import {getPointWaterBodyFixtureRole, handlePointWaterBodyFixtureRequest} from './point-water-body-fixtures.mjs'
import {isCountingFixture, handleCountingFixtureRequest} from './counting-code-fixtures.mjs'
import {isCampaignFixture, handleCampaignFixtureRequest} from './campaign-fixtures.mjs'
import {isZoneResourceFixture, handleZoneResourceFixtureRequest} from './zone-resource-settings-fixtures.mjs'
import {isQuickExclusionFixture, handleQuickExclusionFixtureRequest} from './quick-exclusion-fixtures.mjs'
import {isCollectorPointFixture, handleCollectorPointFixture} from './collector-point-fixtures.mjs'
import {isExploitationUsageFixture, handleExploitationUsageFixture} from './exploitation-usages-fixtures.mjs'
import {isQuickCorrectionFixture, handleQuickCorrectionFixture} from './quick-correction-fixtures.mjs'
import {isDeclarationProcessingFixture, handleDeclarationProcessingFixture} from './declaration-processing-fixtures.mjs'

import {isDeclarationFeedFixture, handleDeclarationFeedFixture} from './declaration-feed-fixtures.mjs'
import {isNativeDeclarationFixture, handleNativeDeclarationFixture} from './native-declaration-fixtures.mjs'
import {handlePreleveurProfilesFixture} from './preleveur-profiles-fixtures.mjs'
import {handleLoginSessionFixture} from './login-session-fixtures.mjs'
import {handleAgentDashboardDefaultFixture} from './agent-dashboard-default-fixtures.mjs'
import {isDocumentUploadFixture, handleDocumentUploadFixture} from './document-upload-fixtures.mjs'

// Synthetic backend: deliberately no database, outbound HTTP, mail or jobs.
const zoneId = '11111111-1111-4111-8111-111111111111'
const meterId = '22222222-2222-4222-8222-222222222222'
const secondMeterId = '33333333-3333-4333-8333-333333333333'
const magicLinkRequests = new Map()
const meterRequests = new Map()
const refreshedMeters = new Set()
const readingRequests = new Map()
const syntheticExports = new Map()
const pendingExportHistories = new Map()
// Dedicated months isolate the stale-snapshot scenario across browser engines.
const staleStatsMonths = new Set(['2026-01', '2026-02', '2026-03'])
const staleStatsRequests = new Map()
const sourceId = '55555555-5555-4555-8555-555555555555'
const streamId = '66666666-6666-4666-8666-666666666666'
const targetId = '77777777-7777-4777-8777-777777777777'
const allocationUpdates = new Map()
const allocationConflicts = new Set()
const api = createServer(async (request, response) => {
  const {pathname} = new URL(request.url, 'http://127.0.0.1:3431')
  const send = (status, value) => {
    response.writeHead(status, {'Content-Type': 'application/json'})
    response.end(JSON.stringify(value))
  }

  if (pathname === '/health') {
    return send(200, {ok: true})
  }

  if (pathname === '/auth/config') {
    return send(200, {methods: ['password', 'magic_link']})
  }

  if (pathname === '/auth/request' && request.method === 'POST') {
    const {email} = await json(request)
    if (email === 'legacy@example.test') return send(200, {success: true})
    const id = randomUUID()
    magicLinkRequests.set(id, {email, attempts: 0})
    return send(200, {success: true, resend: {id, waitSeconds: 60, expiresInSeconds: 900}})
  }

  if (pathname === '/auth/resend' && request.method === 'POST') {
    const body = await json(request)
    const state = magicLinkRequests.get(body.id)
    if (!state || Object.keys(body).length !== 1 || !request.headers['x-ple-audit-signature'] || !request.headers['x-request-id']) {
      return send(400, {success: false})
    }
    state.attempts++
    if (state.email === 'unavailable@example.test') return send(503, {success: false})
    if (state.attempts === 1 && state.email === 'rate@example.test') {
      return send(429, {success: false, retryAfterSeconds: 15})
    }
    if (state.attempts === 1 && state.email === 'text@example.test') {
      response.writeHead(429, {'Content-Type': 'text/plain', 'Retry-After': '15'})
      return response.end('Too many requests')
    }
    return send(200, {success: true})
  }

  if (await handlePreleveurProfilesFixture(request, send)) return
  if (await handleLoginSessionFixture(request, response, send)) return
  if (await handleAgentDashboardDefaultFixture(request, send)) return
  if (await handleDocumentUploadFixture(request, send)) return

  if (pathname === '/__public-stats-fixture-requests' && request.method === 'GET') {
    const month = new URL(request.url, 'http://127.0.0.1:3431').searchParams.get('month')
    return send(200, staleStatsRequests.get(month) ?? [])
  }

  if (pathname === '/api/stats/public' && request.method === 'GET') {
    const month = new URL(request.url, 'http://127.0.0.1:3431').searchParams.get('month') ?? '2026-08'
    if (staleStatsMonths.has(month)) {
      const requests = staleStatsRequests.get(month) ?? []
      requests.push({month, hasAuthorization: Boolean(request.headers.authorization), hasCookie: Boolean(request.headers.cookie)})
      staleStatsRequests.set(month, requests)
      const data = createPublicStatsFixture(month)
      data.generatedAt = new Date(Date.now() - (requests.length === 1 ? 2 * 60 * 60 * 1000 : 0)).toISOString()
      // Distinct values prove that the selected month, not the latest one, won.
      for (const territories of Object.values(data.territories)) {
        for (const territory of territories) {
          territory.reportingPreleveursCount = 4
          territory.reportingRate = 40
          territory.profiles[0].reportingCount = 3
          territory.profiles[1].reportingCount = 1
        }
      }
      data.channels = [{key: 'DIRECT', count: 2, percentage: 50}, {key: 'THIRD_PARTY', count: 2, percentage: 50}]
      return send(200, data)
    }
    if (!['2026-06', '2026-07', '2026-08'].includes(month)) {
      return send(400, {message: 'Sélectionnez un mois terminé.'})
    }

    const data = createPublicStatsFixture(month)
    data.availableMonths = [...staleStatsMonths, ...data.availableMonths]
    return send(200, data)
  }

  const meterRole = /^Bearer browser-test-meter-admin(?:-|$)/.test(request.headers.authorization) ? 'ADMIN'
    : /^Bearer browser-test-meter-instructor(?:-|$)/.test(request.headers.authorization) ? 'INSTRUCTOR'
      : /^Bearer browser-test-meter-declarant(?:-|$)/.test(request.headers.authorization) ? 'DECLARANT' : null
  const dashboardRole = getDashboardFixtureRole(request.headers.authorization)
  const pointWaterBodyRole = getPointWaterBodyFixtureRole(request.headers.authorization)
  if (request.headers.authorization !== 'Bearer browser-test-api-token' && !meterRole && !dashboardRole && !pointWaterBodyRole && !isChartSeriesFixture(request.headers.authorization) && !isCountingFixture(request.headers.authorization) && !isCampaignFixture(request.headers.authorization) && !isZoneResourceFixture(request.headers.authorization) && !isQuickExclusionFixture(request.headers.authorization) && !isCollectorPointFixture(request.headers.authorization) && !isExploitationUsageFixture(request.headers.authorization) && !isQuickCorrectionFixture(request.headers.authorization) && !isDeclarationProcessingFixture(request.headers.authorization) && !isDeclarationFeedFixture(request.headers.authorization) && !isNativeDeclarationFixture(request.headers.authorization) && !isDocumentUploadFixture(request.headers.authorization)) {
    return send(401, {message: 'Unauthorized'})
  }

  if (await handleChartSeriesFixtureRequest(request, send)) return
  if (await handleDashboardFixtureRequest(request, send)) return
  if (await handlePointWaterBodyFixtureRequest(request, send)) return
  if (await handleCountingFixtureRequest(request, send)) return
  if (await handleCampaignFixtureRequest(request, send, response)) return
  if (await handleZoneResourceFixtureRequest(request, send)) return
  if (await handleQuickExclusionFixtureRequest(request, send)) return
  if (await handleCollectorPointFixture(request, send)) return
  if (await handleExploitationUsageFixture(request, send)) return
  if (await handleQuickCorrectionFixture(request, send)) return
  if (await handleDeclarationProcessingFixture(request, send)) return
  if (await handleDeclarationFeedFixture(request, send)) return
  if (await handleNativeDeclarationFixture(request, send)) return

  if (pathname === '/api/campaigns/summary') return send(200, {success: true, data: {hasCampaigns: false, items: []}})

  const annualExport = meterRole && (meterRole === 'ADMIN' || request.headers.authorization.includes('-annual-'))
  const standardExport = ['ADMIN', 'INSTRUCTOR'].includes(meterRole) && !request.headers.authorization.includes('-annual-only-')
  if (pathname === '/info' || pathname === '/api/info') {
    return send(200, {
      role: meterRole || 'INSTRUCTOR', permissions: ['zone.export', ...(standardExport ? ['export.volumes'] : []), ...(annualExport ? ['export.agence-eau'] : [])], user: {id: zoneId, email: 'test@example.test'},
      expiresAt: new Date(Date.now() + 3_600_000).toISOString()
    })
  }

  if (pathname === '/api/users/me/activity' && request.method === 'POST') {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit'}).formatToParts(new Date())
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
    return send(200, {month: `${values.year}-${values.month}`})
  }

  if (pathname === '/api/users/me/zones') {
    return send(200, [])
  }

  if (pathname === '/api/zones/options') {
    return send(200, [{id: zoneId, name: 'Zone de test'}])
  }

  if (pathname === '/api/points-prelevement/options') {
    return send(200, [{id: zoneId, name: 'Point synthétique'}])
  }

  if (pathname === '/api/referentiels/usages-eau') {
    return send(200, {items: [{id: '88888888-8888-4888-8888-888888888888', kind: 'USAGE', code: 'A', label: 'Irrigation', children: []}]})
  }

  if (meterRole && pathname === '/api/exports/options') {
    const filter = new URL(request.url, 'http://127.0.0.1:3431').searchParams.get('filter')
    if (filter) {
      const items = filter === 'points'
        ? [{value: targetId, label: '901 - Grand Bras témoin'}, {value: streamId, label: '902 - Petit Bras témoin'}]
        : [{value: zoneId, label: 'Régie des eaux'}]
      return send(200, {items, hasMore: false})
    }
    return send(200, {
      parameters: ['Volume', 'Index', 'Débit', 'Conductivité', 'Niveau piézométrique', 'Température'].map(label => ({value: label.toLowerCase(), label})),
      canExportMeterReadings: meterRole === 'ADMIN', usages: [], sandreZones: [], waterBodyTypes: [],
      zones: standardExport ? [{id: targetId, type: 'SAGE', name: 'Zone de l’export classique'}] : [],
      ...(annualExport && {agency: {
        years: [2027, 2026, 2025], currentYear: 2027, defaultYear: 2026,
        yearsByZone: {[zoneId]: [2025], [streamId]: [2027, 2026]},
        zones: [
          {id: zoneId, type: 'SAGE', name: 'Zone Agence de test'},
          {id: streamId, type: 'SAGE', name: 'Zone Agence récente'},
          {id: sourceId, type: 'SAGE', name: 'Zone Agence vide'}
        ]
      }})
    })
  }

  if (meterRole && pathname === '/api/exports/glossary') {
    if (!standardExport && !annualExport) return send(403, {message: 'Droits insuffisants'})
    const glossaries = {}
    if (standardExport) {
      glossaries.volumes = [{name: 'Données', fields: [{name: 'Type de mesure', description: 'Nature de la mesure enregistrée.'}]}]
      if (meterRole === 'ADMIN') {
        glossaries.volumes.push({name: 'Index des compteurs', fields: [{name: 'ID du relevé', description: 'Identifiant du relevé physique.'}]})
      }
    }

    if (annualExport) {
      glossaries['agence-eau'] = [
        {name: 'Tout le classeur', fields: [{name: 'Année de campagne', description: 'Année de fin de la campagne.'}]},
        {name: 'Préleveurs', fields: [{name: 'SIRET', description: 'Identifiant de l’établissement.'}]},
        {name: 'Compteurs', fields: [
          {name: 'Index de fin (m³)', description: 'Dernier index de la campagne.'},
          {name: 'Volume de campagne (m³)', description: 'Volume prélevé pendant la campagne.'}
        ]},
        {name: 'Points de prélèvement', fields: [{name: 'Code INSEE', description: 'Code de la commune du point.'}]}
      ]
    }

    return send(200, glossaries)
  }

  if (meterRole && pathname === '/api/exports') {
    const token = request.headers.authorization
    const items = syntheticExports.get(token) ?? []
    if (request.method === 'POST') {
      const parts = []
      for await (const part of request) parts.push(part)
      const filters = JSON.parse(Buffer.concat(parts).toString())
      if (filters.kind === 'agence-eau' ? !annualExport : !standardExport) return send(403, {message: 'Droits insuffisants'})
      if (filters.includeMeterReadings && meterRole !== 'ADMIN') return send(403, {message: 'Droits insuffisants'})
      if (token.includes('-annual-only-invalid-') && filters.onlyWithAgencyPointId) {
        return send(400, {message: 'Aucun point avec identifiant Agence pour cette campagne.'})
      }
      const item = {id: `synthetic-export-${items.length}`, status: 'COMPLETED', rowCount: 2, fileName: 'export-synthetique.xlsx', createdAt: new Date().toISOString(), filters}
      syntheticExports.set(token, [item, ...items])
      pendingExportHistories.get(token)?.()
      if (token.includes('-annual-only-deferred-')) {
        return send(202, {...item, status: 'PENDING', fileName: null, rowCount: null})
      }

      return send(202, item)
    }

    // Keep an old snapshot outstanding until the first creation.
    if (token.includes('-annual-only-deferred-') && !items.length) {
      await new Promise(resolve => {
        pendingExportHistories.set(token, resolve)
        response.once('close', resolve)
      })
      pendingExportHistories.delete(token)
    }
    return send(200, {items})
  }

  if (meterRole && (pathname === '/api/declarations/me/feed' || pathname === `/api/declarations/telemetry-sources/${sourceId}` || pathname === `/api/sources/${sourceId}`)) {
    const period = request.headers.authorization.includes('-exact-period-')
      ? {periodStart: '2025-12-31T23:00:00.000Z', periodEnd: '2026-01-01T23:00:00.000Z'}
      : {periodStart: '2026-09-16T08:00:00.000Z', periodEnd: '2026-09-16T10:00:00.000Z'}
    const source = {
      id: sourceId, type: 'API', status: 'COMPLETED', globalInstructionStatus: 'VALIDATED', createdAt: '2026-09-17T12:00:00Z',
      readOnly: true, canEdit: false, canDelete: false, canInstruct: false, canReconcile: false,
      metadata: {calculationStrategy: 'METER', totalWaterVolumeWithdrawn: 70, ...period},
      declarant: {id: zoneId, socialReason: 'Préleveur synthétique'},
      chunks: [{
        id: 'synthetic-meter-volume', calculationStrategy: 'METER', canEdit: false, canDelete: false, canReconcile: false,
        metadata: {...period},
        pointPrelevementId: meterId, pointPrelevement: {id: meterId, name: 'Point synthétique', flowType: 'PRELEVEMENT'},
        parameter: 'volume', metricType: {code: 'volume', name: 'Volume'}, unit: 'm³', frequency: '1 day',
        minDate: period.periodStart.slice(0, 10), maxDate: period.periodEnd.slice(0, 10), valuesCount: 1, _count: {chunkValues: 1},
        chunkValues: [{id: 'synthetic-volume-value', value: 70, metricTypeCode: 'volume', unit: 'm³', valueKind: 'COMPUTED', ...period}]
      }]
    }
    if (pathname === '/api/declarations/me/feed') {
      return send(200, {
        success: true,
        data: [{id: `telemetry-${sourceId}`, kind: 'TELEMETRY', createdAt: source.createdAt, source, declaration: {id: sourceId, dataSourceType: 'API', title: 'Données télérelevées', createdAt: source.createdAt}, url: `/mes-declarations/sources/${sourceId}`}],
        meta: {total: 1, countsByKind: {TELEMETRY: 1}, canCreateDeclaration: false, canCreateQuickDeclaration: false}, pagination: {hasNext: false}
      })
    }

    return send(200, {success: true, data: source})
  }

  if (meterRole && pathname === `/api/exploitations/${zoneId}`) {
    return send(200, {
      id: zoneId, status: 'EN_ACTIVITE', startDate: '2026-01-01', endDate: null,
      connectors: [{id: 'legacy-synthetic', connectorType: 'orange_live_objects', connectorParameters: {sourcePointId: 'LEGACY-002'}, rate: 25}],
      mostRecentAvailableDate: '2026-09-15', collecteurs: [],
      declarant: {id: zoneId, socialReason: 'Préleveur synthétique'},
      pointPrelevement: {id: meterId, name: 'Point synthétique'},
      right: {canEdit: request.headers.authorization.includes('-allocation-'), permissions: []}
    })
  }

  if (meterRole && pathname === `/api/points-prelevement/${meterId}`) {
    return send(200, {id: meterId, name: 'Point synthétique', flowType: 'PRELEVEMENT', right: {permissions: []}})
  }

  if (meterRole && pathname === `/api/points-prelevement/${meterId}/exploitations`) {
    return send(200, [])
  }

  if (meterRole && pathname === '/api/__meter-series-requests') {
    return send(200, meterRequests.get(request.headers.authorization) ?? [])
  }

  if (meterRole && pathname === '/api/__meter-reading-requests') {
    return send(200, readingRequests.get(request.headers.authorization) ?? [])
  }

  if (meterRole && pathname === `/api/exploitations/${zoneId}/meter-allocations`) {
    return send(200, {meterAllocations: [{
      id: 'allocation-synthetic', compteur: {id: meterId, serialNumber: 'SYNTHETIC-001'},
      percentage: '70', startDate: '2026-01-01', endDate: null, status: 'ACTIVE', provider: 'sample-provider',
      sync: {streamId, available: true, state: request.headers.authorization.includes('-allocation-') ? 'DISABLED' : 'SUCCESS', lastSuccessAt: '2026-09-17T10:00:00Z', lastReadingAt: '2026-09-16T08:11:43Z'},
      capabilities: {canReadGlobalReadings: meterRole === 'ADMIN', canEditAllocations: meterRole === 'ADMIN'}
    }]})
  }

  if (meterRole && pathname === '/api/__allocation-updates') {
    return send(200, allocationUpdates.get(request.headers.authorization) ?? [])
  }

  if (meterRole && pathname === '/api/meters/allocation-targets') {
    if (meterRole !== 'ADMIN') return send(403, {message: 'Droits insuffisants'})
    return send(200, {items: [{id: targetId, label: 'Nouvelle exploitation — Point voisin'}]})
  }

  if (meterRole && pathname === `/api/exploitations/${zoneId}/meters/${meterId}/allocation-settings`) {
    if (meterRole !== 'ADMIN') return send(403, {message: 'Droits insuffisants'})
    const unresolved = request.headers.authorization.includes('-unresolved-')
    const hadConflict = allocationConflicts.has(request.headers.authorization)
    const settings = {
      meter: {id: meterId, serialNumber: 'SYNTHETIC-001'}, stream: {id: streamId, provider: 'sample-provider', enabled: false},
      expectedVersion: hadConflict ? 'new-version' : 'original-version', minEffectiveDate: hadConflict ? '2026-09-19' : '2026-09-18',
      allocations: [
        {key: 'part-local', exploitationId: zoneId, exploitationLabel: 'Exploitation actuelle — Point synthétique', percentage: '70', additive: false, inScope: true, unresolved: false},
        {key: 'part-external', exploitationId: null, exploitationLabel: null, percentage: '30', additive: false, inScope: unresolved, unresolved}
      ]
    }
    if (request.method === 'PUT') {
      const parts = []
      for await (const part of request) parts.push(part)
      const body = JSON.parse(Buffer.concat(parts).toString())
      allocationUpdates.set(request.headers.authorization, [...(allocationUpdates.get(request.headers.authorization) ?? []), body])
      if (request.headers.authorization.includes('-conflict-') && !hadConflict) {
        allocationConflicts.add(request.headers.authorization)
        return send(409, {message: 'Version modifiée'})
      }

      return send(200, {...settings, expectedVersion: 'saved-version', allocations: body.allocations, recalculation: {published: 2, conflicts: 0, issues: []}})
    }

    return send(200, settings)
  }

  if (meterRole && pathname === `/api/exploitations/${zoneId}/meters/${meterId}/readings`) {
    if (meterRole !== 'ADMIN') {
      return send(403, {message: 'Droits insuffisants'})
    }

    if (request.headers.authorization.includes('-refresh-') && !refreshedMeters.has(request.headers.authorization)) {
      refreshedMeters.add(request.headers.authorization)
      return send(200, {items: [], nextCursor: null})
    }

    const cursor = new URL(request.url, 'http://127.0.0.1:3431').searchParams.get('cursor')
    const requests = readingRequests.get(request.headers.authorization) ?? []
    requests.push(cursor)
    readingRequests.set(request.headers.authorization, requests)
    const retryRefresh = request.headers.authorization.includes('-retry-first-')
    const retryPage = request.headers.authorization.includes('-retry-page-')
    if ((retryRefresh || retryPage) && requests.length === 2) return send(503, {message: 'Erreur synthétique temporaire'})
    const currentIndex = retryRefresh && requests.length > 2 ? '9999999999999999.1234' : '12300'
    return send(200, {
      items: cursor ? [{id: 'reading-2', observedAt: '2026-09-15T08:11:43Z', index: '12000', quality: 'Y', origin: 'Auto', admissible: false}]
        : [{id: 'reading-1', observedAt: '2026-09-16T08:11:43Z', index: currentIndex, quality: 'C', origin: 'Manuel', admissible: true}],
      nextCursor: cursor ? null : 'synthetic-page-2'
    })
  }

  if (meterRole && (pathname.endsWith('/documents') || pathname.endsWith('/regles'))) {
    return send(200, [])
  }

  if (meterRole && pathname.startsWith('/api/audit-history/')) {
    return send(200, {data: [], meta: {total: 0}})
  }

  if (meterRole && pathname === '/api/aggregated-series/options') {
    const includeMeters = new URL(request.url, 'http://127.0.0.1:3431').searchParams.get('includeMeterReadings') === 'true'
    const meterMinDate = request.headers.authorization.includes('-over-limit-') ? '2026-09-01' : '2026-09-16'
    return send(200, {parameters: [
      {id: 'volume:PRELEVEMENT', name: 'volume', metricTypeCode: 'volume', label: 'Volume prélevé', unit: 'm³', flowType: 'PRELEVEMENT', valueType: 'cumulative', minDate: '2026-09-14', maxDate: '2026-09-16', temporalOperators: ['sum'], defaultTemporalOperator: 'sum', availableFrequencies: ['1 day']},
      {id: 'index:PRELEVEMENT', name: 'index', metricTypeCode: 'index', label: 'Index historique', unit: 'm³', flowType: 'PRELEVEMENT', valueType: 'instantaneous', minDate: '2026-09-14', maxDate: '2026-09-16', temporalOperators: ['max'], defaultTemporalOperator: 'max', availableFrequencies: ['1 day']},
      ...(meterRole === 'ADMIN' && includeMeters ? [meterId, secondMeterId].map((id, index) => ({id: `index:meter:${id}`, meterId: id, meter: {id, serialNumber: `SYNTHETIC-00${index + 1}`, identifier: null}, readingSeries: true, name: 'index', metricTypeCode: 'index', label: `Index — compteur SYNTHETIC-00${index + 1}`, unit: 'm³', valueType: 'instantaneous', precision: 4, minDate: meterMinDate, maxDate: '2026-09-16', temporalOperators: ['raw'], defaultTemporalOperator: 'raw', availableFrequencies: ['instantaneous']})) : [])
    ].filter(parameter => !request.headers.authorization.includes('-meters-only-') || parameter.readingSeries)})
  }

  if (meterRole && pathname === '/api/aggregated-series') {
    const params = new URL(request.url, 'http://127.0.0.1:3431').searchParams
    const requestedMeter = params.get('meterId')
    if (requestedMeter) {
      if (meterRole !== 'ADMIN') return send(403, {message: 'Droits insuffisants'})
      if (![meterId, secondMeterId].includes(requestedMeter) || params.get('temporalOperator') !== 'raw' || params.get('aggregationFrequency') !== 'instantaneous') return send(400, {message: 'Contrat compteur invalide'})
      const requests = meterRequests.get(request.headers.authorization) ?? []
      requests.push(Object.fromEntries(params))
      meterRequests.set(request.headers.authorization, requests)
      const cursor = params.get('cursor')
      if (request.headers.authorization.includes('-over-limit-') && params.get('startDate') !== '2026-09-16') {
        const page = cursor ? Number(cursor.slice(-1)) : 0
        return send(200, {
          metadata: {readingSeries: true, meterId: requestedMeter, frequency: 'instantaneous', unit: 'm³'},
          values: [{date: '2026-09-01', values: Array.from({length: 5000}, (_, index) => ({readingId: `synthetic-${page}-${index}`, observedAt: new Date(Date.UTC(2026, 8, 1, 0, 0, page * 5000 + index)).toISOString(), value: String(index), index: String(index), admissible: true}))}],
          nextCursor: page < 4 ? `44444444-4444-4444-8444-44444444444${page + 1}` : null
        })
      }
      const offset = requestedMeter === secondMeterId ? 10_000 : 0
      const reading = (id, observedAt, index, admissible = true) => {
        admissible &&= !request.headers.authorization.includes('-excluded-')
        return {readingId: id, observedAt, time: new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', second: '2-digit'}).format(new Date(observedAt)), value: admissible ? String(index + offset) : null, index: String(index + offset), admissible, quality: admissible ? 'C' : 'Y', origin: 'Auto'}
      }
      return send(200, {
        metadata: {readingSeries: true, meterId: requestedMeter, valueType: 'instantaneous', frequency: 'instantaneous', unit: 'm³', precision: 4},
        values: [{date: '2026-09-16', values: cursor
          ? [reading('exact-3', '2026-09-16T12:13:45Z', 12302.4321), reading('exact-4', '2026-09-16T13:14:46Z', 12303.4321)]
          : [reading('exact-1', '2026-09-15T22:02:43Z', 12300.1234), reading('excluded', '2026-09-16T09:12:44Z', 12301, false)]}],
        nextCursor: cursor ? null : '44444444-4444-4444-8444-444444444444'
      })
    }

    return send(200, {metadata: {unit: 'm³', frequency: '1 day', valueType: params.get('metricTypeCode') === 'volume' ? 'cumulative' : 'instantaneous'}, values: ['2026-09-14', '2026-09-15', '2026-09-16'].map((date, index) => ({date, value: params.get('metricTypeCode') === 'volume' ? 100 : 500 + index}))})
  }

  return send(404, {message: 'No synthetic fixture for this route'})
})

const directory = resolve('storybook-static')
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon'
}
const stories = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1:3432').pathname)
    const file = resolve(directory, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(directory + sep)) {
      response.writeHead(403).end()
      return
    }

    const body = await readFile(file)
    response.writeHead(200, {'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream'})
    response.end(body)
  } catch {
    response.writeHead(404).end()
  }
})
api.listen(3431, '127.0.0.1')
stories.listen(3432, '127.0.0.1')

// Production sessions use Secure cookies. Exercise them over HTTPS on every
// browser, without weakening the application or committing a private key.
const tlsDirectory = mkdtempSync(join(tmpdir(), 'ple-browser-tls-'))
const tlsKey = join(tlsDirectory, 'key.pem')
const tlsCertificate = join(tlsDirectory, 'cert.pem')
execFileSync('openssl', [
  'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
  '-keyout', tlsKey, '-out', tlsCertificate, '-subj', '/CN=localhost',
  '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'
], {stdio: 'ignore'})
const secureFront = createSecureServer({
  key: readFileSync(tlsKey), cert: readFileSync(tlsCertificate)
}, (request, response) => {
  const upstream = proxyRequest({
    hostname: '127.0.0.1', port: 3417, path: request.url, method: request.method,
    headers: {...request.headers, 'x-forwarded-host': request.headers.host, 'x-forwarded-proto': 'https'}
  }, incoming => {
    response.writeHead(incoming.statusCode, incoming.headers)
    incoming.pipe(response)
  })
  upstream.on('error', () => {
    if (!response.headersSent) {
      response.writeHead(502)
    }

    response.end()
  })
  request.pipe(upstream)
})
secureFront.listen(3443, '127.0.0.1')
process.once('exit', () => rmSync(tlsDirectory, {recursive: true, force: true}))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    api.close()
    stories.close()
    secureFront.close()
  })
}
