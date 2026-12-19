import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import {
  clearGithubSource,
  inspectGithubRepo,
  parseGithubManifest,
  parseGithubRepo,
  readGithubSource,
  syncGithubRepo,
  writeGithubSource,
} from '../lib/github.js'
import { createLibrary } from '../lib/library.js'
import { makeTarGz } from './gzip-tar.mjs'

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG = Buffer.from(PNG_BASE64, 'base64')
const dirs = []

after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true })
})

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function textResponse(value, status = 200) {
  return new Response(value, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

function imageResponse() {
  return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png', 'content-length': String(PNG.length) } })
}

const SAMPLE_MANIFEST = {
  version: 1,
  assets: [
    {
      kind: 'style',
      name: '测试风格',
      description: '用于测试的风格',
      prompt: 'style prompt',
      negative_prompt: 'bad',
      tags: 'clean, bright',
      preview: 'previews/style.png',
    },
    {
      kind: 'character',
      name: '测试角色',
      prompt: 'character prompt',
      tags: ['可爱'],
      preview: { file: 'character.png' },
    },
    {
      kind: 'theme',
      name: '缺少提示词',
    },
    {
      kind: 'style',
      name: '外部图片',
      prompt: 'external image',
      preview: 'https://example.com/image.png',
    },
  ],
}

function fakeGithub(manifest = SAMPLE_MANIFEST) {
  const calls = []
  const archive = makeTarGz({
    'aesthetic-library.json': JSON.stringify(manifest),
    'previews/style.png': PNG,
    'previews/character.png': PNG,
  })
  const fetchImpl = async (url, init) => {
    const target = String(url)
    calls.push({ url: target, init })
    if (target === 'https://api.github.com/repos/acme/aesthetic') {
      return jsonResponse({ default_branch: 'main' })
    }
    if (target === 'https://codeload.github.com/acme/aesthetic/tar.gz/main') {
      return new Response(archive, { status: 200, headers: { 'content-type': 'application/x-gzip' } })
    }
    return textResponse('not found', 404)
  }
  return { fetchImpl, calls }
}

async function setupLibrary() {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-aesthetic-github-'))
  dirs.push(dataDir)
  const library = createLibrary({ dataDir, maxPreviewBytes: 5 * 1024 * 1024 })
  return { dataDir, library }
}

test('parseGithubRepo accepts repository URLs, tree paths and owner/repo', () => {
  assert.deepEqual(parseGithubRepo('https://github.com/acme/aesthetic.git'), {
    owner: 'acme', repo: 'aesthetic', ref: '', path: '',
  })
  assert.deepEqual(parseGithubRepo('https://github.com/acme/aesthetic/tree/main/data/library.json'), {
    owner: 'acme', repo: 'aesthetic', ref: 'main', path: 'data/library.json',
  })
  assert.deepEqual(parseGithubRepo('acme/aesthetic'), {
    owner: 'acme', repo: 'aesthetic', ref: '', path: '',
  })
  assert.throws(() => parseGithubRepo('https://gitlab.com/acme/aesthetic'), /github\.com/)
  assert.throws(() => parseGithubRepo(''), /GitHub 仓库地址/)
})

test('parseGithubManifest validates entries and skips invalid ones with warnings', () => {
  const { entries, warnings } = parseGithubManifest(SAMPLE_MANIFEST)
  assert.equal(entries.length, 3)
  assert.equal(entries[0].fields.negativePrompt, 'bad')
  assert.deepEqual(entries[0].fields.tags, ['clean', 'bright'])
  assert.equal(entries[1].preview, 'previews/character.png')
  assert.equal(entries[2].preview, 'https://example.com/image.png')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /缺少提示词/)
})

test('inspectGithubRepo resolves the default branch and reports counts and warnings', async () => {
  const { fetchImpl, calls } = fakeGithub()
  const result = await inspectGithubRepo({ repo: 'https://github.com/acme/aesthetic' }, { fetchImpl })
  assert.equal(result.source.owner, 'acme')
  assert.equal(result.source.ref, 'main')
  assert.equal(result.source.manifestPath, 'aesthetic-library.json')
  assert.deepEqual(result.counts, { character: 1, style: 2, theme: 0, animation: 0, total: 3 })
  assert.equal(result.previews, 2)
  assert.equal(result.warningCount, 2)
  assert.ok(result.warnings.some(warning => warning.includes('同一仓库')))
  assert.ok(calls.some(call => call.url.startsWith('https://api.github.com/repos/acme/aesthetic')))
  assert.ok(calls.some(call => call.url.startsWith('https://codeload.github.com/acme/aesthetic/tar.gz/')))
})

test('syncGithubRepo merges assets, stores previews and skips duplicates when asked', async () => {
  const { library } = await setupLibrary()
  const { fetchImpl } = fakeGithub()
  const first = await syncGithubRepo(
    { repo: 'acme/aesthetic' },
    { library, maxPreviewBytes: 5 * 1024 * 1024, fetchImpl },
  )
  assert.equal(first.added, 3)
  assert.equal(first.updated, 0)
  assert.equal(first.skipped, 0)
  assert.equal(first.previewsSaved, 2)
  assert.equal(first.counts.total, 3)
  assert.ok(first.warnings.some(warning => warning.includes('同一仓库')))

  const assets = await library.list()
  const style = assets.find(asset => asset.name === '测试风格')
  assert.ok(style)
  assert.equal(style.description, '用于测试的风格')
  assert.deepEqual(style.tags, ['clean', 'bright'])
  const preview = await library.readPreview(style.id)
  assert.deepEqual(preview.bytes, PNG)

  const skipped = await syncGithubRepo(
    { repo: 'acme/aesthetic' },
    { library, maxPreviewBytes: 5 * 1024 * 1024, fetchImpl, overwrite: false },
  )
  assert.equal(skipped.added, 0)
  assert.equal(skipped.updated, 0)
  assert.equal(skipped.skipped, 3)
  assert.equal(skipped.previewsSaved, 0)

  const updated = await syncGithubRepo(
    { repo: 'acme/aesthetic' },
    { library, maxPreviewBytes: 5 * 1024 * 1024, fetchImpl },
  )
  assert.equal(updated.updated, 3)
  assert.equal(updated.counts.total, 3)
})

test('linked GitHub source persists in the data directory and can be cleared', async () => {
  const { dataDir } = await setupLibrary()
  assert.equal(await readGithubSource(dataDir), null)
  const saved = await writeGithubSource(dataDir, {
    url: 'https://github.com/acme/aesthetic',
    owner: 'acme',
    repo: 'aesthetic',
    ref: 'main',
    path: '',
    manifestPath: 'aesthetic-library.json',
    lastSyncAt: '2026-01-01T00:00:00.000Z',
  })
  assert.equal(saved.owner, 'acme')
  const loaded = await readGithubSource(dataDir)
  assert.equal(loaded.url, 'https://github.com/acme/aesthetic')
  assert.equal(loaded.lastSyncAt, '2026-01-01T00:00:00.000Z')
  await clearGithubSource(dataDir)
  assert.equal(await readGithubSource(dataDir), null)
})
