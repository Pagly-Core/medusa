import { zodResolver } from "@hookform/resolvers/zod"
import type { AuthTypes } from "@medusajs/types"
import { Eye, EyeSlash } from "@medusajs/icons"
import { Alert, Button, Input, clx } from "@medusajs/ui"
import { ReactNode, useState } from "react"
import { useForm } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { Link, useLocation, useNavigate } from "react-router-dom"
import * as z from "zod"

import { Form } from "../../../components/common/form"
import { useSignInWithEmailPass } from "../../../hooks/api"
import { isFetchError } from "../../../lib/is-fetch-error"
import { signInErrorMessage } from "../../../lib/sign-in-error"
import { signInLanding } from "../sign-in-landing"

const EmailPassSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

type EmailPassLoginProps = {
  // Pagly: under Ingresar (the link to create a store).
  footer?: ReactNode
  onMfaChallenge?: (
    challenge: AuthTypes.AuthMfaChallengeDTO,
    onSuccess: (token: string) => void | Promise<void>
  ) => void
}

export const EmailPassLogin = ({
  footer,
  onMfaChallenge,
}: EmailPassLoginProps) => {
  const { t } = useTranslation()
  const [showPassword, setShowPassword] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()

  // Pagly: Home when the sign-in came from no page (sign-in-landing.ts).
  const from = signInLanding(location.state)

  const form = useForm<z.infer<typeof EmailPassSchema>>({
    resolver: zodResolver(EmailPassSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  })

  const { mutateAsync, isPending } = useSignInWithEmailPass()

  const handleSubmit = form.handleSubmit(async ({ email, password }) => {
    await mutateAsync(
      {
        email,
        password,
      },
      {
        onError: (error) => {
          if (isFetchError(error)) {
            if (error.status === 401) {
              // Pagly: said once, under both fields.
              form.setError("password", {
                type: "manual",
                message: signInErrorMessage(t, error),
              })

              return
            }
          }

          form.setError("root.serverError", {
            type: "manual",
            message: signInErrorMessage(t, error),
          })
        },
        onSuccess: (result) => {
          if (typeof result === "object" && "mfa_challenge" in result) {
            onMfaChallenge?.(result.mfa_challenge, () => {
              navigate(from, { replace: true })
            })
            return
          }

          navigate(from, { replace: true })
        },
      }
    )
  })

  const serverError = form.formState.errors?.root?.serverError?.message

  // Pagly: the Companion App Figma's card (2026-12-20). The fields have
  // their labels on top, "¿La olvidaste?" sits by the password's label, the
  // password can be shown, and Ingresar spans the card under a hairline.
  return (
    <Form {...form}>
      <form
        onSubmit={handleSubmit}
        className="divide-ui-border-base flex w-full flex-col divide-y"
      >
        <div className="flex flex-col gap-y-5 px-5 py-4">
          <Form.Field
            control={form.control}
            name="email"
            render={({ field }) => {
              return (
                <Form.Item>
                  <Form.Label>{t("login.email")}</Form.Label>
                  <Form.Control>
                    {/* Not type="email": the browser's own bubble would stop
                        the form, in its language, before the form's check. */}
                    <Input
                      autoComplete="email"
                      inputMode="email"
                      className="h-10"
                      {...field}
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
                  <div className="flex items-center justify-between gap-x-2">
                    <Form.Label>{t("login.password")}</Form.Label>
                    {/* Pagly: with the page to come back to (an invite). */}
                    <Link
                      to="/reset-password"
                      state={location.state}
                      className="txt-compact-small text-ui-fg-interactive transition-fg hover:text-ui-fg-interactive-hover focus-visible:text-ui-fg-interactive-hover outline-none"
                    >
                      {t("login.forgot")}
                    </Link>
                  </div>
                  <div className="flex">
                    <Form.Control>
                      {/* A plain field in the ui Input's look: Input brings its
                          own eye, labelled in English only, and loses it once
                          the type is text. */}
                      <input
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        {...field}
                        className={clx(
                          "caret-ui-fg-base bg-ui-bg-field hover:bg-ui-bg-field-hover shadow-borders-base text-ui-fg-base transition-fg txt-compact-small relative h-10 w-full min-w-0 flex-1 appearance-none rounded-l-md px-2 py-1.5 outline-none",
                          "focus-visible:shadow-borders-interactive-with-active aria-[invalid=true]:!shadow-borders-error"
                        )}
                      />
                    </Form.Control>
                    <button
                      type="button"
                      aria-label={t(
                        showPassword ? "login.hidePassword" : "login.showPassword"
                      )}
                      onClick={() => setShowPassword((shown) => !shown)}
                      className="bg-ui-bg-field shadow-borders-base text-ui-fg-muted hover:text-ui-fg-subtle focus-visible:shadow-borders-focus -ml-px flex w-10 shrink-0 items-center justify-center rounded-r-md outline-none transition-fg"
                    >
                      {showPassword ? <EyeSlash /> : <Eye />}
                    </button>
                  </div>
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
        <div className="flex flex-col gap-y-3.5 px-5 py-5">
          <Button className="h-9 w-full" type="submit" isLoading={isPending}>
            {t("login.submit")}
          </Button>
          {footer}
        </div>
      </form>
    </Form>
  )
}
