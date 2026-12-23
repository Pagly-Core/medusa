import { IUserModuleService } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import {
  MockEventBusService,
  moduleIntegrationTestRunner,
} from "@medusajs/test-utils"

jest.setTimeout(30000)

/**
 * Pagly: one account works across stores, so a store may invite an email that
 * already has one. Off by default, as upstream: only a backend that knows how
 * such an invite is accepted turns `invite_existing_users` on.
 */
const EMAIL = "has-an-account@test.com"

moduleIntegrationTestRunner<IUserModuleService>({
  moduleName: Modules.USER,
  moduleOptions: {
    jwt_secret: "test",
    invite_existing_users: true,
  },
  injectedDependencies: {
    [Modules.EVENT_BUS]: new MockEventBusService(),
  },
  testSuite: ({ service }) => {
    describe("invite_existing_users: true", () => {
      it("invites an email that already has an account, and leaves the account as it was", async () => {
        const [user] = await service.createUsers([
          { email: EMAIL, first_name: "Ana" },
        ])

        const [invite] = await service.createInvites([{ email: EMAIL }])

        expect(invite).toEqual(
          expect.objectContaining({ email: EMAIL, accepted: false })
        )
        await expect(
          service.validateInviteToken(invite.token)
        ).resolves.toEqual(expect.objectContaining({ id: invite.id }))
        await expect(service.listUsers({ email: EMAIL })).resolves.toEqual([
          expect.objectContaining({ id: user.id, first_name: "Ana" }),
        ])
      })

      it("still invites an email with no account", async () => {
        const [invite] = await service.createInvites([
          { email: "nobody-yet@test.com" },
        ])

        expect(invite.email).toBe("nobody-yet@test.com")
      })
    })
  },
})

moduleIntegrationTestRunner<IUserModuleService>({
  moduleName: Modules.USER,
  moduleOptions: {
    jwt_secret: "test",
  },
  injectedDependencies: {
    [Modules.EVENT_BUS]: new MockEventBusService(),
  },
  testSuite: ({ service }) => {
    describe("invite_existing_users left out", () => {
      it("refuses an email that already has an account, as upstream", async () => {
        await service.createUsers([{ email: EMAIL }])

        await expect(
          service.createInvites([{ email: EMAIL }])
        ).rejects.toThrow("already exist")
      })
    })
  },
})
