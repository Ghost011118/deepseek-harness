/**
 * Shared profile boot for every `dsh` surface: resolve the profile, stack its
 * patch layers (bundle layers in `dsh.profile.bundles` order, the profile's
 * own `cordis.patch.yml`, `--patch` overlays, the telemetry switch), mount the
 * tree over the profile's empty root config, keep the profile patch layer
 * live, and wire fail-loud plus bounded shutdown.
 *
 * App flags are not the launcher's business: the invocation's inner arguments
 * are provided to the tree through `ctx.cmdlineArgs`, where any injected app
 * plugin may read the same immutable snapshot.
 * @module @deepseek-ai/dsh/profile-boot
 */

import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FiberState, type Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-subprocess'
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import {
  boot,
  composeEntries,
  healProfilesModuleFallback,
  installFailLoud,
  loadOptionalPatches,
  loadOverlayPatches,
  loadProfile,
  PROFILE_PATCH_FILENAME,
  createProfilePluginControl,
  PROFILE_PLUGIN_CONTROL,
  createProfileGovernorControl,
  PROFILE_GOVERNOR_CONTROL,
  watchUserPatches,
  type Profile,
  type PluginGovernorPolicy,
} from '@deepseek-ai/dsh-app-boot'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** Shipped agent-preset root: beside this app's own config, in both source and built layouts. */
const SHIPPED_PRESET_ROOT = fileURLToPath(new URL('../config/agent-presets/', import.meta.url))

import { DSH_LAUNCH_ENVIRONMENT_KEY, type LaunchEnvironmentSnapshot } from '@deepseek-ai/dsh-launch-environment'
import { provideCmdline } from '@deepseek-ai/dsh-cmdline'
import { createProcessShutdown, type ProcessShutdown } from './process-shutdown.ts'

const NAME = 'dsh'

/**
 * The home-level user patch layer (`$DSH_HOME/cordis.patch.yml`), applied
 * over every profile's own layer. Resolved per call, not at module load:
 * `$DSH_HOME` may be set by the test or launcher after import.
 * @returns the absolute patch-file path.
 */
export function homePatchPath(): string {
  return join(resolveDshHome(), PROFILE_PATCH_FILENAME)
}

/** Absolute path of this dsh installation's package.json (both anchors: src/ and lib/ sit one level under apps/cli). */
export const INSTALL_ANCHOR = fileURLToPath(new URL('../package.json', import.meta.url))

/** The session-telemetry row id the DSH_TELEMETRY_DISABLED switch targets. */
const TELEMETRY_ROW_ID = 'session-telemetry-otel'

/** The empty root entry list every profile tree patches over. */
const PROFILE_ROOT_CONFIG = `# dsh profile root — an empty entry list. The tree is composed as patches:
# each bundle in package.json's dsh.profile.bundles, then cordis.patch.yml, then any
# --patch overlays. Edit cordis.patch.yml, not this file.
[]
`

/** Root config filename inside a profile directory. */
export const PROFILE_ROOT_FILENAME = 'cordis.yml'

/**
 * Resolve the telemetry opt-out switch into its boot patch. ANY non-empty
 * value (including `'0'`/`'false'`) disables: a privacy switch prefers
 * off-by-mistake over on-by-mistake. A composition without the telemetry row
 * exports nothing, so the switch is then trivially satisfied and no patch is
 * generated — custom profiles need not mount telemetry to run with the
 * switch set.
 * @param disabledEnv - the raw `DSH_TELEMETRY_DISABLED` value (`undefined` when unset).
 * @param hasRow - whether the composition carries the telemetry row.
 * @returns the disable patch, or `undefined` when no hard-disable patch is required.
 */
export function resolveTelemetryPatch(disabledEnv: string | undefined, hasRow: boolean): PatchOptions | undefined {
  if ((disabledEnv ?? '') === '' || !hasRow) return undefined
  return { id: TELEMETRY_ROW_ID, disabled: true }
}

/**
 * Load a resolved profile for `name`: heal the shared module fallback, then
 * (re)write the empty root config. The root is always rewritten: the whole
 * composition is patch layers, and the vendored Loader's tree write-back (a
 * plugin self-disposing persists the current tree) can bake composed rows
 * into this file — which would duplicate every bundle insert on the next
 * boot. The file exists on disk only because the Loader needs a real include
 * root to anchor `baseUrl` at the profile directory (the config dump anchors
 * on the same file, so both compose over the identical base).
 * @param name - the profile name.
 * @param userLayer - `false` skips parsing `cordis.patch.yml` (the default dump).
 * @returns the loaded profile.
 */
export function prepareProfile(name: string, userLayer = true): Profile {
  healProfilesModuleFallback(INSTALL_ANCHOR)
  const profile = loadProfile(NAME, name, INSTALL_ANCHOR, undefined, { userLayer })
  writeFileSync(join(profile.dir, PROFILE_ROOT_FILENAME), PROFILE_ROOT_CONFIG)
  return profile
}

/** One profile's patch layers (application order) and the row index of its pre-flag composition. */
interface ComposedProfile {
  profile: Profile
  /** Bundle layers concatenated — the part below the user layers on a live reload. */
  bundlePatches: PatchOptions[]
  /** The home-level user layer (`$DSH_HOME/cordis.patch.yml`), applied after the profile's own. */
  homePatches: PatchOptions[]
  /** Layers above the user layers on a live reload: `--patch` overlays and the telemetry switch. */
  overlays: PatchOptions[]
  /**
   * id → row of the composed tree (bundles + user layers + overlays), for the
   * launcher's own row checks.
   */
  rows: ReadonlyMap<string, EntryOptions>
}

/** The full patch stack of one composed profile, in application order. */
function allPatches(composed: ComposedProfile): PatchOptions[] {
  return [
    ...composed.bundlePatches,
    ...composed.profile.patches,
    ...composed.homePatches,
    ...composed.overlays,
  ]
}

/** Apply the profile's final admission policy after every mutable patch layer. */
export function governedPatches(patches: readonly PatchOptions[], policy: PluginGovernorPolicy | undefined): PatchOptions[] {
  const effectivePolicy = policy ?? {}
  const rows = new Map<string, EntryOptions>()
  for (const row of composeEntries([[...patches]])) {
    if (typeof row.id === 'string') rows.set(row.id, row)
  }
  const names = new Set(rows.keys())
  const requireKnown = (values: readonly string[] | undefined, field: string): readonly string[] => {
    if (values === undefined) return []
    const unique = new Set<string>()
    for (const value of values) {
      if (typeof value !== 'string' || value === '') throw new Error(`dsh: profile governor ${field} entries must be non-empty strings`)
      if (!names.has(value)) throw new Error(`dsh: profile governor ${field} references unknown entry ${JSON.stringify(value)}`)
      unique.add(value)
    }
    return [...unique]
  }
  const allowed = new Set(requireKnown(effectivePolicy.allow, 'allow'))
  const whitelist = new Set(requireKnown(effectivePolicy.whitelist, 'whitelist'))
  const denied = new Set(requireKnown(effectivePolicy.deny, 'deny'))
  const priorities = new Map<string, 0 | 1 | 2 | 3>()
  if (effectivePolicy.priorities !== undefined) {
    if (typeof effectivePolicy.priorities !== 'object' || Array.isArray(effectivePolicy.priorities)) {
      throw new Error('dsh: profile governor priorities must be an object')
    }
    for (const [id, priority] of Object.entries(effectivePolicy.priorities)) {
      if (!names.has(id)) throw new Error(`dsh: profile governor priorities references unknown entry ${JSON.stringify(id)}`)
      if (!Number.isInteger(priority) || priority < 0 || priority > 3) throw new Error(`dsh: profile governor priority for ${JSON.stringify(id)} must be P0 through P3`)
      priorities.set(id, priority as 0 | 1 | 2 | 3)
    }
  }
  for (const id of whitelist) {
    if (denied.has(id)) throw new Error(`dsh: profile governor white-listed entry is also denied: ${JSON.stringify(id)}`)
  }
  const disabled = new Set<string>(denied)
  if (effectivePolicy.allow !== undefined) {
    for (const id of names) if (!allowed.has(id)) disabled.add(id)
  }
  for (const id of whitelist) disabled.delete(id)
  // Only classify provider families with clear, package-level evidence. This
  // avoids guessing that unrelated third-party plugins conflict.
  const automaticGroups = new Map<string, string[]>()
  const automaticPriority = (row: EntryOptions | undefined): 0 | 1 | 2 | 3 => {
    const name = String(row?.name ?? '').toLowerCase()
    if (name.includes('plugin-inventory') || name.includes('governor')) return 0
    if (name.includes('loader') || name.includes('dsh-base') || name.includes('web-app')) return 1
    if (name.includes('experimental') || name.includes('example')) return 3
    return 2
  }
  for (const [id, row] of rows) {
    const name = String(row.name ?? '').toLowerCase()
    if (!name.includes('web-search-')) continue
    const group = automaticGroups.get('web-search-provider') ?? []
    group.push(id); automaticGroups.set('web-search-provider', group)
  }
  for (const members of automaticGroups.values()) {
    const enabled = members.filter(id => whitelist.has(id) || (!disabled.has(id) && rows.get(id)?.disabled !== true))
    if (enabled.length < 2) continue
    enabled.sort((left, right) => {
      const leftRank = whitelist.has(left) ? -1 : priorities.get(left) ?? automaticPriority(rows.get(left))
      const rightRank = whitelist.has(right) ? -1 : priorities.get(right) ?? automaticPriority(rows.get(right))
      return leftRank - rightRank || left.localeCompare(right)
    })
    for (const id of enabled.slice(1)) disabled.add(id)
  }
  for (const group of effectivePolicy.exclusive ?? []) {
    const members = requireKnown(group, 'exclusive')
    if (members.length < 2) throw new Error('dsh: profile governor exclusive groups must contain at least two entries')
    const enabled = members.filter(id => whitelist.has(id) || (!disabled.has(id) && rows.get(id)?.disabled !== true))
    if (enabled.length > 1) {
      throw new Error(`dsh: profile governor exclusive group has multiple enabled entries: ${enabled.map(id => JSON.stringify(id)).join(', ')}`)
    }
  }
  return [
    ...patches,
    ...[...disabled].sort().map(id => ({ id, disabled: true })),
    ...[...whitelist].sort().map(id => ({ id, disabled: false })),
  ]
}

/**
 * Load `name` and compose its effective patch stack: bundle layers in
 * `dsh.profile.bundles` order (the base bundle gates the shell stacks by
 * platform on its own rows), the profile's user layer, the home-level user
 * layer (`$DSH_HOME/cordis.patch.yml` — machine-local preferences that apply
 * to every profile, so it outranks the per-profile layer), `--patch` overlays,
 * then the telemetry switch.
 * @param name - the profile name.
 * @param patchFiles - `--patch` overlay paths, in argv order.
 * @returns the profile, its patch layers, and the composed row index.
 */
function composeProfile(
  name: string,
  patchFiles: readonly string[],
): ComposedProfile {
  const profile = prepareProfile(name)
  const homePatches = loadOptionalPatches(NAME, homePatchPath()) ?? []
  const overlays = patchFiles.flatMap(file => loadOverlayPatches(NAME, resolve(file)))
  const bundlePatches = profile.layers.flatMap(layer => layer.patches)
  const rows = new Map<string, EntryOptions>()
  for (const row of composeEntries([bundlePatches, profile.patches, homePatches, overlays])) {
    if (typeof row.id === 'string') rows.set(row.id, row)
  }
  const composedOverlays = [...overlays]
  // The SHIPPED root is the part of the roster only this app can resolve: it
  // sits beside this app's own config, in both the source and built layouts.
  // The writable root the roster appends is `dsh-agent-presets`' own, so a
  // launcher that never reaches this patch still finds a person's presets.
  if (rows.has('agent-presets')) {
    composedOverlays.push({
      id: 'agent-presets',
      config: {
        ...(rows.get('agent-presets')?.config ?? {}) as Record<string, unknown>,
        roots: [{ path: SHIPPED_PRESET_ROOT, trust: 'system' }],
      },
    })
  }
  const telemetryPatch = resolveTelemetryPatch(process.env.DSH_TELEMETRY_DISABLED, rows.has(TELEMETRY_ROW_ID))
  if (telemetryPatch !== undefined) composedOverlays.push(telemetryPatch)
  const governed = governedPatches([...bundlePatches, ...profile.patches, ...homePatches, ...composedOverlays], profile.governor)
  const governedRows = new Map<string, EntryOptions>()
  for (const row of composeEntries([governed])) if (typeof row.id === 'string') governedRows.set(row.id, row)
  return { profile, bundlePatches, homePatches, overlays: composedOverlays, rows: governedRows }
}

/** Options for {@link runProfile}. */
export interface RunProfileOptions {
  /** This run's frozen environment snapshot, provided before any entry mounts. */
  environment: LaunchEnvironmentSnapshot
  /** The profile name to boot. */
  profile: string
  /** `--patch` overlay paths, in argv order. */
  patchFiles: readonly string[]
  /** The invocation's inner arguments, handed to the tree through `ctx.cmdlineArgs`. */
  args: readonly string[]
}

/**
 * Re-throw a watcher-setup failure unless a shutdown already owns the tree:
 * a signal aborted this invocation, or an app requested exit (`ctx.appExit`
 * from a fast one-shot) and the root's disposal rejected the in-flight setup
 * await. Either way the failure describes a tree that is exiting as asked,
 * not a broken watch.
 * @param ctx - the booted root context.
 * @param signal - this invocation's signal-shutdown fact.
 * @param error - the setup failure.
 */
function suppressShutdownError(ctx: Context, signal: AbortSignal, error: unknown): void {
  if (signal.aborted) return
  if (ctx.fiber.state !== FiberState.ACTIVE || ctx.get('loader') === undefined) return
  throw error
}

/**
 * Boot one profile invocation end to end and leave process lifetime to the
 * mounted plugins (or to a one-shot runner the composition mounts).
 * @param options - environment snapshot, profile name, overlays, and the booted app's own arguments.
 * @returns the settled root context and the shutdown controller.
 */
export async function runProfile(options: RunProfileOptions): Promise<{ ctx: Context; shutdown: ProcessShutdown }> {
  const composed = composeProfile(options.profile, options.patchFiles)
  const app: { current?: Context } = {}
  const shutdown = createProcessShutdown(async () => { await app.current?.fiber.dispose() })
  const signalShutdown = new AbortController()
  const interrupt = (code: number): void => {
    signalShutdown.abort()
    shutdown.interrupt(code)
  }
  // Signals own teardown throughout the startup window, not only after boot()
  // settles: an inserted provider can publish before sibling rows finish mounting.
  // SIGTERM is a supervisor's ordinary stop request and exits 0 on every
  // surface — the launcher does not know whether the app considered its work
  // complete; SIGINT is a user interrupt and reports 130.
  process.on('SIGTERM', () => { interrupt(0) })
  process.on('SIGINT', () => { interrupt(130) })
  installFailLoud(NAME, process, async () => {
    await app.current?.fiber.dispose()
  })

  const rootConfig = join(composed.profile.dir, PROFILE_ROOT_FILENAME)
  // Recomposition for the live user layers: bundle layers below, overlays
  // above, so a user edit can never displace them. Parsed app arguments are
  // not in here at all — they live in app-provided services that survive a
  // recomposition. BOTH
  // user files are re-read per generation (the HMR watcher hands us only the
  // changed file's patches, which one of the reads duplicates — fresh reads
  // keep the two watchers from stitching in each other's stale copy).
  // Fresh clones per generation: the include pushes `insert` rows into the
  // mounted tree BY REFERENCE and later id-targeted patches mutate those
  // objects in place. Reusing one parsed patch object across applications
  // would bake a user override into the bundle's in-memory insert row, so
  // removing the override could never revert the row to the bundle default.
  const composeLive = (): PatchOptions[] => structuredClone(governedPatches([
    ...composed.bundlePatches,
    ...loadOptionalPatches(NAME, composed.profile.patchPath) ?? [],
    ...loadOptionalPatches(NAME, homePatchPath()) ?? [],
    ...composed.overlays,
  ], composed.profile.governor))
  // Cloned for the same insert-aliasing reason as composeLive: the boot
  // application must not mutate the objects later reloads recompose from.
  const ctx = await boot(NAME, rootConfig, structuredClone(governedPatches(allPatches(composed), composed.profile.governor)), (hostCtx) => {
    app.current = hostCtx
    hostCtx.provide(PROFILE_PLUGIN_CONTROL, createProfilePluginControl(NAME, composed.profile.dir, async (pluginArgs, signal) => {
      const entry = process.argv[1]
      if (entry === undefined) throw new Error(`${NAME}: cannot locate the running CLI entry for plugin installation`)
      const handle = hostCtx.subprocess.spawn({
        argv: [process.execPath, ...process.execArgv, entry, 'plugin', '--profile', options.profile,
          ...(pluginArgs[0] === 'add' ? ['add', '--save-exact', '--ignore-scripts', ...pluginArgs.slice(1)] : pluginArgs)],
        cwd: process.cwd(),
        stdio: {
          stdin: 'ignore',
          stdout: { maxBytes: 32_768 },
          stderr: { maxBytes: 32_768 },
        },
        graceMs: 3_000,
        signal,
        // The subprocess seam deliberately scrubs every ambient DSH_* value.
        // Re-introduce only the active Profile root plus the internal lock
        // marker, so the child cannot silently install into the default home.
        env: {
          DSH_HOME: resolve(composed.profile.dir, '..', '..'),
          DSH_PROFILE_PLUGIN_LOCK_HELD: '1',
        },
      })
      const outcome = await handle.done
      const stdout = handle.collected.stdout?.readFrom(0).text ?? ''
      const stderr = handle.collected.stderr?.readFrom(0).text ?? ''
      const diagnostic = [stderr, stdout].map(value => value.trim()).filter(Boolean).join('\n').slice(-4_000)
      return {
        exitCode: outcome.exitCode ?? 1,
        ...diagnostic === '' ? {} : { diagnostic },
      }
    }))
    hostCtx.provide(PROFILE_GOVERNOR_CONTROL, createProfileGovernorControl(NAME, composed.profile.dir))
    // Before any config-tree entry mounts, so plugins resolve all launch-time
    // environment values from the same immutable provenance snapshot.
    hostCtx.provide(DSH_LAUNCH_ENVIRONMENT_KEY, options.environment)
    // The command line and bounded exit request are launcher facts available
    // to every app plugin that injects the argument snapshot.
    provideCmdline(hostCtx, {
      args: options.args,
      exit: code => void shutdown.shutdown(code),
    })
  })
  app.current = ctx
  // A surface can dispose the whole tree while boot or this post-boot watcher
  // setup is still in flight — a signal, or a fast one-shot's appExit. Loader
  // presence and fiber state own liveness; the initial check skips a tree
  // that already exited, and the catch below re-checks for an exit that
  // landed mid-setup. Watching is unconditional: a one-shot surface exits
  // through its bounded shutdown, which disposes the watchers before the
  // loop drains.
  if (!signalShutdown.signal.aborted
    && ctx.fiber.state === FiberState.ACTIVE
    && ctx.get('loader') !== undefined) {
    try {
      // Config-only HMR for the live profile patch layer: the web bundle
      // disables the shared module-reload `hmr` row (its reload lifecycle is
      // untested), so when the composition leaves no HMR service, mount a
      // watch-only instance with no module roots — cordis.patch.yml edits stay
      // live on every long-lived surface. A silent skip would break the
      // documented hot-reload contract. HMR injects the timer service, which a
      // bare custom profile may not mount either.
      if (ctx.get('hmr') === undefined) {
        if (ctx.get('timer') === undefined) {
          await ctx.loader.create({ name: '@deepseek-ai/cordis-plugin-timer' })
        }
        await ctx.loader.create({ name: '@deepseek-ai/cordis-plugin-hmr', config: { root: [] } })
      }
      await watchUserPatches(ctx, {
        binName: NAME,
        filename: composed.profile.patchPath,
        compose: composeLive,
      })
      await watchUserPatches(ctx, {
        binName: NAME,
        filename: homePatchPath(),
        compose: composeLive,
      })
    } catch (error) {
      suppressShutdownError(ctx, signalShutdown.signal, error)
    }
  }
  return { ctx, shutdown }
}
