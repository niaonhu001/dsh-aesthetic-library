/**
 * dsh-aesthetic-library：美学库宿主半边。
 *
 * 三件事：
 * 1. 管理路由 `/dsh-aesthetic-library/*`：给侧边栏面板做增删改查与预览图读写。
 * 2. 模型工具 `aesthetic_library`：设计任务前检索资产，取提示词并把预览图作为图片返回。
 * 3. 系统提示词段落：提醒模型在任何设计相关任务开工前先查美学库。
 *
 * 数据落在 `<DSH_HOME>/aesthetic-library/`（可在 cordis 配置里用 dataDir 改）。
 *
 * @module dsh-aesthetic-library
 */
import { homedir } from 'node:os'
import { join } from 'node:path'
import { ASSET_KINDS, LibraryError, createLibrary } from './lib/library.js'
import {
  clearGithubSource,
  inspectGithubRepo,
  readGithubSource,
  syncGithubRepo,
  writeGithubSource,
} from './lib/github.js'

export const name = 'aesthetic-library'

/** 需要工具注册表；webServer / systemPrompt 走可选注入，缺了也照常工作。 */
export const inject = ['tools']

/** 面板与模型提示共用的路由前缀（管理界面按这个路径请求）。 */
const ROUTE_PREFIX = '/dsh-aesthetic-library'

const DEFAULTS = Object.freeze({
  maxPreviewBytes: 5 * 1024 * 1024,
  maxToolImages: 4,
  githubTokenEnv: 'GITHUB_TOKEN',
})

const TOOL_LIMIT_DEFAULT = 20
const TOOL_LIMIT_MAX = 50

/** 资产类别在模型文本里的中文名。 */
const KIND_NAMES = Object.freeze({
  character: '角色形象',
  style: '美学风格',
  theme: '配色主题',
  animation: '动画风格',
})

const SYSTEM_PROMPT_TEXT = [
  '## 美学库（aesthetic_library）',
  '做任何设计、视觉、排版、插画、角色、配色、海报、PPT 或视频画面相关的工作前，先用 `aesthetic_library` 工具查询用户的美学库（角色形象 / 美学风格 / 配色主题 / 动画风格）。',
  '库里有匹配条目时，以其中的生成提示词、配色与预览图作为风格依据，在产物里落实它们，不要另起一套风格；需要预览图时用 action="get" 取。',
  '库为空或没有匹配项时如实说明，按常规完成，不要编造资产。',
].join('\n')

/**
 * 解析并校验插件配置，缺省项在这里一次补齐。
 * @param {Record<string, unknown>} [raw] - cordis.patch.yml 里的 config。
 * @returns {{dataDir: string, maxPreviewBytes: number, maxToolImages: number, githubTokenEnv: string}} 生效配置。
 */
export function resolveConfig(raw = {}) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  const rawDir = input.dataDir
  let dataDir
  if (rawDir === undefined || rawDir === null || rawDir === '') {
    dataDir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'aesthetic-library')
  } else if (typeof rawDir === 'string') {
    dataDir = rawDir.trim()
    if (dataDir === '') throw new Error('aesthetic-library: dataDir 不能是空字符串')
  } else {
    throw new Error('aesthetic-library: dataDir 必须是字符串或 null')
  }
  const maxPreviewBytes = readInteger(input.maxPreviewBytes, DEFAULTS.maxPreviewBytes, 'maxPreviewBytes', 1024, 50 * 1024 * 1024)
  const maxToolImages = readInteger(input.maxToolImages, DEFAULTS.maxToolImages, 'maxToolImages', 0, 16)
  const githubTokenEnv = readString(input.githubTokenEnv, DEFAULTS.githubTokenEnv, 'githubTokenEnv')
  return { dataDir, maxPreviewBytes, maxToolImages, githubTokenEnv }
}

/**
 * 读取非空字符串配置项。
 * @param {unknown} value - 配置值。
 * @param {string} fallback - 缺省值。
 * @param {string} field - 字段名。
 * @returns {string} 生效值。
 */
function readString(value, fallback, field) {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') throw new Error(`aesthetic-library: ${field} 必须是字符串`)
  const text = value.trim()
  if (text === '') throw new Error(`aesthetic-library: ${field} 不能是空字符串`)
  return text
}

/**
 * 读取有界的整数配置项。
 * @param {unknown} value - 配置值。
 * @param {number} fallback - 缺省值。
 * @param {string} field - 字段名。
 * @param {number} min - 下限。
 * @param {number} max - 上限。
 * @returns {number} 生效值。
 */
function readInteger(value, fallback, field, min, max) {
  if (value === undefined || value === null) return fallback
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`aesthetic-library: ${field} 必须是 ${min}–${max} 之间的整数`)
  }
  return value
}

/**
 * 按宿主惯例取一个可选服务；服务缺席时返回 undefined。
 * @param {object} ctx - 插件上下文。
 * @param {string} key - 服务名。
 * @returns {any} 服务实例或 undefined。
 */
function service(ctx, key) {
  if (typeof ctx?.get === 'function') {
    try {
      return ctx.get(key)
    } catch {
      // 服务没挂载（纯 CLI 部署等）：交给调用方降级。
    }
  }
  return ctx?.[key]
}

/**
 * 写 JSON 响应。
 * @param {import('node:http').ServerResponse} res - 响应对象。
 * @param {number} status - HTTP 状态码。
 * @param {object} payload - 响应体。
 * @returns {void}
 */
function respondJson(res, status, payload) {
  if (res.headersSent || res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

/**
 * 读取 JSON 请求体并限制大小。
 * @param {import('node:http').IncomingMessage} req - 请求对象。
 * @param {number} maxBytes - 请求体字节上限。
 * @returns {Promise<unknown>} 解析后的 JSON。
 */
function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > maxBytes) {
        settled = true
        reject(new LibraryError('请求体过大', 'PAYLOAD_TOO_LARGE'))
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new LibraryError('请求体不是合法 JSON', 'INVALID_INPUT'))
      }
    })
    req.on('error', (error) => {
      if (settled) return
      settled = true
      reject(error)
    })
  })
}

/**
 * 把库错误映射成 HTTP 状态码。
 * @param {unknown} error - 捕获到的错误。
 * @returns {number} HTTP 状态码。
 */
function statusOf(error) {
  if (!(error instanceof LibraryError)) return 500
  if (error.code === 'NOT_FOUND' || error.code === 'PREVIEW_MISSING' || error.code === 'MANIFEST_NOT_FOUND') return 404
  if (error.code === 'PAYLOAD_TOO_LARGE' || error.code === 'PREVIEW_TOO_LARGE') return 413
  if (error.code === 'RATE_LIMITED') return 429
  if (error.code === 'UPSTREAM' || error.code === 'NETWORK' || error.code === 'NO_FETCH') return 502
  if (error.code === 'CORRUPT' || error.code === 'IO_FAILED') return 500
  return 400
}

/**
 * 读取 GitHub token：DSH 凭据库 → 同名环境变量；没有配置时返回空串。
 * @param {object} ctx - 插件上下文。
 * @param {{githubTokenEnv?: string}} settings - 生效配置。
 * @returns {Promise<string>} token 或空串。
 */
async function resolveGithubToken(ctx, settings) {
  const envName = typeof settings.githubTokenEnv === 'string' && settings.githubTokenEnv !== ''
    ? settings.githubTokenEnv
    : DEFAULTS.githubTokenEnv
  const credentials = service(ctx, 'credentials')
  if (credentials && typeof credentials.resolve === 'function') {
    try {
      const hit = await credentials.resolve(envName)
      if (hit && typeof hit.value === 'string' && hit.value.trim() !== '') return hit.value.trim()
    } catch {
      // 凭据服务读不到时退回环境变量。
    }
  }
  const ambient = process.env[envName]
  return typeof ambient === 'string' ? ambient.trim() : ''
}

/**
 * 记住最近使用的 GitHub 仓库；同一仓库保留之前的同步摘要。
 * @param {string} dataDir - 本地美学库数据目录。
 * @param {object} source - 仓库摘要里的 source。
 * @param {object} patch - 本次写入的字段（检查时间或同步摘要）。
 * @returns {Promise<object>} 写入的链接配置。
 */
async function rememberGithubSource(dataDir, source, patch) {
  let previous = null
  try {
    previous = await readGithubSource(dataDir)
  } catch {
    previous = null
  }
  const same = previous !== null
    && previous.owner === source.owner && previous.repo === source.repo
    && previous.ref === source.ref && previous.path === source.path
  const record = {
    url: source.repoUrl,
    owner: source.owner,
    repo: source.repo,
    ref: source.ref,
    path: source.path,
    manifestPath: source.manifestPath,
    ...(same ? {
      lastInspectAt: previous.lastInspectAt,
      lastSyncAt: previous.lastSyncAt,
      lastSummary: previous.lastSummary,
    } : {}),
    ...patch,
  }
  await writeGithubSource(dataDir, record)
  return record
}

/**
 * 取本地库数据目录：优先配置，缺省用库实例自己的目录（测试与旧调用兼容）。
 * @param {object} library - 美学库实例。
 * @param {{dataDir?: string}} settings - 生效配置。
 * @returns {string} 数据目录。
 */
function resolveLibraryDataDir(library, settings) {
  const dataDir = typeof settings?.dataDir === 'string' && settings.dataDir !== ''
    ? settings.dataDir
    : (library !== null && library !== undefined && typeof library.dataDir === 'string' ? library.dataDir : '')
  if (dataDir === '') throw new LibraryError('无法确定美学库数据目录', 'INVALID_INPUT')
  return dataDir
}

/**
 * GitHub 检查 / 同步的共同入口：UI 与模型工具走同一条路径。
 * @param {object} ctx - 插件上下文。
 * @param {{dataDir?: string, maxPreviewBytes: number, githubTokenEnv?: string}} settings - 生效配置。
 * @param {object} library - 美学库实例。
 * @param {object} body - 请求参数（repo / ref / path / overwrite）。
 * @param {{fetchImpl?: Function}} [options] - 测试注入。
 * @param {'inspect' | 'sync'} mode - 检查或同步。
 * @returns {Promise<object>} 操作结果。
 */
async function githubOperation(ctx, settings, library, body, options = {}, mode) {
  const dataDir = resolveLibraryDataDir(library, settings)
  const saved = await readGithubSource(dataDir)
  const input = body !== null && typeof body === 'object' ? body : {}
  const requestedRepo = typeof input.repo === 'string' ? input.repo.trim() : ''
  const repo = requestedRepo !== ''
    ? requestedRepo
    : (saved !== null && typeof saved.url === 'string' ? saved.url : '')
  if (repo === '') throw new LibraryError('请填写 GitHub 仓库地址', 'INVALID_INPUT')
  const useSaved = requestedRepo === '' && saved !== null
  const ref = typeof input.ref === 'string' && input.ref.trim() !== ''
    ? input.ref
    : (useSaved ? saved.ref ?? '' : '')
  const path = typeof input.path === 'string' && input.path.trim() !== ''
    ? input.path
    : (useSaved ? saved.path ?? '' : '')
  const token = await resolveGithubToken(ctx, settings)
  const fetchImpl = options !== null && typeof options === 'object' ? options.fetchImpl : undefined
  const sourceInput = { repo, ref, path }
  const now = new Date().toISOString()
  if (mode === 'inspect') {
    const result = await inspectGithubRepo(sourceInput, { token, fetchImpl, maxPreviewBytes: settings.maxPreviewBytes })
    await rememberGithubSource(dataDir, result.source, { lastInspectAt: now })
    return result
  }
  const result = await syncGithubRepo(sourceInput, {
    library,
    overwrite: input.overwrite !== false,
    maxPreviewBytes: settings.maxPreviewBytes,
    token,
    fetchImpl,
  })
  await rememberGithubSource(dataDir, result.source, {
    lastSyncAt: now,
    lastSummary: {
      added: result.added,
      updated: result.updated,
      skipped: result.skipped,
      total: result.counts.total,
    },
  })
  return result
}

/**
 * 处理 `/dsh-aesthetic-library/api` 上的管理操作。
 * @param {object} library - createLibrary 返回的库实例。
 * @param {{maxPreviewBytes: number, githubTokenEnv?: string}} settings - 生效配置。
 * @param {import('node:http').IncomingMessage} req - 请求对象。
 * @param {import('node:http').ServerResponse} res - 响应对象。
 * @param {{ctx?: object, fetchImpl?: Function}} [options] - 请求上下文与测试注入。
 * @returns {Promise<void>} 响应写完返回。
 */
async function handleApi(library, settings, req, res, options = {}) {
  if (req.method !== 'POST') {
    respondJson(res, 405, { ok: false, error: '只接受 POST 请求' })
    return
  }
  const bodyCap = Math.ceil(settings.maxPreviewBytes * 4 / 3) + 256 * 1024
  let body
  try {
    body = await readJsonBody(req, bodyCap)
  } catch (error) {
    respondJson(res, statusOf(error), { ok: false, error: error?.message ?? String(error), code: error instanceof LibraryError ? error.code : undefined })
    return
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    respondJson(res, 400, { ok: false, error: '请求体必须是 JSON 对象' })
    return
  }
  const action = body.action
  try {
    let value
    switch (action) {
      case 'list': {
        const assets = await library.list({ kind: body.kind, query: body.query })
        const counts = await library.counts()
        value = { assets, counts }
        break
      }
      case 'get': {
        const asset = await library.get(body.id)
        if (asset === null) throw new LibraryError('资产不存在', 'NOT_FOUND')
        value = asset
        break
      }
      case 'create':
        value = await library.create(body.asset)
        break
      case 'update':
        value = await library.update(body.id, body.asset)
        break
      case 'delete':
        value = await library.remove(body.id)
        break
      case 'setPreview':
        value = await library.setPreview(body.id, body.dataUrl)
        break
      case 'removePreview':
        value = await library.removePreview(body.id)
        break
      case 'githubSource':
        value = await readGithubSource(resolveLibraryDataDir(library, settings))
        break
      case 'githubUnlink':
        await clearGithubSource(resolveLibraryDataDir(library, settings))
        value = null
        break
      case 'githubInspect':
        value = await githubOperation(options.ctx, settings, library, body, options, 'inspect')
        break
      case 'githubSync':
        value = await githubOperation(options.ctx, settings, library, body, options, 'sync')
        break
      default:
        respondJson(res, 400, { ok: false, error: `未知操作：${String(action)}` })
        return
    }
    respondJson(res, 200, { ok: true, value })
  } catch (error) {
    if (!(error instanceof LibraryError)) console.error('[dsh-aesthetic-library] 管理操作失败:', error)
    respondJson(res, statusOf(error), {
      ok: false,
      error: error?.message ?? String(error),
      code: error instanceof LibraryError ? error.code : undefined,
    })
  }
}

/**
 * 处理预览图读取。
 * @param {object} library - 库实例。
 * @param {import('node:http').IncomingMessage} req - 请求对象。
 * @param {import('node:http').ServerResponse} res - 响应对象。
 * @param {string} rawId - 路径里的资产 id（已含 URL 编码）。
 * @returns {Promise<void>} 响应写完返回。
 */
async function handlePreview(library, req, res, rawId) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    respondJson(res, 405, { ok: false, error: '只接受 GET 请求' })
    return
  }
  let id
  try {
    id = decodeURIComponent(rawId)
  } catch {
    respondJson(res, 400, { ok: false, error: '资产 id 编码无效' })
    return
  }
  try {
    const preview = await library.readPreview(id)
    res.writeHead(200, {
      'content-type': preview.mime,
      'content-length': preview.bytes.length,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : preview.bytes)
  } catch (error) {
    if (!(error instanceof LibraryError)) console.error('[dsh-aesthetic-library] 读取预览图失败:', error)
    respondJson(res, statusOf(error), { ok: false, error: error?.message ?? String(error) })
  }
}

/**
 * 注册路由的统一入口。
 * @param {object} library - 库实例。
 * @param {{maxPreviewBytes: number, githubTokenEnv?: string}} settings - 生效配置。
 * @param {import('node:http').IncomingMessage} req - 请求对象。
 * @param {import('node:http').ServerResponse} res - 响应对象。
 * @param {{ctx?: object, fetchImpl?: Function}} [options] - 请求上下文与测试注入。
 * @returns {Promise<void>} 响应写完返回。
 */
export async function handleRoute(library, settings, req, res, options = {}) {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
  if (pathname === `${ROUTE_PREFIX}/api`) {
    await handleApi(library, settings, req, res, options)
    return
  }
  const previewPrefix = `${ROUTE_PREFIX}/preview/`
  if (pathname.startsWith(previewPrefix)) {
    await handlePreview(library, req, res, pathname.slice(previewPrefix.length))
    return
  }
  respondJson(res, 404, { ok: false, error: '接口不存在' })
}

/**
 * 注册面板使用的 HTTP 路由。
 * @param {object} ctx - 插件上下文。
 * @param {object} library - 库实例。
 * @param {{maxPreviewBytes: number}} settings - 生效配置。
 * @returns {void}
 */
function registerRoutes(ctx, library, settings) {
  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: (req, res) => handleRoute(library, settings, req, res, { ctx }),
    }))
  })
}

/**
 * 系统提示词段落：设计任务前先查美学库。
 * @param {object} ctx - 插件上下文。
 * @returns {void}
 */
function registerGuidance(ctx) {
  ctx.inject(['systemPrompt'], (scope) => {
    scope.effect(() => scope.systemPrompt.section({
      name: 'aesthetic-library',
      order: scope.systemPrompt.getSectionOrder('TOOL_COMPUTER_USE') + 10,
      text: SYSTEM_PROMPT_TEXT,
    }))
  })
}

/**
 * 列出资产时写给模型的文本。
 * @param {object[]} shown - 本次命中并展示的资产。
 * @param {number} matched - 命中总数。
 * @param {Record<string, number>} counts - 全库统计（各 kind 与 total）。
 * @returns {string} 模型可读文本。
 */
function renderListText(shown, matched, counts) {
  if (counts.total === 0) {
    return '美学库目前是空的。请如实告知用户可在「美学库」面板添加资产；不要编造资产或风格。'
  }
  const kindNames = KIND_NAMES
  const lines = [
    `美学库共 ${counts.total} 条：角色形象 ${counts.character} / 美学风格 ${counts.style} / 配色主题 ${counts.theme} / 动画风格 ${counts.animation}。`
      + `本次命中 ${matched} 条${matched > shown.length ? `，列出前 ${shown.length} 条` : ''}。`,
  ]
  for (const asset of shown) {
    lines.push(`- ${asset.id} [${kindNames[asset.kind] ?? asset.kind}] ${asset.name}${asset.preview ? ' [有预览图]' : ' [无预览图]'}`)
    if (asset.tags.length > 0) lines.push(`  标签：${asset.tags.join('、')}`)
    if (asset.description !== '') lines.push(`  说明：${asset.description}`)
  }
  if (shown.length === 0) lines.push('（没有匹配项；可以换关键词或去掉 kind 再查。）')
  lines.push('需要完整生成提示词时，用 action="get" 并传 id。')
  return lines.join('\n')
}

/**
 * 取完整资产时写给模型的文本。
 * @param {object[]} found - 找到的资产。
 * @param {Map<string, string>} previewPaths - 资产 id → 预览图本地路径。
 * @param {string[]} missing - 不存在的 id。
 * @returns {string} 模型可读文本。
 */
function renderGetText(found, previewPaths, missing) {
  const kindNames = KIND_NAMES
  const lines = []
  for (const id of missing) lines.push(`- ${id}：不存在`)
  for (const asset of found) {
    lines.push(`## [${asset.id}] [${kindNames[asset.kind] ?? asset.kind}] ${asset.name}`)
    if (asset.description !== '') lines.push(`说明：${asset.description}`)
    lines.push(`生成提示词：\n${asset.prompt}`)
    if (asset.negativePrompt !== '') lines.push(`负面提示词：\n${asset.negativePrompt}`)
    if (asset.tags.length > 0) lines.push(`标签：${asset.tags.join('、')}`)
    const previewPath = previewPaths.get(asset.id)
    if (previewPath !== undefined) lines.push(`预览图文件：${previewPath}`)
    lines.push('')
  }
  if (found.length > 0) {
    lines.push('以上提示词、负面提示词与预览图是用户确认过的风格依据，请直接落实在产物中。')
  } else if (missing.length === 0) {
    lines.push('没有可返回的资产；请先用 action="list" 查看库里有哪些条目。')
  }
  return lines.join('\n')
}

/**
 * 把 GitHub 检查 / 同步结果写给模型。
 * @param {object} result - githubOperation 的返回值。
 * @param {boolean} synced - 是否是同步结果。
 * @returns {string} 模型可读文本。
 */
function renderGithubText(result, synced) {
  const source = result.source
  const kindNames = KIND_NAMES
  const lines = []
  if (synced) {
    lines.push(`GitHub 仓库同步完成：${source.owner}/${source.repo}@${source.ref}（清单 ${source.manifestPath}）。`)
    lines.push(`新增 ${result.added} 条，更新 ${result.updated} 条，跳过 ${result.skipped} 条，写入预览图 ${result.previewsSaved} 张。`)
    lines.push(`本地美学库现有 ${result.counts.total} 条：角色形象 ${result.counts.character} / 美学风格 ${result.counts.style} / 配色主题 ${result.counts.theme} / 动画风格 ${result.counts.animation}。`)
  } else {
    const counts = result.counts
    lines.push(`GitHub 仓库：${source.owner}/${source.repo}@${source.ref}（清单 ${source.manifestPath}）。`)
    lines.push(`发现 ${counts.total} 条可同步资产：角色形象 ${counts.character} / 美学风格 ${counts.style} / 配色主题 ${counts.theme} / 动画风格 ${counts.animation}；其中 ${result.previews} 条带可用的预览图引用。`)
    if (Array.isArray(result.sample) && result.sample.length > 0) {
      lines.push(`部分资产：${result.sample.map(item => `${kindNames[item.kind] ?? item.kind}「${item.name}」`).join('、')}`)
    }
    lines.push('要写入本地库，使用 action="githubSync"（可用 overwrite=false 跳过同名资产）。')
  }
  if (result.warningCount > 0 && Array.isArray(result.warnings) && result.warnings.length > 0) {
    lines.push(`提示（共 ${result.warningCount} 条）：`)
    for (const warning of result.warnings.slice(0, 8)) lines.push(`- ${warning}`)
  }
  return lines.join('\n')
}

/**
 * 注册模型工具：`aesthetic_library`。
 * @param {object} ctx - 插件上下文。
 * @param {object} library - 库实例。
 * @param {{maxToolImages: number, maxPreviewBytes: number, githubTokenEnv?: string}} settings - 生效配置。
 * @returns {void}
 */
function registerTool(ctx, library, settings) {
  ctx.effect(() => ctx.tools.register({
    name: 'aesthetic_library',
    description: '查询用户的美学库（角色形象 / 美学风格 / 配色主题 / 动画风格），获取可复用的风格指导。'
      + '进行任何设计相关任务前先调用：生图/绘图、UI 与网页、海报与排版、PPT、视频画面、角色设定、配色与品牌视觉。'
      + 'list：按 kind / query 检索，返回条目摘要；get：按 id 或 ids 取完整生成提示词、负面提示词、标签，并把预览图作为图片返回。'
      + 'githubInspect：读取用户指定的 GitHub 仓库清单并报告可同步的资产；githubSync：把该仓库的资产合并进本地库（repo 省略时使用已链接仓库）。'
      + '命中时把库中资产的提示词、配色与视觉语言落实在产物里，不要另起一套风格；库为空或没命中就如实说明，不要编造资产。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'get', 'githubInspect', 'githubSync'],
          description: 'list 检索资产；get 取完整提示词与预览图；githubInspect 检查 GitHub 仓库；githubSync 把仓库资产合并进本地库',
        },
        kind: { type: 'string', enum: [...ASSET_KINDS], description: '类别过滤：character 角色形象 / style 美学风格 / theme 配色主题 / animation 动画风格' },
        query: { type: 'string', description: '按名称、说明、提示词与标签检索的关键词' },
        id: { type: 'string', description: 'get 时取单条资产的 id' },
        ids: { type: 'array', items: { type: 'string' }, description: 'get 时一次取多条资产的 id' },
        limit: { type: 'integer', description: `list 最多列出多少条，默认 ${TOOL_LIMIT_DEFAULT}，上限 ${TOOL_LIMIT_MAX}` },
        repo: { type: 'string', description: 'GitHub 仓库：https://github.com/owner/repo 或 owner/repo（githubInspect / githubSync）' },
        ref: { type: 'string', description: 'GitHub 分支 / 标签 / commit；省略时用默认分支或已链接仓库的设置' },
        path: { type: 'string', description: '仓库内的清单目录或 .json 路径；省略时查找 aesthetic-library.json / library.json / manifest.json' },
        overwrite: { type: 'boolean', description: 'githubSync 时是否覆盖类别和名称都相同的本地资产，默认 true' },
      },
      required: ['action'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          assets: { type: 'array', items: { type: 'object' } },
          images: { type: 'array', items: { type: 'object' } },
        },
        required: ['text', 'assets', 'images'],
      },
      render: (_args, value) => [
        { type: 'text', text: value.text },
        ...(Array.isArray(value.images) ? value.images : []).map(attachment => ({ type: 'image', attachment })),
      ],
    },
    timeoutMs: 180000,
    async execute(args, exec) {
      if (args.action === 'githubInspect' || args.action === 'githubSync') {
        const synced = args.action === 'githubSync'
        const result = await githubOperation(ctx, settings, library, args, {}, synced ? 'sync' : 'inspect')
        return { text: renderGithubText(result, synced), assets: [], images: [] }
      }
      if (args.action === 'list') {
        const all = await library.list({ kind: args.kind, query: args.query })
        const counts = await library.counts()
        const limit = Number.isInteger(args.limit) ? Math.min(Math.max(args.limit, 1), TOOL_LIMIT_MAX) : TOOL_LIMIT_DEFAULT
        const shown = all.slice(0, limit)
        return { text: renderListText(shown, all.length, counts), assets: shown, images: [] }
      }
      if (args.action === 'get') {
        const rawIds = Array.isArray(args.ids) ? args.ids : (typeof args.id === 'string' && args.id !== '' ? [args.id] : [])
        const ids = [...new Set(rawIds.map(id => String(id).trim()).filter(id => id !== ''))]
        if (ids.length === 0) throw new Error('aesthetic_library get 需要 id 或 ids')
        const found = []
        const missing = []
        const previewPaths = new Map()
        const toAttach = []
        for (const id of ids) {
          exec?.signal?.throwIfAborted?.()
          const asset = await library.get(id)
          if (asset === null) {
            missing.push(id)
            continue
          }
          found.push(asset)
          if (asset.preview !== null) {
            const info = await library.readPreview(id)
            previewPaths.set(id, info.path)
            toAttach.push(info)
          }
        }
        const images = []
        if (settings.maxToolImages > 0 && toAttach.length > 0) {
          const attachments = service(ctx, 'attachments')
          const limit = attachments?.imageLimits?.maxImagesPerMessage
          const cap = typeof limit === 'number' ? Math.min(settings.maxToolImages, limit) : settings.maxToolImages
          if (attachments !== undefined && cap > 0) {
            const allowed = new Set(attachments.imageLimits?.mediaTypes ?? [])
            const accepted = toAttach.filter(info => allowed.size === 0 || allowed.has(info.mime)).slice(0, cap)
            if (accepted.length > 0) {
              try {
                const refs = await attachments.saveImages(accepted.map(info => ({
                  data: info.bytes,
                  mediaType: info.mime,
                  name: info.file,
                })))
                images.push(...refs)
              } catch (error) {
                // 附件服务拒绝时仍返回提示词与本地路径，模型可改用 read_image 读取。
                console.warn('[dsh-aesthetic-library] 预览图未能作为附件返回:', error)
              }
            }
          }
        }
        return {
          text: renderGetText(found, previewPaths, missing),
          assets: found,
          images,
        }
      }
      throw new Error('aesthetic_library 的 action 必须是 list、get、githubInspect 或 githubSync')
    },
  }))
}

/**
 * 插件入口。
 * @param {object} ctx - 装配期上下文。
 * @param {Record<string, unknown>} [config] - cordis.patch.yml 里的 config。
 * @returns {void}
 */
export function apply(ctx, config = {}) {
  const settings = resolveConfig(config)
  const library = createLibrary({ dataDir: settings.dataDir, maxPreviewBytes: settings.maxPreviewBytes })
  registerRoutes(ctx, library, settings)
  registerGuidance(ctx)
  registerTool(ctx, library, settings)
}

export const __test = { resolveConfig, SYSTEM_PROMPT_TEXT }
