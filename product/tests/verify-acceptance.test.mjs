import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"

import plugin from "../plugins/mro-project-tools/index.js"

let directory
let tools

async function loadTools(root) {
  const registered = {}
  await plugin.setup({
    location: { directory: root },
    tool: {
      transform: async (fn) => fn({ add: (tool) => { registered[tool.name] = tool } }),
    },
  })
  return registered
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), "mro-verify-"))
  tools = await loadTools(directory)
})

after(async () => {
  await rm(directory, { recursive: true, force: true })
})

const writePlan = (content) => writeFile(join(directory, "plan.md"), content)

test("a confirmed criterion whose verify command exits 0 matches the claimed evidence", async () => {
  await writePlan(
    [
      "# Feature",
      "",
      "## Acceptance Criteria",
      '- [x] AC-1: Two plus two is four. — verify: `node -e "process.exit(0)"` evidence: exit 0, ok',
    ].join("\n"),
  )
  const result = await tools["verify-acceptance"].execute({ planFile: "plan.md" })
  assert.match(result.content, /Revision:/)
  assert.match(result.content, /AC-1.*→ exit 0.*MATCH/)
  assert.match(result.content, /No false pass found/)
  assert.doesNotMatch(result.content, /FALSE PASS/)
})

test("a claimed exit 0 that actually exits non-zero is a blocked false pass", async () => {
  await writePlan(
    [
      "# Feature",
      "",
      "## Acceptance Criteria",
      '- [x] AC-1: The suite passes. — verify: `node -e "process.exit(3)"` evidence: exit 0',
    ].join("\n"),
  )
  const result = await tools["verify-acceptance"].execute({ planFile: "plan.md" })
  assert.match(result.content, /FALSE PASS — delivery blocked: AC-1/)
})

test("a truthful non-zero claim is a match, not a false pass", async () => {
  await writePlan(
    [
      "# Feature",
      "",
      "## Acceptance Criteria",
      '- [x] AC-1: The tool refuses bad input. — verify: `node -e "process.exit(2)"` evidence: exit 2',
    ].join("\n"),
  )
  const result = await tools["verify-acceptance"].execute({ planFile: "plan.md" })
  assert.match(result.content, /→ exit 2.*MATCH/)
  assert.doesNotMatch(result.content, /FALSE PASS/)
})

test("an evidence string without an exit code is reported as not comparable", async () => {
  await writePlan(
    [
      "# Feature",
      "",
      "## Acceptance Criteria",
      '- [x] AC-1: The endpoint answers. — verify: `node -e "process.exit(0)"` evidence: output looked correct',
    ].join("\n"),
  )
  const result = await tools["verify-acceptance"].execute({ planFile: "plan.md" })
  assert.match(result.content, /CLAIM NOT COMPARABLE/)
  assert.doesNotMatch(result.content, /FALSE PASS/)
})

test("manual criteria are reported without execution", async () => {
  await writePlan(
    [
      "# Feature",
      "",
      "## Acceptance Criteria",
      "- [x] AC-1: Looks right in the browser. — verify: manual: look at the UI evidence: human confirmed",
    ].join("\n"),
  )
  const result = await tools["verify-acceptance"].execute({ planFile: "plan.md" })
  assert.match(result.content, /manual check — not executed/)
  assert.doesNotMatch(result.content, /FALSE PASS/)
})

test("a shell-metacharacter verify command is skipped, not guessed", async () => {
  await writePlan(
    [
      "# Feature",
      "",
      "## Acceptance Criteria",
      '- [x] AC-1: Two things pass. — verify: `node -e "process.exit(0)" && node -e "process.exit(0)"` evidence: exit 0',
    ].join("\n"),
  )
  const result = await tools["verify-acceptance"].execute({ planFile: "plan.md" })
  assert.match(result.content, /SKIPPED — verify must be one simple command without unquoted shell metacharacters/)
  assert.match(result.content, /No false pass found/)
})

test("a plan with nothing confirmed reports that instead of running anything", async () => {
  await writePlan(
    [
      "# Feature",
      "",
      "## Acceptance Criteria",
      '- [ ] AC-1: Pending. — verify: `node -e "process.exit(0)"`',
    ].join("\n"),
  )
  const result = await tools["verify-acceptance"].execute({ planFile: "plan.md" })
  assert.match(result.content, /Nothing to verify/)
  assert.match(result.content, /1 criterion remains pending/)
})

test("verify-acceptance refuses paths outside the project", async () => {
  const result = await tools["verify-acceptance"].execute({ planFile: "../outside.md" })
  assert.match(result.content, /Refusing to read outside the project/)
})
