import { TransactionState } from "@medusajs/utils"
import { createStep } from "../create-step"
import { createWorkflow } from "../create-workflow"
import { StepResponse } from "../helpers"
import { WorkflowResponse } from "../helpers/workflow-response"
import { WorkflowData } from "../type"
import { when } from "../when"

let count = 0
const newId = (name: string) => `undo-renamed-${name}-${++count}`

type Undone = { step: string; with: unknown }

/** Writes `value` and keeps what its undo is given. */
const writes = (undone: Undone[], name = "write") =>
  createStep(
    newId(name),
    async (value: string) => new StepResponse(value, { wrote: value }),
    async (data, context) => {
      undone.push({ step: context.stepName, with: data })
    }
  )

const fails = () =>
  createStep(newId("fail"), async () => {
    throw new Error("a later step failed")
  })

describe("undoing a step inside a when", () => {
  it.each([
    { title: "that keeps its name", config: undefined },
    { title: "that is renamed", config: { name: "renamed-step" } },
    { title: "that only gets other settings", config: { maxRetries: 0 } },
  ])("gives a step $title what it wrote", async ({ config }) => {
    const undone: Undone[] = []
    const write = writes(undone)
    const fail = fails()

    const workflow = createWorkflow(
      newId("step"),
      (input: WorkflowData<{ on: boolean }>) => {
        when("on", { input }, ({ input }) => input.on).then(() => {
          const written = write("a")
          config && written.config(config)
        })
        fail()
        return new WorkflowResponse(void 0)
      }
    )

    const { transaction } = await workflow.run({
      input: { on: true },
      throwOnError: false,
    })

    expect(undone).toEqual([
      { step: config?.name ?? write.__step__, with: { wrote: "a" } },
    ])
    expect(transaction.getState()).toBe(TransactionState.REVERTED)
  })

  it.each([
    { title: "keeps its name", config: undefined },
    { title: "is renamed", config: { name: "renamed-nested" } },
  ])("undoes a nested workflow that $title", async ({ config }) => {
    const undone: Undone[] = []
    const write = writes(undone)
    const fail = fails()

    const nested = createWorkflow(
      newId("nested"),
      (input: WorkflowData<string>) => new WorkflowResponse(write(input))
    )

    const workflow = createWorkflow(
      newId("parent"),
      (input: WorkflowData<{ on: boolean }>) => {
        when("on", { input }, ({ input }) => input.on).then(() => {
          const ran = nested.runAsStep({ input: "a" })
          config && ran.config(config)
        })
        fail()
        return new WorkflowResponse(void 0)
      }
    )

    const { errors, transaction } = await workflow.run({
      input: { on: true },
      throwOnError: false,
    })

    expect(undone).toEqual([{ step: write.__step__, with: { wrote: "a" } }])
    expect(errors.map(({ error }) => error.message)).toEqual([
      "a later step failed",
    ])
    expect(transaction.getState()).toBe(TransactionState.REVERTED)
  })

  it("undoes each of two runs of the same workflow under its own name", async () => {
    const undone: Undone[] = []
    const write = writes(undone)
    const fail = fails()

    const nested = createWorkflow(
      newId("nested"),
      (input: WorkflowData<string>) => new WorkflowResponse(write(input))
    )

    const workflow = createWorkflow(
      newId("parent"),
      (input: WorkflowData<{ on: boolean }>) => {
        when("first", { input }, ({ input }) => input.on).then(() => {
          nested.runAsStep({ input: "a" }).config({ name: "first-run" })
        })
        when("second", { input }, ({ input }) => input.on).then(() => {
          nested.runAsStep({ input: "b" }).config({ name: "second-run" })
        })
        fail()
        return new WorkflowResponse(void 0)
      }
    )

    await workflow.run({ input: { on: true }, throwOnError: false })

    expect(undone.map((undo) => undo.with)).toEqual([
      { wrote: "b" },
      { wrote: "a" },
    ])
  })

  it("undoes nothing of a renamed step whose condition was false", async () => {
    const undone: Undone[] = []
    const write = writes(undone)
    const fail = fails()

    const workflow = createWorkflow(
      newId("skipped"),
      (input: WorkflowData<{ on: boolean }>) => {
        when("on", { input }, ({ input }) => input.on).then(() => {
          write("a").config({ name: "renamed-skipped" })
        })
        fail()
        return new WorkflowResponse(void 0)
      }
    )

    await workflow.run({ input: { on: false }, throwOnError: false })

    expect(undone).toEqual([])
  })

  it("leaves alone a renamed step marked to stay", async () => {
    const undone: Undone[] = []
    const write = writes(undone)
    const fail = fails()

    const workflow = createWorkflow(
      newId("stays"),
      (input: WorkflowData<{ on: boolean }>) => {
        when("on", { input }, ({ input }) => input.on).then(() => {
          write("a").config({ name: "renamed-stays", noCompensation: true })
        })
        fail()
        return new WorkflowResponse(void 0)
      }
    )

    const { transaction } = await workflow.run({
      input: { on: true },
      throwOnError: false,
    })

    expect(undone).toEqual([])
    expect(transaction.getState()).toBe(TransactionState.REVERTED)
  })

  it("keeps the condition of a step renamed after its when", async () => {
    const ran: string[] = []
    const mark = createStep(newId("mark"), async (value: string) => {
      ran.push(value)
      return new StepResponse(value)
    })

    const workflow = createWorkflow(
      newId("outside"),
      (input: WorkflowData<{ on: boolean }>) => {
        const marked = when("on", { input }, ({ input }) => input.on).then(
          () => mark("a")
        )
        marked!.config({ name: "renamed-outside" })
        return new WorkflowResponse(void 0)
      }
    )

    await workflow.run({ input: { on: false } })
    expect(ran).toEqual([])

    await workflow.run({ input: { on: true } })
    expect(ran).toEqual(["a"])
  })

  it("keeps each use of a step to the condition of its own when", async () => {
    const ran: string[] = []
    const mark = createStep(newId("mark"), async (value: string) => {
      ran.push(value)
      return new StepResponse(value)
    })

    const workflow = createWorkflow(
      newId("twice"),
      (input: WorkflowData<{ first: boolean; second: boolean }>) => {
        when("first", { input }, ({ input }) => input.first).then(() => {
          mark("first")
        })
        when("second", { input }, ({ input }) => input.second).then(() => {
          mark("second").config({ name: "second-mark" })
        })
        return new WorkflowResponse(void 0)
      }
    )

    await workflow.run({ input: { first: false, second: true } })
    expect(ran).toEqual(["second"])

    await workflow.run({ input: { first: true, second: false } })
    expect(ran).toEqual(["second", "first"])
  })
})
