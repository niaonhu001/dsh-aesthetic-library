import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { createLibrary, LibraryError, ASSET_KINDS } from '../lib/library.js'

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PNG_URL = `data:image/png;base64,${PNG_BASE64}`
const dirs = []

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-aesthetic-'))
  dirs.push(dir)
  return dir
}

async function makeLibrary(maxPreviewBytes = 5 * 1024 * 1024) {
  const dataDir = await tempDir()
  return { dataDir, library: createLibrary({ dataDir, maxPreviewBytes }) }
}

after(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true })
})

function sample(overrides = {}) {
  return {
    kind: 'style',
    name: '清冷水彩',
    description: '适合安静场景的水彩风格',
    prompt: 'soft watercolor, cool palette, generous negative space',
    negativePrompt: 'harsh contrast',
    tags: ['水彩', '清冷'],
    ...overrides,
  }
}

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof LibraryError, `expected LibraryError, got ${error?.name}`)
    assert.equal(error.code, code)
    return true
  })
}

test('create, list, counts and get persist fields', async () => {
  const { library } = await makeLibrary()
  const created = await library.create(sample())
  assert.equal(created.kind, 'style')
  assert.equal(created.name, '清冷水彩')
  assert.equal(created.prompt, sample().prompt)
  assert.deepEqual(created.tags, ['水彩', '清冷'])
  assert.equal(created.preview, null)
  assert.ok(created.id)

  const listed = await library.list()
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, created.id)
  assert.deepEqual(await library.counts(), { character: 0, style: 1, theme: 0, animation: 0, total: 1 })
  assert.equal((await library.get(created.id)).prompt, sample().prompt)
  assert.equal(await library.get('missing'), null)
})

test('create validates kind, required text, limits and tags', async () => {
  const { library } = await makeLibrary()
  await rejectsWith(library.create(sample({ kind: 'unknown' })), 'INVALID_INPUT')
  await rejectsWith(library.create(sample({ name: '   ' })), 'INVALID_INPUT')
  await rejectsWith(library.create(sample({ prompt: '' })), 'INVALID_INPUT')
  await rejectsWith(library.create(sample({ name: 'x'.repeat(81) })), 'INVALID_INPUT')
  await rejectsWith(library.create(sample({ tags: 'not-an-array' })), 'INVALID_INPUT')
  await rejectsWith(library.create(sample({ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) })), 'INVALID_INPUT')
  await rejectsWith(library.create(sample({ tags: ['x'.repeat(33)] })), 'INVALID_INPUT')
  const created = await library.create(sample({ tags: [' 水彩 ', '水彩', '', '清冷'] }))
  assert.deepEqual(created.tags, ['水彩', '清冷'])
})

test('list filters by kind and keyword across fields', async () => {
  const { library } = await makeLibrary()
  await library.create(sample({ kind: 'character', name: '蓝发小鲸鱼', prompt: 'blue hair, whale tail', tags: ['可爱'] }))
  await library.create(sample({ kind: 'style', name: '清冷水彩', prompt: 'soft watercolor', tags: ['水彩'] }))
  await library.create(sample({ kind: 'theme', name: '暖白木色', prompt: 'warm white wood palette', tags: ['暖色'] }))
  assert.equal((await library.list()).length, 3)
  assert.equal((await library.list({ kind: 'theme' })).length, 1)
  assert.equal((await library.list({ query: 'WATERCOLOR' })).length, 1)
  assert.equal((await library.list({ query: '可爱' })).length, 1)
  assert.equal((await library.list({ kind: 'style', query: '不存在' })).length, 0)
  await rejectsWith(library.list({ kind: 'bad' }), 'INVALID_INPUT')
  assert.deepEqual(ASSET_KINDS, ['character', 'style', 'theme', 'animation'])
})

test('update merges fields and preserves preview and timestamps order', async () => {
  const { library } = await makeLibrary()
  const created = await library.create(sample())
  const renamed = await library.update(created.id, { name: '新的名字' })
  assert.equal(renamed.name, '新的名字')
  assert.equal(renamed.prompt, created.prompt)
  assert.equal(renamed.kind, 'style')
  assert.equal(renamed.createdAt, created.createdAt)
  await rejectsWith(library.update(created.id, { prompt: '  ' }), 'INVALID_INPUT')
  await rejectsWith(library.update('missing', { name: 'x' }), 'NOT_FOUND')
})

test('preview upload stores bytes, replaces old extension and can be removed', async () => {
  const { dataDir, library } = await makeLibrary()
  const created = await library.create(sample())
  const withPng = await library.setPreview(created.id, PNG_URL)
  assert.deepEqual(withPng.preview, { mime: 'image/png' })
  const info = await library.previewInfo(created.id)
  assert.equal(info.mime, 'image/png')
  assert.ok(existsSync(info.path))
  const read = await library.readPreview(created.id)
  assert.deepEqual([...read.bytes], [...Buffer.from(PNG_BASE64, 'base64')])

  // 换成 JPEG：旧 PNG 被清理，新文件以 .jpg 落盘。
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(32, 7)])
  const withJpeg = await library.setPreview(created.id, `data:image/jpeg;base64,${jpeg.toString('base64')}`)
  assert.deepEqual(withJpeg.preview, { mime: 'image/jpeg' })
  assert.equal(existsSync(info.path), false)
  const jpegInfo = await library.previewInfo(created.id)
  assert.ok(jpegInfo.path.endsWith('.jpg'))
  assert.ok(jpegInfo.path.startsWith(join(dataDir, 'previews')))

  const cleared = await library.removePreview(created.id)
  assert.equal(cleared.preview, null)
  assert.equal(existsSync(jpegInfo.path), false)
  await rejectsWith(library.readPreview(created.id), 'PREVIEW_MISSING')
})

test('preview upload rejects bad data urls, wrong magic and oversized images', async () => {
  const { library } = await makeLibrary(2048)
  const created = await library.create(sample())
  await rejectsWith(library.setPreview(created.id, 'not-a-data-url'), 'UNSUPPORTED_IMAGE')
  await rejectsWith(library.setPreview(created.id, 'data:image/svg+xml;base64,PHN2Zz4='), 'UNSUPPORTED_IMAGE')
  await rejectsWith(library.setPreview(created.id, `data:image/jpeg;base64,${PNG_BASE64}`), 'UNSUPPORTED_IMAGE')
  const huge = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(4096)])
  await rejectsWith(library.setPreview(created.id, `data:image/png;base64,${huge.toString('base64')}`), 'PREVIEW_TOO_LARGE')
  await rejectsWith(library.setPreview('missing', PNG_URL), 'NOT_FOUND')
})

test('delete removes asset and its preview file', async () => {
  const { library } = await makeLibrary()
  const created = await library.create(sample())
  await library.setPreview(created.id, PNG_URL)
  const info = await library.previewInfo(created.id)
  await library.remove(created.id)
  assert.equal(await library.get(created.id), null)
  assert.equal(existsSync(info.path), false)
  await rejectsWith(library.remove(created.id), 'NOT_FOUND')
})

test('data survives a new library instance and concurrent writes stay serialized', async () => {
  const dataDir = await tempDir()
  const first = createLibrary({ dataDir, maxPreviewBytes: 5 * 1024 * 1024 })
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => first.create(sample({ name: `资产 ${i}` }))))
  assert.equal(new Set(results.map(asset => asset.id)).size, 10)

  const second = createLibrary({ dataDir, maxPreviewBytes: 5 * 1024 * 1024 })
  assert.equal((await second.list()).length, 10)
  const raw = JSON.parse(await readFile(join(dataDir, 'library.json'), 'utf8'))
  assert.equal(raw.version, 1)
  assert.equal(raw.assets.length, 10)
})

test('corrupt library files fail loudly with CORRUPT', async () => {
  const dataDir = await tempDir()
  await writeFile(join(dataDir, 'library.json'), '{not json', 'utf8')
  await rejectsWith(createLibrary({ dataDir, maxPreviewBytes: 5 * 1024 * 1024 }).list(), 'CORRUPT')

  await writeFile(join(dataDir, 'library.json'), JSON.stringify({ version: 2, assets: [] }), 'utf8')
  await rejectsWith(createLibrary({ dataDir, maxPreviewBytes: 5 * 1024 * 1024 }).list(), 'CORRUPT')

  await writeFile(join(dataDir, 'library.json'), JSON.stringify({
    version: 1,
    assets: [{ id: 'a', kind: 'style', name: 'x', prompt: 'y', preview: { file: '../evil.png', mime: 'image/png' } }],
  }), 'utf8')
  await rejectsWith(createLibrary({ dataDir, maxPreviewBytes: 5 * 1024 * 1024 }).list(), 'CORRUPT')
})
