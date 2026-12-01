import {getDeclarantTitleFromDeclarant} from '@/lib/declarants.js'

const date = new Intl.DateTimeFormat('fr-FR', {dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Paris'})

export default function WithdrawnDeclaration({declaration}) {
  const event = declaration.processingEvents?.find(event => event.status === 'WITHDRAWN')
  const files = event?.metadata?.files ?? []
  const withdrawnAt = declaration.withdrawnAt ?? event?.createdAt
  const name = declaration.declarant && getDeclarantTitleFromDeclarant(declaration.declarant)
  return <section className='fr-mb-4w border border-gray-200 bg-white p-5 md:p-6'>
    <p className='fr-badge fr-mb-2w'>Déclaration supprimée</p>
    <h1 className='fr-h3'>Déclaration{declaration.code && ` n°${declaration.code}`}</h1>
    {name && <p>{name}</p>}
    {declaration.createdAt && <p className='fr-mb-1w'>Déposée le {date.format(new Date(declaration.createdAt))}.</p>}
    {withdrawnAt && <p>Supprimée le {date.format(new Date(withdrawnAt))}.</p>}
    {files.length > 0 && <>
      <h2 className='fr-h6'>Fichiers supprimés</h2>
      <ul>{files.map((name, i) => <li key={i}>{name}</li>)}</ul>
    </>}
  </section>
}
