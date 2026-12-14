export const MAX_DECLARATION_FILE_BYTES = 50_000_000

export function fileValidationError(message) {
  return {errors: [{code: 'FILE', severity: 'error', message}]}
}

export function checkReunionFile(file) {
  if (!/\.(xlsx|xls|ods)$/i.test(file.name)) {
    return fileValidationError('Ce type de déclaration accepte uniquement les fichiers XLSX, XLS et ODS.')
  }
  if (file.size > MAX_DECLARATION_FILE_BYTES) return fileValidationError('Le fichier dépasse la limite de 50 Mo.')
  if (!file.size) return fileValidationError('Le fichier est vide.')
  return null
}

export function getFileSelectionResult(reports) {
  if (!reports.length || reports.some(report => !Array.isArray(report?.errors))) return 'pending'
  if (reports.some(report => report.errors.some(issue => issue.severity !== 'warning'))) return 'error'
  return reports.some(report => report.errors.length) ? 'warning' : 'success'
}

export function groupFileIssues(errors) {
  const groups = new Map()
  let warningCount = 0
  for (const issue of errors) {
    const warning = issue.severity === 'warning'
    if (warning) warningCount++
    const key = JSON.stringify([warning, issue.code || issue.message, issue.sheet])
    if (!groups.has(key)) {
      groups.set(key, {key, warning, sheet: issue.sheet, message: issue.message, rows: new Set(), issues: []})
    }
    const group = groups.get(key)
    if (issue.row != null) group.rows.add(issue.row)
    group.issues.push(issue)
  }
  return {
    errorCount: errors.length - warningCount,
    warningCount,
    groups: [...groups.values()].sort((left, right) => Number(left.warning) - Number(right.warning))
  }
}

export function getFileIssueLocation({row, column, cell}) {
  if (cell) return `Cellule ${cell}`
  return [row != null && `Ligne ${row}`, column != null && `Colonne ${column}`].filter(Boolean).join(' · ')
}
