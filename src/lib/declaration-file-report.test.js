import test from 'ava'

import {checkReunionFile, checkReunionSelection, getFileIssueLocation, getFileSelectionResult, groupFileIssues, reunionFileLabel} from './declaration-file-report.js'
import {formatVerificationDate, verificationEventLabel} from './declaration-verification.js'

test('le contrôle local vérifie le format et les 50 Mo par fichier selon la limite API', t => {
  for (const name of ['test.xls', 'test.ODS', 'test.XLSX']) {
    t.is(checkReunionFile({name, size: 50_000_000}), null)
    t.truthy(checkReunionFile({name, size: 50_000_001}))
    t.truthy(checkReunionFile({name, size: 0}))
  }
  t.truthy(checkReunionFile({name: 'test.csv', size: 400}))
})

test('le formulaire attend le résultat de chaque fichier et reste bloqué en cas d’erreur', t => {
  const valid = {errors: []}
  const missing = {errors: [{severity: 'warning'}]}
  const invalid = {errors: [{severity: 'error'}]}
  t.is(getFileSelectionResult([]), 'pending')
  t.is(getFileSelectionResult([valid, null]), 'pending')
  t.is(getFileSelectionResult([valid, {}]), 'pending')
  t.is(getFileSelectionResult([valid, invalid, missing]), 'error')
  t.is(getFileSelectionResult([valid, missing]), 'warning')
  t.is(getFileSelectionResult([valid]), 'success')
})

test('les noms de fichiers du modèle gardent le titre sans les anciens préfixes de stockage', t => {
  const name = 'BILAN_DEAL_910_POINT.xlsx'
  t.is(reunionFileLabel('a5b4c3d2-1111-4111-8111-111111111111-' + name), name)
  t.is(reunionFileLabel('12345678-' + name), name)
  t.is(reunionFileLabel('20260101-relevé.xlsx'), '20260101-relevé.xlsx')
  t.is(reunionFileLabel('Station-' + name), 'Station-' + name)
})

test('les limites du lot sont vérifiées avant son envoi', t => {
  const files = Array.from({length: 50}, () => ({size: 1_000_000}))
  t.is(checkReunionSelection(files), null)
  t.regex(checkReunionSelection([...files, {size: 1}]), /50 fichiers/)
  t.regex(checkReunionSelection([{size: 30_000_000}, {size: 30_000_000}]), /limite/)
})

test('un rapport compact distingue chaque colonne et restitue tous les totaux', t => {
  const errors = [
    {code: 'DATE', severity: 'error', count: 1000, row: 3, cell: 'B3', column: 2},
    {code: 'DATE', severity: 'error', count: 300, row: 4, cell: 'C4', column: 3},
    {code: 'ADDITIONAL_ISSUES', severity: 'warning', count: 200}
  ]
  const report = groupFileIssues(errors, {compact: true})
  t.is(report.errorCount, 1300)
  t.is(report.warningCount, 200)
  t.is(report.groups.length, 3)
  t.is(getFileSelectionResult([{errors, compact: true}]), 'error')
})

test('les anomalies sont regroupées par feuille et règle, erreurs en premier et sans troncature', t => {
  const warning = {severity: 'warning', sheet: 'Février', row: 3, cell: 'B3', code: 'DUPLICATE'}
  const errors = Array.from({length: 158}, (_, index) =>
    ({severity: 'error', sheet: 'Janvier', row: index + 10, column: 'E', code: 'INVALID'}))
  const report = groupFileIssues([warning, ...errors, {...errors[0], column: 'F'}, {...errors[0], sheet: 'Mars'}])
  t.is(report.errorCount, 160)
  t.is(report.warningCount, 1)
  t.is(report.groups.length, 3)
  t.is(report.groups[0].rows.size, 158)
  t.is(report.groups[0].issues.length, 159)
  t.is(report.groups[2].warning, true)
  t.is(getFileIssueLocation(warning), 'Cellule B3')
  t.is(getFileIssueLocation(errors[0]), 'Ligne 10 · Colonne E')
})

test('les rapports historiques comptent les occurrences et distinguent la première cellule du total', t => {
  const issues = [
    {code: 'DATE', severity: 'error', count: 152, cell: 'B6', row: 6, message: 'Date invalide. (152 occurrences, première indiquée)'},
    {code: 'DUPLICATE', severity: 'warning', count: 18, message: 'Doublon'},
    {code: 'MISSING', severity: 'warning', count: 1, message: 'Valeur absente'}
  ]
  const report = groupFileIssues(issues, {historical: true})
  t.is(report.errorCount, 152)
  t.is(report.warningCount, 19)
  t.is(report.groups[0].occurrences, 152)
  t.is(report.groups[0].issues.length, 1)
  t.is(report.groups[0].message, 'Date invalide.')
  t.is(getFileIssueLocation(report.groups[0].issues[0]), 'Cellule B6')
  t.is(groupFileIssues(issues).errorCount, 1)
  t.is(groupFileIssues(issues).warningCount, 2)
})

test('les événements conservent la date de décision et le statut restauré', t => {
  t.is(verificationEventLabel({action: 'UNDO', status: 'A_CLARIFIER'}), 'Vérification annulée · À clarifier')
  t.is(verificationEventLabel({action: 'RESET', status: 'NON_VERIFIE'}), 'Vérification à refaire après correction des mesures')
  t.is(verificationEventLabel({action: 'NOTE', status: 'VERIFIE'}), 'Note interne')
  t.is(formatVerificationDate(null, true), null)
  t.is(formatVerificationDate('2026-03-08T20:01:02Z', true), '09/03/2026 00:01:02')
})
