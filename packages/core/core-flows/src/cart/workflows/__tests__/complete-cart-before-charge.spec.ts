import { WorkflowManager } from "@medusajs/framework/orchestration"
import { StepResponse } from "@medusajs/framework/workflows-sdk"
import { completeCartWorkflow, completeCartWorkflowId } from "../complete-cart"

/**
 * Pagly: a hook right before the cart's payment session is authorized (the provider charged), `beforeCharge`. A
 * handler there knows a charge is about to be sent: the order, its links, the stock reservation and the loyalty
 * plugin's `beforePaymentAuthorization` (credit lines confirmed) all ran before it. `beforePaymentAuthorization` is
 * the loyalty plugin's, and core allows one handler per hook, so both must take handlers at once.
 */

type StepDefinition = { action?: string; next?: StepDefinition | StepDefinition[] }

const stepsOf = (definition: StepDefinition | undefined, found: StepDefinition[] = []): StepDefinition[] => {
  if (!definition) {
    return found
  }
  if (definition.action) {
    found.push(definition)
  }
  for (const next of ([] as StepDefinition[]).concat(definition.next ?? [])) {
    stepsOf(next, found)
  }
  return found
}

const nextOf = (step: StepDefinition | undefined) =>
  ([] as StepDefinition[]).concat(step?.next ?? []).map((next) => next.action)

describe("completeCartWorkflow: before the charge (Pagly)", () => {
  it("offers the hook", () => {
    expect(typeof (completeCartWorkflow.hooks as any).beforeCharge).toBe("function")
  })

  it("runs after the loyalty plugin's hook and right before the payment session is authorized", () => {
    const flow = (WorkflowManager.getWorkflow(completeCartWorkflowId) as any).flow_ as StepDefinition
    const steps = stepsOf(flow)
    const names = steps.map((step) => step.action)

    expect(nextOf(steps.find((step) => step.action === "beforePaymentAuthorization"))).toEqual(["beforeCharge"])
    expect(nextOf(steps.find((step) => step.action === "beforeCharge"))).toEqual(["authorize-payment-session-step"])
    for (const before of ["create-orders", "reserve-inventory-step", "create-remote-links"]) {
      expect(names).toContain(before)
      expect(names.indexOf(before)).toBeLessThan(names.indexOf("beforeCharge"))
    }
  })

  it("takes a handler while beforePaymentAuthorization has one", () => {
    const hooks = completeCartWorkflow.hooks as any
    const handler = async () => new StepResponse(undefined)

    expect(() => hooks.beforePaymentAuthorization(handler)).not.toThrow()
    expect(typeof hooks.beforeCharge).toBe("function")
    expect(() => hooks.beforeCharge(handler)).not.toThrow()
  })
})
