'use client'

import {useEffect, useState} from 'react'
import GroupedMultiselect from '@/components/ui/GroupedMultiselect/index.js'
import {searchExportOptionsAction} from '@/server/actions/exports.js'

export default function ExportSearchFilter({filter, label, placeholder, value, onChange}) {
  const [query, setQuery] = useState(null)
  const [results, setResults] = useState(null)
  const [selected, setSelected] = useState([])
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (query === null) return undefined
    let current = true
    setResults(null)
    const timer = setTimeout(async () => {
      try {
        const response = await searchExportOptionsAction(filter, query)
        if (current) setResults(response.success ? response.data : {error: true})
      } catch {
        if (current) setResults({error: true})
      }
    }, query ? 250 : 0)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [filter, query, attempt])

  const items = [...selected, ...(results?.items ?? []).filter(item => !value.includes(item.value))]
  return (
    <GroupedMultiselect
      label={label}
      placeholder={placeholder}
      searchable
      showCheckboxes
      options={items.map(item => ({...item, content: item.label}))}
      value={value}
      onChange={next => {
        setSelected(items.filter(item => next.includes(item.value)))
        onChange(next)
      }}
      onOpen={() => {
        setQuery(previous => previous ?? '')
        if (results?.error) setAttempt(previous => previous + 1)
      }}
      onSearch={setQuery}
      emptyLabel={results ? (results.error ? 'Recherche indisponible. Réessayez.' : 'Aucun résultat') : 'Recherche en cours…'}
      popupHeader={results?.hasMore && <small>50 premiers résultats. Précisez votre recherche.</small>}
    />
  )
}
