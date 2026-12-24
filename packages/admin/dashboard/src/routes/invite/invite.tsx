import { zodResolver } from "@hookform/resolvers/zod"
import { Alert, Button, Heading, Input, Text, toast } from "@medusajs/ui"
import i18n from "i18next"
import { AnimatePresence, motion } from "motion/react"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { decodeToken } from "react-jwt"
import { Link, useSearchParams } from "react-router-dom"
import * as z from "zod"
import { Form } from "../../components/common/form"
import { LogoBox } from "../../components/common/logo-box"
import {
  useSignInWithEmailPass,
  useSignUpWithEmailPass,
} from "../../hooks/api/auth"
import { useAcceptInvite } from "../../hooks/api/invites"
import { useMe } from "../../hooks/api/users"
import { isFetchError } from "../../lib/is-fetch-error"
import { passwordTooWeakMessage } from "../../lib/password-too-weak"
import { signInErrorMessage } from "../../lib/sign-in-error"
import { AuthLoginResponse } from "@medusajs/js-sdk"
import {
  InviteLoading,
  JoinStore,
  OtherAccount,
  SignInToJoin,
} from "./join-store"

const CreateAccountSchema = z
  .object({
    email: z.string().email(),
    first_name: z.string().min(1),
    last_name: z.string().min(1),
    password: z.string().min(1),
    repeat_password: z.string().min(1),
  })
  .superRefine(({ password, repeat_password }, ctx) => {
    if (password !== repeat_password) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: i18n.t("invite.passwordMismatch"),
        path: ["repeat_password"],
      })
    }
  })

// Pagly: what the host answers when the email already has an account
// (pagly-admin-app, lib/merchant-auth/register-guard.ts).
const ACCOUNT_EXISTS = "account_exists"
// And when the token is no live invite's for the email: it ended, was deleted
// or sent again, or the email was changed in the form.
const INVITE_REQUIRED = "invite_required"

// TODO: Update to V2 format
type DecodedInvite = {
  id: string
  jti: any
  exp: string
  iat: number
  email: string
}

export const Invite = () => {
  const [searchParams] = useSearchParams()

  const token = searchParams.get("token")
  const invite: DecodedInvite | null = token ? decodeToken(token) : null

  // Pagly: one account works across stores, so the invited person may already
  // have one. The email's link says so (`account=1`); the page never tells
  // whoever holds the token.
  return token && invite && validateDecodedInvite(invite) ? (
    <ValidInvite
      token={token}
      invite={invite}
      hasAccount={searchParams.get("account") === "1"}
    />
  ) : (
    <NewAccount token={token} invite={null} />
  )
}

const ValidInvite = ({
  token,
  invite,
  hasAccount,
}: {
  token: string
  invite: DecodedInvite
  hasAccount: boolean
}) => {
  const { user, isLoading } = useMe()
  // Found out on this page: the account was made after the email went out.
  const [accountExists, setAccountExists] = useState(false)
  const knownAccount = hasAccount || accountExists

  if (isLoading) {
    return <InviteLoading />
  }

  // Without case: accounts made before emails were lowercased keep theirs.
  if (user && user.email.toLowerCase() === invite.email?.toLowerCase()) {
    return <JoinStore token={token} email={user.email} />
  }

  // Whether or not the invited person has an account: the backend would take
  // a new one's request as coming from whoever is signed in.
  if (user) {
    return (
      <OtherAccount
        invited={invite.email}
        current={user.email}
        hasAccount={knownAccount}
      />
    )
  }

  if (knownAccount) {
    return <SignInToJoin email={invite.email} />
  }

  return (
    <NewAccount
      token={token}
      invite={invite}
      onAccountExists={() => setAccountExists(true)}
    />
  )
}

const NewAccount = ({
  token,
  invite,
  onAccountExists,
}: {
  token: string | null
  invite: DecodedInvite | null
  onAccountExists?: () => void
}) => {
  const [success, setSuccess] = useState(false)

  return (
    <div className="bg-ui-bg-subtle relative flex min-h-dvh w-dvw items-center justify-center p-4">
      <div className="flex w-full max-w-[360px] flex-col items-center">
        <LogoBox className="mb-4" checked={success} />
        <div className="max-h-[557px] w-full will-change-contents">
          {invite ? (
            <AnimatePresence>
              {!success ? (
                <motion.div
                  key="create-account"
                  initial={false}
                  animate={{
                    height: "557px",
                    y: 0,
                  }}
                  exit={{
                    height: 0,
                    y: 40,
                  }}
                  transition={{
                    duration: 0.8,
                    delay: 0.6,
                    ease: [0, 0.71, 0.2, 1.01],
                  }}
                  className="w-full will-change-transform"
                >
                  <motion.div
                    initial={false}
                    animate={{
                      opacity: 1,
                      scale: 1,
                    }}
                    exit={{
                      opacity: 0,
                      scale: 0.7,
                    }}
                    transition={{
                      duration: 0.6,
                      delay: 0,
                      ease: [0, 0.71, 0.2, 1.01],
                    }}
                    key="inner-create-account"
                  >
                    <CreateView
                      onSuccess={() => setSuccess(true)}
                      token={token!}
                      invite={invite}
                      onAccountExists={onAccountExists}
                    />
                  </motion.div>
                </motion.div>
              ) : (
                <motion.div
                  key="success-view"
                  initial={{
                    opacity: 0,
                    scale: 0.4,
                  }}
                  animate={{
                    opacity: 1,
                    scale: 1,
                  }}
                  transition={{
                    duration: 1,
                    delay: 0.6,
                    ease: [0, 0.71, 0.2, 1.01],
                  }}
                  className="w-full"
                >
                  <SuccessView />
                </motion.div>
              )}
            </AnimatePresence>
          ) : (
            <InvalidView />
          )}
        </div>
      </div>
    </div>
  )
}

const LoginLink = () => {
  const { t } = useTranslation()

  return (
    <div className="flex w-full flex-col items-center">
      <div className="my-6 h-px w-full border-b border-dotted" />
      <Link
        key="login-link"
        to="/login"
        className="txt-small text-ui-fg-base transition-fg hover:text-ui-fg-base-hover focus-visible:text-ui-fg-base-hover font-medium outline-none"
      >
        {t("invite.backToLogin")}
      </Link>
    </div>
  )
}

const InvalidView = () => {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col items-center">
      <div className="flex flex-col items-center gap-y-1">
        <Heading>{t("invite.invalidTokenTitle")}</Heading>
        <Text size="small" className="text-ui-fg-subtle text-center">
          {t("invite.invalidTokenHint")}
        </Text>
      </div>
      <LoginLink />
    </div>
  )
}

const CreateView = ({
  onSuccess,
  token,
  invite,
  onAccountExists,
}: {
  onSuccess: () => void
  token: string
  invite: DecodedInvite
  onAccountExists?: () => void
}) => {
  const { t } = useTranslation()

  const [params] = useSearchParams()
  const isFirstRun = params.get("first_run") === "true" // true when the invite page is open during a "create medusa app" run

  const form = useForm<z.infer<typeof CreateAccountSchema>>({
    resolver: zodResolver(CreateAccountSchema),
    defaultValues: {
      email: isFirstRun ? "" : invite.email || "",
      first_name: "",
      last_name: "",
      password: "",
      repeat_password: "",
    },
  })

  const { mutateAsync: signUpEmailPass, isPending: isCreatingAuthUser } =
    useSignUpWithEmailPass(token)

  const { mutateAsync: logInWithEmailPass, isPending: isLoggingIn } =
    useSignInWithEmailPass()

  const { mutateAsync: acceptInvite, isPending: isAcceptingInvite } =
    useAcceptInvite(token)

  /**
   * Sign up or login with email and password.
   * If the email already exists, it will try to login instead of signing up, to allow other invited actory types to accept the invite
   * @param email - The email to sign up or login with.
   * @param password - The password to sign up or login with.
   * @returns The authentication result.
   */
  const signUpOrLoginEmailPass = async (
    email: string,
    password: string
  ): Promise<AuthLoginResponse | undefined> => {
    try {
      return await signUpEmailPass({
        email,
        password,
      })
    } catch (error) {
      if (
        isFetchError(error) &&
        error.status === 401 &&
        error.message === "Identity with email already exists"
      ) {
        return await logInWithEmailPass({
          email,
          password,
        })
      }

      throw error
    }
  }

  const handleSubmit = form.handleSubmit(async (data) => {
    try {
      const authResult = await signUpOrLoginEmailPass(data.email, data.password)

      // This should not happen since email verification is not enabled in the admin, but it should be covered as a scenario.
      if (typeof authResult !== "string") {
        throw new Error(
          "Email verification is required, but not supported by this flow."
        )
      }

      const authToken = authResult

      const invitePayload = {
        email: data.email,
        first_name: data.first_name,
        last_name: data.last_name,
      }

      await acceptInvite({
        ...invitePayload,
        auth_token: authToken,
      })

      toast.success(t("invite.toast.accepted"))

      onSuccess()
    } catch (error) {
      // Pagly: a password the backend's rule rejects is a field error, not an invalid invite
      // Pagly: the email has an account by now (another store's invite,
      // accepted meanwhile), so it signs in instead of making one.
      if (isFetchError(error) && error.code === ACCOUNT_EXISTS) {
        onAccountExists?.()
        return
      }

      const weakPassword = passwordTooWeakMessage(error)
      if (weakPassword) {
        form.setError("password", { type: "manual", message: weakPassword })
        return
      }

      if (
        isFetchError(error) &&
        (error.status === 400 || error.code === INVITE_REQUIRED)
      ) {
        form.setError("root", {
          type: "manual",
          message: t("invite.invalidInvite"),
        })
        return
      }

      // Pagly: most of this form's requests go to /auth, as the sign-in's do.
      form.setError("root", {
        type: "manual",
        message: signInErrorMessage(t, error),
      })
    }
  })

  const serverError = form.formState.errors.root?.message

  return (
    <div className="flex w-full flex-col items-center">
      <div className="mb-4 flex flex-col items-center">
        <Heading>{t("invite.title")}</Heading>
        <Text size="small" className="text-ui-fg-subtle text-center">
          {t("invite.hint")}
        </Text>
      </div>
      <Form {...form}>
        <form onSubmit={handleSubmit} className="flex w-full flex-col gap-y-6">
          <div className="flex flex-col gap-y-2">
            <Form.Field
              control={form.control}
              name="email"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Control>
                      <Input
                        autoComplete="off"
                        {...field}
                        className="bg-ui-bg-field-component"
                        placeholder={t("fields.email")}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="first_name"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Control>
                      <Input
                        autoComplete="given-name"
                        {...field}
                        className="bg-ui-bg-field-component"
                        placeholder={t("fields.firstName")}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="last_name"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Control>
                      <Input
                        autoComplete="family-name"
                        {...field}
                        className="bg-ui-bg-field-component"
                        placeholder={t("fields.lastName")}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="password"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Control>
                      <Input
                        autoComplete="new-password"
                        type="password"
                        {...field}
                        className="bg-ui-bg-field-component"
                        placeholder={t("fields.password")}
                      />
                    </Form.Control>
                    {/* Pagly: the password rule, before anything is sent */}
                    <Form.Hint>{t("invite.passwordRule")}</Form.Hint>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            <Form.Field
              control={form.control}
              name="repeat_password"
              render={({ field }) => {
                return (
                  <Form.Item>
                    <Form.Control>
                      <Input
                        autoComplete="off"
                        type="password"
                        {...field}
                        className="bg-ui-bg-field-component"
                        placeholder={t("fields.repeatPassword")}
                      />
                    </Form.Control>
                    <Form.ErrorMessage />
                  </Form.Item>
                )
              }}
            />
            {serverError && (
              <Alert
                className="bg-ui-bg-base items-center p-2"
                dismissible
                variant="error"
              >
                {serverError}
              </Alert>
            )}
          </div>
          <Button
            className="w-full"
            type="submit"
            isLoading={isCreatingAuthUser || isAcceptingInvite || isLoggingIn}
          >
            {t("invite.createAccount")}
          </Button>
        </form>
      </Form>
      <LoginLink />
    </div>
  )
}

const SuccessView = () => {
  const { t } = useTranslation()

  return (
    <div className="flex w-full flex-col items-center gap-y-6">
      <div className="flex flex-col items-center gap-y-1">
        <Heading className="text-center">{t("invite.successTitle")}</Heading>
        <Text size="small" className="text-ui-fg-subtle text-center">
          {t("invite.successHint")}
        </Text>
      </div>
      <Button variant="secondary" asChild className="w-full">
        <Link to="/login" replace>
          {t("invite.successAction")}
        </Link>
      </Button>

      <Link
        key="login-link"
        to="/login"
        className="txt-small text-ui-fg-base transition-fg hover:text-ui-fg-base-hover focus-visible:text-ui-fg-base-hover font-medium outline-none"
      >
        {t("invite.backToLogin")}
      </Link>
    </div>
  )
}

const InviteSchema = z.object({
  id: z.string(),
  jti: z.string(),
  exp: z.number(),
  iat: z.number(),
})

const validateDecodedInvite = (decoded: any): decoded is DecodedInvite => {
  return InviteSchema.safeParse(decoded).success
}
