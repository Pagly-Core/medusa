import { Spinner } from "@medusajs/icons"
import type { AuthTypes } from "@medusajs/types"
import { Heading, InlineTip, Text } from "@medusajs/ui"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useLocation, useNavigate } from "react-router-dom"

import { useAuthProviders } from "../../hooks/api"
import { useExtension } from "../../providers/extension-provider"
import { CloudAuthLogin } from "./components/cloud-auth-login"
import { EmailPassLogin } from "./components/email-pass-login"
import { EntryCard, EntryShell } from "./components/entry-shell"
import { MfaChallengeCard } from "./components/mfa-challenge-card"
import { SsoLogin } from "./components/sso-login"
import { signupHref } from "./entry-links"
import { signInLanding } from "./sign-in-landing"
import { hasEmailPassProvider } from "./utils"

export const Login = () => {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const { getWidgets } = useExtension()
  const [mfaChallenge, setMfaChallenge] =
    useState<AuthTypes.AuthMfaChallengeDTO | null>(null)
  const [mfaSuccessHandler, setMfaSuccessHandler] = useState<
    ((token: string) => void | Promise<void>) | null
  >(null)

  // Pagly: Home when the sign-in came from no page (sign-in-landing.ts).
  const from = signInLanding(location.state)

  const { providers, isLoading: isProvidersLoading } = useAuthProviders()

  const providerList = useMemo(() => providers ?? [], [providers])
  const isEmailPassInstalled = useMemo(
    () => hasEmailPassProvider(providerList),
    [providerList]
  )

  const handleMfaChallenge = (
    challenge: AuthTypes.AuthMfaChallengeDTO,
    onSuccess: (token: string) => void | Promise<void>
  ) => {
    setMfaChallenge(challenge)
    setMfaSuccessHandler(() => onSuccess)
  }

  if (mfaChallenge) {
    return (
      // Pagly: the two-step code sits where the sign-in card was.
      <EntryShell>
        <MfaChallengeCard
          challenge={mfaChallenge}
          onSuccess={(token) => {
            if (mfaSuccessHandler) {
              return mfaSuccessHandler(token)
            }

            navigate(from, { replace: true })
          }}
          onBack={() => {
            setMfaChallenge(null)
            setMfaSuccessHandler(null)
          }}
        />
      </EntryShell>
    )
  }

  // Pagly: the Companion App Figma's sign-in (2026-12-20): the card's title,
  // labelled fields with "¿La olvidaste?" by the password, Ingresar, and a
  // link to create a store on the catalog store.
  const signup = signupHref()
  const signupLine = signup ? (
    <Text size="small" className="text-ui-fg-subtle text-center">
      {t("login.noStore")}{" "}
      <a
        href={signup}
        className="text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover focus-visible:text-ui-fg-interactive-hover font-medium outline-none"
      >
        {t("login.createStore")}
      </a>
    </Text>
  ) : null

  return (
    <EntryShell>
      <EntryCard>
        <div className="flex flex-col gap-y-1 px-5 py-4">
          <Heading>{t("login.title")}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {t("login.hint")}
          </Text>
        </div>
        {getWidgets("login.before").map((Component, i) => {
          return (
            <div key={i} className="px-5 py-4">
              <Component />
            </div>
          )
        })}
        {isProvidersLoading ? (
          <div className="flex w-full items-center justify-center py-6">
            <Spinner className="text-ui-fg-subtle animate-spin" />
          </div>
        ) : !providerList.length ? (
          <div className="px-5 py-4">
            <InlineTip label={t("general.tip")}>
              {t("auth.login.noProviders")}
            </InlineTip>
          </div>
        ) : isEmailPassInstalled ? (
          <EmailPassLogin
            onMfaChallenge={handleMfaChallenge}
            footer={signupLine}
          />
        ) : (
          signupLine && <div className="px-5 py-4">{signupLine}</div>
        )}
        {/* Other ways in, when the backend has them: the section stays
            hidden while none of them draws anything. */}
        <div className="flex flex-col gap-y-3 px-5 py-4 empty:hidden">
          {getWidgets("login.after").map((Component, i) => {
            return <Component key={i} />
          })}
          <CloudAuthLogin onMfaChallenge={handleMfaChallenge} />
          <SsoLogin
            providers={providerList}
            onMfaChallenge={handleMfaChallenge}
          />
        </div>
      </EntryCard>
    </EntryShell>
  )
}
