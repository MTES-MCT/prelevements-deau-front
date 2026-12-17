// Synthetic chart scope, independent of real points and timeseries.
export const chartSeriesIds = {
  collecteur: '91111111-1111-4111-8111-111111111111',
  forbidden: '92222222-2222-4222-8222-222222222222',
  exploitation: '93333333-3333-4333-8333-333333333333',
  point: '94444444-4444-4444-8444-444444444444',
  preleveur: '95555555-5555-4555-8555-555555555555',
  meter: '96666666-6666-4666-8666-666666666666'
}
const exploitationPeriods = {
  after: {startDate: '2026-10-26T00:00:00.000Z', endDate: null},
  before: {startDate: null, endDate: '2019-12-31T00:00:00.000Z'}
}
const requests = new Map()
const controls = new Map()
export const isChartSeriesFixture = authorization => /^Bearer browser-test-chart-series-/.test(authorization ?? '')

export async function handleChartSeriesFixtureRequest(request, send) {
  const authorization = request.headers.authorization
  if (!isChartSeriesFixture(authorization)) return false
  const {pathname, searchParams} = new URL(request.url, 'http://127.0.0.1:3431')
  const piezo = authorization.startsWith('Bearer browser-test-chart-series-piezo-')
  const respond = (status, data) => { send(status, data); return true }
  const record = value => {
    requests.set(authorization, [...(requests.get(authorization) ?? []), value])
    return value
  }
  if (pathname === '/api/__chart-series-requests') return respond(200, requests.get(authorization) ?? [])
  if (pathname === '/api/__chart-series-control') {
    const control = controls.get(authorization) ?? {}
    if (searchParams.has('holdMetric')) {
      control.heldMetric = searchParams.get('holdMetric')
      control.gate = Promise.withResolvers()
    }
    if (searchParams.has('releaseMetric')) control.gate?.resolve()
    if (searchParams.has('indexOnly')) control.indexOnly = searchParams.get('indexOnly') === 'true'
    if (searchParams.has('legacyOptions')) control.legacyOptions = searchParams.get('legacyOptions') === 'true'
    if (searchParams.has('failDetails')) control.failDetails = Number(searchParams.get('failDetails'))
    if (searchParams.has('emptyVolume')) control.emptyVolume = searchParams.get('emptyVolume') === 'true'
    if (searchParams.has('failDebit')) control.failDebit = searchParams.get('failDebit') === 'true'
    if (searchParams.has('lateFlow')) control.lateFlow = searchParams.get('lateFlow') === 'true'
    if (searchParams.has('nativePrecision')) control.nativePrecision = searchParams.get('nativePrecision') === 'true'
    if (searchParams.has('exploitationPeriod')) control.exploitationPeriod = searchParams.get('exploitationPeriod')
    controls.set(authorization, control)
    return respond(200, {ok: true})
  }
  if (pathname === '/info' || pathname === '/api/info') return respond(200, {
    role: 'ADMIN', permissions: [], user: {id: chartSeriesIds.collecteur, email: 'chart@example.test'}, expiresAt: new Date(Date.now() + 3_600_000).toISOString()
  })
  if (pathname === '/api/users/me/zones') return respond(200, [])
  if (pathname === `/api/points-prelevement/${chartSeriesIds.point}`) return respond(200, {
    id: chartSeriesIds.point, name: 'Point du graphique synthétique', flowType: 'PRELEVEMENT'
  })
  if (pathname === `/api/points-prelevement/${chartSeriesIds.point}/exploitations`) return respond(200, [])
  if (pathname === '/api/declarants/search') return respond(200, {
    items: [{id: chartSeriesIds.collecteur, declarantRole: 'COLLECTEUR', declarantType: 'LEGAL_PERSON',
      socialReason: 'Collecteur du graphique synthétique', canReadDetail: true}],
    page: 1, pageSize: 25, total: 1, totalPages: 1, facets: {}
  })
  if (pathname === `/api/declarants/${chartSeriesIds.collecteur}/overview`) return respond(200, {
    id: chartSeriesIds.collecteur, userId: chartSeriesIds.collecteur, declarantRole: 'COLLECTEUR',
    declarantType: 'LEGAL_PERSON', socialReason: 'Collecteur du graphique synthétique',
    pointPrelevements: [], collecteurExploitations: [], right: {permissions: []}
  })
  if (pathname === `/api/exploitations/${chartSeriesIds.exploitation}`) return respond(200, {
    id: chartSeriesIds.exploitation, countingCode: '001', status: 'TERMINEE',
    startDate: '1981-01-01T00:00:00.000Z', endDate: '2035-12-31T00:00:00.000Z',
    ...exploitationPeriods[controls.get(authorization)?.exploitationPeriod],
    declarantUserId: chartSeriesIds.preleveur,
    declarant: {id: chartSeriesIds.preleveur, userId: chartSeriesIds.preleveur, declarantRole: 'PRELEVEUR', declarantType: 'LEGAL_PERSON', socialReason: 'Préleveur du graphique synthétique'},
    pointPrelevementId: chartSeriesIds.point,
    pointPrelevement: {id: chartSeriesIds.point, name: 'Point du graphique synthétique', flowType: 'PRELEVEMENT'},
    connectors: [], collecteurs: [], secondaryUsages: [], right: {canEdit: false, permissions: []}
  })
  if (pathname === `/api/exploitations/${chartSeriesIds.exploitation}/meter-allocations`) return respond(200, {meterAllocations: []})
  if (pathname === `/api/exploitations/${chartSeriesIds.exploitation}/documents` || pathname === `/api/preleveurs/${chartSeriesIds.preleveur}/regles`) return respond(200, [])
  if (pathname.startsWith('/api/audit-history/')) return respond(200, {data: [], meta: {total: 0}})
  if (pathname === '/api/aggregated-series/options') {
    record({path: pathname, query: Object.fromEntries(searchParams), method: request.method})
    const control = controls.get(authorization) ?? {}
    const summary = searchParams.get('detail') === 'summary' && !control.legacyOptions
    if (!summary && control.failDetails > 0) {
      control.failDetails--
      return respond(500, {message: 'Options temporairement indisponibles'})
    }
    if (piezo) return respond(200, {parameters: [{
      id: 'niveau piézométrique:PRELEVEMENT', name: 'niveau piézométrique', label: 'Niveau piézométrique',
      flowType: 'PRELEVEMENT', unit: 'm NGR', valueType: 'instantaneous',
      minDate: '2023-01-01', maxDate: '2026-10-31', temporalOperators: ['mean', 'min', 'max'],
      defaultTemporalOperator: 'mean', availableFrequencies: ['1 day', '1 week']
    }]})
    const parameters = [
      {id: 'volume:PRELEVEMENT', name: 'volume', metricTypeCode: 'volume', label: 'Volume prélevé', flowType: 'PRELEVEMENT', unit: 'm³', valueType: 'cumulative', temporalOperators: ['sum', 'max'], defaultTemporalOperator: 'sum'},
      {id: 'débit:PRELEVEMENT', name: 'débit', metricTypeCode: 'débit', label: 'Débit prélevé', flowType: 'PRELEVEMENT', unit: control.nativePrecision ? 'L/s' : 'm³/h', valueType: 'instantaneous', temporalOperators: ['mean', 'min', 'max'], defaultTemporalOperator: 'mean'}
    ]
    const indexes = [{id: 'index:PRELEVEMENT:exploitation:test', name: 'index', metricTypeCode: 'index', label: 'Index déclaré du compteur synthétique', flowType: 'PRELEVEMENT', unit: 'm³', valueType: 'instantaneous', temporalOperators: ['max'], defaultTemporalOperator: 'max', exploitationId: chartSeriesIds.exploitation}]
    if (control.exploitationPeriod) return respond(200, {
      ...(summary ? {detailsDeferred: true} : {}),
      parameters: summary ? [] : [{
        id: `index:meter:${chartSeriesIds.meter}`, meterId: chartSeriesIds.meter, readingSeries: true,
        name: 'index', metricTypeCode: 'index', label: 'Index — compteur synthétique historique', unit: 'm³', valueType: 'instantaneous',
        minDate: '2020-01-01', maxDate: '2026-09-01', temporalOperators: ['raw'], defaultTemporalOperator: 'raw', availableFrequencies: ['instantaneous']
      }]
    })
    return respond(200, {...(summary ? {detailsDeferred: true} : {}), parameters: [
      ...(control.indexOnly ? [] : parameters), ...(!summary ? indexes : [])
    ].map(parameter => ({
      ...parameter, minDate: control.lateFlow && parameter.name === 'débit' ? '2026-09-01' : '2020-01-01',
      maxDate: '2026-09-01', availableFrequencies: ['1 day', '1 week', '1 year']
    }))})
  }
  if (pathname === '/api/aggregated-series') {
    const entry = record({path: pathname, query: Object.fromEntries(searchParams), method: request.method, startedAt: Date.now()})
    if (searchParams.get('collecteurId') === chartSeriesIds.forbidden) return respond(403, {message: 'Périmètre interdit'})
    if (searchParams.get('exploitationId') === chartSeriesIds.exploitation
      && ['startDate', 'endDate'].some(key => searchParams.has(key) && !/^\d{4}-\d{2}-\d{2}$/.test(searchParams.get(key)))) {
      return respond(400, {message: 'Les dates doivent respecter le format YYYY-MM-DD'})
    }
    if (searchParams.has('startDate') && searchParams.has('endDate') && searchParams.get('startDate') > searchParams.get('endDate')) {
      return respond(400, {message: 'Le paramètre startDate doit être antérieur ou égal à endDate'})
    }
    const control = controls.get(authorization)
    if (control?.heldMetric === searchParams.get('metricTypeCode')) await control.gate.promise
    await new Promise(resolve => setTimeout(resolve, 100))
    entry.completedAt = Date.now()
    if (piezo) {
      const frequency = searchParams.get('aggregationFrequency')
      const offset = {mean: 0, min: -2, max: 2}[searchParams.get('temporalOperator')]
      const values = []
      for (let day = 0; day < 1400; day += frequency === '1 week' ? 7 : 1) {
        const date = new Date(Date.UTC(2023, 0, 1 + day)).toISOString().slice(0, 10)
        values.push({date, value: 38 + offset + 6 * Math.sin(day / 58) + Math.cos(day / 19)})
      }
      return respond(200, {
        metadata: {frequency, unit: 'm NGR', valueType: 'instantaneous', nativeTemporal: true, precision: 15},
        values
      })
    }
    if (control?.exploitationPeriod && searchParams.get('meterId') === chartSeriesIds.meter) return respond(200, {
      metadata: {readingSeries: true, meterId: chartSeriesIds.meter, frequency: 'instantaneous', unit: 'm³', valueType: 'instantaneous'},
      values: ['2020-01-01', '2026-09-01']
        .filter(date => date >= searchParams.get('startDate') && date <= searchParams.get('endDate'))
        .map(date => ({date, values: [{date: `${date}T12:00:00Z`, value: 100, admissible: true}]}))
    })
    const isTotal = searchParams.get('aggregationFrequency') === '1 year'
    const isVolume = searchParams.get('metricTypeCode') === 'volume'
    if (control?.lateFlow && searchParams.get('metricTypeCode') === 'débit') return respond(200, {
      metadata: {frequency: searchParams.get('aggregationFrequency'), unit: 'm³/h', valueType: 'instantaneous'},
      values: [{date: '2026-09-01', value: 0}]
    })
    if (control?.failDebit && searchParams.get('metricTypeCode') === 'débit') return respond(500, {message: 'Débit indisponible'})
    return respond(200, {
      metadata: {frequency: searchParams.get('aggregationFrequency'), unit: isVolume ? 'm³' : (control?.nativePrecision ? 'L/s' : 'm³/h'), valueType: isVolume ? 'cumulative' : 'instantaneous', exactVolumesEstimated: isVolume, hasUnverifiedDeclarations: isVolume,
        ...(control?.nativePrecision ? {nativeTemporal: true, precision: 15} : {})},
      values: control?.emptyVolume && isVolume ? [] : isTotal
        ? [{date: searchParams.get('startDate'), value: 77}]
        : [{date: '2020-01-01', value: isVolume ? (control?.nativePrecision ? 100000.123456 : 100) : 10}, {date: '2026-09-01', value: isVolume ? (control?.nativePrecision ? 200000.123456 : 200) : 20}]
    })
  }
  return false
}
