import Link from 'next/link'

export default function ExportFormHeader({kind, title, children}) {
  return (
    <div>
      <div className='mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'>
        <h2 className='fr-h5 fr-mb-0'>{title}</h2>
        <Link className='fr-link fr-icon-question-line fr-link--icon-left' href={`/exports/aide?type=${kind}`}>
          Lexique du fichier exporté
        </Link>
      </div>
      <p className='fr-text--sm fr-mb-0 text-gray-700'>{children}</p>
    </div>
  )
}
