import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import test from 'ava'
import {transformSync} from 'next/dist/build/swc/index.js'
import htmlParser from 'next/dist/compiled/node-html-parser/index.js'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

const require = createRequire(import.meta.url)

function loadComponent(name) {
  const filename = new URL(name, import.meta.url)
  const {code} = transformSync(readFileSync(filename, 'utf8'), {
    filename: filename.pathname,
    jsc: {parser: {syntax: 'ecmascript', jsx: true}, transform: {react: {runtime: 'automatic'}}, target: 'es2022'},
    module: {type: 'commonjs'}
  })
  const compiled = {exports: {}}
  const componentRequire = specifier => {
    if (specifier === '@codegouvfr/react-dsfr/Notice') return {Notice: ({title, description}) => createElement('div', null, title, description)}
    if (specifier === '@codegouvfr/react-dsfr/Tag') return {Tag: () => null}
    if (specifier === '@/components/declarations/native-point-data.js') return {ExtraColumns: () => null}
    if (specifier === '@mui/material') return {Dialog: () => null}
    if (specifier.startsWith('@/components/declarations/')) return loadComponent(specifier.replace('@/components/declarations/', './'))
    if (specifier.startsWith('@/')) return require('../../' + specifier.slice(2))
    return require(specifier)
  }
  runInNewContext('(function(require, module, exports) {' + code + '\n})', {})(componentRequire, compiled, compiled.exports)
  return compiled.exports
}

const Overview = loadComponent('./declaration-overview.js').default
const FileReport = loadComponent('./validateur/file-report.js').default
const file = {id: 'one', type: 'template-file', filename: 'Volumes été 2025.xlsx', url: '/fichiers/one'}
const automatic = 'Importé depuis le fichier ' + file.filename
const report = {errors: [{message: 'Débit absent', cell: 'D9', severity: 'warning'}]}

test('Un fichier Aquasys en cours de rapprochement ne dédouble pas les volumes', t => {
  const nativeParameters = ['PRELEVEMENT', null].map(flowType => ({parameter: 'volume', flowType, unit: 'm3'}))
  const renderParameters = (type, parameters) => {
    const page = htmlParser.parse(renderToStaticMarkup(createElement(Overview, {
      status: 'COMPLETED', source: {type: 'DECLARATION', chunks: [], nativeParameters: parameters},
      declaration: {type, dataSourceType: 'SPREADSHEET', files: [file]}
    })))
    return page.querySelectorAll('ul[aria-label="Paramètres déclarés"] li').map(el => el.textContent)
  }
  t.deepEqual(renderParameters('aquasys', nativeParameters), ['Volume prélevé (m³)'])
  const withDischarge = [...nativeParameters, {parameter: 'volume', flowType: 'REJET', unit: 'm³'}]
  t.deepEqual(renderParameters('aquasys', withDischarge), ['Volume prélevé (m³)', 'Volume rejeté (m³)'])
})

function render(declaration) {
  return htmlParser.parse(renderToStaticMarkup(createElement(Overview, {
    status: 'COMPLETED', source: {type: 'DECLARATION', chunks: []},
    declaration: {type: 'template-file', dataSourceType: 'SPREADSHEET', files: [file], ...declaration}
  })))
}

test('Un fichier unique conserve son nom, son extension et son lien de téléchargement sans rapport inventé', t => {
  const page = render({comment: automatic})
  t.true(page.querySelectorAll('h2').some(title => title.textContent === 'Fichier déposé'))
  t.false(page.textContent.includes('Fichiers (1)'))
  const link = page.querySelector('a.fr-link.fr-link--sm.fr-icon-download-line.fr-link--icon-left')
  t.is(link.textContent, file.filename)
  t.is(link.getAttribute('href'), file.url)
  t.true(link.hasAttribute('download'))
  t.false(page.textContent.includes('Commentaire du déclarant'))
  t.is(page.querySelector('.fr-badge'), null)
})

test('Un commentaire proche du libellé automatique ou associé à un autre contexte reste visible', t => {
  const second = {...file, id: 'two', filename: 'Annexe.xls'}
  for (const declaration of [
    {comment: automatic + ' (corrigé)'},
    {comment: automatic + '\n'},
    {comment: 'Importé depuis le fichier Volumes été 2025'},
    {comment: automatic, type: 'gidaf'},
    {comment: automatic, files: [file, second]}
  ]) {
    const page = render(declaration)
    t.true(page.textContent.includes('Commentaire du déclarant'))
    t.true(page.textContent.includes(declaration.comment))
  }
})

test('Un rapport unique sans URL reste dépliable et le nom du fichier reste visible', t => {
  const page = render({files: [{...file, url: null, validationReport: report}]})
  t.is(page.querySelector('a[download]'), null)
  t.true(page.textContent.includes(file.filename))
  t.is(page.querySelector('summary').textContent, 'Voir le détail')
  t.is(page.querySelector('.fr-badge--warning').textContent, '1 avertissement')
})

test('La liste simple reste en place hors suivi détaillé et la synthèse ignore les rapports absents', t => {
  const files = [file, {...file, id: 'two', filename: 'Annexe.xls', validationReport: {errors: []}}]
  const simple = render({files})
  t.is(simple.querySelectorAll('a[download]').length, 2)
  const detailed = render({files, type: 'reunion_multi_param'})
  t.true(detailed.textContent.includes('Voir les 2 fichiers'))
  t.is(detailed.querySelector('.fr-badge--success').textContent, '1 valide')
  t.is(detailed.querySelectorAll('a[download]').length, 0)
})

test('Le rapport de la fenêtre présente directement les anomalies, sans second bouton', t => {
  const page = htmlParser.parse(renderToStaticMarkup(createElement(FileReport, {report, inline: true})))
  t.is(page.querySelector('details'), null)
  t.true(page.textContent.includes('Débit absent'))
  t.true(page.textContent.includes('Cellule D9'))
})
