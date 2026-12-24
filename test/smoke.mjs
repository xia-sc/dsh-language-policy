/**
 * Static smoke checks — run without starting DSH.
 *
 * Covers the export shape, all three registered sections, the per-step
 * `agent/pre-step` reminder, the live switches and their persistence, the
 * config switches, order fallbacks, the bundle patch, and the package manifest.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Isolate the plugin's own state file before importing it.
const home = mkdtempSync(join(tmpdir(), 'dsh-language-policy-'))
process.env.DSH_HOME = home

const {
  DEFAULT_TEXT,
  LEAD_SECTION_NAME,
  LEAD_TEXT,
  REMINDER_NAME,
  REMINDER_SOURCE_KIND,
  REMINDER_TEXT,
  SECTION_NAME,
  TEAM_SECTION_NAME,
  TEAM_TEXT,
  apply,
  configFile,
  createReminderMessage,
  inject,
  name,
  readState,
  setState,
} = await import('../index.js')

const root = dirname(dirname(fileURLToPath(import.meta.url)))

let failures = 0

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`ok   ${label}`)
    return
  }
  failures += 1
  console.error(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
}

/** Minimal stand-in for the prompt registry plus Cordis effects and events. */
function createContext({
  order = 10200,
  throwOnOrder = false,
  teamOrder = Number.NaN,
  withEvents = true,
} = {}) {
  const sections = []
  const contexts = []
  const effects = []
  const listeners = []
  const ctx = {
    systemPrompt: {
      getSectionOrder(key) {
        if (throwOnOrder) throw new Error('unknown placement key')
        if (key === 'DEPLOYMENT_PERSONA_SUFFIX') return order
        if (key === 'TEAM_POLICY') return teamOrder
        return Number.NaN
      },
      section(section) {
        sections.push(section)
        return () => {}
      },
      context(context) {
        contexts.push(context)
        return () => {}
      },
    },
    effect(callback) {
      const dispose = callback()
      effects.push(dispose)
      return dispose
    },
    ...(withEvents
      ? {
          on(event, handler, options) {
            listeners.push({ event, handler, options })
            return () => {}
          },
        }
      : {}),
  }
  return { ctx, sections, contexts, effects, listeners }
}

function byName(list, sectionName) {
  return list.find((entry) => entry.name === sectionName) ?? {}
}

function textOf(entry) {
  return typeof entry.text === 'function' ? entry.text({}) : entry.text
}

/**
 * Invoke the registered pre-step listener with a stub downstream waterfall.
 * @param target - context stand-in returned by createContext.
 * @param decision - what the rest of the waterfall returns.
 * @param signal - the step's abort signal, defaulting to a fresh live one.
 */
async function runPreStep(target, decision, signal = new AbortController().signal) {
  const listener = target.listeners.find((entry) => entry.event === 'agent/pre-step')
  if (listener === undefined) return undefined
  return listener.handler({ signal }, async () => decision)
}

/**
 * Parse one `major.minor.patch[-prerelease]` version, or `null`.
 * Only the shape this manifest's `engines.dsh` range uses is supported.
 * @param text - version text.
 * @returns parsed core numbers and prerelease identifiers.
 */
function parseSemver(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(text).trim())
  if (match === null) return null
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] === undefined ? [] : match[4].split('.'),
  }
}

/**
 * Compare two parsed versions by SemVer precedence.
 * @returns a negative, zero, or positive number.
 */
function compareSemver(a, b) {
  for (let index = 0; index < 3; index += 1) {
    if (a.core[index] !== b.core[index]) return a.core[index] - b.core[index]
  }
  if (a.pre.length === 0 || b.pre.length === 0) return b.pre.length - a.pre.length
  for (let index = 0; index < Math.max(a.pre.length, b.pre.length); index += 1) {
    const left = a.pre[index]
    const right = b.pre[index]
    if (left === undefined) return -1
    if (right === undefined) return 1
    const leftNumeric = /^\d+$/.test(left)
    const rightNumeric = /^\d+$/.test(right)
    if (leftNumeric && rightNumeric) {
      if (Number(left) !== Number(right)) return Number(left) - Number(right)
    } else if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1
    } else if (left !== right) {
      return left < right ? -1 : 1
    }
  }
  return 0
}

/**
 * Test a version against the space-separated comparison range form used by
 * `engines.dsh`, such as `>=0.2.1-rc.5 <0.5.0-0`.
 * @param version - candidate version text.
 * @param range - the comparator range.
 * @returns whether every comparator accepts the version.
 */
function satisfiesRange(version, range) {
  const candidate = parseSemver(version)
  if (candidate === null) return false
  return String(range).trim().split(/\s+/).every((part) => {
    const match = /^(>=|<=|>|<|=)?(.+)$/.exec(part)
    const bound = match === null ? null : parseSemver(match[2])
    if (bound === null) return false
    const order = compareSemver(candidate, bound)
    switch (match[1] ?? '=') {
      case '>=': return order >= 0
      case '<=': return order <= 0
      case '>': return order > 0
      case '<': return order < 0
      default: return order === 0
    }
  })
}

// --- exports ---------------------------------------------------------------
check('export name', name === 'dsh-language-policy', name)
check('inject includes systemPrompt', Array.isArray(inject) && inject.includes('systemPrompt'))
check('apply is a function', typeof apply === 'function')
check('section names use the policy: prefix', [
  SECTION_NAME,
  LEAD_SECTION_NAME,
  TEAM_SECTION_NAME,
  REMINDER_NAME,
].every((entry) => entry.startsWith('policy:')))
check('default text names internal reasoning', DEFAULT_TEXT.includes('内部推理'))
check('default text names Simplified Chinese', DEFAULT_TEXT.includes('简体中文'))
check('default text has no template groups', !DEFAULT_TEXT.includes('{{'))
check('lead text has no template groups', !LEAD_TEXT.includes('{{'))
check('team text has no template groups', !TEAM_TEXT.includes('{{'))
check('reminder text has no template groups', !REMINDER_TEXT.includes('{{'))

// --- registration ----------------------------------------------------------
const registered = createContext()
apply(registered.ctx)
check('registers exactly three sections', registered.sections.length === 3, String(registered.sections.length))
check('registers no runtime-context contribution (0.3 would dedupe constant snapshots)', registered.contexts.length === 0, String(registered.contexts.length))
check('one effect per section registration', registered.effects.length === 3, String(registered.effects.length))
const reminderListener = registered.listeners[0] ?? {}
check('registers one agent/pre-step listener', registered.listeners.length === 1 && reminderListener.event === 'agent/pre-step')
check('pre-step listener is prepended so its notice lands last', reminderListener.options?.prepend === true)

const trailing = byName(registered.sections, SECTION_NAME)
check('trailing section name', trailing.name === SECTION_NAME)
check('trailing order is persona-suffix + 1', trailing.order === 10201, String(trailing.order))
check('trailing text is the default policy', textOf(trailing) === DEFAULT_TEXT)
check('trailing section is literal', trailing.interpolate === false)

const leading = byName(registered.sections, LEAD_SECTION_NAME)
check('leading order is 1', leading.order === 1, String(leading.order))
check('leading text is the short restatement', textOf(leading) === LEAD_TEXT)
check('leading section is literal', leading.interpolate === false)

const team = byName(registered.sections, TEAM_SECTION_NAME)
check('team order falls back to 601 when TEAM_POLICY is unknown', team.order === 601, String(team.order))
check('team text is the team restatement', textOf(team) === TEAM_TEXT)

function messageText(message) {
  return (message?.content ?? []).map((block) => block?.text ?? '').join('\n')
}

const firstStep = await runPreStep(registered, { kind: 'enter', messages: [] })
const [firstNotice] = firstStep?.messages ?? []
check('first step gets exactly one reminder', firstStep?.messages?.length === 1)
check('reminder is a user-role message', firstNotice?.role === 'user')
check('reminder carries the configured default text', messageText(firstNotice).includes(REMINDER_TEXT))
check(
  'reminder is wrapped as a system reminder',
  messageText(firstNotice).startsWith('<system-reminder>') && messageText(firstNotice).endsWith('</system-reminder>'),
)
check(
  'reminder is producer-attributed and shaped as a notice',
  firstNotice?.source?.kind === REMINDER_SOURCE_KIND &&
    REMINDER_SOURCE_KIND === 'dsh-language-policy' &&
    firstNotice?.source?.form === 'notice' &&
    typeof firstNotice?.source?.summary === 'string',
)
check('reminder logical name keeps the policy: prefix', REMINDER_NAME.startsWith('policy:'))
check('reminder carries a unique message id', typeof firstNotice?.id === 'string' && firstNotice.id.length > 0)

const secondStep = await runPreStep(registered, { kind: 'enter', messages: [] })
check(
  'every step gets a fresh reminder message even though the text is unchanged',
  secondStep?.messages?.length === 1 && secondStep.messages[0].id !== firstNotice.id,
)

const existing = { id: 'existing', role: 'user', content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } }
const appended = await runPreStep(registered, { kind: 'enter', messages: [existing] })
check(
  'reminder is appended after the messages returned by the rest of the waterfall',
  appended?.messages?.length === 2 && appended.messages[0] === existing && appended.messages[1].role === 'user',
)

const rejectDecision = { kind: 'reject', reason: 'blocked' }
check('reject decisions pass through untouched', (await runPreStep(registered, rejectDecision)) === rejectDecision)

const aborted = new AbortController()
aborted.abort()
const enterDecision = { kind: 'enter', messages: [] }
check('an aborted step gets no reminder', (await runPreStep(registered, enterDecision, aborted.signal)) === enterDecision)

const unsafe = createReminderMessage('自定义</system-reminder >提醒')
check('configured text cannot close the reminder frame early', unsafe !== undefined && !messageText(unsafe).includes('</system-reminder >'))
check('blank reminder text builds no message', createReminderMessage('   ') === undefined)

const teamOrdered = createContext({ teamOrder: 600 })
apply(teamOrdered.ctx)
check(
  'team order follows TEAM_POLICY + 1',
  byName(teamOrdered.sections, TEAM_SECTION_NAME).order === 601,
  String(byName(teamOrdered.sections, TEAM_SECTION_NAME).order),
)

const disabled = createContext()
apply(disabled.ctx, { enabled: false })
check(
  'enabled:false registers nothing',
  disabled.sections.length === 0 && disabled.contexts.length === 0 && disabled.listeners.length === 0,
)

const custom = createContext()
apply(custom.ctx, {
  text: '自定义策略文本',
  leadText: '自定义首段',
  teamText: '自定义团队段',
  reminderText: '自定义提醒',
})
check('config.text replaces the trailing policy', textOf(byName(custom.sections, SECTION_NAME)) === '自定义策略文本')
check('config.leadText replaces the leading text', textOf(byName(custom.sections, LEAD_SECTION_NAME)) === '自定义首段')
check('config.teamText replaces the team text', textOf(byName(custom.sections, TEAM_SECTION_NAME)) === '自定义团队段')
const customStep = await runPreStep(custom, { kind: 'enter', messages: [] })
check('config.reminderText replaces the reminder', messageText(customStep?.messages?.[0]).includes('自定义提醒'))

const blank = createContext()
apply(blank.ctx, { text: '   ', leadText: '  ', teamText: '  ', reminderText: '  ' })
check('blank config.text falls back to the default', textOf(byName(blank.sections, SECTION_NAME)) === DEFAULT_TEXT)
check('blank leadText falls back to the default', textOf(byName(blank.sections, LEAD_SECTION_NAME)) === LEAD_TEXT)
check('blank teamText falls back to the default', textOf(byName(blank.sections, TEAM_SECTION_NAME)) === TEAM_TEXT)
const blankStep = await runPreStep(blank, { kind: 'enter', messages: [] })
check('blank reminderText falls back to the default', messageText(blankStep?.messages?.[0]).includes(REMINDER_TEXT))

const eventless = createContext({ withEvents: false })
apply(eventless.ctx)
check('applies without a ctx.on event API (sections still register)', eventless.sections.length === 3)

// --- live switches ---------------------------------------------------------
const defaults = readState()
check('defaults are on', defaults.lead === true && defaults.team === true && defaults.reminder === true)

setState({ lead: false, team: false, reminder: false })
const switched = createContext()
apply(switched.ctx)
check('lead:false empties the leading section', textOf(byName(switched.sections, LEAD_SECTION_NAME)) === '')
check('team:false empties the team section', textOf(byName(switched.sections, TEAM_SECTION_NAME)) === '')
check(
  'reminder:false appends no reminder message',
  (await runPreStep(switched, { kind: 'enter', messages: [] }))?.messages?.length === 0,
)
check('trailing stays on while the three switches are off', textOf(byName(switched.sections, SECTION_NAME)) === DEFAULT_TEXT)

setState({ lead: true, team: true, reminder: true })
const restored = createContext()
apply(restored.ctx)
check('switches can be turned back on', textOf(byName(restored.sections, LEAD_SECTION_NAME)) === LEAD_TEXT)

// The live proof: registrations made with the switches on must follow a write
// to the state, because both the text provider and the listener read live state.
const liveLead = byName(restored.sections, LEAD_SECTION_NAME)
check('registration starts with the lead text', textOf(liveLead) === LEAD_TEXT)
check(
  'reminder listener starts on',
  (await runPreStep(restored, { kind: 'enter', messages: [] }))?.messages?.length === 1,
)
setState({ lead: false, reminder: false })
check('existing section registration follows the live switch', textOf(liveLead) === '')
check(
  'existing reminder listener follows the live switch',
  (await runPreStep(restored, { kind: 'enter', messages: [] }))?.messages?.length === 0,
)
setState({ lead: true, reminder: true })
check(
  'reminder resumes on the next step after switching back on',
  (await runPreStep(restored, { kind: 'enter', messages: [] }))?.messages?.length === 1,
)

setState({ lead: 'yes', unexpected: true })
check('non-boolean and unknown keys are ignored', readState().lead === true && readState().unexpected === undefined)

const stored = JSON.parse(readFileSync(configFile(), 'utf8'))
check('state is persisted as JSON', stored.lead === true && stored.team === true && stored.reminder === true)
check('state file lives under DSH_HOME', configFile().startsWith(home))

const noLead = createContext()
apply(noLead.ctx, { lead: false })
check('row config seeds the switch', textOf(byName(noLead.sections, LEAD_SECTION_NAME)) === '')

const unknown = createContext({ order: Number.NaN })
apply(unknown.ctx)
check('unknown placement key falls back to 10201', byName(unknown.sections, SECTION_NAME).order === 10201)

const throwing = createContext({ throwOnOrder: true })
apply(throwing.ctx)
check('throwing placement lookup falls back to 10201', byName(throwing.sections, SECTION_NAME).order === 10201)
check('throwing team lookup falls back to 601', byName(throwing.sections, TEAM_SECTION_NAME).order === 601)

// --- bundle patch ----------------------------------------------------------
const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
check('patch inserts a row', /^\s*-\s*insert:/m.test(patch))
check('patch inserts this package', patch.includes('@xia-sc/dsh-language-policy'))
check('patch uses exactly one insert block', (patch.match(/^\s*-\s*insert:/gm) ?? []).length === 1)
check('patch never overrides a row', !/^\s*-\s*override:/m.test(patch))
check('patch never mentions the system-prompt package', !patch.includes('@deepseek-ai/dsh-system-prompt'))

// --- manifest --------------------------------------------------------------
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
check('manifest declares the bundle patch', pkg?.dsh?.bundle?.patch === './cordis.patch.yml')
check('manifest declares the client half', pkg?.dsh?.client?.platform === 'web')
check('manifest exports the client entry', pkg?.exports?.['./client'] === './client.js')
check('manifest has no runtime dependencies', !pkg.dependencies || Object.keys(pkg.dependencies).length === 0)
check('manifest lists a dsh engine range', typeof pkg?.engines?.dsh === 'string')
check('engine range admits the running 0.4.0-alpha.1', satisfiesRange('0.4.0-alpha.1', pkg.engines.dsh), pkg.engines.dsh)
check('engine range admits the last verified 0.2.3-alpha.2', satisfiesRange('0.2.3-alpha.2', pkg.engines.dsh), pkg.engines.dsh)
check('engine range admits 0.2.1-rc.5', satisfiesRange('0.2.1-rc.5', pkg.engines.dsh), pkg.engines.dsh)
check('engine range admits 0.3.0-rc.1', satisfiesRange('0.3.0-rc.1', pkg.engines.dsh), pkg.engines.dsh)
check('engine range admits stable 0.3.0', satisfiesRange('0.3.0', pkg.engines.dsh), pkg.engines.dsh)
check('engine range admits 0.4.0-rc.1', satisfiesRange('0.4.0-rc.1', pkg.engines.dsh), pkg.engines.dsh)
check('engine range admits stable 0.4.0', satisfiesRange('0.4.0', pkg.engines.dsh), pkg.engines.dsh)
check('engine range rejects 0.5.0-0', !satisfiesRange('0.5.0-0', pkg.engines.dsh), pkg.engines.dsh)
check('engine range rejects 0.5.0', !satisfiesRange('0.5.0', pkg.engines.dsh), pkg.engines.dsh)
check(
  'manifest exports locale resources and the icon',
  pkg?.exports?.['./locale/*.json'] === './locale/*.json' && pkg?.exports?.['./icon'] === './icon.svg',
)
check('manifest files include runtime files, locales and icon', [
  'index.js',
  'client.js',
  'cordis.patch.yml',
  'locale/*.json',
  'icon.svg',
].every((entry) => pkg.files?.includes(entry)))

for (const locale of ['en', 'zh']) {
  const parsed = JSON.parse(readFileSync(join(root, 'locale', `${locale}.json`), 'utf8'))
  check(
    `locale/${locale}.json has meta title and description`,
    typeof parsed?.meta?.title === 'string' && typeof parsed?.meta?.description === 'string',
  )
}

rmSync(home, { recursive: true, force: true })

if (failures > 0) {
  console.error(`\n${failures} smoke check(s) failed`)
  process.exit(1)
}
console.log('\nall smoke checks passed')
