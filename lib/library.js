/**
 * 美学库的持久化存储。
 *
 * 布局：`<dataDir>/library.json` 存资产元数据，`<dataDir>/previews/<id>.<ext>` 存预览图。
 * 写操作全部串行执行，落盘先写临时文件再改名，避免写到一半留下半个 JSON。
 * 读操作等待排队的写操作完成后返回，因此同一进程内不会读到旧快照。
 *
 * @module dsh-aesthetic-library/library
 */
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

/** 四类资产：角色形象 / 美学风格 / 配色主题 / 动画风格。 */
export const ASSET_KINDS = Object.freeze(['character', 'style', 'theme', 'animation'])

/** 文本字段长度上限。 */
export const ASSET_LIMITS = Object.freeze({
  name: 80,
  description: 2000,
  prompt: 8000,
  negativePrompt: 4000,
  tags: 20,
  tag: 32,
})

/** 允许的预览图类型与文件签名。 */
export const PREVIEW_TYPES = Object.freeze({
  'image/png': { ext: '.png', magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  'image/jpeg': { ext: '.jpg', magic: [0xff, 0xd8, 0xff] },
  'image/gif': { ext: '.gif', magic: [0x47, 0x49, 0x46, 0x38] },
  'image/webp': {
    ext: '.webp',
    magic: [0x52, 0x49, 0x46, 0x46],
    tail: { offset: 8, magic: [0x57, 0x45, 0x42, 0x50] },
  },
})

const PREVIEW_FILE = /^[a-zA-Z0-9-]+\.(png|jpg|gif|webp)$/

/** 带错误码的库操作失败；`code` 供路由与工具映射成明确的状态。 */
export class LibraryError extends Error {
  /**
   * @param {string} message - 面向使用者的说明。
   * @param {string} code - 错误分类（INVALID_INPUT / NOT_FOUND / CORRUPT 等）。
   */
  constructor(message, code) {
    super(message)
    this.name = 'LibraryError'
    this.code = code
  }
}

/**
 * 把一次输入切成资产字段并校验。
 * @param {object} input - 待校验的字段。
 * @param {object} base - 更新时用于补全缺省字段的现有资产。
 * @returns {{kind: string, name: string, description: string, prompt: string, negativePrompt: string, tags: string[]}} 规范化后的字段。
 */
export function normalizeFields(input, base = {}) {
  const read = (key) => (input !== null && typeof input === 'object' && Object.prototype.hasOwnProperty.call(input, key)
    ? input[key]
    : base[key])
  const kind = read('kind')
  if (typeof kind !== 'string' || !ASSET_KINDS.includes(kind)) {
    throw new LibraryError(`资产类型必须是 ${ASSET_KINDS.join(' / ')} 之一`, 'INVALID_INPUT')
  }
  return {
    kind,
    name: requiredText(read('name'), '名称', ASSET_LIMITS.name),
    description: optionalText(read('description'), '描述', ASSET_LIMITS.description),
    prompt: requiredText(read('prompt'), '生成提示词', ASSET_LIMITS.prompt),
    negativePrompt: optionalText(read('negativePrompt'), '负面提示词', ASSET_LIMITS.negativePrompt),
    tags: normalizeTags(read('tags')),
  }
}

/**
 * 校验必填文本字段。
 * @param {unknown} value - 输入值。
 * @param {string} label - 字段名。
 * @param {number} max - 最大字符数。
 * @returns {string} 去空白后的文本。
 */
function requiredText(value, label, max) {
  if (typeof value !== 'string') throw new LibraryError(`${label} 必须是字符串`, 'INVALID_INPUT')
  const text = value.trim()
  if (text === '') throw new LibraryError(`${label} 不能为空`, 'INVALID_INPUT')
  if (text.length > max) throw new LibraryError(`${label} 不能超过 ${max} 个字符`, 'INVALID_INPUT')
  return text
}

/**
 * 校验可选文本字段；缺省视为空串。
 * @param {unknown} value - 输入值。
 * @param {string} label - 字段名。
 * @param {number} max - 最大字符数。
 * @returns {string} 去空白后的文本。
 */
function optionalText(value, label, max) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new LibraryError(`${label} 必须是字符串`, 'INVALID_INPUT')
  const text = value.trim()
  if (text.length > max) throw new LibraryError(`${label} 不能超过 ${max} 个字符`, 'INVALID_INPUT')
  return text
}

/**
 * 校验标签数组：去空白、去重、限量。
 * @param {unknown} value - 标签数组。
 * @returns {string[]} 规范化后的标签。
 */
function normalizeTags(value) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new LibraryError('标签必须是字符串数组', 'INVALID_INPUT')
  const tags = []
  for (const entry of value) {
    if (typeof entry !== 'string') throw new LibraryError('标签必须是字符串数组', 'INVALID_INPUT')
    const tag = entry.trim()
    if (tag === '') continue
    if (tag.length > ASSET_LIMITS.tag) throw new LibraryError(`单个标签不能超过 ${ASSET_LIMITS.tag} 个字符`, 'INVALID_INPUT')
    if (!tags.includes(tag)) tags.push(tag)
  }
  if (tags.length > ASSET_LIMITS.tags) throw new LibraryError(`标签不能超过 ${ASSET_LIMITS.tags} 个`, 'INVALID_INPUT')
  return tags
}

/**
 * 对外可见的资产字段（不暴露预览图文件名）。
 * @param {object} asset - 存储记录。
 * @returns {object} 可发送给界面与工具的数据。
 */
function toPublic(asset) {
  return {
    id: asset.id,
    kind: asset.kind,
    name: asset.name,
    description: asset.description,
    prompt: asset.prompt,
    negativePrompt: asset.negativePrompt,
    tags: [...asset.tags],
    preview: asset.preview === null ? null : { mime: asset.preview.mime },
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  }
}

/**
 * 校验磁盘上的一条记录，防止损坏或手改过的文件把非法值带进运行时。
 * @param {unknown} raw - JSON 里的一条资产。
 * @param {string} file - 库文件路径（报错用）。
 * @returns {object} 校验后的存储记录。
 */
function readStoredAsset(raw, file) {
  if (raw === null || typeof raw !== 'object') throw new LibraryError(`库文件损坏：${file} 里有非对象资产`, 'CORRUPT')
  const asset = raw
  if (typeof asset.id !== 'string' || asset.id === '') throw new LibraryError(`库文件损坏：${file} 里有缺少 id 的资产`, 'CORRUPT')
  if (!ASSET_KINDS.includes(asset.kind)) throw new LibraryError(`库文件损坏：${file} 里资产 ${asset.id} 的类型无效`, 'CORRUPT')
  if (typeof asset.name !== 'string' || typeof asset.prompt !== 'string') {
    throw new LibraryError(`库文件损坏：${file} 里资产 ${asset.id} 缺少名称或提示词`, 'CORRUPT')
  }
  const preview = asset.preview
  if (preview !== null && preview !== undefined) {
    if (typeof preview !== 'object' || typeof preview.file !== 'string' || !PREVIEW_FILE.test(preview.file)
      || typeof preview.mime !== 'string' || PREVIEW_TYPES[preview.mime] === undefined) {
      throw new LibraryError(`库文件损坏：${file} 里资产 ${asset.id} 的预览图记录无效`, 'CORRUPT')
    }
  }
  return {
    id: asset.id,
    kind: asset.kind,
    name: asset.name,
    description: typeof asset.description === 'string' ? asset.description : '',
    prompt: asset.prompt,
    negativePrompt: typeof asset.negativePrompt === 'string' ? asset.negativePrompt : '',
    tags: Array.isArray(asset.tags) ? asset.tags.filter(tag => typeof tag === 'string') : [],
    preview: preview === null || preview === undefined ? null : { file: preview.file, mime: preview.mime },
    createdAt: typeof asset.createdAt === 'string' ? asset.createdAt : new Date(0).toISOString(),
    updatedAt: typeof asset.updatedAt === 'string' ? asset.updatedAt : new Date(0).toISOString(),
  }
}

/**
 * 解析 data URL 并校验图片签名与大小。
 * @param {unknown} dataUrl - `data:image/...;base64,...` 文本。
 * @param {number} maxBytes - 单张预览图字节上限。
 * @returns {{bytes: Buffer, mime: string, ext: string}} 解析结果。
 */
function parseDataUrl(dataUrl, maxBytes) {
  if (typeof dataUrl !== 'string') throw new LibraryError('预览图必须是 data URL 文本', 'INVALID_INPUT')
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(dataUrl)
  if (match === null) throw new LibraryError('预览图格式不受支持，只接受 PNG / JPEG / WebP / GIF 的 base64 data URL', 'UNSUPPORTED_IMAGE')
  const mime = match[1]
  const spec = PREVIEW_TYPES[mime]
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length === 0) throw new LibraryError('预览图内容为空', 'INVALID_INPUT')
  if (bytes.length > maxBytes) throw new LibraryError(`预览图不能超过 ${Math.round(maxBytes / 1024 / 1024 * 10) / 10} MB`, 'PREVIEW_TOO_LARGE')
  for (let i = 0; i < spec.magic.length; i += 1) {
    if (bytes[i] !== spec.magic[i]) throw new LibraryError('预览图内容与声明的图片类型不一致', 'UNSUPPORTED_IMAGE')
  }
  if (spec.tail !== undefined) {
    for (let i = 0; i < spec.tail.magic.length; i += 1) {
      if (bytes[spec.tail.offset + i] !== spec.tail.magic[i]) {
        throw new LibraryError('预览图内容与声明的图片类型不一致', 'UNSUPPORTED_IMAGE')
      }
    }
  }
  return { bytes, mime, ext: spec.ext }
}

/**
 * 创建美学库实例。
 * @param {{dataDir: string, maxPreviewBytes: number}} options - 数据目录与预览图大小上限。
 * @returns {object} 库操作集合。
 */
export function createLibrary({ dataDir, maxPreviewBytes }) {
  if (typeof dataDir !== 'string' || dataDir === '') throw new Error('aesthetic-library: dataDir 不能为空')
  if (!Number.isInteger(maxPreviewBytes) || maxPreviewBytes < 1024) {
    throw new Error('aesthetic-library: maxPreviewBytes 必须是大于等于 1024 的整数')
  }
  const libraryFile = join(dataDir, 'library.json')
  const previewsDir = join(dataDir, 'previews')
  /** @type {object[] | null} */
  let assets = null
  /** @type {Promise<void>} */
  let queue = Promise.resolve()

  async function load() {
    if (assets !== null) return assets
    let text
    try {
      text = await readFile(libraryFile, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') {
        assets = []
        return assets
      }
      throw new LibraryError(`读取库文件失败：${error?.message ?? error}`, 'IO_FAILED')
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new LibraryError(`库文件损坏：${libraryFile} 不是合法 JSON`, 'CORRUPT')
    }
    if (parsed === null || typeof parsed !== 'object' || parsed.version !== 1 || !Array.isArray(parsed.assets)) {
      throw new LibraryError(`库文件损坏：${libraryFile} 的结构不符合 version 1 格式`, 'CORRUPT')
    }
    assets = parsed.assets.map(entry => readStoredAsset(entry, libraryFile))
    return assets
  }

  async function persist() {
    await mkdir(dataDir, { recursive: true })
    const tmp = `${libraryFile}.tmp-${randomUUID().slice(0, 8)}`
    const body = `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), assets }, null, 2)}\n`
    await writeFile(tmp, body, 'utf8')
    await rename(tmp, libraryFile)
  }

  /**
   * 串行执行一次写操作。
   * @template T
   * @param {() => Promise<T>} run - 写操作主体。
   * @returns {Promise<T>} 写操作结果。
   */
  function enqueue(run) {
    const result = queue.then(run)
    queue = result.then(() => undefined, () => undefined)
    return result
  }

  /**
   * 等待排队的写操作完成后再读。
   * @template T
   * @param {() => Promise<T>} run - 读操作主体。
   * @returns {Promise<T>} 读操作结果。
   */
  async function read(run) {
    await queue
    return run()
  }

  /**
   * 找到资产或抛出 NOT_FOUND。
   * @param {string} id - 资产 id。
   * @returns {object} 存储记录。
   */
  function requireAsset(id) {
    if (typeof id !== 'string' || id === '') throw new LibraryError('缺少资产 id', 'INVALID_INPUT')
    const asset = assets.find(entry => entry.id === id)
    if (asset === undefined) throw new LibraryError('资产不存在', 'NOT_FOUND')
    return asset
  }

  return {
    /** 本库的数据目录；GitHub 链接配置等辅助文件也放在这里。 */
    dataDir,
    /**
     * 列出资产，可按类别与关键词过滤。
     * @param {{kind?: string, query?: string}} [filter] - 过滤条件。
     * @returns {Promise<object[]>} 按更新时间倒序的公开资产。
     */
    async list(filter = {}) {
      return read(async () => {
        const all = await load()
        const kind = filter.kind === undefined || filter.kind === null || filter.kind === '' ? null : filter.kind
        if (kind !== null && !ASSET_KINDS.includes(kind)) {
          throw new LibraryError(`资产类型必须是 ${ASSET_KINDS.join(' / ')} 之一`, 'INVALID_INPUT')
        }
        const query = typeof filter.query === 'string' ? filter.query.trim().toLowerCase() : ''
        const matched = all
          .filter(asset => kind === null || asset.kind === kind)
          .filter((asset) => {
            if (query === '') return true
            const haystack = [asset.name, asset.description, asset.prompt, asset.negativePrompt, ...asset.tags].join('\n').toLowerCase()
            return haystack.includes(query)
          })
          .slice()
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        return matched.map(toPublic)
      })
    },

    /**
     * 统计三类资产数量（不受过滤条件影响）。
     * @returns {Promise<{character: number, style: number, theme: number, total: number}>} 数量统计。
     */
    async counts() {
      return read(async () => {
        const all = await load()
        const counts = { total: all.length }
        for (const kind of ASSET_KINDS) counts[kind] = 0
        for (const asset of all) counts[asset.kind] += 1
        return counts
      })
    },

    /**
     * 读取一条资产。
     * @param {string} id - 资产 id。
     * @returns {Promise<object | null>} 公开资产，不存在时为 null。
     */
    async get(id) {
      return read(async () => {
        const all = await load()
        const asset = all.find(entry => entry.id === id)
        return asset === undefined ? null : toPublic(asset)
      })
    },

    /**
     * 新建资产。
     * @param {object} input - 名称、类型、提示词等字段。
     * @returns {Promise<object>} 新建后的公开资产。
     */
    async create(input) {
      return enqueue(async () => {
        const all = await load()
        const fields = normalizeFields(input)
        const now = new Date().toISOString()
        const asset = { id: randomUUID(), ...fields, preview: null, createdAt: now, updatedAt: now }
        all.push(asset)
        await persist()
        return toPublic(asset)
      })
    },

    /**
     * 更新资产字段；缺省字段保持原值。
     * @param {string} id - 资产 id。
     * @param {object} input - 要更新的字段。
     * @returns {Promise<object>} 更新后的公开资产。
     */
    async update(id, input) {
      return enqueue(async () => {
        const all = await load()
        const asset = requireAsset(id)
        const fields = normalizeFields(input, asset)
        Object.assign(asset, fields, { updatedAt: new Date().toISOString() })
        await persist()
        return toPublic(asset)
      })
    },

    /**
     * 删除资产及其预览图。
     * @param {string} id - 资产 id。
     * @returns {Promise<{id: string}>} 被删除资产的 id。
     */
    async remove(id) {
      return enqueue(async () => {
        const all = await load()
        const asset = requireAsset(id)
        all.splice(all.indexOf(asset), 1)
        await persist()
        if (asset.preview !== null) {
          await unlink(join(previewsDir, asset.preview.file)).catch((error) => {
            if (error?.code !== 'ENOENT') console.warn('[dsh-aesthetic-library] 删除预览图失败:', error)
          })
        }
        return { id }
      })
    },

    /**
     * 保存或替换预览图。
     * @param {string} id - 资产 id。
     * @param {string} dataUrl - base64 data URL。
     * @returns {Promise<object>} 更新后的公开资产。
     */
    async setPreview(id, dataUrl) {
      return enqueue(async () => {
        const all = await load()
        const asset = requireAsset(id)
        const image = parseDataUrl(dataUrl, maxPreviewBytes)
        await mkdir(previewsDir, { recursive: true })
        const file = `${asset.id}${image.ext}`
        await writeFile(join(previewsDir, file), image.bytes)
        const old = asset.preview
        asset.preview = { file, mime: image.mime }
        asset.updatedAt = new Date().toISOString()
        await persist()
        if (old !== null && old.file !== file) {
          await unlink(join(previewsDir, old.file)).catch((error) => {
            if (error?.code !== 'ENOENT') console.warn('[dsh-aesthetic-library] 清理旧预览图失败:', error)
          })
        }
        return toPublic(asset)
      })
    },

    /**
     * 移除预览图。
     * @param {string} id - 资产 id。
     * @returns {Promise<object>} 更新后的公开资产。
     */
    async removePreview(id) {
      return enqueue(async () => {
        const all = await load()
        const asset = requireAsset(id)
        const old = asset.preview
        asset.preview = null
        asset.updatedAt = new Date().toISOString()
        await persist()
        if (old !== null) {
          await unlink(join(previewsDir, old.file)).catch((error) => {
            if (error?.code !== 'ENOENT') console.warn('[dsh-aesthetic-library] 删除预览图失败:', error)
          })
        }
        return toPublic(asset)
      })
    },

    /**
     * 查询预览图的路径与类型，不读取图片字节。
     * @param {string} id - 资产 id。
     * @returns {Promise<{path: string, file: string, mime: string} | null>} 预览图位置；没有预览图时为 null。
     */
    async previewInfo(id) {
      return read(async () => {
        const all = await load()
        const asset = all.find(entry => entry.id === id)
        if (asset === undefined || asset.preview === null) return null
        return { path: join(previewsDir, asset.preview.file), file: asset.preview.file, mime: asset.preview.mime }
      })
    },

    /**
     * 读取预览图字节（供工具把预览图作为附件返回）。
     * @param {string} id - 资产 id。
     * @returns {Promise<{bytes: Buffer, path: string, file: string, mime: string}>} 预览图内容。
     */
    async readPreview(id) {
      return read(async () => {
        const all = await load()
        const asset = all.find(entry => entry.id === id)
        if (asset === undefined) throw new LibraryError('资产不存在', 'NOT_FOUND')
        if (asset.preview === null) throw new LibraryError('该资产还没有预览图', 'PREVIEW_MISSING')
        const path = join(previewsDir, asset.preview.file)
        let bytes
        try {
          bytes = await readFile(path)
        } catch (error) {
          if (error?.code === 'ENOENT') throw new LibraryError('预览图文件缺失，请重新上传', 'PREVIEW_MISSING')
          throw new LibraryError(`读取预览图失败：${error?.message ?? error}`, 'IO_FAILED')
        }
        return { bytes, path, file: asset.preview.file, mime: asset.preview.mime }
      })
    },
  }
}
