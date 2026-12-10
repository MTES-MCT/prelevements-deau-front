import Alert from '@codegouvfr/react-dsfr/Alert'
import Link from 'next/link'

import {StartDsfrOnHydration} from '@/dsfr-bootstrap/index.js'
import {getExportGlossaryAction} from '@/server/actions/exports.js'

import LegacyAgencyAnchor from './legacy-agency-anchor.js'

export const metadata = {title: 'Lexique du fichier exporté'}
export const dynamic = 'force-dynamic'

export default async function Page({searchParams}) {
  const [result, {type}] = await Promise.all([getExportGlossaryAction(), searchParams])
  const formats = ['volumes', 'agence-eau'].filter(kind => result.data?.[kind]?.length)
  const active = formats.includes(type) ? type : formats[0]
  const sections = result.data?.[active] ?? []
  const annual = active === 'agence-eau'
  const denied = result.success || result.code === 403

  return (
    <>
      <StartDsfrOnHydration />
      {!type && formats.length === 2 && <LegacyAgencyAnchor />}
      <div className='min-h-screen bg-[#f7f7fb] pb-12'>
        <div className='fr-container pt-8 md:pt-10'>
          <div className='mb-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between'>
            <div>
              <h1 className='fr-h2 fr-mb-2w'>Lexique du fichier exporté</h1>
              <p className='fr-text--sm fr-mb-0 text-gray-700'>
                {annual
                  ? 'Les définitions de l’export annuel Agence de l’eau sont regroupées par onglet du classeur.'
                  : 'Le fichier Excel contient les colonnes suivantes, dans l’ordre d’apparition du fichier.'}
              </p>
            </div>
            <Link
              className='fr-link fr-icon-arrow-left-line fr-link--icon-left shrink-0'
              href={active ? `/exports?type=${active}` : '/exports'}
            >
              Retour aux exports
            </Link>
          </div>

          <div className='border border-gray-200 bg-white p-4 md:p-5'>
            {sections.length > 0 ? sections.map(({name, fields}, index) => (
              <section key={name} aria-label={name} className={index > 0 ? 'mt-6' : undefined}>
                {(annual || index > 0) && <p className='fr-mb-2w font-bold text-gray-900'>{name}</p>}
                <div className='grid grid-cols-1 gap-3 md:grid-cols-2'>
                  {fields.map(field => (
                    <div key={field.name} className='border border-gray-200 bg-gray-50 p-3'>
                      <h2 className='fr-mb-1v text-base font-bold text-gray-900'>
                        {field.name}
                      </h2>
                      <p className='fr-text--sm fr-mb-0 text-gray-700'>
                        {field.description}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )) : (
              <Alert
                severity={denied ? 'info' : 'error'}
                title='Lexique non disponible'
                description={denied
                  ? 'Le lexique du fichier exporté est réservé aux agents et aux administrateurs.'
                  : 'Le lexique n’a pas pu être chargé. Réessayez dans quelques instants.'}
              />
            )}
          </div>
        </div>
      </div>
    </>
  )
}
