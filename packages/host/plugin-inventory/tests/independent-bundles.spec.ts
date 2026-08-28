import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { load } from 'js-yaml'

interface BundleManifest {
  readonly name: string
  readonly dsh?: { readonly bundle?: { readonly patch?: string } }
  readonly dependencies?: Readonly<Record<string, string>>
  readonly peerDependencies?: Readonly<Record<string, string>>
}

const workspaceRoot = resolve(import.meta.dirname, '../../../..')

function workspaceManifests(): ReadonlyMap<string, BundleManifest> {
  const manifests = new Map<string, BundleManifest>()
  const packages = resolve(workspaceRoot, 'packages')
  for (const category of readdirSync(packages, { withFileTypes: true })) {
    if (!category.isDirectory()) continue
    for (const member of readdirSync(resolve(packages, category.name), { withFileTypes: true })) {
      if (!member.isDirectory()) continue
      const path = resolve(packages, category.name, member.name, 'package.json')
      if (!existsSync(path)) continue
      const manifest = JSON.parse(readFileSync(path, 'utf8')) as BundleManifest
      manifests.set(manifest.name, manifest)
    }
  }
  return manifests
}

function installedClosure(rootName: string): ReadonlySet<string> {
  const manifests = workspaceManifests()
  const visited = new Set<string>()
  const pending = [rootName]
  while (pending.length > 0) {
    const name = pending.pop()!
    if (visited.has(name)) continue
    visited.add(name)
    const manifest = manifests.get(name)
    if (manifest === undefined) continue
    for (const dependency of Object.keys({
      ...manifest.dependencies,
      ...manifest.peerDependencies,
    })) {
      if (manifests.has(dependency) && !visited.has(dependency)) pending.push(dependency)
    }
  }
  return visited
}

function bundle(name: 'plugin-marketplace' | 'plugin-governor') {
  const root = resolve(import.meta.dirname, `../../../bundle/${name}`)
  const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as BundleManifest
  const patch = load(readFileSync(resolve(root, manifest.dsh?.bundle?.patch ?? ''), 'utf8')) as Array<{
    readonly insert?: readonly { readonly id: string; readonly name: string }[]
  }>
  return { manifest, rows: patch.flatMap(item => item.insert ?? []) }
}

describe('independently installable plugin bundles', () => {
  it('keeps both optional plugin layers out of the base Web bundle', () => {
    const root = resolve(workspaceRoot, 'packages/bundle/web-app')
    const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as BundleManifest
    const patch = readFileSync(resolve(root, manifest.dsh?.bundle?.patch ?? ''), 'utf8')
    for (const forbiddenId of [
      'plugin-inventory',
      'ui-settings-plugin-inventory',
      'plugin-governor',
      'ui-settings-plugin-governor',
    ]) expect(patch).not.toContain(`id: ${forbiddenId}`)

    const closure = installedClosure(manifest.name)
    for (const forbiddenPackage of [
      '@deepseek-ai/dsh-plugin-marketplace',
      '@deepseek-ai/dsh-host-plugin-inventory',
      '@deepseek-ai/dsh-client-ui-settings-plugin-inventory',
      '@deepseek-ai/dsh-plugin-governor',
      '@deepseek-ai/dsh-host-plugin-governor',
      '@deepseek-ai/dsh-client-ui-settings-plugin-governor',
    ]) expect(closure.has(forbiddenPackage)).toBe(false)
  })

  it('publishes marketplace without governor rows or dependencies', () => {
    const { manifest, rows } = bundle('plugin-marketplace')
    expect(manifest.name).toBe('@deepseek-ai/dsh-plugin-marketplace')
    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(rows.map(row => row.id)).toEqual(['plugin-inventory', 'ui-settings-plugin-inventory'])
    expect(Object.keys(manifest.dependencies ?? {})).not.toContain('@deepseek-ai/dsh-host-plugin-governor')
    const closure = installedClosure(manifest.name)
    for (const forbidden of [
      '@deepseek-ai/dsh-plugin-governor',
      '@deepseek-ai/dsh-host-plugin-governor',
      '@deepseek-ai/dsh-client-ui-settings-plugin-governor',
    ]) expect(closure.has(forbidden)).toBe(false)
  })

  it('publishes governor without inventory or marketplace rows', () => {
    const { manifest, rows } = bundle('plugin-governor')
    expect(manifest.name).toBe('@deepseek-ai/dsh-plugin-governor')
    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(rows.map(row => row.id)).toEqual(['plugin-governor', 'ui-settings-plugin-governor'])
    expect(Object.keys(manifest.dependencies ?? {})).not.toContain('@deepseek-ai/dsh-host-plugin-inventory')
    const closure = installedClosure(manifest.name)
    for (const forbidden of [
      '@deepseek-ai/dsh-plugin-marketplace',
      '@deepseek-ai/dsh-host-plugin-inventory',
      '@deepseek-ai/dsh-client-ui-settings-plugin-inventory',
    ]) expect(closure.has(forbidden)).toBe(false)
  })

  it('keeps marketplace and governor Remote contributions out of the shared assembly', () => {
    const source = readFileSync(resolve(workspaceRoot, 'packages/api/remotes/src/client/index.ts'), 'utf8')
    expect(source).not.toContain('pluginInventoryRemote')
    expect(source).not.toContain('pluginGovernorRemote')
    expect(source).not.toContain('@deepseek-ai/dsh-host-plugin-inventory')
    expect(source).not.toContain('@deepseek-ai/dsh-host-plugin-governor')
  })
})
