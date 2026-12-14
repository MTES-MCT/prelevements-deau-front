export const verificationLabels = {
  NON_VERIFIE: 'Non vérifié',
  A_CLARIFIER: 'À clarifier',
  VERIFIE: 'Vérifié'
}

export const verificationOptions = Object.entries(verificationLabels)
  .map(([value, label]) => ({value, label, content: label}))

export function normalizeVerificationStatuses(value) {
  const values = new Set(String(value ?? '').split(','))
  const selected = Object.keys(verificationLabels).filter(status => values.has(status))
  return selected.length > 0 && selected.length < verificationOptions.length
    ? selected.join(',')
    : undefined
}

export function verificationEventLabel(event) {
  if (event.action === 'NOTE') return 'Note interne'
  if (event.action === 'RESET') return 'Vérification à refaire après correction des mesures'
  const label = verificationLabels[event.status]
  if (event.action === 'UNDO') return `Vérification annulée · ${label}`
  if (event.action === 'IMPORT') return `Reprise de Démarches Numériques · ${label}`
  return label
}

export function formatVerificationDate(date, reunion) {
  if (!date || !Number.isFinite(Date.parse(date))) return null
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: reunion ? 'Indian/Reunion' : 'Europe/Paris'
  }).format(new Date(date))
}
