'use client'

import {useState} from 'react'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Button from '@codegouvfr/react-dsfr/Button'
import Checkbox from '@codegouvfr/react-dsfr/Checkbox'
import Select from '@codegouvfr/react-dsfr/Select'

import ExportFormHeader from '@/components/export/export-form-header.js'
import GroupedMultiselect from '@/components/ui/GroupedMultiselect/index.js'
import {agencyCampaignPeriod, getAgencyCampaignSelection} from '@/lib/data-export-filters.js'

const AgencyExportForm = ({agency, zoneOptions, hydrated, submitting, onSubmit}) => {
  const [preferredYear, setPreferredYear] = useState(agency.defaultYear)
  const [onlyWithAgencyPointId, setOnlyWithAgencyPointId] = useState(false)
  const [zoneIds, setZoneIds] = useState([])
  const {years, year} = getAgencyCampaignSelection(agency, zoneIds, preferredYear)
  const available = Boolean(year && agency.zones.length > 0)

  const changeZones = ids => {
    setZoneIds(ids)
    setPreferredYear(getAgencyCampaignSelection(agency, ids, year).year)
  }

  return (
    <form
      className='flex flex-col gap-4'
      onSubmit={event => {
        event.preventDefault()
        if (available && hydrated && !submitting) {
          onSubmit({kind: 'agence-eau', year, zoneIds, ...(onlyWithAgencyPointId && {onlyWithAgencyPointId})})
        }
      }}
    >
      <ExportFormHeader kind='agence-eau' title='Export annuel Agence de l’eau'>
        Le classeur contient les préleveurs, les points de prélèvement et une ligne par compteur avec les index et le volume de la campagne en m³.
      </ExportFormHeader>
      {agency.zones.length > 0 && (
        <GroupedMultiselect
          label='Zones'
          disabled={!hydrated || submitting}
          placeholder='Toutes les zones accessibles'
          options={zoneOptions}
          value={zoneIds}
          onChange={changeZones}
        />
      )}
      {available ? (
        <>
          <Select
            label='Année de campagne'
            disabled={!hydrated || submitting}
            nativeSelectProps={{value: year, onChange: event => setPreferredYear(Number(event.target.value))}}
          >
            {years.map(value => (
              <option key={value} value={value}>{value}{value === agency.currentYear ? ' (en cours)' : ''}</option>
            ))}
          </Select>
          <p aria-live='polite' className='fr-text--sm fr-mb-0'>
            Période {agencyCampaignPeriod(year)}.
            {year === agency.currentYear && ' Cette campagne est en cours. Les index de clôture et les volumes annuels peuvent être incomplets.'}
          </p>
          <Checkbox
            options={[{
              label: 'Uniquement les points disposant d’un identifiant Agence de l’eau',
              nativeInputProps: {
                checked: onlyWithAgencyPointId,
                disabled: !hydrated || submitting,
                onChange: event => setOnlyWithAgencyPointId(event.target.checked)
              }
            }]}
          />
          <div>
            <Button type='submit' disabled={!hydrated || submitting}>{submitting ? 'Demande en cours…' : 'Créer l’export'}</Button>
          </div>
        </>
      ) : (
        <Alert small severity='info' description='Aucune campagne disponible sur ce périmètre.' />
      )}
    </form>
  )
}

export default AgencyExportForm
