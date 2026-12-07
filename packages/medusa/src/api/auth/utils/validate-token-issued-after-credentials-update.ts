// Pagly: AuthContext stays in the framework's http types (upstream moved it
// to @medusajs/types).
import {
  AuthContext,
  isTokenIssuedBeforeCredentialsUpdate,
} from "@medusajs/framework/http"
import {
  AuthIdentityDTO,
  IAuthModuleService,
} from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Throws when the token was issued before the credentials of the auth identity
 * were last updated in its provider, so that a password reset invalidates earlier tokens.
 */
export async function validateTokenIssuedAfterCredentialsUpdate(
  authService: IAuthModuleService,
  {
    authContext,
    authIdentity,
    authProvider,
  }: {
    authContext: Pick<AuthContext, "iat">
    authIdentity: AuthIdentityDTO
    authProvider?: string
  }
) {
  const providerIdentity = authIdentity.provider_identities?.find(
    (identity) => identity.provider === authProvider
  )

  if (
    await isTokenIssuedBeforeCredentialsUpdate(authService, {
      authContext,
      authProvider,
      providerIdentity,
    })
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "The token was issued before the credentials were updated"
    )
  }
}
