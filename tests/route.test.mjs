import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { handleRoute, resolveConfig } from '../index.js'
import { createLibrary } from '../lib/library.js'
import { makeTarGz } from './gzip-tar.mjs'

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG_URL = `data:image/png;base64,${PNG_BASE64}`
const dirs = []
const settings = { maxPreviewBytes: 5 * 1024 * 1024, maxToolImages: 4, githubTokenEnv: 'GITHUB_TOKEN' }

after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true })
})

async function setup() {
  const dataDir = await mkdtemp(join(tmpdir(), 'dsh-aesthetic-route-'))
  dirs.push(dataDir)
  return createLibrary({ dataDir, maxPreviewBytes: settings.maxPreviewBytes })
}

function makeReq(method, url, body) {
  const chunks = body === undefined
    ? []
    : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.url = url
  return req
}

function makeRes() {
  return {
    status: 0,
    headers: {},
    body: Buffer.alloc(0),
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers ?? {}
      this.headersSent = true
    },
    end(chunk) {
      if (chunk !== undefined) this.body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      this.writableEnded = true
    },
  }
}

async function api(library, body, method = 'POST', options = {}) {
  const res = makeRes()
  await handleRoute(library, settings, makeReq(method, '/dsh-aesthetic-library/api', method === 'POST' ? body : undefined), res, options)
  return { status: res.status, json: JSON.parse(res.body.toString('utf8')) }
}

test('management API creates, lists, updates and deletes assets', async () => {
  const library = await setup()
  const empty = await api(library, { action: 'list' })
  assert.equal(empty.status, 200)
  assert.deepEqual(empty.json, { ok: true, value: { assets: [], counts: { character: 0, style: 0, theme: 0, animation: 0, total: 0 } } })

  const created = await api(library, {
    action: 'create',
    asset: { kind: 'character', name: '蓝发小鲸鱼', prompt: 'blue hair, whale tail', tags: ['可爱'] },
  })
  assert.equal(created.status, 200)
  assert.equal(created.json.ok, true)
  const id = created.json.value.id

  const listed = await api(library, { action: 'list', kind: 'character', query: '鲸鱼' })
  assert.equal(listed.json.value.assets.length, 1)
  assert.equal(listed.json.value.assets[0].id, id)
  assert.equal(listed.json.value.counts.total, 1)

  const updated = await api(library, { action: 'update', id, asset: { name: '改名了' } })
  assert.equal(updated.json.value.name, '改名了')
  assert.equal(updated.json.value.prompt, 'blue hair, whale tail')

  const fetched = await api(library, { action: 'get', id })
  assert.equal(fetched.json.value.name, '改名了')

  const removed = await api(library, { action: 'delete', id })
  assert.deepEqual(removed.json, { ok: true, value: { id } })
  assert.equal((await api(library, { action: 'get', id })).status, 404)
})

test('management API reports validation and protocol failures', async () => {
  const library = await setup()
  assert.equal((await api(library, { action: 'create', asset: { kind: 'style', name: '', prompt: 'x' } })).status, 400)
  assert.equal((await api(library, { action: 'create', asset: { kind: 'style', name: 'x', prompt: 'y' } })).status, 200)
  assert.equal((await api(library, { action: 'nope' })).status, 400)
  assert.equal((await api(library, { action: 'get', id: 'missing' })).status, 404)
  assert.equal((await api(library, { action: 'list' }, 'GET')).status, 405)
  const broken = await api(library, '{not json')
  assert.equal(broken.status, 400)
  assert.equal(broken.json.ok, false)
  assert.equal((await api(library, { action: 'list' }, 'POST')).status, 200)
})

test('preview route serves uploaded bytes and 404s cleanly', async () => {
  const library = await setup()
  const created = await api(library, {
    action: 'create',
    asset: { kind: 'theme', name: '暖白木色', prompt: 'warm white wood' },
  })
  const id = created.json.value.id
  const uploaded = await api(library, { action: 'setPreview', id, dataUrl: PNG_URL })
  assert.equal(uploaded.status, 200)
  assert.deepEqual(uploaded.json.value.preview, { mime: 'image/png' })

  const res = makeRes()
  await handleRoute(library, settings, makeReq('GET', `/dsh-aesthetic-library/preview/${encodeURIComponent(id)}`), res)
  assert.equal(res.status, 200)
  assert.equal(res.headers['content-type'], 'image/png')
  assert.deepEqual([...res.body], [...Buffer.from(PNG_BASE64, 'base64')])

  const missing = makeRes()
  await handleRoute(library, settings, makeReq('GET', '/dsh-aesthetic-library/preview/missing'), missing)
  assert.equal(missing.status, 404)
  assert.equal(JSON.parse(missing.body.toString('utf8')).ok, false)

  const unknown = makeRes()
  await handleRoute(library, settings, makeReq('GET', '/dsh-aesthetic-library/other'), unknown)
  assert.equal(unknown.status, 404)

  const removed = await api(library, { action: 'removePreview', id })
  assert.equal(removed.json.value.preview, null)
})

test('GitHub API inspects, links, syncs and unlinks a repository', async () => {
  const library = await setup()
  const manifest = {
    version: 1,
    assets: [
      {
        kind: 'style',
        name: 'GitHub 风格',
        description: '来自仓库的风格',
        prompt: 'repo style prompt',
        preview: 'previews/repo.png',
      },
      {
        kind: 'character',
        name: 'GitHub 角色',
        prompt: 'repo character prompt',
      },
    ],
  }
  const png = Buffer.from(PNG_BASE64, 'base64')
  const archive = makeTarGz({
    'aesthetic-library.json': JSON.stringify(manifest),
    'previews/repo.png': png,
  })
  const fetchImpl = async (url) => {
    const target = String(url)
    if (target === 'https://api.github.com/repos/acme/aesthetic') {
      return new Response(JSON.stringify({ default_branch: 'main' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    if (target === 'https://codeload.github.com/acme/aesthetic/tar.gz/main') {
      return new Response(archive, { status: 200, headers: { 'content-type': 'application/x-gzip' } })
    }
    return new Response('not found', { status: 404 })
  }

  const inspected = await api(library, {
    action: 'githubInspect',
    repo: 'https://github.com/acme/aesthetic',
  }, 'POST', { fetchImpl })
  assert.equal(inspected.status, 200)
  assert.equal(inspected.json.value.counts.total, 2)
  assert.equal(inspected.json.value.previews, 1)
  assert.equal(inspected.json.value.source.manifestPath, 'aesthetic-library.json')

  const linked = await api(library, { action: 'githubSource' })
  assert.equal(linked.json.value.url, 'https://github.com/acme/aesthetic')
  assert.equal(linked.json.value.ref, 'main')

  const synced = await api(library, { action: 'githubSync', repo: 'acme/aesthetic' }, 'POST', { fetchImpl })
  assert.equal(synced.status, 200)
  assert.equal(synced.json.value.added, 2)
  assert.equal(synced.json.value.previewsSaved, 1)

  const listed = await api(library, { action: 'list' })
  assert.equal(listed.json.value.counts.total, 2)
  const style = listed.json.value.assets.find(asset => asset.name === 'GitHub 风格')
  assert.ok(style)
  assert.deepEqual((await library.readPreview(style.id)).bytes, png)

  const afterSync = await api(library, { action: 'githubSource' })
  assert.equal(afterSync.json.value.lastSummary.added, 2)
  assert.ok(typeof afterSync.json.value.lastSyncAt === 'string')

  const unlinked = await api(library, { action: 'githubUnlink' })
  assert.equal(unlinked.json.value, null)
  const gone = await api(library, { action: 'githubSource' })
  assert.equal(gone.json.value, null)
  assert.equal((await api(library, { action: 'list' })).json.value.counts.total, 2)
})

test('resolveConfig fills defaults and rejects invalid values', () => {
  const resolved = resolveConfig({})
  assert.ok(resolved.dataDir.endsWith('aesthetic-library'))
  assert.equal(resolved.maxPreviewBytes, 5 * 1024 * 1024)
  assert.equal(resolved.maxToolImages, 4)
  assert.equal(resolved.githubTokenEnv, 'GITHUB_TOKEN')
  assert.equal(resolveConfig({ dataDir: ' E:/tmp/lib ', maxPreviewBytes: 2048, maxToolImages: 0 }).dataDir, 'E:/tmp/lib')
  assert.throws(() => resolveConfig({ maxPreviewBytes: 10 }))
  assert.throws(() => resolveConfig({ maxToolImages: -1 }))
  assert.throws(() => resolveConfig({ dataDir: 42 }))
  assert.throws(() => resolveConfig({ githubTokenEnv: 42 }))
  assert.throws(() => resolveConfig({ githubTokenEnv: ' ' }))
})
