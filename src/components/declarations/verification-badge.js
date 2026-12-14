import {verificationLabels} from '@/lib/declaration-verification.js'

export default function VerificationBadge({status}) {
  if (status !== 'VERIFIE' && status !== 'A_CLARIFIER') return null

  return (
    <span className={`fr-badge fr-badge--sm ${status === 'VERIFIE' ? 'fr-badge--success' : 'fr-badge--warning'}`}>
      {verificationLabels[status]}
    </span>
  )
}
