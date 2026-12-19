/**
 * GitHub 仓库读取与同步。
 *
 * 同步时下载 GitHub 的 tar.gz 归档，在归档里找资产清单与预览图，再按
 * `kind + name` 合并进本地美学库。归档来自 codeload.github.com，不依赖
 * raw.githubusercontent.com；只有一个请求，也不需要逐个文件调用 API。
 *
 * 仓库里放一份资产清单（`aesthetic-library.json` / `library.json` /
 * `manifest.json`），可位于根目录或指定子目录。链接配置保存在
 * `<dataDir>/github-source.json`，只记录仓库位置与上次同步摘要，不保存 token。
 *
 * @module dsh-aesthetic-library/github
 */
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { ASSET_KINDS, LibraryError, PREVIEW_TYPES, normalizeFields } from './library.js'

const gunzipAsync = promisify(gunzip)

/** 链接配置文件的名字，放在本地美学库的数据目录里。 */
export const GITHUB_SOURCE_FILE = 'github-source.json'

/** 链接配置的格式版本。 */
export const GITHUB_SOURCE_VERSION = 1

const MANIFEST_NAMES = Object.freeze(['aesthetic-library.json', 'library.json', 'manifest.json'])
const MANIFEST_MAX_BYTES = 8 * 1024 * 1024
const ARCHIVE_MAX_BYTES = 256 * 1024 * 1024
const REQUEST_TIMEOUT_MS = 20_000

/** GitHub 读取或同步失败；带 `code` 供路由与工具返回可诊断的错误。 */
export class GithubError extends LibraryError {
  /**
   * @param {string} message - 面向使用者的说明。
   * @param {string} code - 错误分类。
   */
  constructor(message, code) {
    super(message, code)
    this.name = 'GithubError'
  }
}

/**
 * 只接受 GitHub 的仓库地址（也接受 `owner/repo`）。
 * 支持 `/tree/<ref>/<path>` 与 `/blob/<ref>/<path>`；含 `/` 的分支名请用独立的 ref 参数。
 * @param {unknown} value - 仓库地址或 `owner/repo`。
 * @returns {{owner: string, repo: string, ref: string, path: string}} 解析后的仓库位置。
 */
export function parseGithubRepo(value) {
  let raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '') throw new GithubError('请填写 GitHub 仓库地址', 'INVALID_INPUT')
  if (/^(?:www\.)?github\.com\//i.test(raw)) raw = `https://${raw}`
  let owner = ''
  let repo = ''
  let ref = ''
  let path = ''
  if (/^https?:\/\//i.test(raw)) {
    let url
    try {
      url = new URL(raw)
    } catch {
      throw new GithubError('GitHub 仓库地址无效', 'INVALID_INPUT')
    }
    const host = url.hostname.toLowerCase()
    if (host !== 'github.com' && host !== 'www.github.com') {
      throw new GithubError('只支持 github.com 仓库链接', 'INVALID_INPUT')
    }
    let parts
    try {
      parts = url.pathname.split('/').filter(Boolean).map(part => decodeURIComponent(part))
    } catch {
      throw new GithubError('GitHub 仓库地址编码无效', 'INVALID_INPUT')
    }
    owner = parts[0] ?? ''
    repo = (parts[1] ?? '').replace(/\.git$/i, '')
    if (parts[2] === 'tree' || parts[2] === 'blob') {
      ref = parts[3] ?? ''
      path = parts.slice(4).join('/')
    }
  } else {
    const parts = raw.replace(/\.git$/i, '').split('/').filter(Boolean)
    owner = parts[0] ?? ''
    repo = parts[1] ?? ''
    if (parts[2] === 'tree' || parts[2] === 'blob') {
      ref = parts[3] ?? ''
      path = parts.slice(4).join('/')
    }
  }
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new GithubError('GitHub 仓库地址需要是 https://github.com/owner/repo 或 owner/repo', 'INVALID_INPUT')
  }
  return { owner, repo, ref: cleanRef(ref), path: cleanRepoPath(path) }
}

/**
 * 合并仓库地址里携带的 ref/path 与显式输入。
 * @param {{repo?: unknown, ref?: unknown, path?: unknown}} input - 仓库输入。
 * @returns {{owner: string, repo: string, ref: string, path: string}} 解析后的仓库位置。
 */
export function normalizeGithubSource(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new GithubError('GitHub 仓库参数无效', 'INVALID_INPUT')
  }
  const parsed = parseGithubRepo(input.repo)
  const ref = input.ref === undefined || input.ref === null || String(input.ref).trim() === ''
    ? parsed.ref
    : cleanRef(String(input.ref))
  const path = input.path === undefined || input.path === null || String(input.path).trim() === ''
    ? parsed.path
    : cleanRepoPath(String(input.path))
  return { owner: parsed.owner, repo: parsed.repo, ref, path }
}

/**
 * 从仓库清单里解析资产；无效条目变成 warning 而不是中断整次同步。
 * @param {unknown} manifest - 清单 JSON。
 * @returns {{entries: {fields: object, preview: string | null, index: number}[], warnings: string[]}} 解析结果。
 */
export function parseGithubManifest(manifest) {
  const rawAssets = Array.isArray(manifest)
    ? manifest
    : (manifest !== null && typeof manifest === 'object' && Array.isArray(manifest.assets) ? manifest.assets : null)
  if (rawAssets === null) {
    throw new GithubError('资产清单需要是数组，或包含 assets 数组的对象', 'INVALID_MANIFEST')
  }
  const warnings = []
  const byKey = new Map()
  rawAssets.forEach((raw, index) => {
    const label = `第 ${index + 1} 条`
    try {
      if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new GithubError('不是对象', 'INVALID_INPUT')
      }
      const input = { ...raw }
      if (input.negativePrompt === undefined && input.negative_prompt !== undefined) {
        input.negativePrompt = input.negative_prompt
      }
      if (typeof input.tags === 'string') {
        input.tags = input.tags.split(/[,，]/).map(tag => tag.trim()).filter(Boolean)
      }
      const fields = normalizeFields(input)
      const preview = readPreviewReference(raw.preview)
      if (preview.warning !== undefined) {
        warnings.push(`${label}（${fields.name}）的 ${preview.warning}，已忽略预览图`)
      }
      const key = assetKey(fields)
      if (byKey.has(key)) warnings.push(`${label}（${fields.name}）与前面重复，以最后一条为准`)
      byKey.set(key, { fields, preview: preview.spec, index })
    } catch (error) {
      const name = raw !== null && typeof raw === 'object' && !Array.isArray(raw)
        && typeof raw.name === 'string' && raw.name.trim() !== ''
        ? `（${raw.name.trim()}）`
        : ''
      warnings.push(`${label}${name}无效，已跳过：${error?.message ?? String(error)}`)
    }
  })
  return { entries: [...byKey.values()], warnings }
}

/**
 * 读取仓库清单并返回摘要，不写入本地库。
 * @param {{repo?: unknown, ref?: unknown, path?: unknown}} input - 仓库位置。
 * @param {{token?: string, fetchImpl?: Function, maxPreviewBytes?: number}} [options] - 请求选项。
 * @returns {Promise<object>} 摘要：来源、分类计数、带预览图数量、样例与警告。
 */
export async function inspectGithubRepo(input, options = {}) {
  const resolved = await resolveArchiveManifest(input, options)
  const parsed = parseGithubManifest(resolved.manifest)
  const warnings = [...parsed.warnings]
  const counts = countKinds(parsed.entries)
  let previews = 0
  for (const entry of parsed.entries) {
    if (entry.preview === null) continue
    try {
      const bytes = readPreviewBytes(entry.preview, resolved, options.maxPreviewBytes)
      if (bytes.length === 0) throw new GithubError('预览图是空文件', 'INVALID_PREVIEW')
      previews += 1
    } catch (error) {
      warnings.push(`${entry.fields.name} 的预览图不可用：${error?.message ?? String(error)}`)
    }
  }
  return {
    source: publicSource(resolved.source),
    counts,
    previews,
    sample: parsed.entries.slice(0, 8).map(entry => ({
      kind: entry.fields.kind,
      name: entry.fields.name,
      hasPreview: entry.preview !== null,
    })),
    warnings: warnings.slice(0, 20),
    warningCount: warnings.length,
  }
}

/**
 * 读取仓库清单并把资产合并进本地库。
 * 按 `kind + name` 匹配已有资产；`overwrite` 为 true 时更新，为 false 时跳过。
 * @param {{repo?: unknown, ref?: unknown, path?: unknown}} input - 仓库位置。
 * @param {{library: object, maxPreviewBytes: number, overwrite?: boolean, token?: string, fetchImpl?: Function}} options - 同步选项。
 * @returns {Promise<object>} 同步结果：新增 / 更新 / 跳过数量、本地统计与警告。
 */
export async function syncGithubRepo(input, options = {}) {
  const library = options.library
  if (library === undefined || library === null
    || typeof library.list !== 'function' || typeof library.create !== 'function'
    || typeof library.update !== 'function' || typeof library.setPreview !== 'function'
    || typeof library.counts !== 'function') {
    throw new GithubError('缺少本地美学库实例，无法同步', 'INVALID_INPUT')
  }
  const maxPreviewBytes = options.maxPreviewBytes
  if (!Number.isInteger(maxPreviewBytes) || maxPreviewBytes < 1) {
    throw new GithubError('缺少预览图大小上限，无法同步', 'INVALID_INPUT')
  }
  const overwrite = options.overwrite !== false
  const resolved = await resolveArchiveManifest(input, options)
  const parsed = parseGithubManifest(resolved.manifest)
  const existing = await library.list()
  const existingByKey = new Map(existing.map(asset => [assetKey(asset), asset]))
  const warnings = [...parsed.warnings]
  let added = 0
  let updated = 0
  let skipped = 0
  let previewsSaved = 0
  for (const entry of parsed.entries) {
    const existingAsset = existingByKey.get(assetKey(entry.fields)) ?? null
    if (existingAsset !== null && !overwrite) {
      skipped += 1
      continue
    }
    const asset = existingAsset !== null
      ? await library.update(existingAsset.id, entry.fields)
      : await library.create(entry.fields)
    if (existingAsset !== null) updated += 1
    else added += 1
    if (entry.preview !== null) {
      try {
        const bytes = readPreviewBytes(entry.preview, resolved, maxPreviewBytes)
        const mime = sniffImageMime(bytes)
        if (mime === null) throw new GithubError('不是受支持的预览图（PNG / JPEG / WebP / GIF）', 'INVALID_PREVIEW')
        await library.setPreview(asset.id, `data:${mime};base64,${bytes.toString('base64')}`)
        previewsSaved += 1
      } catch (error) {
        warnings.push(`${entry.fields.name} 的预览图未同步：${error?.message ?? String(error)}`)
      }
    }
  }
  return {
    source: publicSource(resolved.source),
    added,
    updated,
    skipped,
    previewsSaved,
    counts: await library.counts(),
    warnings: warnings.slice(0, 20),
    warningCount: warnings.length,
  }
}

/**
 * 读取已链接的 GitHub 仓库配置；没有配置时返回 null。
 * @param {string} dataDir - 本地美学库数据目录。
 * @returns {Promise<object | null>} 链接配置。
 */
export async function readGithubSource(dataDir) {
  let raw
  try {
    raw = await readFile(sourceFilePath(dataDir), 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw new GithubError(`读取 GitHub 链接配置失败：${error?.message ?? error}`, 'IO_FAILED')
  }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw new GithubError(`${GITHUB_SOURCE_FILE} 不是合法 JSON`, 'CORRUPT')
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)
    || typeof data.url !== 'string' || data.url === ''
    || typeof data.owner !== 'string' || data.owner === ''
    || typeof data.repo !== 'string' || data.repo === '') {
    throw new GithubError(`${GITHUB_SOURCE_FILE} 缺少仓库字段`, 'CORRUPT')
  }
  return data
}

/**
 * 保存已链接的 GitHub 仓库配置；写盘先写临时文件再改名。
 * @param {string} dataDir - 本地美学库数据目录。
 * @param {object} source - 链接配置。
 * @returns {Promise<object>} 写入后的配置。
 */
export async function writeGithubSource(dataDir, source) {
  await mkdir(dataDir, { recursive: true })
  const file = sourceFilePath(dataDir)
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  const payload = JSON.stringify({ version: GITHUB_SOURCE_VERSION, ...source }, null, 2) + '\n'
  try {
    await writeFile(temp, payload, 'utf8')
    await rename(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw new GithubError(`保存 GitHub 链接配置失败：${error?.message ?? error}`, 'IO_FAILED')
  }
  return source
}

/**
 * 解除 GitHub 链接；已同步到本地的资产保留。
 * @param {string} dataDir - 本地美学库数据目录。
 * @returns {Promise<void>} 完成。
 */
export async function clearGithubSource(dataDir) {
  try {
    await unlink(sourceFilePath(dataDir))
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      throw new GithubError(`解除 GitHub 链接失败：${error?.message ?? error}`, 'IO_FAILED')
    }
  }
}

/** @param {string} dataDir - 本地美学库数据目录。 */
function sourceFilePath(dataDir) {
  return join(dataDir, GITHUB_SOURCE_FILE)
}

/** @param {unknown} value - 分支或标签。 */
function cleanRef(value) {
  const ref = typeof value === 'string' ? value.trim() : ''
  if (ref === '') return ''
  if (ref.length > 200 || /[\s?#]/.test(ref)) throw new GithubError('分支 / 标签名无效', 'INVALID_INPUT')
  return ref
}

/** @param {unknown} value - 仓库内相对路径。 */
function cleanRepoPath(value) {
  let path = typeof value === 'string' ? value.trim().replace(/\\/g, '/') : ''
  if (path === '') return ''
  path = path.replace(/^\/+|\/+$/g, '')
  const parts = path.split('/').filter(part => part !== '' && part !== '.')
  if (parts.some(part => part === '..')) throw new GithubError('仓库路径不能包含 ..', 'INVALID_INPUT')
  return parts.join('/')
}

/** @param {string} value - 路径或 ref，保留斜杠但编码每段。 */
function encodePath(value) {
  return String(value).split('/').filter(Boolean).map(encodeURIComponent).join('/')
}

/** @param {string} path - 仓库内路径。 */
function dirnamePosix(path) {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? '' : path.slice(0, slash)
}

/** @param {string} value - 用户填的目录或 `.json` 路径。 */
function manifestPaths(value) {
  if (value.toLowerCase().endsWith('.json')) return [value]
  const prefix = value === '' ? '' : `${value}/`
  return MANIFEST_NAMES.map(name => `${prefix}${name}`)
}

/** @param {object} source - 仓库位置。 */
function publicSource(source) {
  return {
    owner: source.owner,
    repo: source.repo,
    ref: source.ref,
    path: source.path,
    manifestPath: source.manifestPath,
    repoUrl: `https://github.com/${source.owner}/${source.repo}`,
  }
}

/** @param {object[]} entries - 已解析的条目。 */
function countKinds(entries) {
  const counts = { total: entries.length }
  for (const kind of ASSET_KINDS) counts[kind] = 0
  for (const entry of entries) counts[entry.fields.kind] += 1
  return counts
}

/** @param {{kind: string, name: string}} value - 资产字段或资产。 */
function assetKey(value) {
  return `${value.kind}\u0000${value.name}`
}

/** @param {unknown} value - 清单条目里的 preview 字段。 */
function readPreviewReference(value) {
  if (value === undefined || value === null) return { spec: null }
  if (typeof value === 'string') {
    const spec = value.trim()
    return spec === '' ? { spec: null, warning: 'preview 为空' } : { spec }
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const entry = /** @type {Record<string, unknown>} */ (value)
    if (typeof entry.url === 'string' && entry.url.trim() !== '') return { spec: entry.url.trim() }
    if (typeof entry.file === 'string' && entry.file.trim() !== '') {
      const file = entry.file.trim()
      return { spec: file.includes('/') ? file : `previews/${file}` }
    }
  }
  return { spec: null, warning: 'preview 格式无法识别' }
}

/**
 * 下载仓库归档、解压、读取 tar，并返回清单。
 * @param {{repo?: unknown, ref?: unknown, path?: unknown}} input - 仓库位置。
 * @param {{token?: string, fetchImpl?: Function}} options - 请求选项。
 */
async function resolveArchiveManifest(input, options) {
  const source = normalizeGithubSource(input)
  const fetchImpl = requireFetch(options.fetchImpl)
  if (source.ref === '') source.ref = await fetchDefaultBranch(source, options.token, fetchImpl)
  const archiveUrl = `https://codeload.github.com/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.repo)}`
    + `/tar.gz/${encodePath(source.ref)}`
  const response = await request(fetchImpl, archiveUrl, { headers: headersFor(options.token, '*/*') })
  if (!response.ok) {
    throw new GithubError(
      await describeFailure(response, '下载仓库压缩包失败'),
      response.status === 403 || response.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM',
    )
  }
  const archive = await readResponseBytes(response, ARCHIVE_MAX_BYTES, '仓库压缩包')
  let tar
  try {
    tar = await gunzipAsync(archive)
  } catch {
    throw new GithubError('GitHub 仓库压缩包解压失败', 'UPSTREAM')
  }
  const files = readTarFiles(tar)
  for (const candidate of manifestPaths(source.path)) {
    const bytes = files.get(candidate)
    if (bytes === undefined) continue
    if (bytes.length > MANIFEST_MAX_BYTES) {
      throw new GithubError(`资产清单 ${candidate} 超过大小上限`, 'PAYLOAD_TOO_LARGE')
    }
    let manifest
    try {
      manifest = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    } catch {
      throw new GithubError(`资产清单 ${candidate} 不是合法 JSON`, 'INVALID_MANIFEST')
    }
    return {
      source: { ...source, manifestPath: candidate },
      manifest,
      files,
    }
  }
  throw new GithubError('仓库里找不到资产清单（查找 aesthetic-library.json / library.json / manifest.json）', 'MANIFEST_NOT_FOUND')
}

/** @param {{owner: string, repo: string}} source - 仓库位置。 @param {string} token - 可选 token。 @param {Function} fetchImpl - fetch。 */
async function fetchDefaultBranch(source, token, fetchImpl) {
  const url = `https://api.github.com/repos/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.repo)}`
  const response = await request(fetchImpl, url, { headers: headersFor(token, 'application/vnd.github+json') })
  if (!response.ok) {
    throw new GithubError(
      await describeFailure(response, '读取 GitHub 仓库信息失败'),
      response.status === 403 || response.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM',
    )
  }
  let data
  try {
    data = await response.json()
  } catch {
    throw new GithubError('GitHub 仓库信息不是合法 JSON', 'UPSTREAM')
  }
  const branch = data !== null && typeof data === 'object' ? data.default_branch : undefined
  if (typeof branch !== 'string' || branch.trim() === '') throw new GithubError('GitHub 没有返回默认分支', 'UPSTREAM')
  return cleanRef(branch)
}

/** @param {Function | undefined} fetchImpl - 调用方传入或全局 fetch。 */
function requireFetch(fetchImpl) {
  const fn = fetchImpl ?? globalThis.fetch
  if (typeof fn !== 'function') throw new GithubError('当前运行环境没有 fetch，无法访问 GitHub', 'NO_FETCH')
  return fn
}

/** @param {string | undefined} token - 可选 token。 @param {string} accept - Accept 头。 */
function headersFor(token, accept) {
  const headers = { 'user-agent': 'dsh-aesthetic-library', accept }
  if (typeof token === 'string' && token.trim() !== '') headers.authorization = `Bearer ${token.trim()}`
  return headers
}

/**
 * @param {Function} fetchImpl - fetch。
 * @param {string} url - 请求地址。
 * @param {{headers?: Record<string, string>, method?: string}} init - 请求选项。
 * @returns {Promise<Response>} 响应。
 */
async function request(fetchImpl, url, init) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error?.name === 'AbortError') throw new GithubError('请求 GitHub 超时（20 秒）', 'NETWORK')
    const cause = error?.cause?.code ?? ''
    throw new GithubError(`请求 GitHub 失败：${error?.message ?? error}${cause === '' ? '' : `（${cause}）`}`, 'NETWORK')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 把非 2xx 响应转成带 GitHub message 的说明。
 * @param {Response} response - 失败响应。
 * @param {string} label - 动作说明。
 */
async function describeFailure(response, label) {
  let detail = ''
  try {
    const text = await response.text()
    if (text !== '') {
      try {
        const data = JSON.parse(text)
        if (data !== null && typeof data === 'object' && typeof data.message === 'string') detail = data.message
      } catch {
        detail = text.slice(0, 200)
      }
    }
  } catch {
    // 读不到错误体时只保留状态码。
  }
  return `${label}（HTTP ${response.status}）${detail === '' ? '' : `：${detail}`}`
}

/**
 * 有上限地读取响应体。
 * @param {Response} response - 响应。
 * @param {number} maxBytes - 字节上限。
 * @param {string} label - 说明。
 * @returns {Promise<Buffer>} 响应字节。
 */
async function readResponseBytes(response, maxBytes, label) {
  const lengthHeader = response.headers?.get?.('content-length')
  if (typeof lengthHeader === 'string' && lengthHeader !== '') {
    const length = Number(lengthHeader)
    if (Number.isFinite(length) && length > maxBytes) {
      throw new GithubError(`${label}超过大小上限（${maxBytes} 字节）`, 'PAYLOAD_TOO_LARGE')
    }
  }
  if (response.body !== null && response.body !== undefined && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = Buffer.from(value)
        size += chunk.length
        if (size > maxBytes) {
          await reader.cancel().catch(() => {})
          throw new GithubError(`${label}超过大小上限（${maxBytes} 字节）`, 'PAYLOAD_TOO_LARGE')
        }
        chunks.push(chunk)
      }
    } finally {
      try {
        reader.releaseLock()
      } catch {
        // 已经释放或流已关闭。
      }
    }
    return Buffer.concat(chunks)
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length > maxBytes) throw new GithubError(`${label}超过大小上限（${maxBytes} 字节）`, 'PAYLOAD_TOO_LARGE')
  return buffer
}

/** @param {Buffer} bytes - 图片字节。 @returns {string | null} 支持的 MIME。 */
function sniffImageMime(bytes) {
  for (const [mime, spec] of Object.entries(PREVIEW_TYPES)) {
    if (bytes.length < spec.magic.length) continue
    if (!spec.magic.every((value, index) => bytes[index] === value)) continue
    if (spec.tail !== undefined) {
      if (bytes.length < spec.tail.offset + spec.tail.magic.length) continue
      if (!spec.tail.magic.every((value, index) => bytes[spec.tail.offset + index] === value)) continue
    }
    return mime
  }
  return null
}

/**
 * 从归档里取某条资产的预览图字节。
 * @param {string} spec - 清单里的 preview 引用。
 * @param {{source: object, files: Map<string, Buffer>}} resolved - 归档与清单位置。
 * @param {number | undefined} maxPreviewBytes - 预览图字节上限。
 * @returns {Buffer} 预览图字节。
 */
function readPreviewBytes(spec, resolved, maxPreviewBytes) {
  const path = resolvePreviewPath(spec, resolved.source)
  const bytes = resolved.files.get(path)
  if (bytes === undefined) throw new GithubError(`仓库里找不到预览图 ${path}`, 'PREVIEW_MISSING')
  if (typeof maxPreviewBytes === 'number' && Number.isInteger(maxPreviewBytes) && bytes.length > maxPreviewBytes) {
    throw new GithubError(`预览图 ${path} 超过大小上限（${maxPreviewBytes} 字节）`, 'PREVIEW_TOO_LARGE')
  }
  return bytes
}

/**
 * 把清单里的 preview 解析成归档内的仓库相对路径。
 * 只允许仓库相对路径，以及指向同一仓库的 GitHub raw / blob 链接；不访问外部域名。
 * @param {string} spec - 预览图引用。
 * @param {{owner: string, repo: string, ref: string, manifestPath: string}} source - 仓库位置与清单路径。
 * @returns {string} 归档内路径。
 */
function resolvePreviewPath(spec, source) {
  const text = spec.trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    let url
    try {
      url = new URL(text)
    } catch {
      throw new GithubError(`预览图地址无效：${text}`, 'INVALID_PREVIEW')
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new GithubError('预览图地址只允许同一仓库的 GitHub 链接', 'INVALID_PREVIEW')
    }
    let parts
    try {
      parts = url.pathname.split('/').filter(Boolean).map(part => decodeURIComponent(part))
    } catch {
      throw new GithubError(`预览图地址编码无效：${text}`, 'INVALID_PREVIEW')
    }
    const host = url.hostname.toLowerCase()
    if (host !== 'raw.githubusercontent.com' && host !== 'github.com' && host !== 'www.github.com') {
      throw new GithubError('预览图地址只允许同一仓库的 GitHub 链接', 'INVALID_PREVIEW')
    }
    if (parts[0] !== source.owner || parts[1] !== source.repo) {
      throw new GithubError('预览图必须来自同一个 GitHub 仓库', 'INVALID_PREVIEW')
    }
    const rest = host === 'raw.githubusercontent.com'
      ? parts.slice(2)
      : (parts[2] === 'blob' ? parts.slice(3) : [])
    const refParts = source.ref.split('/').filter(Boolean)
    const matched = rest.length >= refParts.length
      && rest.slice(0, refParts.length).join('/') === source.ref
    const fileParts = matched ? rest.slice(refParts.length) : rest.slice(1)
    if (fileParts.length === 0) throw new GithubError(`预览图地址里缺少文件路径：${text}`, 'INVALID_PREVIEW')
    return cleanRepoPath(fileParts.join('/'))
  }
  return cleanRepoRelative(text, dirnamePosix(source.manifestPath))
}

/**
 * @param {string} value - 清单里的相对路径。
 * @param {string} directory - 清单所在目录。
 * @returns {string} 清理后的仓库相对路径。
 */
function cleanRepoRelative(value, directory) {
  const relative = value.replace(/\\/g, '/').replace(/^\/+/, '')
  if (relative === '') throw new GithubError('预览图路径为空', 'INVALID_PREVIEW')
  const combined = directory === '' ? relative : `${directory}/${relative}`
  const parts = []
  for (const part of combined.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (parts.length > 0) parts.pop()
      continue
    }
    parts.push(part)
  }
  if (parts.length === 0) throw new GithubError('预览图路径无效', 'INVALID_PREVIEW')
  return parts.join('/')
}

/**
 * 读取 tar 归档里的普通文件，去掉 GitHub 压缩包的第一层目录。
 * 支持 ustar 前缀、PAX `path` 与 GNU 长文件名。
 * @param {Buffer} tar - 未压缩的 tar。
 * @returns {Map<string, Buffer>} 仓库相对路径 → 文件字节。
 */
function readTarFiles(tar) {
  const files = new Map()
  let offset = 0
  let nextName = ''
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    let allZero = true
    for (let index = 0; index < 512; index += 1) {
      if (header[index] !== 0) {
        allZero = false
        break
      }
    }
    if (allZero) break
    const name = readTarString(header, 0, 100)
    const prefix = readTarString(header, 345, 155)
    const size = parseTarSize(readTarString(header, 124, 12))
    const type = String.fromCharCode(header[156] === 0 ? 0x30 : header[156])
    if (!Number.isFinite(size) || size < 0) throw new GithubError('GitHub 仓库压缩包内容损坏', 'UPSTREAM')
    const dataStart = offset + 512
    const dataEnd = dataStart + size
    if (dataEnd > tar.length) throw new GithubError('GitHub 仓库压缩包内容损坏', 'UPSTREAM')
    const content = tar.subarray(dataStart, dataEnd)
    const padded = Math.ceil(size / 512) * 512
    offset = dataStart + padded
    const headerName = prefix === '' ? name : `${prefix}/${name}`
    if (type === 'x') {
      const paxPath = parsePaxPath(content)
      if (paxPath !== '') nextName = paxPath
      continue
    }
    if (type === 'L') {
      nextName = content.toString('utf8').replace(/\0+$/, '')
      continue
    }
    if (type === 'g' || type === 'K') continue
    const fullName = nextName === '' ? headerName : nextName
    nextName = ''
    if (type !== '0' && type !== '\0') continue
    const normalized = fullName.replace(/^\.\//, '').replace(/^\/+/, '')
    const slash = normalized.indexOf('/')
    const relative = slash === -1 ? normalized : normalized.slice(slash + 1)
    if (relative === '' || relative.endsWith('/')) continue
    files.set(relative, content)
  }
  return files
}

/** @param {Buffer} header - tar 头。 @param {number} offset - 起点。 @param {number} length - 长度。 */
function readTarString(header, offset, length) {
  const bytes = header.subarray(offset, offset + length)
  const zero = bytes.indexOf(0)
  return (zero === -1 ? bytes : bytes.subarray(0, zero)).toString('utf8').trim()
}

/** @param {string} text - tar 的八进制大小字段。 */
function parseTarSize(text) {
  if (text === '') return 0
  if (!/^[0-7]+$/.test(text)) return Number.NaN
  return Number.parseInt(text, 8)
}

/** @param {Buffer} content - PAX 扩展头内容。 @returns {string} path 值。 */
function parsePaxPath(content) {
  let offset = 0
  while (offset < content.length) {
    const space = content.indexOf(0x20, offset)
    if (space === -1) break
    const length = Number(content.subarray(offset, space).toString('ascii').trim())
    if (!Number.isInteger(length) || length <= 0 || offset + length > content.length) break
    const record = content.subarray(space + 1, offset + length)
    const equals = record.indexOf(0x3d)
    if (equals !== -1) {
      const key = record.subarray(0, equals).toString('utf8')
      if (key === 'path') return record.subarray(equals + 1).toString('utf8').replace(/\n$/, '')
    }
    offset += length
  }
  return ''
}
