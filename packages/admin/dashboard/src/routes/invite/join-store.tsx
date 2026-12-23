import { Spinner } from "@medusajs/icons"
import { Alert, Button, Heading, Text } from "@medusajs/ui"
import { ReactNode, useState } from "react"
import { useTranslation } from "react-i18next"
import { Link, type Location, useLocation } from "react-router-dom"

import {
  type StoreInvite,
  useJoinStore,
  useStoreInvite,
} from "../../hooks/api/store-invites"
import { useSwitchStore } from "../../hooks/api/tenants"
import { useSignOut } from "../../hooks/use-sign-out"
import { EntryCard, EntryShell } from "../login/components/entry-shell"

/**
 * Pagly: an invite to a store, for someone who already has an account. They
 * never fill in the form that creates one: they sign in as anywhere else,
 * two-step code included, come back here, and join the store only when they
 * press Aceptar. The screens wear the sign-in's own card, the one before them.
 */

const InviteCard = ({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children?: ReactNode
}) => (
  <EntryShell>
    <EntryCard>
      <div className="flex flex-col gap-y-1 px-5 py-4">
        <Heading className="break-words">{title}</Heading>
        {hint && (
          <Text size="small" className="text-ui-fg-subtle break-words">
            {hint}
          </Text>
        )}
      </div>
      {children && (
        <div className="flex flex-col gap-y-3.5 px-5 py-5">{children}</div>
      )}
    </EntryCard>
  </EntryShell>
)

export const InviteLoading = () => (
  <EntryShell>
    <EntryCard>
      <div className="flex w-full items-center justify-center py-10">
        <Spinner className="text-ui-fg-subtle animate-spin" />
      </div>
    </EntryCard>
  </EntryShell>
)

/** Nobody is signed in: the real sign-in, and back to this page. */
export const SignInToJoin = ({ email }: { email: string }) => {
  const { t } = useTranslation()
  const location = useLocation()

  return (
    <InviteCard
      title={t("invite.join.signInTitle")}
      hint={t("invite.join.signInHint", { email })}
    >
      <SignInLink from={location}>{t("invite.join.signIn")}</SignInLink>
    </InviteCard>
  )
}

const SignInLink = ({
  from,
  children,
}: {
  from: Location
  children: ReactNode
}) => (
  <Button className="h-9 w-full" asChild>
    <Link to="/login" state={{ from }}>
      {children}
    </Link>
  </Button>
)

/**
 * Signed in as someone else: nothing of the store is shown to them. Once they
 * sign out, whoever is invited signs in, or stays here to create an account.
 */
export const OtherAccount = ({
  invited,
  current,
  hasAccount,
}: {
  invited: string
  current: string
  hasAccount: boolean
}) => {
  const { t } = useTranslation()
  const location = useLocation()
  const signOut = useSignOut(hasAccount ? { from: location } : { stay: true })
  const [leaving, setLeaving] = useState(false)

  return (
    <InviteCard
      title={t("invite.join.otherTitle")}
      hint={t("invite.join.otherHint", { invited, current })}
    >
      <Button
        className="h-9 w-full"
        isLoading={leaving}
        onClick={async () => {
          setLeaving(true)
          try {
            await signOut()
          } finally {
            setLeaving(false)
          }
        }}
      >
        {t("invite.join.changeAccount")}
      </Button>
      <HomeLink />
    </InviteCard>
  )
}

const HomeLink = () => {
  const { t } = useTranslation()

  return (
    <Button variant="secondary" className="h-9 w-full" asChild>
      <Link to="/">{t("invite.join.home")}</Link>
    </Button>
  )
}

// What the backend answers when an invite can't be used (pagly-admin-app,
// /admin/tenants/join). Anything else is a failure worth another try.
const REFUSALS: Record<string, string> = {
  invite_invalid: "invite.join.errors.invalid",
  invite_other_email: "invite.join.errors.otherEmail",
  invite_stale: "invite.join.errors.stale",
  store_unavailable: "invite.join.errors.storeUnavailable",
}

const refusalOf = (error: { code?: string } | null | undefined) =>
  error?.code ? REFUSALS[error.code] : undefined

/** Signed in with the invited email. */
export const JoinStore = ({
  token,
  email,
}: {
  token: string
  email: string
}) => {
  const { t } = useTranslation()
  const { data, isLoading, error, refetch } = useStoreInvite(token)
  const { mutateAsync: join, isPending } = useJoinStore(token)
  const [joined, setJoined] = useState<StoreInvite | null>(null)
  const [joinError, setJoinError] = useState<{ code?: string } | null>(null)

  // Before anything the invite answers: accepting uses it up, so reading it
  // again finds none.
  if (joined) {
    return <Joined store={joined.store} />
  }

  if (isLoading) {
    return <InviteLoading />
  }

  const refusal = refusalOf(joinError) ?? refusalOf(error)
  if (refusal) {
    return (
      <InviteCard
        title={t("invite.join.unusableTitle")}
        hint={t(refusal as any)}
      >
        <HomeLink />
      </InviteCard>
    )
  }

  if (!data) {
    return (
      <InviteCard
        title={t("invite.join.unusableTitle")}
        hint={t("invite.join.errors.failed")}
      >
        <Button className="h-9 w-full" onClick={() => refetch()}>
          {t("invite.join.retry")}
        </Button>
      </InviteCard>
    )
  }

  if (data.joined) {
    return <Joined store={data.store} />
  }

  const handleJoin = async () => {
    setJoinError(null)
    try {
      setJoined(await join())
    } catch (e) {
      setJoinError(e as { code?: string })
    }
  }

  return (
    <InviteCard
      title={t("invite.join.title", { store: data.store.name })}
      hint={t("invite.join.hint", { email })}
    >
      {joinError && (
        <Alert className="bg-ui-bg-base items-center p-2" variant="error">
          {t("invite.join.errors.failed")}
        </Alert>
      )}
      <Button className="h-9 w-full" isLoading={isPending} onClick={handleJoin}>
        {t("invite.join.accept")}
      </Button>
      {/* The invite stays as it is: its link still works. */}
      <Button variant="transparent" className="h-9 w-full" asChild>
        <Link to="/">{t("invite.join.notNow")}</Link>
      </Button>
    </InviteCard>
  )
}

// The active store is one for all the person's tabs, so it changes only when
// they ask for it.
const Joined = ({ store }: { store: StoreInvite["store"] }) => {
  const { t } = useTranslation()
  const { mutate: switchStore, isPending, isError } = useSwitchStore()

  return (
    <InviteCard
      title={t("invite.join.joinedTitle", { store: store.name })}
      hint={t("invite.join.joinedHint")}
    >
      {isError && (
        <Alert className="bg-ui-bg-base items-center p-2" variant="error">
          {t("invite.join.errors.failed")}
        </Alert>
      )}
      <Button
        className="h-9 w-full"
        isLoading={isPending}
        onClick={() => switchStore(store.id)}
      >
        {t("invite.join.enter", { store: store.name })}
      </Button>
    </InviteCard>
  )
}
