import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import { PaidFirstPaymentProvider } from "./provider"

export default ModuleProvider(Modules.PAYMENT, {
  services: [PaidFirstPaymentProvider],
})
