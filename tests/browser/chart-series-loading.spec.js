import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {test, expect} from '@playwright/test'
import {encode} from 'next-auth/jwt'
import {chartSeriesIds} from '../../.github/scripts/chart-series-fixtures.mjs'

const frontUrl = 'https://127.0.0.1:3443'
test.use({ignoreHTTPSErrors: true})

async function authenticate(context, {expired = false, piezo = false} = {}) {
  const apiToken = `browser-test-chart-series-${piezo ? 'piezo-' : ''}${randomUUID()}`
  const token = await encode({secret: 'browser-tests-only-never-a-real-secret', token: {
    sub: chartSeriesIds.collecteur, token: apiToken, role: 'ADMIN', permissions: [],
    apiExpiresAt: new Date(Date.now() + (expired ? -3600_000 : 3600_000)).toISOString(), infoRefreshedAt: Date.now(),
    userInfo: {id: chartSeriesIds.collecteur, email: 'chart@example.test'}
  }, maxAge: 3600})
  await context.addCookies(['next-auth.session-token', '__Secure-next-auth.session-token'].map(name => ({name, value: token, url: frontUrl, httpOnly: true, secure: true, sameSite: 'Lax'})))
  return apiToken
}

async function getRequests(context, apiToken) {
  const response = await context.request.get('http://127.0.0.1:3431/api/__chart-series-requests', {headers: {authorization: `Bearer ${apiToken}`}})
  expect(response.ok()).toBe(true)
  return response.json()
}
const aggregates = requests => requests.filter(request => request.path === '/api/aggregated-series')

async function controlFixture(context, apiToken, params) {
  const response = await context.request.get(`http://127.0.0.1:3431/api/__chart-series-control?${new URLSearchParams(params)}`, {headers: {authorization: `Bearer ${apiToken}`}})
  expect(response.ok()).toBe(true)
}

function getChartModulePath() {
  // Resolve the actual dynamic module from the production build. UI strings
  // are escaped by minification and cannot reliably identify its bundle.
  const buildRoot = new URL('../../.next/', import.meta.url)
  const manifest = JSON.parse(readFileSync(new URL('react-loadable-manifest.json', buildRoot), 'utf8'))
  const chartModule = manifest['components/points-prelevement/series-explorer.js -> ./series-explorer-content.js']
  const chartFiles = chartModule.files.filter(file => file.endsWith('.js')
    && readFileSync(new URL(file, buildRoot), 'utf8').includes(`${chartModule.id}:`))
  expect(chartFiles).toHaveLength(1)
  return `/_next/${chartFiles[0]}`
}

test('la fiche du point charge les séries avant hydratation et les réutilise sans doublon', async ({page, context}) => {
  const apiToken = await authenticate(context)
  const scripts = Promise.withResolvers()
  await page.route('**/*', async route => {
    const request = route.request()
    if (![frontUrl, 'http://127.0.0.1:3417'].includes(new URL(request.url()).origin)) return route.abort()
    if (request.resourceType() === 'script') await scripts.promise
    return route.continue()
  })
  await controlFixture(context, apiToken, {holdMetric: 'débit'})
  try {
    await page.goto(`${frontUrl}/points-prelevement/${chartSeriesIds.point}`, {waitUntil: 'commit'})
    await expect.poll(async () => aggregates(await getRequests(context, apiToken)).length).toBe(2)
    const requests = await getRequests(context, apiToken)
    expect(requests.filter(request => request.path.endsWith('/options')).map(request => request.query))
      .toEqual([{pointIds: chartSeriesIds.point, view: 'chart', detail: 'summary'}])
    for (const {query} of aggregates(requests)) {
      expect(query).toMatchObject({pointIds: chartSeriesIds.point, startDate: '2020-01-01', endDate: '2026-09-01', aggregationFrequency: '1 week'})
    }
    scripts.resolve()
    await expect(page.getByLabel('Totaux sur la période affichée')).toContainText(/300\s*m³/, {timeout: 15_000})
    await expect(page.getByRole('status').filter({hasText: /Chargement : Débit/})).toBeVisible()
  } finally {
    scripts.resolve()
    await controlFixture(context, apiToken, {releaseMetric: 'débit'})
  }
  await expect(page.getByRole('status').filter({hasText: /Chargement : Débit/})).toHaveCount(0)
  await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible()
  const requests = await getRequests(context, apiToken)
  expect(requests.filter(request => request.path.endsWith('/options'))).toHaveLength(1)
  expect(aggregates(requests)).toHaveLength(2)
})

test('une exploitation de 1981 à 2035 ne charge que les dates effectives des relevés, sans heure', async ({page, context}) => {
  const apiToken = await authenticate(context)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort())
  await page.goto(`${frontUrl}/exploitations/${chartSeriesIds.exploitation}`)
  await expect(page.getByText(/^Exploitation - Point du graphique synthétique x /)).toBeVisible()
  // The exploitation header can place the deferred chart below the viewport.
  await page.getByText('Ressources', {exact: true}).scrollIntoViewIfNeeded()
  await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible({timeout: 15_000})
  await expect(page.getByText('Certaines mesures proviennent de déclarations non vérifiées ou à clarifier.')).toBeVisible()
  await expect(page.getByLabel('Totaux sur la période affichée')).toContainText(/300\s*m³/)
  await expect.poll(async () => aggregates(await getRequests(context, apiToken)).filter(request => request.completedAt).length).toBe(2)
  const requests = await getRequests(context, apiToken)
  expect(requests.filter(request => request.path.endsWith('/options'))).toHaveLength(1)
  expect(aggregates(requests)).toHaveLength(2)
  for (const request of aggregates(requests)) {
    expect(request.query).toMatchObject({
      exploitationId: chartSeriesIds.exploitation, preleveurId: chartSeriesIds.preleveur, pointIds: chartSeriesIds.point,
      startDate: '2020-01-01', endDate: '2026-09-01', aggregationFrequency: '1 week'
    })
  }
  // Next keeps an empty route announcer with role=alert in the document.
  await expect(page.getByRole('alert').filter({hasText: /\S/})).toHaveCount(0)
  await expect(page.getByText(/fails to match|required pattern|YYYY-MM-DD/)).toHaveCount(0)
  expect(errors).toEqual([])
})

for (const [period, boundary, label] of [['after', '2026-10-26', 'commençant après'], ['before', '2019-12-31', 'terminée avant']]) {
  test(`une exploitation ${label} les relevés historiques conserve sa borne et affiche l’absence de données`, async ({page, context}) => {
    const apiToken = await authenticate(context)
    await controlFixture(context, apiToken, {exploitationPeriod: period})
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort())
    await page.goto(`${frontUrl}/exploitations/${chartSeriesIds.exploitation}`)
    await page.getByText('Ressources', {exact: true}).scrollIntoViewIfNeeded()
    await expect(page.getByText(/Aucune donnée.*(?:disponible|période)/).first()).toBeVisible({timeout: 15_000})
    const requests = await getRequests(context, apiToken)
    expect(requests.filter(request => request.path.endsWith('/options'))).toHaveLength(2)
    expect(aggregates(requests)).toHaveLength(1)
    expect(aggregates(requests)[0].query).toMatchObject({
      exploitationId: chartSeriesIds.exploitation, meterId: chartSeriesIds.meter,
      startDate: boundary, endDate: boundary, aggregationFrequency: 'instantaneous', temporalOperator: 'raw'
    })
    await expect(page.getByRole('alert').filter({hasText: /\S/})).toHaveCount(0)
    await expect(page.getByLabel('Totaux sur la période affichée')).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('les séries natives affichent un total au dixième et envoient le choix d’agrégation du débit', async ({page, context}) => {
  const apiToken = await authenticate(context)
  await controlFixture(context, apiToken, {nativePrecision: 'true'})
  await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
  const chart = page.getByRole('figure', {name: 'Graphique séries temporelles'})
  await expect(chart).toBeVisible({timeout: 15_000})
  const ticks = chart.locator('.MuiChartsAxis-directionY .MuiChartsAxis-tickLabel')
  await expect(ticks.first()).toBeVisible()
  const labels = await ticks.allTextContents()
  expect(labels.length).toBeGreaterThan(1)
  expect(labels.some(text => !text.trim() || /,\d{2}|…|\.{3}/.test(text))).toBe(false)
  const totals = page.getByLabel('Totaux sur la période affichée')
  await expect(totals).toContainText(/300\s*000,2\s*m³/)
  const operator = page.getByRole('combobox', {name: 'Agrégation Débit prélevé (L/s)', exact: true})
  await expect(operator).toHaveValue('mean')
  for (const choice of ['min', 'max']) {
    await operator.selectOption(choice)
    await expect.poll(async () => aggregates(await getRequests(context, apiToken)).some(
      ({query, completedAt}) => completedAt && query.metricTypeCode === 'débit' && query.temporalOperator === choice
    )).toBe(true)
    await expect(operator).toHaveValue(choice)
    await expect(totals).toContainText(/300\s*000,2\s*m³/)
  }
})

test('DSFR reste actif après navigation client vers une fiche déclarant', async ({page, context}) => {
  await authenticate(context)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const chartPath = getChartModulePath()
  const chartGate = Promise.withResolvers()
  let chartModuleWaiting = false
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (![frontUrl, 'http://127.0.0.1:3417'].includes(url.origin)) return route.abort()
    if (url.pathname === chartPath) {
      chartModuleWaiting = true
      await chartGate.promise
    }
    return route.continue()
  })
  await page.goto(`${frontUrl}/declarants`)
  await expect(page.getByRole('heading', {name: 'Déclarants', exact: true})).toBeVisible()
  await page.evaluate(() => { window.dsfrNavigationMarker = true })
  await page.getByRole('link', {name: 'Consulter', exact: true}).click()
  await expect(page).toHaveURL(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
  await expect(page.getByRole('link', {name: 'Gérer le déclarant', exact: true})).toBeVisible()
  expect(await page.evaluate(() => window.dsfrNavigationMarker)).toBe(true)
  const settings = page.getByRole('button', {name: "Paramètres d'affichage", exact: true})
  await expect(settings).toHaveAttribute('data-fr-js-modal-button', 'true')
  const modal = page.locator('#fr-theme-modal')
  // Check DSFR while the chart is still loading, then after its layout is
  // rendered. The async chart must not move the footer during the test click.
  try {
    await expect.poll(() => chartModuleWaiting).toBe(true)
    await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toHaveCount(0)
    await settings.click()
    await expect(modal).toBeVisible()
    await modal.getByRole('button', {name: 'Fermer', exact: true}).click()
    await expect(modal).not.toBeVisible()
  } finally {
    chartGate.resolve()
  }
  await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible({timeout: 15_000})
  await settings.click()
  await expect(modal).toBeVisible()
  await modal.getByRole('button', {name: 'Fermer', exact: true}).click()
  await expect(modal).not.toBeVisible()
  const revealBreadcrumb = page.getByRole('button', {name: 'Voir le fil d’Ariane', exact: true})
  if (await revealBreadcrumb.isVisible()) await revealBreadcrumb.click()
  await page.getByRole('link', {name: 'Déclarants', exact: true}).last().click()
  await expect(page.getByRole('heading', {name: 'Déclarants', exact: true})).toBeVisible()
  expect(errors.filter(error => /dsfr|start is not a function/i.test(error))).toEqual([])
})

test('le volume SSR arrive avant le débit et les index ne chargent qu’à l’ouverture du sélecteur', async ({page, context}) => {
  const apiToken = await authenticate(context)
  await controlFixture(context, apiToken, {holdMetric: 'débit'})
  let browserAggregates = 0
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/aggregated-series') browserAggregates++ })
  try {
    await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`, {waitUntil: 'commit'})
    await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible({timeout: 15_000})
    await expect(page.getByLabel('Totaux sur la période affichée')).toContainText(/300\s*m³/)
    await expect(page.getByRole('status').filter({hasText: /Chargement : Débit/})).toBeVisible()
    const requests = await getRequests(context, apiToken)
    expect(aggregates(requests)).toHaveLength(2)
    expect(aggregates(requests).find(request => request.query.metricTypeCode === 'débit').completedAt).toBeUndefined()
    expect(requests.filter(request => request.path.endsWith('/options')).map(request => request.query.detail)).toEqual(['summary'])
    expect(browserAggregates).toBe(0)
  } finally {
    await controlFixture(context, apiToken, {releaseMetric: 'débit'})
  }
  await expect(page.getByRole('status').filter({hasText: /Chargement : Débit/})).toHaveCount(0)
  await page.getByRole('button', {name: 'Paramètres à afficher', exact: true}).click()
  await expect(page.getByText('Index déclaré du compteur synthétique', {exact: true})).toBeVisible()
  expect((await getRequests(context, apiToken)).filter(request => request.path.endsWith('/options'))).toHaveLength(2)
  expect(aggregates(await getRequests(context, apiToken))).toHaveLength(2)
  await page.keyboard.press('Escape')
  await page.getByRole('button', {name: 'Paramètres à afficher', exact: true}).click()
  expect((await getRequests(context, apiToken)).filter(request => request.path.endsWith('/options'))).toHaveLength(2)
})

test('une erreur de chargement des index conserve le graphe et permet de réessayer', async ({page, context}) => {
  const apiToken = await authenticate(context)
  await controlFixture(context, apiToken, {failDetails: '1'})
  await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
  await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible({timeout: 15_000})
  await page.getByRole('button', {name: 'Paramètres à afficher', exact: true}).click()
  await expect(page.getByRole('alert').filter({hasText: 'Impossible de charger les index'})).toBeVisible()
  await expect(page.getByLabel('Totaux sur la période affichée')).toContainText(/300\s*m³/)
  await page.getByRole('button', {name: 'Réessayer', exact: true}).click()
  await expect(page.getByText('Index déclaré du compteur synthétique', {exact: true})).toBeVisible()
  expect(aggregates(await getRequests(context, apiToken))).toHaveLength(2)
})

test('un volume vide reste sans total quand un autre paramètre échoue', async ({page, context}) => {
  const apiToken = await authenticate(context)
  await controlFixture(context, apiToken, {emptyVolume: 'true', failDebit: 'true'})
  await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
  await expect(page.getByRole('alert').filter({hasText: /Débit prélevé/})).toBeVisible({timeout: 15_000})
  await expect(page.getByText('Total indisponible', {exact: false})).toHaveCount(0)
  await expect(page.getByLabel('Totaux sur la période affichée')).toHaveCount(0)
})

test('une série SSR devenue non sélectionnée ne revient pas après sa résolution tardive', async ({page, context}) => {
  const apiToken = await authenticate(context)
  await controlFixture(context, apiToken, {holdMetric: 'débit'})
  try {
    await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`, {waitUntil: 'commit'})
    const totals = page.getByLabel('Totaux sur la période affichée')
    await expect(totals).toContainText(/300\s*m³/, {timeout: 15_000})
    const selector = page.getByRole('button', {name: 'Paramètres à afficher', exact: true})
    await selector.click()
    await page.getByRole('option', {name: /Débit prélevé/}).click()
    await page.keyboard.press('Escape')
    await expect(selector).not.toContainText('Débit')
    await controlFixture(context, apiToken, {releaseMetric: 'débit'})
    await expect.poll(async () => aggregates(await getRequests(context, apiToken)).every(request => request.completedAt)).toBe(true)
    await expect(selector).not.toContainText('Débit')
    await expect(totals).toContainText(/300\s*m³/)
    expect(aggregates(await getRequests(context, apiToken))).toHaveLength(2)
  } finally {
    await controlFixture(context, apiToken, {releaseMetric: 'débit'})
  }
})

for (const mode of ['indexOnly', 'legacyOptions']) {
  test(`la compatibilité ${mode} recharge les options complètes sans perdre le graphe`, async ({page, context}) => {
    const apiToken = await authenticate(context)
    await controlFixture(context, apiToken, {[mode]: 'true'})
    await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
    await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible({timeout: 15_000})
    const requests = await getRequests(context, apiToken)
    expect(requests.filter(request => request.path.endsWith('/options'))).toHaveLength(2)
    expect(aggregates(requests)).toHaveLength(mode === 'indexOnly' ? 1 : 2)
    if (mode === 'indexOnly') expect(aggregates(requests)[0].query.metricTypeCode).toBe('index')
  })
}

test('charge les agrégats en parallèle avant le module graphique et conserve tout l’historique', async ({page, context}) => {
  const apiToken = await authenticate(context)
  const chartPath = getChartModulePath()
  let releaseChart
  let chartModuleWaiting = false
  const chartGate = new Promise(resolve => { releaseChart = resolve })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (![frontUrl, 'http://127.0.0.1:3417'].includes(url.origin)) return route.abort()
    if (url.pathname === chartPath) {
      chartModuleWaiting = true
      await chartGate
    }
    return route.continue()
  })
  try {
    await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`, {waitUntil: 'domcontentloaded'})
    await expect.poll(() => chartModuleWaiting).toBe(true)
    await expect.poll(async () => aggregates(await getRequests(context, apiToken)).filter(request => request.completedAt).length).toBe(2)
    expect(await page.getByRole('figure', {name: 'Graphique séries temporelles'}).count()).toBe(0)
    const requests = await getRequests(context, apiToken)
    const initial = aggregates(requests)
    expect(initial[1].startedAt).toBeLessThan(initial[0].completedAt)
    expect(requests.every(request => request.query.view === 'chart')).toBe(true)
    for (const request of initial) {
      expect(request.method).toBe('GET')
      expect(request.query).toMatchObject({collecteurId: chartSeriesIds.collecteur, startDate: '2020-01-01', endDate: '2026-09-01', aggregationFrequency: '1 week'})
    }
  } finally {
    releaseChart()
  }
  await expect(page.getByLabel('Totaux sur la période affichée')).toContainText(/Total prélevé\s*:\s*300\s*m³/)
  await expect(page.getByText(/certains volumes sont répartis entre les périodes à titre estimatif/)).toBeVisible()
  await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible()
  // A full-range resolution suggestion must reuse the same effective request.
  expect(aggregates(await getRequests(context, apiToken))).toHaveLength(2)
})

test('la route protège la session et conserve les refus API sans redirection HTML', async ({context}) => {
  const query = `collecteurId=${chartSeriesIds.collecteur}&metricTypeCode=volume&aggregationFrequency=1%20week`
  let response = await context.request.get(`${frontUrl}/api/aggregated-series?${query}`)
  expect(response.status()).toBe(401)
  expect(response.headers()['cache-control']).toBe('private, no-store')
  expect(response.headers()['content-type']).toContain('application/json')
  await authenticate(context, {expired: true})
  response = await context.request.get(`${frontUrl}/api/aggregated-series?${query}`)
  expect(response.status()).toBe(401)
  await authenticate(context)
  response = await context.request.get(`${frontUrl}/api/aggregated-series?${query.replace(chartSeriesIds.collecteur, chartSeriesIds.forbidden)}`)
  expect(response.status()).toBe(403)
  expect(await response.json()).toEqual({message: 'Périmètre interdit'})
})

test('le zoom au clavier conserve l’historique et demande un total exact de la fenêtre', async ({page, context}) => {
  const apiToken = await authenticate(context)
  await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort())
  await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
  await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible({timeout: 15_000})
  const totals = page.getByLabel('Totaux sur la période affichée')
  await expect(totals).toContainText(/300\s*m³/)
  await page.getByRole('slider').nth(1).press('ArrowLeft')
  // WebKit may finish the chart render after the exact-total response arrives.
  await expect(totals).toContainText(/77\s*m³/, {timeout: 15_000})
  const requests = aggregates(await getRequests(context, apiToken))
  expect(requests.filter(request => request.query.aggregationFrequency === '1 year').map(request => request.query)).toEqual([
    expect.objectContaining({metricTypeCode: 'volume', temporalOperator: 'sum', startDate: '2020-01-01', endDate: '2026-08-31'})
  ])
  expect(requests.filter(request => request.query.aggregationFrequency === '1 week')).toHaveLength(2)
})

test('un changement d’agrégation annule la lecture précédente et ignore sa réponse', async ({page, context}) => {
  await authenticate(context)
  let releaseMaximum
  let maximumRequested = false
  let maximumAborted = false
  const maximumGate = new Promise(resolve => { releaseMaximum = resolve })
  page.on('requestfailed', request => {
    if (new URL(request.url()).searchParams.get('temporalOperator') === 'max') maximumAborted = true
  })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (![frontUrl, 'http://127.0.0.1:3417'].includes(url.origin)) return route.abort()
    if (url.pathname !== '/api/aggregated-series' || url.searchParams.get('temporalOperator') !== 'max') return route.continue()
    maximumRequested = true
    await maximumGate
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({metadata: {frequency: '1 week'}, values: [{date: '2020-01-01', value: 999}]})}).catch(() => {})
  })
  try {
    await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
    // The lazy chart can mount after the page load event on a busy CI runner.
    await expect(page.getByRole('figure', {name: 'Graphique séries temporelles'})).toBeVisible({timeout: 15_000})
    const totals = page.getByLabel('Totaux sur la période affichée')
    await expect(totals).toContainText(/300\s*m³/)
    const operator = page.getByRole('combobox', {name: 'Agrégation Volume prélevé (m³)', exact: true})
    await operator.selectOption('max')
    await expect.poll(() => maximumRequested).toBe(true)
    await operator.selectOption('sum')
    await expect.poll(() => maximumAborted).toBe(true)
    releaseMaximum()
    await expect(totals).toContainText(/300\s*m³/)
    await expect(totals).not.toContainText('999')
  } finally {
    releaseMaximum()
  }
})

test('le changement de paramètre conserve les dates du curseur et permet de retrouver une mesure nulle hors zoom', async ({page, context}) => {
  const apiToken = await authenticate(context)
  await controlFixture(context, apiToken, {lateFlow: 'true'})
  await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
  const chart = page.getByRole('figure', {name: 'Graphique séries temporelles'})
  await expect(chart).toBeVisible({timeout: 15_000})
  await page.getByRole('slider').nth(1).press('ArrowLeft')
  const selectedDates = page.getByText('1 janv. 2020 – 31 août 2026', {exact: true})
  await expect(selectedDates).toBeVisible()
  await page.getByRole('button', {name: 'Paramètres à afficher', exact: true}).click()
  await page.getByRole('option', {name: /Volume prélevé/}).click()
  await expect(page.getByText('Aucune donnée sur cette période', {exact: true})).toBeVisible()
  await expect(selectedDates).toBeVisible()
  await page.getByRole('button', {name: 'Voir toute la période', exact: true}).click()
  await expect(chart).toBeVisible()
  await expect(page.getByText('1 sept. 2026 – 1 sept. 2026', {exact: true})).toBeVisible()
  await expect(page.getByText('Aucune donnée sur cette période', {exact: true})).toHaveCount(0)
})

test('les niveaux piézométriques utilisent une seule courbe et une précision de deux décimales', async ({page, context, isMobile}) => {
  const apiToken = await authenticate(context, {piezo: true})
  await page.goto(`${frontUrl}/declarants/${chartSeriesIds.collecteur}`)
  const chart = page.getByRole('figure', {name: 'Graphique séries temporelles'})
  await expect(chart).toBeVisible({timeout: 15_000})
  const line = chart.locator('.MuiLineChart-line[d^="M"]')
  await expect(line).toHaveCount(1)
  await expect(page.getByText('1 janv. 2023 – 31 oct. 2026', {exact: true})).toBeVisible()
  const operator = page.getByRole('combobox', {name: /Agrégation Niveau piézométrique/})
  await expect(operator).toHaveValue('mean')
  if (!isMobile) {
    await line.evaluate(path => path.scrollIntoView({block: 'center'}))
    const {x, y, width} = await line.boundingBox()
    await page.mouse.move(x + width * 0.30, y + 25)
    await expect(page.getByRole('tooltip')).toContainText(/\d+,\d{1,2}(?!\d)/)
  }
  for (const temporalOperator of ['min', 'max']) {
    await operator.selectOption(temporalOperator)
    await expect.poll(async () => aggregates(await getRequests(context, apiToken)).some(
      ({query, completedAt}) => completedAt && query.temporalOperator === temporalOperator
    )).toBe(true)
    await expect(line).toHaveCount(1)
  }
})
