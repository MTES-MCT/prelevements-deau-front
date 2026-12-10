'use client'

import {useState} from 'react'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import Select from '@codegouvfr/react-dsfr/Select'

import GroupedMultiselect from '@/components/ui/GroupedMultiselect/index.js'
import {agencyCampaignPeriod} from '@/lib/data-export-filters.js'

const AgencyExportForm = ({agency, zoneOptions, hydrated, submitting, onSubmit}) => {
  const [year, setYear] = useState(agency.defaultYear ?? agency.years[0] ?? '')
  const [zoneIds, setZoneIds] = useState([])
  const available = Boolean(year && agency.zones.length > 0)
  return (
    <form
      className='flex flex-col gap-4'
      onSubmit={event => {
        event.preventDefault()
        if (available) onSubmit({kind: 'agence-eau', year, zoneIds})
      }}
    >
      <div>
        <h2 className='fr-h5 fr-mb-1w'>Export annuel Agence de l’eau</h2>
        <p className='fr-text--sm fr-mb-0'>
          Le classeur contient les préleveurs, les points de prélèvement et une ligne par compteur avec les index et le volume de la campagne en m³.
        </p>
      </div>
      {available ? (
        <>
          <Select
            label='Année de campagne'
            disabled={!hydrated || submitting}
            nativeSelectProps={{value: year, onChange: event => setYear(Number(event.target.value))}}
          >
            {agency.years.map(value => (
              <option key={value} value={value}>{value}{value === agency.currentYear ? ' (en cours)' : ''}</option>
            ))}
          </Select>
          <p aria-live='polite' className='fr-text--sm fr-mb-0'>
            Période {agencyCampaignPeriod(year)}.
            {year === agency.currentYear && ' Cette campagne est en cours. Les index de clôture et les volumes annuels peuvent être incomplets.'}
          </p>
          <GroupedMultiselect
            label='Zones'
            disabled={!hydrated || submitting}
            placeholder='Toutes les zones habilitées'
            options={zoneOptions}
            value={zoneIds}
            onChange={setZoneIds}
          />
          <div>
            <Button type='submit' disabled={!hydrated || submitting}>{submitting ? 'Demande en cours…' : 'Créer l’export'}</Button>
          </div>
        </>
      ) : (
        <Alert small severity='info' description='Aucune campagne disponible pour vos zones habilitées.' />
      )}
    </form>
  )
}

export default AgencyExportForm
