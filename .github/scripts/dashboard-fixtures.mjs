// Isolated synthetic dashboard API: no database or external requests.
import {dashboardOriginFixture} from './dashboard-origin-fixture.mjs'

const sessions = new Map()
const zones = [
  {id: '00000000-0000-4000-8000-000000000033', code: 'DEP-33', type: 'DEPARTEMENT', name: 'Gironde'},
  {id: '00000000-0000-4000-8000-000000000047', code: 'DEP-47', type: 'DEPARTEMENT', name: 'Lot-et-Garonne'},
  {id: '00000000-0000-4000-8000-000000000101', code: 'SAGE-DROPT', type: 'SAGE', name: 'Dropt'},
  {id: '00000000-0000-4000-8000-000000000102', code: 'SAGE-DROPT', type: 'PTGE', name: 'Vallée du Dropt'}
]

export function getDashboardFixtureRole(authorization = '') {
  const role = /^Bearer browser-test-dashboard-(admin|instructor|declarant)-/.exec(authorization)?.[1]
  return role?.toUpperCase() ?? null
}

function createDashboard(role, parameters, {noZones, onlyOne, collector, revokedZoneId, origins}) {
  const multiZone = role === 'ADMIN'
  let accessible = multiZone ? zones.slice(0, 3) : role === 'DECLARANT' ? zones.slice(2) : zones
  if (revokedZoneId) accessible = accessible.filter(zone => zone.id !== revokedZoneId)
  if (noZones) accessible = []
  if (onlyOne) accessible = accessible.slice(0, 1)
  const requested = parameters.get('zones')?.split(',') ?? ['DEP-33']
  const selected = multiZone ? accessible.filter(zone => requested.includes(zone.code))
    : [accessible.find(zone => zone.id === parameters.get('zoneId')) ?? accessible[0]].filter(Boolean)
  const selectedZoneCodes = selected.map(zone => zone.code)
  const totalPoints = multiZone ? selected.length * 10 : (zones.indexOf(selected[0]) + 1) * 10
  const periodType = parameters.get('periodType') || 'month'
  const period = parameters.get('period') || (periodType === 'week' ? '2026-W39' : '2026-09')
  const declaredPoints = period === '2025-11' ? 0 : selectedZoneCodes.length * 2
  const year = Number(parameters.get('year')) || 2026
  const usage = {id: 'synthetic-irrigation', code: '2', label: 'Irrigation'}
  const volume = (year === 2026 ? 20 : 10) * (multiZone ? 1 : totalPoints / 10)
  const waterBodyTypes = parameters.get('waterBodyTypes')

  const result = {
    scope: role === 'DECLARANT' ? (collector ? 'COLLECTOR' : 'DECLARANT') : 'TERRITORY',
    zones: accessible,
    ...(multiZone ? {} : {selectedZoneId: selected[0]?.id ?? null}),
    selectedZoneCodes,
    unknownZoneCodes: [],
    metrics: {totalPoints, usageDistribution: []},
    registeredPrelevements: {
      totalPointsCount: totalPoints,
      declaredPointsCount: declaredPoints,
      missingPointsCount: totalPoints - declaredPoints,
      canListMissingPoints: role !== 'DECLARANT',
      selectedPeriodType: periodType,
      selectedPeriod: period,
      periodOptions: periodType === 'week'
        ? [{value: '2026-W39', label: 'Semaine 39'}, {value: '2026-W38', label: 'Semaine 38'}]
        : [{value: '2026-09', label: 'Septembre 2026'}, {value: '2026-08', label: 'Août 2026'}],
      byUsage: [{
        usage,
        totalPointsCount: totalPoints,
        declaredPointsCount: declaredPoints,
        missingPointsCount: selectedZoneCodes.length * 8
      }]
    },
    volumesByUsage: {
      selectedYear: year,
      yearOptions: [2026, 2025],
      selectedWaterBodyTypes: waterBodyTypes === '__none__' ? [] : waterBodyTypes?.split(',') ?? ['SUPERFICIELLE', 'SOUTERRAIN', 'TRANSITION'],
      charts: {withdrawn: {
        key: 'withdrawn', title: 'Volumes prélevés par usage', unit: 'm³',
        usages: [{usage, total: volume, hasData: true}],
        months: [{monthKey: `${year}-01`, shortLabel: 'Janv.', label: `Janvier ${year}`, usages: [{usage, volume}]}]
      }}
    }
  }
  if (origins && parameters.has('origin')) {
    result.volumesByUsage = dashboardOriginFixture(parameters, selectedZoneCodes)
  }

  const sections = parameters.get('sections')?.split(',')
  if (sections) {
    for (const section of ['metrics', 'registeredPrelevements', 'volumesByUsage']) {
      if (!sections.includes(section)) delete result[section]
    }
  }
  return result
}

const missingPointId = i => `71111111-1111-4111-8111-${String(i).padStart(12, '0')}`
const usageOptions = [
  {id: '81111111-1111-4111-8111-111111111111', code: '2', label: 'Irrigation'},
  {id: '81111111-1111-4111-8111-111111111112', code: '5', label: 'Eau potable', color: '#1D70B8'}
]

function missingPointFixture(n) {
  return {
    id: missingPointId(n), name: 'Point synthétique ' + n, flowType: n % 2 ? 'PRELEVEMENT' : 'REJET',
    communeName: n % 2 ? 'Eymet' : 'Branne', canReadDetail: n !== 2,
    usages: n === 1 ? usageOptions : [usageOptions[n % 2]],
    establishments: n === 1 ? [{name: 'Verger du Levant', countingCodes: ['EX-101', 'EX-103']}, {name: 'Ferme des Prés', countingCodes: ['EX-102']}]
      : n === 2 ? [{name: null, countingCodes: ['EX-202']}] : []
  }
}

function missingPointsFixture(dashboard, params) {
  const block = dashboard.registeredPrelevements
  const unfilteredTotal = block.missingPointsCount
  const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const items = Array.from({length: unfilteredTotal}, (_, i) => missingPointFixture(i + 1)).filter(point =>
    (!params.get('usageId') || point.usages.some(u => u.id === params.get('usageId')))
    && normalize([point.name, point.communeName, ...point.establishments.flatMap(e => [e.name ?? '', ...e.countingCodes])].join(' ')).includes(normalize(params.get('q') ?? '')))
  const total = items.length
  const pageSize = Number(params.get('pageSize')) || 25
  const page = Math.min(Number(params.get('page')) || 1, Math.max(1, Math.ceil(total / pageSize)))
  return {
    zones: dashboard.zones.filter(z => params.has('zoneId') ? z.id === params.get('zoneId') : dashboard.selectedZoneCodes.includes(z.code)),
    periodLabel: block.periodOptions.find(p => p.value === block.selectedPeriod)?.label ?? (block.selectedPeriod === '2025-11' ? 'Novembre 2025' : block.selectedPeriod),
    usageOptions, total, unfilteredTotal,
    page, pageSize, points: items.slice((page - 1) * pageSize, page * pageSize)
  }
}

function waterResources(pathname, enabled) {
  if (!enabled || !pathname.endsWith('/flows')) return {stations: [], warnings: []}
  return {
    source: 'Source synthétique', warnings: [],
    stations: [{
      id: 'synthetic-flow', type: 'FLOW_STATION', label: 'Station synthétique du Dropt', stationCode: 'SYNTHETIC001',
      coordinates: {type: 'Point', coordinates: [0.3, 44.7]}, zones: [], latestObservationAt: '2026-09-15T06:00:00Z',
      values: [
        {at: '2026-09-15T00:00:00Z', valueLitersPerSecond: 100, granularity: 'INSTANTANEOUS'},
        {at: '2026-09-15T06:00:00Z', valueLitersPerSecond: 120, granularity: 'INSTANTANEOUS'}
      ]
    }]
  }
}

export async function handleDashboardFixtureRequest(request, send) {
  const role = getDashboardFixtureRole(request.headers.authorization)
  if (!role) return false
  const url = new URL(request.url, 'http://127.0.0.1:3431')
  const {pathname} = url
  const state = sessions.get(request.headers.authorization) ?? {requests: [], allRequests: [], stations: false, holdNext: false, release: null}
  state.origins = request.headers.authorization.includes('-origin-fixture-')
  state.collector = request.headers.authorization.includes('dashboard-declarant-collector-')
  const declarantRole = role === 'DECLARANT' ? (state.collector ? 'COLLECTEUR' : 'PRELEVEUR') : null
  sessions.set(request.headers.authorization, state)
  if (pathname.startsWith('/api/dashboard/') || pathname === '/api/campaigns/summary') state.allRequests.push({pathname, parameters: Object.fromEntries(url.searchParams)})

  if (pathname === '/info' || pathname === '/api/info') {
    send(200, {
      role, declarantRole,
      permissions: state.noZones ? [] : ['zone.dashboard.read'],
      user: {id: '11111111-1111-4111-8111-111111111111', firstName: 'Camille', email: 'dashboard@example.test', declarantRole},
      expiresAt: new Date(Date.now() + 3_600_000).toISOString()
    })
  } else if (pathname === '/api/__dashboard-requests') {
    send(200, url.searchParams.has('all') ? state.allRequests : state.requests)
  } else if (pathname === '/api/__dashboard-control' && request.method === 'POST') {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const command = JSON.parse(Buffer.concat(chunks).toString())
    if (command.holdNext) state.holdNext = true
    if (command.holdStatistics) state.holdStatistics = true
    if (command.holdCampaign) state.holdCampaign = true
    if (command.releaseCampaign && state.releaseCampaign) state.releaseCampaign()
    if (command.revokeZone) state.revokedZoneId = command.revokeZone
    if (typeof command.noZones === 'boolean') state.noZones = command.noZones
    if (typeof command.onlyOne === 'boolean') state.onlyOne = command.onlyOne
    if (typeof command.stations === 'boolean') state.stations = command.stations
    if (command.releaseStatus && state.release) state.release(command.releaseStatus)
    send(200, {ok: true})
  } else if (pathname === '/api/dashboard/territory') {
    state.requests.push(Object.fromEntries(url.searchParams))
    let status = 200
    if (state.holdNext || (state.holdStatistics && url.searchParams.get('sections') === 'registeredPrelevements,volumesByUsage')) {
      state.holdNext = false
      state.holdStatistics = false
      const pending = Promise.withResolvers()
      state.release = pending.resolve
      status = await pending.promise
      state.release = null
    }
    if (url.searchParams.get('zoneId') && url.searchParams.get('zoneId') === state.revokedZoneId) status = 403
    send(status, status === 200 ? createDashboard(role, url.searchParams, state) : {message: 'Erreur synthétique de chargement du territoire'})
  } else if (pathname === '/api/dashboard/origin-comparison') {
    const chosen = createDashboard(role, url.searchParams, state).zones.find(zone => zone.id === url.searchParams.get('zoneId'))
    if (chosen) send(200, {...dashboardOriginFixture(url.searchParams, [chosen.code]), zoneId: chosen.id})
    else send(403, {message: 'Territoire inaccessible'})
  } else if (pathname === '/api/dashboard/missing-points') {
    if (role === 'DECLARANT') send(403, {message: 'Liste inaccessible'})
    else send(200, missingPointsFixture(createDashboard(role, url.searchParams, state), url.searchParams))
  } else if (/^\/api\/points-prelevement\/71111111-1111-4111-8111-\d{12}$/.test(pathname)) {
    const point = missingPointFixture(Number(pathname.split('-').at(-1)))
    if (!point.canReadDetail) send(403, {message: 'Fiche indisponible'})
    else send(200, {...point, waterBodyType: 'SUPERFICIELLE', right: {permissions: []}, documents: [], regles: []})
  } else if (pathname === '/api/dashboard/map') {
    send(200, {points: [], capabilities: {}})
  } else if (pathname.startsWith('/api/dashboard/water-resources/')) {
    send(200, waterResources(pathname, state.stations))
  } else if (pathname === '/api/campaigns/summary') {
    if (state.holdCampaign) {
      state.holdCampaign = false
      const pending = Promise.withResolvers()
      state.releaseCampaign = pending.resolve
      await pending.promise
      state.releaseCampaign = null
    }
    send(200, {success: true, data: {hasCampaigns: false, items: []}})
  } else if (pathname === '/api/declarations/allowed-types') {
    send(200, {data: [], meta: {canCreateDeclaration: false, canCreateQuickDeclaration: false}})
  } else if (pathname === '/api/aggregated-series/options') {
    send(200, {parameters: []})
  } else {
    return false
  }

  return true
}
