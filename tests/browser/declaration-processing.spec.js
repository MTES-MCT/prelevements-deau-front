import {createHash, randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {test, expect} from '@playwright/test'
import {encode} from 'next-auth/jwt'
import {declarationProcessingIds as ids} from '../../.github/scripts/declaration-processing-fixtures.mjs'
import {documentUploadErrors as antivirusErrors} from '../../.github/scripts/document-upload-fixtures.mjs'

const frontUrl = 'https://127.0.0.1:3443'
const fixtureUrl = 'http://127.0.0.1:3431/api/__declaration-processing-state'
test.use({ignoreHTTPSErrors: true})
test.beforeEach(async ({page}) => {
  await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort())
  await page.clock.install()
})

async function authenticate(context, role, scenario = '') {
  const apiToken = `browser-test-declaration-processing-${role.toLowerCase()}-${scenario}-${randomUUID()}`
  const token = await encode({
    secret: 'browser-tests-only-never-a-real-secret', maxAge: 3600,
    token: {
      sub: ids.user, token: apiToken, role, declarantRole: 'PRELEVEUR', permissions: [],
      apiExpiresAt: new Date(Date.now() + 3600000).toISOString(), infoRefreshedAt: apiToken.includes('-impersonating-') ? 0 : Date.now(),
      userInfo: {id: ids.user, email: 'declaration@example.test'}
    }
  })
  await context.addCookies(['next-auth.session-token', '__Secure-next-auth.session-token'].map(name => ({
    name, value: token, url: frontUrl, httpOnly: true, secure: true, sameSite: 'Lax'
  })))
  return apiToken
}

// These checks deliberately span several polling intervals: do not reuse a
// fixture-control socket that Node may close at its keep-alive boundary.
const stateOptions = token => ({headers: {authorization: `Bearer ${token}`, connection: 'close'}})
const readState = async (context, token) => (await context.request.get(fixtureUrl, stateOptions(token))).json()
const setState = (context, token, processingStatus, sourceStatus) => context.request.patch(fixtureUrl, {
  ...stateOptions(token), data: {processingStatus, sourceStatus}
})
const declarationPath = role => role === 'DECLARANT' ? `/mes-declarations/${ids.declaration}` : `/declarations/${ids.source}`
const isRefresh = (request, path) => new URL(request.url()).pathname === path
  && (request.headers().rsc === '1' || Boolean(request.headers()['next-action']))

const workbook = {
  name: 'releves-mensuels.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  buffer: readFileSync(new URL('../../src/lib/template-file-parser/template-file/__tests__/test-files/valid-without-metadata.xlsx', import.meta.url))
}

async function prepareReunionUpload(page) {
  await page.goto(frontUrl + '/mes-declarations/new')
  const fileMode = page.getByRole('radio', {name: 'Dépôt de fichier', exact: true})
  await expect(fileMode).toBeEnabled()
  await page.getByText('Dépôt de fichier', {exact: true}).click()
  await expect(fileMode).toBeChecked()
  const type = page.getByRole('combobox', {name: /Type de fichier attendu/})
  const input = page.getByLabel(/Ajouter des fichiers/)
  const comment = page.getByRole('textbox', {name: /Commentaire/})
  const submit = page.getByRole('button', {name: /Soumettre la déclaration|Déposer les fichiers?/})
  await type.selectOption('reunion_multi_param')
  await input.setInputFiles(workbook)
  await comment.fill('Mes relevés du mois.')
  await expect(submit).toBeEnabled()
  return {type, input, comment, submit}
}

test('le choix du dépôt attend les scripts puis ouvre le formulaire au premier clic', async ({page, context}) => {
  await authenticate(context, 'DECLARANT', 'depot-controle')
  const {promise, resolve} = Promise.withResolvers()
  await page.route(`${frontUrl}/_next/static/**`, async route => {
    if (route.request().resourceType() === 'script') await promise
    await route.fallback()
  })
  const fileMode = page.getByRole('radio', {name: 'Dépôt de fichier', exact: true})
  try {
    await page.goto(frontUrl + '/mes-declarations/new', {waitUntil: 'commit'})
    await expect(fileMode).toBeDisabled()
  } finally {
    resolve()
  }
  await expect(fileMode).toBeEnabled()
  await page.getByText('Dépôt de fichier', {exact: true}).click()
  await expect(fileMode).toBeChecked()
  await expect(page.getByRole('combobox', {name: /Type de fichier attendu/})).toBeVisible()
})

test('dépôt Réunion lent : progression unique, formulaire verrouillé et reçu dès acceptation', async ({page, context}) => {
  const token = await authenticate(context, 'DECLARANT', 'depot-lent')
  try {
    const warmup = page.waitForRequest(request => new URL(request.url()).pathname === '/api/declarations/prepare-upload')
    const {type, input, comment, submit} = await prepareReunionUpload(page)
    expect((await warmup).postData()).toBeFalsy()
    await expect.poll(async () => (await readState(context, token)).preparations).toEqual([{bytes: 0, finished: false}])
    await submit.evaluate(button => { button.click(); button.click() })
    await expect.poll(async () => (await readState(context, token)).uploads?.length).toBe(1)
    expect((await readState(context, token)).preparations[0].finished).toBe(false)
    await expect(page.getByText('Dépôt en cours', {exact: true})).toBeVisible()
    await expect(page.getByText('Fichiers prêts à être déposés', {exact: true})).toHaveCount(0)
    await expect(input).toBeDisabled()
    await expect(type).toBeDisabled()
    await expect(comment).toBeDisabled()
    await expect(page.getByRole('radio', {name: 'Saisie rapide'})).toBeDisabled()
    await expect(page.getByRole('button', {name: 'Réinitialiser'})).toBeDisabled()
    await expect(page).toHaveURL(frontUrl + '/mes-declarations/new')
  } finally {
    await context.request.post(fixtureUrl, stateOptions(token))
  }
  await expect(page.getByText('Merci ! Votre déclaration a bien été enregistrée.', {exact: true})).toBeVisible()
  await expect(page).toHaveURL(frontUrl + declarationPath('DECLARANT'))
  await expect(page.getByRole('heading', {name: 'Traitement planifié', exact: true})).toBeVisible()
  expect((await readState(context, token)).uploads).toEqual([{
    type: 'reunion_multi_param', fileTypes: ['reunion_multi_param'], comment: 'Mes relevés du mois.',
    files: [{name: workbook.name, sha256: createHash('sha256').update(workbook.buffer).digest('hex')}]
  }])
})

for (const [scenario, error] of Object.entries(antivirusErrors)) {
  test(`dépôt Réunion refusé (${error.code}) : motif et saisie conservés jusqu’à la nouvelle tentative`, async ({page, context}) => {
    const token = await authenticate(context, 'DECLARANT', `depot-${scenario}`)
    const {type, input, comment, submit} = await prepareReunionUpload(page)
    await submit.click()
    await expect(page.getByText(error.message, {exact: true})).toBeVisible()
    await expect(page.getByText('Dépôt en cours', {exact: true})).toHaveCount(0)
    await expect(input).toBeEnabled()
    expect(await input.evaluate(field => field.files[0]?.name)).toBe(workbook.name)
    await expect(type).toHaveValue('reunion_multi_param')
    await expect(comment).toHaveValue('Mes relevés du mois.')
    await expect(submit).toBeEnabled()
    expect((await readState(context, token)).receipt).toBeUndefined()
    await submit.click()
    await expect(page.getByText('Merci ! Votre déclaration a bien été enregistrée.', {exact: true})).toBeVisible()
    const {uploads} = await readState(context, token)
    expect(uploads).toHaveLength(2)
    expect(uploads[1]).toEqual(uploads[0])
  })
}

async function expectPollingStopped(page, path) {
  const refreshed = page.waitForRequest(request => isRefresh(request, path), {timeout: 1000}).then(() => true, () => false)
  await page.clock.runFor(12_000)
  expect(await refreshed).toBe(false)
}

async function expectFailedWithoutOldData(page) {
  await expect(page.getByRole('heading', {name: 'Traitement en erreur', exact: true})).toBeVisible()
  await expect(page.getByText(/Le traitement automatique n’a pas abouti/)).toBeVisible()
  await expect(page.getByRole('link', {name: 'declaration-synthetique.xlsx', exact: true})).toBeVisible()
  await expect(page.getByLabel('Traitement en cours', {exact: true})).toHaveCount(0)
  await expect(page.getByText(/Ancien point à ne pas afficher/)).toHaveCount(0)
  await expect(page.getByText(/123[\s\u202f]456/)).toHaveCount(0)
  await expect(page.getByText(/Prisma|P2028|internal\/transaction|Internal SQL/)).toHaveCount(0)
}

for (const role of ['ADMIN', 'INSTRUCTOR', 'DECLARANT']) {
  test(`${role} : une source en attente ne masque pas l’échec et ne déclenche pas de polling`, async ({page, context}) => {
    const token = await authenticate(context, role)
    const path = declarationPath(role)
    await page.goto(frontUrl + path)
    await expectFailedWithoutOldData(page)
    const {reads} = await readState(context, token)
    await expectPollingStopped(page, path)
    expect((await readState(context, token)).reads).toEqual(reads)
  })

  test(`${role} : un rejeu masque les anciens résultats et arrête le polling après son échec`, async ({page, context}) => {
    const token = await authenticate(context, role)
    await setState(context, token, 'QUEUED', 'COMPLETED')
    const path = declarationPath(role)
    await page.goto(frontUrl + path)
    await expect(page.getByRole('heading', {name: 'Traitement planifié', exact: true})).toBeVisible()
    await expect(page.getByLabel('Traitement en cours', {exact: true})).toBeVisible()
    await expect(page.getByText(/Ancien point à ne pas afficher/)).toHaveCount(0)
    await expect(page.getByText(/123[\s\u202f]456/)).toHaveCount(0)
    expect((await readState(context, token)).reads.some(path => path.endsWith('/available-points-prelevements'))).toBe(false)
    await setState(context, token, 'FAILED', 'COMPLETED')
    await page.clock.runFor(3_100)
    await expectFailedWithoutOldData(page)
    const {reads} = await readState(context, token)
    await expectPollingStopped(page, path)
    expect((await readState(context, token)).reads).toEqual(reads)
  })
}

async function expectIndexesAboveVolumes(figure) {
  const panels = figure.locator('[data-panel]')
  await expect(panels).toHaveCount(2)
  await expect(panels.first()).toHaveAttribute('data-panel', 'indexes')
  await expect(panels.last()).toHaveAttribute('data-panel', 'volumes')
  const indexArea = await panels.first().boundingBox()
  const volumeArea = await panels.last().boundingBox()
  expect(indexArea.y).toBeLessThan(volumeArea.y)
}

for (const role of ['DECLARANT', 'INSTRUCTOR']) {
  test(`saisie rapide ordinaire : ${role} voit le reçu entre les relevés précédent et suivant`, async ({page, context}) => {
    await authenticate(context, role, 'quick-intermediate')
    await page.goto(frontUrl + declarationPath(role))
    const figure = page.getByRole('article').filter({hasText: 'Forage des prés'}).getByRole('figure')
    const previous = figure.locator('[data-mark="index"][data-day="2026-06-12"]')
    const current = figure.locator('[data-mark="index"][data-day="2026-07-10"]')
    const next = figure.locator('[data-mark="index"][data-day="2026-08-08"]')
    await expect(next).toBeVisible()
    const [before, focus, after] = await Promise.all([previous, current, next].map(mark => mark.boundingBox()))
    expect(before.x).toBeLessThan(focus.x)
    expect(focus.x).toBeLessThan(after.x)
    const bracket = figure.locator('[data-scope-range]')
    await expect(bracket).toHaveAttribute('data-start', String(Date.parse('2026-06-12')))
    await expect(bracket).toHaveAttribute('data-end', String(Date.parse('2026-07-10')))
    await figure.locator('summary').click()
    const receipt = figure.getByRole('rowgroup', {name: 'Cette déclaration', exact: true})
    const following = figure.getByRole('rowgroup', {name: 'Déclarations suivantes', exact: true})
    await expect(receipt.getByRole('cell', {name: '25 m³', exact: true})).toBeVisible()
    await expect(receipt).not.toContainText('42 m³')
    await expect(following.getByRole('cell', {name: '42 m³', exact: true})).toBeVisible()
    await expect(following.getByRole('cell', {name: /1\s567 m³/})).toBeVisible()
  })
}

for (const [role, scenario, expected] of [
  ['INSTRUCTOR', 'computed', '25 m³'],
  ['DECLARANT', 'zero', '0 m³']
]) {
  test(`saisie rapide ordinaire : ${role} consulte le volume de son point (${scenario})`, async ({page, context, hasTouch}) => {
    await authenticate(context, role, 'quick-' + scenario)
    await page.goto(frontUrl + declarationPath(role))
    const point = page.getByRole('article').filter({hasText: 'Forage des prés'})
    const figure = point.getByRole('figure')
    await expectIndexesAboveVolumes(figure)
    const indexes = figure.locator('[data-panel="indexes"]')
    const volumes = figure.locator('[data-panel="volumes"]')
    if (scenario === 'zero') {
      const period = volumes.locator('button[data-mark="volume"][data-value="0"]')
      await expect(period).toHaveAccessibleName(/0 m³/)
      await expect(period).toHaveAttribute('data-start', '2026-06-12')
      await expect(period).toHaveAttribute('data-end', '2026-07-10')
      await expect(indexes.locator('button[data-mark="index"][data-value="1525"]')).toHaveCount(2)
      await expect(volumes.locator('[data-mark="volume"]')).toHaveCount(1)
      await expect(figure.getByRole('combobox', {name: 'Pas de temps'})).toBeVisible()
      await period.press('Enter')
      await expect(period).toHaveAttribute('aria-pressed', 'true')
      await expect(figure.getByRole('tooltip')).toContainText('0 m³')
      await period.press('Escape')
      await expect(figure.getByRole('tooltip')).toHaveCount(0)

      await figure.getByRole('combobox', {name: 'Pas de temps'}).selectOption('year')
      const june = indexes.locator('button[data-mark="index"][data-day="2026-06-12"]')
      const july = indexes.locator('button[data-mark="index"][data-day="2026-07-10"]')
      const juneTarget = await june.boundingBox()
      const julyTarget = await july.boundingBox()
      expect(juneTarget.x + juneTarget.width).toBeLessThanOrEqual(julyTarget.x + 0.5)

      for (const [mark, day, label] of [[june, '2026-06-12', '12/06/2026'], [july, '2026-07-10', '10/07/2026']]) {
        if (hasTouch) await mark.tap()
        else await mark.click()
        const tooltip = indexes.getByRole('tooltip')
        await expect(tooltip).toContainText(label)
        await expect(tooltip).toContainText(/1\s525 m³/)
        await expect(mark).toHaveAttribute('aria-pressed', 'true')
        await mark.press('Escape')
        await expect(tooltip).toHaveCount(0)

        const reading = indexes.locator(`li[data-day="${day}"] > button`)
        await reading.press('Enter')
        await expect(tooltip).toContainText(label)
        await expect(tooltip).toContainText(/1\s525 m³/)
        await expect(reading).toHaveAttribute('aria-pressed', 'true')
        await reading.press('Escape')
        await expect(tooltip).toHaveCount(0)
      }
    } else {
      await expect(indexes.locator('circle[data-mark="index"]')).toHaveCount(3)
      await expect(volumes.locator('[data-mark="volume"]')).toHaveCount(2)
      const mark = volumes.locator('[data-mark="volume"][data-end="2026-07-10"]')
      await expect(mark).toHaveAttribute('data-start', '2026-06-12')
      await expect(mark).toHaveAttribute('data-value', '25')
      await expect(volumes.locator('[data-mark="volume"][data-start="2026-05-25"][data-end="2026-06-01"]')).toHaveAttribute('data-value', '10')
      const current = volumes.getByRole('button', {name: /Volume prélevé.*Cette déclaration/})
      await expect(current).toHaveAttribute('data-current', 'true')
      const historical = indexes.getByRole('button', {name: /Index du 01\/06\/2026 · 1\s450 m³/})
      await historical.focus()
      await expect(figure.getByRole('tooltip')).toBeVisible()
      await historical.press('Escape')
      await expect(figure.getByRole('tooltip')).toHaveCount(0)
      await historical.press('Enter')
      await expect(historical).toHaveAttribute('aria-pressed', 'true')
      await expect(figure.getByRole('tooltip')).toContainText(/1\s450 m³/)
      await expect(current).toHaveAttribute('aria-pressed', 'false')
      await expect(current).toHaveAttribute('data-current', 'true')
      await expect(figure.getByText('Cette déclaration', {exact: true}).first()).toBeVisible()
    }
    const details = figure.locator(':scope > details')
    await details.locator(':scope > summary').focus()
    await page.keyboard.press('Enter')
    await expect(details).toHaveAttribute('open', '')
    await expect(details.getByRole('cell', {name: expected, exact: true})).toBeVisible()
    await expect(details).toContainText('12/06/2026')
    await expect(details).toContainText('10/07/2026')
    await expect(page.getByText('Ces index proviennent d’une campagne.', {exact: false})).toHaveCount(0)
  })
}

for (const [role, scenario] of [['INSTRUCTOR', 'volume'], ['DECLARANT', 'first']]) {
  test(`saisie rapide ordinaire : ${role} lit chaque mesure avec sa date (${scenario})`, async ({page, context}) => {
    await authenticate(context, role, 'quick-' + scenario)
    await page.goto(frontUrl + declarationPath(role))
    const figure = page.getByRole('article').filter({hasText: 'Forage des prés'}).getByRole('figure')
    const rows = figure.locator('li[data-current]')
    const current = rows.filter({hasText: 'Cette déclaration'})
    const indexes = figure.locator('[data-panel="indexes"]')
    await expect(indexes.getByRole('heading', {name: 'Index du compteur'})).toBeVisible()
    await expect(current).toBeVisible()
    await expect(current).toHaveAttribute('data-current', 'true')
    await expect(figure.locator('svg[role="group"]')).toHaveCount(0)
    if (scenario === 'volume') {
      await expectIndexesAboveVolumes(figure)
      const prior = rows.filter({hasText: 'Historique'})
      await expect(rows).toHaveCount(2)
      await expect(prior).toHaveAttribute('data-current', 'false')
      await expect(indexes.getByRole('listitem')).toContainText('Historique')
      await expect(prior).toContainText(/1\s450 m³/)
      await expect(prior.locator('time[datetime="2026-06-01"]')).toBeVisible()
      await expect(current).toContainText(/volume.*saisi/i)
      await expect(current).toContainText('83 m³')
      await expect(current.locator('time[datetime="2026-06-12"]')).toBeVisible()
      await expect(current.locator('time[datetime="2026-07-10"]')).toBeVisible()
      const historicIndex = indexes.locator('button[data-mark="index"]')
      await expect(historicIndex).toHaveAttribute('data-current', 'false')
      await expect(historicIndex).toHaveAttribute('data-day', '2026-06-01')
      await historicIndex.press('Enter')
      await expect(figure.getByRole('tooltip')).toContainText(/1\s450 m³/)
      await expect(historicIndex).toHaveAttribute('aria-pressed', 'true')
      await historicIndex.press('Escape')
      await expect(figure.getByRole('tooltip')).toHaveCount(0)
    } else {
      await expect(rows).toHaveCount(1)
      await expect(indexes.getByRole('listitem')).toContainText('Cette déclaration')
      await expect(current).toContainText(/1\s525 m³/)
      await expect(current.locator('time[datetime="2026-07-10"]')).toBeVisible()
      await expect(figure).toContainText(/deux relevés/i)
      await expect(figure.locator('[data-mark="volume"]')).toHaveCount(0)
    }

    const scale = figure.getByRole('combobox', {name: 'Pas de temps'})
    const marker = figure.locator(scenario === 'volume'
      ? '[data-panel="volumes"] button[data-calendar-mark="period"][data-current="true"]'
      : '[data-panel="indexes"] button[data-calendar-mark="reading"][data-current="true"]')
    const before = await marker.boundingBox()
    await scale.selectOption('year')
    const after = await marker.boundingBox()
    if (scenario === 'volume') {
      expect(after.width).toBeLessThan(before.width)
    } else {
      expect(Math.abs(after.x - before.x)).toBeGreaterThan(1)
    }
    await expect(marker).toHaveAttribute('data-current', 'true')
    await expect(current).toContainText(scenario === 'volume' ? '83 m³' : /1\s525 m³/)

    const details = figure.locator('details')
    const toggle = details.locator('summary')
    await toggle.press('Enter')
    await expect(details).toHaveAttribute('open', '')
    await expect(details.getByRole('cell', {name: scenario === 'volume' ? '83 m³' : /1\s525 m³/})).toBeVisible()
    await toggle.press('Space')
    await expect(details).not.toHaveAttribute('open', '')
  })
}

test('retrait du fichier, vérification des volumes à zéro et nouvelle confirmation après conflit', async ({page, context}) => {
  const token = await authenticate(context, 'DECLARANT', 'withdrawal-conflict')
  const path = declarationPath('DECLARANT')
  await page.goto(frontUrl + path)
  const open = page.getByRole('button', {name: 'Supprimer ma déclaration'})
  await open.click()
  const modal = page.getByRole('dialog', {name: 'Supprimer cette déclaration ?'})
  await expect(modal.getByText('declaration-synthetique.xlsx', {exact: true})).toBeVisible()
  await expect(modal.getByText(/01\/01\/2021.*02\/01\/2021.*Avant : 0 m³.*Après : Aucun/)).toBeVisible()
  await modal.getByRole('button', {name: 'Annuler'}).click()
  expect((await readState(context, token)).confirmations).toBeUndefined()
  await open.click()
  const confirm = modal.getByRole('button', {name: 'Supprimer la déclaration', exact: true})
  await confirm.click()
  await expect(modal.getByText(/Avant : 7 m³/)).toBeVisible()
  await expect(modal.getByText(/Vérifiez le nouvel aperçu/)).toBeVisible()
  expect((await readState(context, token)).confirmations).toEqual(['check-2'])
  await confirm.click()
  await expect(page.getByText('Déclaration supprimée', {exact: true})).toBeVisible()
  await expect(page.getByRole('heading', {name: 'Fichiers supprimés'})).toBeVisible()
  await expect(page.getByText('declaration-synthetique.xlsx', {exact: true})).toBeVisible()
  await expect(page.getByRole('link', {name: 'declaration-synthetique.xlsx'})).toHaveCount(0)
  await expect(open).toHaveCount(0)
  expect((await readState(context, token)).confirmations).toEqual(['check-2', 'check-3'])
  await page.goto(frontUrl + '/mes-declarations')
  await expect(page.getByText('Supprimée le 11/09/2026')).toBeVisible()
  await page.getByRole('link', {name: /Consulter/}).last().click()
  await expect(page.getByRole('heading', {name: 'Fichiers supprimés'})).toBeVisible()
})

test('le déclarant peut retirer le dossier rapide dont toutes les mesures ont déjà été retirées', async ({page, context}) => {
  await authenticate(context, 'DECLARANT', 'withdrawal-empty')
  await page.goto(frontUrl + declarationPath('DECLARANT'))
  await expect(page.getByRole('link', {name: 'Modifier ma déclaration'})).toHaveCount(0)
  await page.getByRole('button', {name: 'Supprimer ma déclaration'}).click()
  const modal = page.getByRole('dialog', {name: 'Supprimer cette déclaration ?'})
  await expect(modal.getByText('Cette déclaration ne contient plus de mesure active.')).toBeVisible()
  await modal.getByRole('button', {name: 'Supprimer la déclaration', exact: true}).click()
  await expect(page.getByText('Déclaration supprimée', {exact: true})).toBeVisible()
})

test('un fichier consultable déposé par un autre déclarant ne propose pas de suppression', async ({page, context}) => {
  await authenticate(context, 'DECLARANT', 'withdrawal-other')
  await page.goto(frontUrl + declarationPath('DECLARANT'))
  await expect(page.getByRole('link', {name: 'declaration-synthetique.xlsx'})).toBeVisible()
  await expect(page.getByRole('button', {name: 'Supprimer ma déclaration'})).toHaveCount(0)
})

test('le bouton de suppression attend la modale, même quand les scripts sont chargés en retard', async ({page, context}) => {
  await authenticate(context, 'DECLARANT', 'withdrawal-file')
  let releaseScripts
  const delayed = new Promise(resolve => { releaseScripts = resolve })
  await page.route(`${frontUrl}/_next/static/**`, async route => {
    if (route.request().resourceType() === 'script') await delayed
    await route.fallback()
  })
  const trigger = page.getByRole('button', {name: 'Supprimer ma déclaration'})
  try {
    await page.goto(frontUrl + declarationPath('DECLARANT'), {waitUntil: 'commit'})
    await expect(trigger).toBeVisible()
    await expect(trigger).toBeDisabled()
  } finally {
    releaseScripts()
  }
  await trigger.click()
  await expect(page.getByRole('dialog', {name: 'Supprimer cette déclaration ?'}).getByText('declaration-synthetique.xlsx')).toBeVisible()
})

for (const [kind, label] of [['quick', 'saisie'], ['file', 'fichier']]) {
  test(`la prise de place permet de supprimer le dossier ${label} du déclarant après confirmation`, async ({page, context}) => {
    const token = await authenticate(context, 'DECLARANT', `withdrawal-${kind}-impersonating`)
    await page.goto(frontUrl + declarationPath('DECLARANT'))
    await expect(page.getByText('Vous prenez la place de Déclarant Synthétique.')).toBeVisible()
    await page.getByRole('button', {name: 'Supprimer ma déclaration'}).click()
    const modal = page.getByRole('dialog', {name: 'Supprimer cette déclaration ?'})
    await expect(modal.getByText(kind === 'file' ? 'declaration-synthetique.xlsx' : 'Forage des prés', {exact: false}).first()).toBeVisible()
    expect((await readState(context, token)).confirmations).toBeUndefined()
    await modal.getByRole('button', {name: 'Supprimer la déclaration', exact: true}).click()
    await expect(page.getByText('Déclaration supprimée', {exact: true})).toBeVisible()
    expect((await readState(context, token)).confirmations).toEqual(['check-1'])
    await expect(page.getByRole('button', {name: 'Supprimer ma déclaration'})).toHaveCount(0)
  })
}

test('un délai dépassé permet de relancer uniquement la vérification du retrait', async ({page, context}) => {
  const token = await authenticate(context, 'DECLARANT', 'withdrawal-timeout')
  await page.goto(frontUrl + declarationPath('DECLARANT'))
  await page.getByRole('button', {name: 'Supprimer ma déclaration'}).click()
  const modal = page.getByRole('dialog', {name: 'Supprimer cette déclaration ?'})
  await expect(modal.getByText('La vérification prend trop de temps. Vous pouvez la relancer.')).toBeVisible()
  const confirm = modal.getByRole('button', {name: 'Supprimer la déclaration', exact: true})
  await expect(confirm).toBeDisabled()
  await modal.getByRole('button', {name: 'Réessayer la vérification'}).click()
  await expect(confirm).toBeEnabled()
  const state = await readState(context, token)
  expect(state.previews).toBe(2)
  expect(state.confirmations).toBeUndefined()
})

test('une vérification sans réponse reste unique et sa réponse tardive ne permet pas de confirmer', async ({page, context}) => {
  const token = await authenticate(context, 'DECLARANT', 'withdrawal-file')
  const url = frontUrl + declarationPath('DECLARANT')
  await page.goto(url)
  let release
  const delayed = new Promise(resolve => { release = resolve })
  let intercepted = false
  await page.route(url, async route => {
    if (intercepted || route.request().method() !== 'POST') return route.fallback()
    intercepted = true
    const result = await route.fetch()
    await delayed
    await route.fulfill({response: result})
  })
  const modal = page.getByRole('dialog', {name: 'Supprimer cette déclaration ?'})
  const open = page.getByRole('button', {name: 'Supprimer ma déclaration'})
  const confirm = modal.getByRole('button', {name: 'Supprimer la déclaration', exact: true})
  try {
    await open.click()
    await expect.poll(async () => (await readState(context, token)).previews).toBe(1)
    await modal.getByRole('button', {name: 'Annuler'}).click()
    await open.click()
    await expect(modal.getByText('Vérification des conséquences de la suppression…')).toBeVisible()
    await page.clock.fastForward(51_000)
    await expect(modal.getByRole('button', {name: 'Réessayer la vérification'})).toBeVisible()
  } finally {
    release()
  }
  await expect(confirm).toBeDisabled()
  await modal.getByRole('button', {name: 'Réessayer la vérification'}).click()
  await expect(confirm).toBeEnabled()
  expect((await readState(context, token)).previews).toBe(2)
  expect((await readState(context, token)).confirmations).toBeUndefined()
})

test('les erreurs bloquent le dépôt Réunion jusqu’au retrait du seul fichier concerné', async ({page, context}) => {
  const token = await authenticate(context, 'DECLARANT', 'depot-diagnostics')
  const {input, submit} = await prepareReunionUpload(page)
  const review = page.getByRole('region', {name: 'Vérification des fichiers'})
  await expect(review.getByText('Valide', {exact: true})).toBeVisible()
  await input.setInputFiles([{...workbook, name: 'avertissement.xlsx'}, {...workbook, name: 'erreur.xlsx'}])
  await expect(review.getByText('60 erreurs')).toBeVisible()
  await expect(review.getByText(/3 fichiers analysés\. Corrigez ou retirez le fichier en erreur/)).toBeVisible()
  await expect(review.getByText('1 avertissement', {exact: true})).toHaveCount(2)
  await expect(submit).toBeDisabled()
  await expect(review.getByText('Valeur incorrecte')).toHaveCount(0)
  await review.getByText('Voir le détail', {exact: true}).last().click()
  await expect(review.getByText('Valeur incorrecte')).toBeVisible()
  await expect(review.getByText(/Février · 60 lignes/)).toBeVisible()
  await review.getByRole('button', {name: 'Suivant'}).click()
  await review.getByRole('button', {name: 'Suivant'}).click()
  await expect(review.getByText('Cellule C69')).toBeVisible()
  await review.getByRole('button', {name: 'Retirer erreur.xlsx'}).click()
  await expect(review.getByText(/2 fichiers analysés\./)).toBeVisible()
  await expect(submit).toBeEnabled()
  await expect(review.getByText(/Vous pouvez soumettre la déclaration avec les avertissements/)).toBeVisible()
  await submit.click()
  await expect(page.getByText('Merci ! Votre déclaration a bien été enregistrée.', {exact: true})).toBeVisible()
  const state = await readState(context, token)
  expect(state.checked).toEqual([workbook.name, 'avertissement.xlsx', 'erreur.xlsx'])
  expect(state.uploads[0].files.map(file => file.name)).toEqual([workbook.name, 'avertissement.xlsx'])
})

test('le dépôt indique le fichier en cours, son titre et les contrôles en attente', async ({page, context}) => {
  const token = await authenticate(context, 'DECLARANT', 'depot-diagnostics')
  const {input, submit} = await prepareReunionUpload(page)
  const review = page.getByRole('region', {name: 'Vérification des fichiers'})
  const title = 'BILAN_DEAL_910_POINT.xlsx'
  const name = '12345678-1111-4111-8111-111111111111-' + title
  const hold = Promise.withResolvers()
  await page.route(frontUrl + '/mes-declarations/new', async route => {
    if (route.request().headers()['next-action']) await hold.promise
    await route.fallback()
  })
  try {
    await input.setInputFiles([{...workbook, name}, {...workbook, name: 'avertissement.xlsx'}])
    const bar = review.getByRole('progressbar', {name: 'Fichiers analysés'})
    await expect(bar).toHaveAttribute('aria-valuenow', '1')
    await expect(bar).toHaveAttribute('aria-valuemax', '3')
    await expect(review.getByText('1 sur 3', {exact: true})).toBeVisible()
    await expect(review.getByRole('listitem').filter({hasText: title})).toHaveAttribute('aria-current', 'true')
    await expect(review.getByRole('listitem').filter({hasText: title})).toContainText('En cours')
    await expect(review.getByRole('listitem').filter({hasText: 'avertissement.xlsx'})).toContainText('En attente')
    await expect(review.getByText(name)).toHaveCount(0)
    await expect(submit).toBeDisabled()
  } finally {
    hold.resolve()
  }
  await expect(submit).toBeEnabled()
  await expect(review.getByRole('progressbar')).toHaveCount(0)
  await expect(review.getByRole('button', {name: 'Retirer ' + title})).toBeEnabled()
  await submit.click()
  await expect(page.getByText('Merci ! Votre déclaration a bien été enregistrée.', {exact: true})).toBeVisible()
  const state = await readState(context, token)
  expect(state.checked).toEqual([workbook.name, name, 'avertissement.xlsx'])
  expect(state.uploads[0].files.map(file => file.name)).toEqual(state.checked)
})

test('un contrôle indisponible bloque la soumission et le changement de format vide les résultats', async ({page, context}) => {
  const token = await authenticate(context, 'DECLARANT', 'depot-controle')
  const {type, input, submit} = await prepareReunionUpload(page)
  await input.setInputFiles({...workbook, name: 'indisponible.xlsx'})
  await expect(page.getByText('1 erreur', {exact: true})).toBeVisible()
  await expect(submit).toBeDisabled()
  await type.selectOption('reunion_camion_citerne')
  await expect(page.getByText('1 erreur', {exact: true})).toHaveCount(0)
  await expect(submit).toHaveCount(0)
  await expect(input).toHaveValue('')
  expect((await readState(context, token)).uploads).toBeUndefined()
})
