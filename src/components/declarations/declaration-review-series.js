import {formatQuickDate, formatReviewPeriod, formatReviewVolume} from '@/lib/quick-declaration-review.js'
import {formatNumber} from '@/utils/number.js'
import QuickDeclarationContact from './quick-declaration-contact.js'

const number = value => formatNumber(value, {maximumFractionDigits: 10})
const range = (start, end) => `du ${formatReviewPeriod(start, end)}`

function IndexResult({measure}) {
  const prior = measure.previousReading
  if (!prior) return <p>Premier relevé sur ce compteur. Aucun volume à calculer avant cette date.</p>
  const period = range(prior.date, measure.readingDate)
  if (measure.computedVolume != null) return <p>Volume {period} : <strong>{formatReviewVolume(measure.computedVolume)}</strong></p>
  return <p>Aucun volume calculé {period}.{measure.value < prior.value && ' L’index saisi est inférieur au relevé précédent.'}</p>
}

function OtherPeriods({row}) {
  const measure = row.after
  const lines = row.periods.filter(period => {
    if (period.after == null) {
      // Removing an index can also remove the volume of the following interval.
      return !measure && row.before?.type === 'INDEX' && period.periodEndDate !== row.before.readingDate
    }
    if (measure?.type === 'INDEX') return !(period.periodEndDate === measure.readingDate && period.periodStartDate === measure.previousReading?.date && period.afterKind === 'COMPUTED')
    return !(period.afterKind === 'DECLARED' && period.periodStartDate === measure?.periodStartDate && period.periodEndDate === measure?.periodEndDate)
  })
  return lines.map(period => (
    <p key={[period.periodStartDate, period.periodEndDate].join('/')} className='fr-mb-1w'>
      {period.after == null ? 'Volume retiré' : 'Volume'} {range(period.periodStartDate, period.periodEndDate)} : <strong>{formatReviewVolume(period.after ?? period.before)}</strong>
      {period.afterBreakdown && <> (dont {formatReviewVolume(period.afterBreakdown.declared)} déclarés et {formatReviewVolume(period.afterBreakdown.computed)} calculés)</>}
      {period.afterKind === 'COMPUTED' && <span className='fr-badge fr-badge--sm fr-ml-1w'>Recalculé</span>}
    </p>
  ))
}

function ReviewPoint({row, mixedFlows, marker, children}) {
  const identifiers = [row.countingCode && `Code comptage : ${row.countingCode}`, row.compteurName && `Compteur ${row.compteurName}`,
    (mixedFlows || row.flowType === 'REJET') && (row.flowType === 'REJET' ? 'Rejet' : 'Prélèvement')].filter(Boolean)
  return (
    <section aria-label={[row.pointName, ...identifiers].join(' — ')} className='border-t border-[var(--border-default-grey)] py-3'>
      <h3 className='fr-h6 fr-mb-1v'>{row.pointName}{marker && <span className='fr-badge fr-badge--sm fr-ml-1w'>{marker}</span>}</h3>
      {identifiers.length > 0 && <p className='fr-hint-text fr-mb-1v'>{identifiers.join(' · ')}</p>}
      {children}
    </section>
  )
}

export function WithdrawalSeries({rows, showDates}) {
  const mixedFlows = new Set(rows.map(row => row.flowType).filter(Boolean)).size > 1
  return rows.map((row, i) => {
    const {before} = row
    const index = before.type === 'INDEX'
    return (
      <ReviewPoint key={i} row={row} mixedFlows={mixedFlows}>
        <p className='fr-mb-1w'>{index ? 'Index (m³)' : 'Volume'} : <strong>{index ? number(before.value) : formatReviewVolume(before.value)}</strong>
          {showDates && <> · {index ? `le ${formatQuickDate(before.readingDate)}` : range(before.periodStartDate, before.periodEndDate)}</>}
        </p>
      </ReviewPoint>
    )
  })
}

export function DeclarationReviewSeries({series, payload, declarationId, originalDates}) {
  const mixedFlows = new Set(series.map(row => row.flowType).filter(Boolean)).size > 1
  const ordered = [...series].sort((a, b) => Number(a.status === 'UNCHANGED') - Number(b.status === 'UNCHANGED'))
  return ordered.map((row, i) => {
    const {before, after} = row
    const measure = after ?? before
    if (!measure) return null
    const index = measure.type === 'INDEX'
    const changedValue = before && after && before.type === after.type && before.value !== after.value
    const marker = row.status === 'REMOVED' ? 'Supprimé' : changedValue ? 'Modifié' : null
    const quantity = index ? number : formatReviewVolume
    const compareWarnings = row.warnings.filter(item => ['INDEX_BELOW_PREVIOUS', 'INDEX_ABOVE_NEXT'].includes(item.code))
    const oldSpecificDate = before && originalDates && !originalDates.readingDate && !originalDates.periodStartDate
    return (
      <ReviewPoint key={i} row={row} mixedFlows={mixedFlows} marker={marker}>
        <p className='fr-mb-1w'>{index ? 'Index (m³)' : 'Volume'} : <strong>{quantity(measure.value)}</strong>
          {changedValue && <> au lieu de {quantity(before.value)}</>}
          {oldSpecificDate && <> · Saisie initiale {before.readingDate ? `du ${formatQuickDate(before.readingDate)}` : range(before.periodStartDate, before.periodEndDate)}</>}
        </p>
        {index && after && <IndexResult measure={after} />}
        {!after && before?.computedVolume != null && <p>Volume retiré {range(before.previousReading.date, before.readingDate)} : {formatReviewVolume(before.computedVolume)}</p>}
        <OtherPeriods row={row} />
        {row.warnings.map((w, j) => <p className='fr-mb-1w' data-warning-code={w.code} key={j}>
          <span className='fr-icon-warning-line fr-icon--sm fr-mr-1w' aria-hidden='true' /><span className='fr-sr-only'>À vérifier. </span>
          {w.message}
          {w.code === 'INDEX_SAME_DATE' && ' Le nouveau relevé sera retenu pour le calcul.'}
          {w.code === 'VOLUME_OVERLAP' && w.value != null && <> Volume remplacé {range(w.periodStartDate, w.periodEndDate)} : {formatReviewVolume(w.value)}.</>}
          {w.code === 'INDEX_ABOVE_NEXT' && <> Aucun volume calculé {range(w.readingDate, w.neighborDate)}.</>}
        </p>)}
        {payload && compareWarnings.length > 0 && <QuickDeclarationContact payload={payload} declarationId={declarationId} label={[row.pointName, row.countingCode].filter(Boolean).join(' — ')} warnings={compareWarnings} />}
      </ReviewPoint>
    )
  })
}
