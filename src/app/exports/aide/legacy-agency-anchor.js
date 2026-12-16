'use client'

import {useEffect} from 'react'

import {useRouter} from 'next/navigation'

export default function LegacyAgencyAnchor() {
  const router = useRouter()
  useEffect(() => {
    if (window.location.hash === '#agence-eau') router.replace('/exports/aide?type=agence-eau')
  }, [router])
  return null
}
