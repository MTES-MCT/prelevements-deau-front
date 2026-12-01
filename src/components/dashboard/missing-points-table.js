import Link from 'next/link'

import {UsageChip} from '@/components/exploitations/exploitation-usage-chips.js'
import {getPointFlowTypeLabel} from '@/lib/point-flow-types.js'
import {getPointPrelevementURL} from '@/lib/urls.js'
import {getUsageKey} from '@/lib/water-uses.js'

const cell = 'min-w-0 align-top break-words md:px-4 md:py-3'
const heading = 'px-4 py-2.5 text-left text-xs font-semibold'
const mobileLabel = 'mb-0.5 block text-xs text-[var(--text-mention-grey)] md:hidden'

function Establishments({items = []}) {
  if (!items.length) return '—'

  return (
    <ul className='m-0 list-none space-y-2 p-0'>
      {items.map(({name, countingCodes = []}, index) => (
        <li key={index} className='p-0'>
          {name && <span className='font-medium'>{name}</span>}
          {countingCodes.length > 0 && (
            <span className='block text-xs leading-5 text-[var(--text-mention-grey)]'>
              {countingCodes.length === 1 ? 'Code comptage' : 'Codes comptage'} ·{' '}
              {countingCodes.map((code, i) => <span key={code}>{i > 0 && ', '}<span className='font-mono text-[var(--text-default-grey)]'>{code}</span></span>)}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

export default function MissingPointsTable({points, returnTo}) {
  return (
    <table aria-label='Points sans déclaration' role='table' className='block w-full table-fixed border-collapse border border-[var(--border-default-grey)] bg-[var(--background-default-grey)] text-left text-sm text-[var(--text-default-grey)] md:table'>
      <thead role='rowgroup' className='sr-only border-b-2 border-[var(--border-plain-grey)] bg-[var(--background-contrast-grey)] md:not-sr-only md:table-header-group'>
        <tr role='row'>
          <th scope='col' className={heading + ' w-[27%]'}>Point</th>
          <th scope='col' className={heading + ' w-[18%]'}>Commune</th>
          <th scope='col' className={heading + ' w-[32%]'}>Préleveurs et établissements</th>
          <th scope='col' className={heading + ' w-[23%]'}>Usages</th>
        </tr>
      </thead>
      <tbody role='rowgroup' className='block md:table-row-group'>
        {points.map(point => {
          const name = point.name || 'Point sans nom'
          return (
            <tr role='row' key={point.id} className='grid gap-y-2 border-b border-[var(--border-default-grey)] px-4 py-3 last:border-b-0 md:table-row md:even:bg-[var(--background-alt-grey)]'>
              <th role='rowheader' scope='row' className={cell + ' text-left font-semibold'}>
                {point.canReadDetail === true
                  ? <Link className='fr-link font-semibold' href={getPointPrelevementURL(point, {searchParams: {returnTo}})} prefetch={false}>{name}</Link>
                  : <span>{name}</span>}
                <span className='mt-0.5 block text-xs font-normal text-[var(--text-mention-grey)]'>{getPointFlowTypeLabel(point)}</span>
              </th>
              <td role='cell' className={cell}>
                <span aria-hidden='true' className={mobileLabel}>Commune</span>
                {point.communeName || '—'}
              </td>
              <td role='cell' className={cell}>
                <span aria-hidden='true' className={mobileLabel}>Préleveurs et établissements</span>
                <Establishments items={point.establishments} />
              </td>
              <td role='cell' className={cell}>
                <span aria-hidden='true' className={mobileLabel}>Usages</span>
                {point.usages?.length > 0 ? (
                  <div className='flex min-w-0 flex-wrap gap-1'>
                    {point.usages.map(usage => <UsageChip key={getUsageKey(usage)} compact usage={usage} />)}
                  </div>
                ) : '—'}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
