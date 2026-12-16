'use client'

import {useEffect, useMemo, useState} from 'react'

import {Alert} from '@codegouvfr/react-dsfr/Alert'
import {Button} from '@codegouvfr/react-dsfr/Button'
import {Input} from '@codegouvfr/react-dsfr/Input'
import SelfTraining from '@codegouvfr/react-dsfr/picto/SelfTraining'
import {
  Box,
  Tab,
  Tabs,
  Typography
} from '@mui/material'
import {signOut} from 'next-auth/react'

import Pictogram from '@/components/ui/Pictogram/index.js'
import {useAuth} from '@/contexts/auth-context.js'
import {useAuthMethods} from '@/contexts/auth-methods-context.js'
import {StartDsfrOnHydration} from '@/dsfr-bootstrap/index.js'
import {AUTH_METHODS, getLoginDestination} from '@/lib/auth-methods.js'
import {requestMagicLinkAction, resendMagicLinkAction} from '@/server/actions/auth.js'

const AUTH_METHOD_LABELS = Object.freeze({
  [AUTH_METHODS.PASSWORD]: 'Mot de passe',
  [AUTH_METHODS.MAGIC_LINK]: 'Lien de connexion par email'
})

const IMPLEMENTED_METHODS = new Set(Object.keys(AUTH_METHOD_LABELS))
const GENERIC_LOGIN_ERROR = 'Impossible de vous connecter avec les informations saisies.'

const MagicLinkConfirmation = ({email, resend, expiresAt, onRestart}) => {
  const [now, setNow] = useState(Date.now)
  const [availableAt, setAvailableAt] = useState(() => now + (resend?.waitSeconds ?? 0) * 1000)
  const [sending, setSending] = useState(false)
  const [resent, setResent] = useState(false)
  const [error, setError] = useState(null)
  const remaining = Math.max(0, Math.ceil((availableAt - now) / 1000))
  const expired = expiresAt !== null && now >= expiresAt

  useEffect(() => {
    if (!expiresAt || expired) return
    // Recompute from the deadline even when timers were paused in another tab.
    const delay = remaining && !resent ? Math.min(1000, availableAt - now) : expiresAt - now
    const refresh = () => setNow(Date.now())
    const timer = window.setTimeout(refresh, Math.min(delay, expiresAt - now))
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [availableAt, expired, expiresAt, now, remaining, resent])

  const handleResend = async () => {
    const clickedAt = Date.now()
    setNow(clickedAt)
    if (sending || resent || clickedAt < availableAt || clickedAt >= expiresAt) return
    setSending(true)
    setError(null)
    try {
      const result = await resendMagicLinkAction(resend.id)
      if (result.success) {
        setResent(true)
      } else {
        if (result.retryAfterSeconds) {
          setAvailableAt(Date.now() + result.retryAfterSeconds * 1000)
        } else {
          setError(result.message)
        }
      }
    } catch {
      setError('Impossible de contacter le serveur')
    } finally {
      setNow(Date.now())
      setSending(false)
    }
  }

  if (expired || error) {
    return (
      <div className='space-y-3'>
        <Alert severity={error ? 'warning' : 'info'} title={error ?? 'La demande de connexion a expiré.'} />
        <Button type='button' onClick={onRestart}>Demander un nouveau lien</Button>
      </div>
    )
  }

  return (
    <div className='space-y-3'>
      <Alert
        severity='success'
        title={resent ? 'Demande de renvoi prise en compte' : 'Demande de connexion prise en compte'}
        description={(
          <>
            Si <strong>{email}</strong> correspond à un compte autorisé, vous recevrez un email contenant un lien de connexion. Vérifiez votre boîte de réception ainsi que vos courriers indésirables.
          </>
        )}
      />
      {resend && !resent && (
        <Button type='button' priority='secondary' disabled={sending || remaining > 0} onClick={handleResend}>
          {sending ? 'Renvoi en cours…' : remaining ? `Renvoyer le mail (${remaining} s)` : 'Renvoyer le mail'}
        </Button>
      )}
    </div>
  )
}

const MagicLinkForm = ({email, setEmail, urlError}) => {
  const [isLoading, setIsLoading] = useState(false)
  const [confirmation, setConfirmation] = useState(null)
  const [error, setError] = useState(null)

  const handleSubmit = async event => {
    event.preventDefault()
    setIsLoading(true)
    setError(null)

    try {
      // The token already exists while the first email is being sent.
      const requestedAt = Date.now()
      const {success, resend, message} = await requestMagicLinkAction(email)

      if (success) {
        setConfirmation({email, resend, expiresAt: resend ? requestedAt + resend.expiresInSeconds * 1000 : null})
      } else {
        setError(message || 'Une erreur est survenue')
      }
    } catch {
      setError('Impossible de contacter le serveur')
    } finally {
      setIsLoading(false)
    }
  }

  if (confirmation) {
    return <MagicLinkConfirmation {...confirmation} onRestart={() => setConfirmation(null)} />
  }

  return (
    <form className='space-y-3' onSubmit={handleSubmit}>
      <Input
        label='Adresse email'
        nativeInputProps={{
          type: 'email',
          name: 'email',
          id: 'magic-link-email',
          autoComplete: 'email',
          required: true,
          value: email,
          onChange(event) {
            setEmail(event.target.value)
            setError(null)
          },
          placeholder: 'votre.email@example.com'
        }}
        state={error ? 'error' : 'default'}
        stateRelatedMessage={error}
      />

      <Button
        type='submit'
        disabled={email.length === 0 || isLoading}
        className='w-full justify-center'
      >
        {isLoading ? 'Envoi en cours…' : 'Recevoir un lien de connexion'}
      </Button>

      {urlError && <Alert small description={urlError} severity='warning' />}

      <Typography variant='body2' className='text-center mt-4 text-gray-600'>
        Un email contenant un lien de connexion vous sera envoyé.
      </Typography>
    </form>
  )
}

const PasswordForm = ({email, setEmail, callbackUrl, urlError}) => {
  const {loginWithPassword} = useAuth()
  const [password, setPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)

  const handleSubmit = async event => {
    event.preventDefault()
    setIsLoading(true)
    setError(null)

    try {
      const result = await loginWithPassword(email, password)
      setPassword('')

      if (!result.success) {
        setError(GENERIC_LOGIN_ERROR)
        return
      }

      window.location.assign(callbackUrl)
    } catch {
      setPassword('')
      setError(GENERIC_LOGIN_ERROR)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <form className='space-y-3' onSubmit={handleSubmit}>
      <Input
        label='Adresse email'
        nativeInputProps={{
          type: 'email',
          name: 'email',
          id: 'password-email',
          autoComplete: 'username',
          required: true,
          value: email,
          onChange(event) {
            setEmail(event.target.value)
            setError(null)
          },
          placeholder: 'votre.email@example.com'
        }}
      />

      <Input
        label='Mot de passe'
        nativeInputProps={{
          type: 'password',
          name: 'password',
          id: 'password',
          autoComplete: 'current-password',
          required: true,
          value: password,
          onChange(event) {
            setPassword(event.target.value)
            setError(null)
          }
        }}
        state={error ? 'error' : 'default'}
        stateRelatedMessage={error}
      />

      <Button
        type='submit'
        disabled={!email || !password || isLoading}
        className='w-full justify-center'
      >
        {isLoading ? 'Connexion en cours…' : 'Se connecter'}
      </Button>

      {urlError && <Alert small description={urlError} severity='warning' />}
    </form>
  )
}

const LoginForm = ({parameters, sessionUnavailable = false, clearInvalidSession = false}) => {
  const {available, methods} = useAuthMethods()
  const implementedMethods = useMemo(
    () => methods.filter(method => IMPLEMENTED_METHODS.has(method)),
    [methods]
  )
  const unsupportedMethods = useMemo(
    () => methods.filter(method => !IMPLEMENTED_METHODS.has(method)),
    [methods]
  )
  const [activeMethod, setActiveMethod] = useState(implementedMethods[0])
  const [email, setEmail] = useState('')
  const [sessionCleared, setSessionCleared] = useState(!clearInvalidSession)
  const [clearSessionFailed, setClearSessionFailed] = useState(false)

  useEffect(() => {
    if (!clearInvalidSession) return

    let mounted = true
    // Clear only the rejected browser cookie, without revoking another API session.
    signOut({redirect: false}).then(() => {
      if (mounted) setSessionCleared(true)
    }).catch(() => {
      if (mounted) setClearSessionFailed(true)
    })
    return () => { mounted = false }
  }, [clearInvalidSession])

  useEffect(() => {
    if (!implementedMethods.includes(activeMethod)) {
      setActiveMethod(implementedMethods[0])
    }
  }, [activeMethod, implementedMethods])

  const urlError = (() => {
    if (parameters.error === 'session_expired') {
      return 'Votre session a expiré. Veuillez vous reconnecter.'
    }

    if (parameters.error === 'CredentialsSignin') {
      return GENERIC_LOGIN_ERROR
    }

    if (parameters.error === 'invalid_session') {
      return 'Session invalide. Veuillez vous reconnecter.'
    }

    return null
  })()

  const callbackUrl = getLoginDestination(parameters.callbackUrl)
  const canShowForms = !sessionUnavailable && sessionCleared && !clearSessionFailed

  return (
    <>
      <StartDsfrOnHydration />

      <Box className='h-full flex align-center p-4'>
        <Box className='flex w-full justify-center items-center'>
          <Box className='p-4 w-full max-w-xl h-fit border border-[var(--artwork-motif-grey)]'>
            <Box className='flex flex-col items-center gap-4'>
              <Pictogram pictogram={SelfTraining} />
              <Typography variant='h4' component='h1' sx={{fontWeight: 500}}>
                Connexion à Partageons l’Eau
              </Typography>
            </Box>
            <div className='flex flex-1 flex-col justify-center p-6'>
              {(sessionUnavailable || clearSessionFailed) && (
                <div className='flex flex-col gap-4'>
                  <Alert
                    severity='warning'
                    title='Vérification de la connexion indisponible'
                    description='Le service est momentanément indisponible. Réessayez dans quelques instants.'
                  />
                  <Button onClick={() => window.location.reload()}>Réessayer</Button>
                </div>
              )}

              {!sessionUnavailable && !sessionCleared && !clearSessionFailed && (
                <p role='status'>Préparation de la connexion…</p>
              )}

              {canShowForms && !available && (
                <Alert
                  severity='error'
                  title='Connexion temporairement indisponible'
                  description='Les méthodes de connexion n’ont pas pu être chargées. Réessayez dans quelques instants.'
                />
              )}

              {canShowForms && available && unsupportedMethods.length > 0 && (
                <Alert
                  severity='warning'
                  title='Méthode de connexion indisponible'
                  description='Une méthode configurée n’est pas prise en charge par cette version de l’application.'
                  className='fr-mb-3w'
                />
              )}

              {canShowForms && available && implementedMethods.length > 0 && (
                <div className='sm:mx-auto sm:w-full sm:max-w-md'>
                  {implementedMethods.length > 1 && (
                    <Tabs
                      aria-label='Méthode de connexion'
                      className='fr-mb-3w'
                      value={activeMethod}
                      variant='fullWidth'
                      onChange={(_event, method) => setActiveMethod(method)}
                    >
                      {implementedMethods.map(method => (
                        <Tab key={method} label={AUTH_METHOD_LABELS[method]} value={method} />
                      ))}
                    </Tabs>
                  )}

                  {activeMethod === AUTH_METHODS.PASSWORD && (
                    <PasswordForm
                      callbackUrl={callbackUrl}
                      email={email}
                      setEmail={setEmail}
                      urlError={urlError}
                    />
                  )}

                  {activeMethod === AUTH_METHODS.MAGIC_LINK && (
                    <MagicLinkForm email={email} setEmail={setEmail} urlError={urlError} />
                  )}
                </div>
              )}
            </div>
          </Box>
        </Box>
      </Box>
    </>
  )
}

export default LoginForm
