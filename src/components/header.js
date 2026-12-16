'use client'

import {useCallback, useEffect, useMemo, useState} from 'react'

import {Header as DSFRHeader} from '@codegouvfr/react-dsfr/Header'
import {Chip} from '@mui/material'
import {usePathname} from 'next/navigation'

import HeaderDropdownMenu from '@/components/admin/header-dropdown-menu.js'
import {useAuth} from '@/contexts/auth-context.js'
import {getPreleveurProfileLabel} from '@/lib/preleveur-profiles.js'
import {hasRequiredZonePermissions} from '@/lib/zone-permissions.js'
import {getCampaignSummaryAction} from '@/server/actions/campaigns.js'

const ROLE_LABELS = {
  DECLARANT: 'Déclarant',
  INSTRUCTOR: 'Agent',
  ADMIN: 'Administrateur'
}

const DECLARANT_ROLE_LABELS = {
  PRELEVEUR: 'Préleveur',
  COLLECTEUR: 'Collecteur'
}

const ROLE_COLORS = {
  DECLARANT: 'var(--artwork-decorative-blue-france)',
  INSTRUCTOR: 'var(--artwork-decorative-purple-glycine)',
  ADMIN: 'var(--artwork-decorative-purple-glycine)'
}

const NAV_ITEMS = [
  {
    linkProps: {
      href: '/tableau-de-bord',
      target: '_self'
    },
    text: 'Tableau de bord',
    roles: ['DECLARANT', 'INSTRUCTOR', 'ADMIN']
  },
  {
    linkProps: {
      href: '/mes-declarations',
      target: '_self'
    },
    text: 'Mes déclarations',
    roles: ['DECLARANT']
  },
  {
    linkProps: {
      href: '/preleveurs',
      target: '_self'
    },
    text: 'Préleveurs',
    roles: ['DECLARANT'],
    declarantRoles: ['COLLECTEUR']
  },
  {
    linkProps: {
      href: '/declarations',
      target: '_self'
    },
    text: 'Déclarations',
    roles: ['INSTRUCTOR', 'ADMIN'],
    permissions: ['declaration.list']
  },
  {
    linkProps: {
      href: '/points-prelevement',
      target: '_self'
    },
    text: 'Points de prélèvements',
    roles: ['DECLARANT', 'INSTRUCTOR', 'ADMIN'],
    permissions: ['pp.map.read']
  },
  {
    linkProps: {
      href: '/declarants',
      target: '_self'
    },
    text: 'Déclarants',
    roles: ['INSTRUCTOR', 'ADMIN'],
    permissions: ['declarant.list']
  },
  {
    linkProps: {
      href: '/agents',
      target: '_self'
    },
    text: 'Agents',
    roles: ['ADMIN'],
    hideWhenImpersonating: true
  },
  {
    linkProps: {
      href: '/zones',
      target: '_self'
    },
    text: 'Mes zones',
    roles: ['INSTRUCTOR', 'ADMIN'],
    permissions: ['zone.detail.read']
  },
  {
    linkProps: {
      href: '/exports',
      target: '_self'
    },
    text: 'Exports',
    roles: ['INSTRUCTOR', 'ADMIN'],
    permissions: ['export.volumes', 'export.agence-eau']
  }
]

function getNavigationText(item, href, role) {
  if (href === '/zones' && role === 'ADMIN') {
    return 'Zones'
  }

  if (href === '/points-prelevement' && role === 'ADMIN') {
    return 'Points de prélèvements'
  }

  return item.text
}

const HeaderComponent = () => {
  const {user, logout, isLoading: isLoadingUser} = useAuth()
  const pathname = usePathname()
  const campaignActorKey = user?.role === 'DECLARANT' && user.declarantRole === 'COLLECTEUR'
    ? JSON.stringify([user.id, Boolean(user.impersonation?.active), user.impersonation?.actor?.id || null])
    : null
  const [campaignNavigation, setCampaignNavigation] = useState(null)
  const hasCampaigns = Boolean(campaignActorKey && campaignNavigation?.actorKey === campaignActorKey && campaignNavigation.hasCampaigns)

  useEffect(() => {
    if (!campaignActorKey) {
      setCampaignNavigation(null)
      return
    }

    // The root layout preserves this state during navigation. NextAuth refreshes
    // the session on focus and periodically: recheck then without hiding the tab
    // during loading or a transient error, never reuse another user's result.
    let active = true
    getCampaignSummaryAction().then(result => {
      if (active && (result.success || result.code === 401 || result.code === 403)) {
        setCampaignNavigation({actorKey: campaignActorKey, hasCampaigns: result.success && result.data?.data?.hasCampaigns === true})
      }
    }).catch(() => {})
    return () => { active = false }
  }, [campaignActorKey, user])

  const handleLogout = useCallback(async () => {
    await logout()
  }, [logout])

  const navigation = useMemo(() => {
    if (isLoadingUser || user?.preleveurProfiles?.selectionRequired) {
      return null
    }

    const isActive = href => {
      if (href === '/') {
        return pathname === '/'
      }

      return pathname.startsWith(href)
    }

    const items = hasCampaigns ? [...NAV_ITEMS.slice(0, 3), {
      linkProps: {href: '/campagnes'}, text: 'Campagnes', roles: ['DECLARANT'], declarantRoles: ['COLLECTEUR']
    }, ...NAV_ITEMS.slice(3)] : NAV_ITEMS
    const navigation = items.filter(item => {
      if (item.roles && !item.roles.includes(user?.role)) {
        return false
      }

      if (item.hideWhenImpersonating && user?.impersonation?.active) {
        return false
      }

      if (item.declarantRoles && !item.declarantRoles.includes(user?.declarantRole)) {
        return false
      }

      if (user?.role !== 'DECLARANT' && !hasRequiredZonePermissions(user?.permissions, item.permissions)) {
        return false
      }

      return true
    })

    return navigation.map(item => {
      const href = item.linkProps?.href || item.menuLinks?.[0].linkProps.href

      return {
        ...item,
        text: getNavigationText(item, href, user?.role),
        isActive: isActive(href)
      }
    })
  }, [user, isLoadingUser, pathname, hasCampaigns])

  const quickAccessItems = useMemo(() => {
    if (isLoadingUser) {
      return []
    }

    if (!user) {
      return [
        {
          iconId: 'ri-account-circle-line',
          text: 'Se connecter',
          linkProps: {
            href: '/login'
          }
        }
      ]
    }

    const items = []
    const canManageAccount = !user.preleveurProfiles?.selectionRequired && user.preleveurProfiles?.canManageAccount !== false
    const userName = user.declarantRole === 'PRELEVEUR'
      ? getPreleveurProfileLabel(user)
      : `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.socialReason
    const roleLabel = user.declarantRole
      ? DECLARANT_ROLE_LABELS[user.declarantRole]
      : (user.role ? ROLE_LABELS[user.role] : null)
    const roleColor = user.role ? ROLE_COLORS[user.role] : null

    if (userName && !user.preleveurProfiles?.selectionRequired) {
      items.push(
        <span key='user' className='fr-btn flex max-w-full flex-wrap items-center gap-2' style={{cursor: 'default', pointerEvents: 'none'}}>
          <span className='min-w-0 whitespace-normal break-words text-left'>{userName}</span>
          {roleLabel && (
            <Chip
              label={roleLabel}
              size='small'
              sx={{
                backgroundColor: roleColor,
                color: 'var(--text-default-grey)',
                height: '20px',
                fontSize: '0.75rem'
              }}
            />
          )}
        </span>
      )
    }

    if (user.role === 'ADMIN' && !user.impersonation?.active) {
      items.push({
        iconId: 'ri-admin-line',
        text: 'Administration',
        linkProps: {
          href: '/administration'
        }
      })
    }

    if (pathname !== '/choisir-preleveur' && !user.preleveurProfiles?.selectionRequired && user.preleveurProfiles?.canSwitch === true) {
      items.push({
        iconId: 'ri-user-shared-line',
        text: 'Changer d’établissement',
        linkProps: {href: '/choisir-preleveur'}
      })
    }

    if (!canManageAccount) {
      items.push({
        iconId: 'ri-logout-box-r-line',
        text: 'Se déconnecter',
        buttonProps: {onClick: handleLogout}
      })
      return items
    }

    items.push(
      <HeaderDropdownMenu
        key='account'
        active={pathname.startsWith('/mon-compte')}
        iconClassName='ri-account-circle-fill'
        items={[
          {
            key: 'account',
            label: 'Mon compte',
            href: '/mon-compte',
            iconClassName: 'ri-account-circle-line',
            active: pathname.startsWith('/mon-compte')
          },
          {
            key: 'logout',
            label: 'Se déconnecter',
            iconClassName: 'ri-logout-box-r-line',
            onSelect: handleLogout
          }
        ]}
        label='Mon compte'
      />
    )

    return items
  }, [user, isLoadingUser, handleLogout, pathname])

  return (
    <DSFRHeader
      brandTop={<>
        Ministères
        <br />
        transition écologique
        <br />
        aménagement du territoire
        <br />
        transports
        <br />
        ville et logement
      </>}
      serviceTitle='Partageons l’eau'
      homeLinkProps={{
        href: '/',

        title: 'Accueil - Partageons l’Eau'
      }}
      quickAccessItems={quickAccessItems}
      navigation={navigation}
    />
  )
}

export default HeaderComponent
