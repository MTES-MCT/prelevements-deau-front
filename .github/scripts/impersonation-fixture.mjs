export function getFixtureImpersonation(authorization, targetId) {
  if (!authorization.includes('-impersonating-')) return null
  return {
    active: true,
    actor: {id: '56000000-0000-4000-8000-000000000001', role: 'ADMIN', firstName: 'Assistance', lastName: 'Synthétique'},
    target: {id: targetId, role: 'DECLARANT', firstName: 'Déclarant', lastName: 'Synthétique'}
  }
}
