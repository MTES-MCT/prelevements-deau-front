import {randomUUID} from 'node:crypto'
import {test, expect} from '@playwright/test'
import {encode} from 'next-auth/jwt'
import {declarationProcessingIds as ids} from '../../.github/scripts/declaration-processing-fixtures.mjs'

const frontUrl = 'https://127.0.0.1:3443'
const fixtureUrl = 'http://127.0.0.1:3431/api/__declaration-processing-state'
test.use({ignoreHTTPSErrors: true})
test.beforeEach(async ({page}) => {
  await page.route('**/*', route => [frontUrl, 'http://127.0.0.1:3417'].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort())
  await page.clock.install()
})

async function authenticate(context, role, scenario = 'processing') {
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
