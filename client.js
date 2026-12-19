/**
 * dsh-aesthetic-library web client：左侧栏「美学库」入口 + 主面板管理界面。
 *
 * 面板做三件事：按类别浏览 / 搜索资产、新建与编辑资产（名称、说明、生成提示词、
 * 负面提示词、标签）、上传与移除预览图。数据读写全部走宿主注册的
 * `/dsh-aesthetic-library/*` 路由；前端只保留编辑中的草稿。
 *
 * 样式只用宿主主题变量（--dsw-alias-*），亮色 / 暗色皮肤自动跟随。
 */
window.__ModuleLoader__.load({
  id: 'dsh-aesthetic-library',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    const NS = 'dsh-aesthetic-library'
    const API = '/dsh-aesthetic-library/api'
    const PREVIEW = '/dsh-aesthetic-library/preview/'
    const PANEL_ID = 'aesthetic-library'
    const KINDS = ['character', 'style', 'theme', 'animation']

    const ZH = {
      title: '美学库',
      subtitle: '角色形象 · 美学风格 · 配色主题 · 动画风格 —— 存好预览图和生成提示词，设计任务里模型会照着用',
      searchPlaceholder: '搜索名称、说明、标签或提示词',
      newAsset: '新建资产',
      back: '返回列表',
      kind_character: '角色形象',
      kind_style: '美学风格',
      kind_theme: '配色主题',
      kind_animation: '动画风格',
      loading: '正在读取美学库…',
      loadFailed: '读取失败：{error}',
      retry: '重试',
      emptyTitle: '美学库还是空的',
      emptyBody: '先收进第一条资产：给角色形象、美学风格、配色主题或动画风格各配一张预览图和一段可直接使用的生成提示词。模型在做设计相关任务前会先来这里查。',
      emptyKind_character: '角色的外貌、服饰、气质与画风提示词',
      emptyKind_style: '画面的美术风格、材质、光影与构图提示词',
      emptyKind_theme: '一套配色：主色、辅色、强调色与使用场景',
      emptyKind_animation: '代码动画、动态图形与动效风格，预览图是可直接播放的 GIF',
      emptyCreate: '新建第一条资产',
      emptyList: '还没有资产',
      noMatch: '没有匹配的资产',
      editorNew: '新建资产',
      editorUntitled: '未命名资产',
      fieldName: '名称',
      fieldKind: '类别',
      fieldDescription: '说明',
      fieldPrompt: '生成提示词',
      fieldNegative: '负面提示词',
      fieldTags: '标签',
      placeholderName: '给这条资产起个名字',
      placeholderDescription: '这条资产适合什么场景、气质如何（可选）',
      placeholderPrompt: '具体、可直接使用的生成提示词',
      placeholderNegative: '不想出现的内容（可选）',
      placeholderTags: '用逗号分隔，例如：清冷, 水彩, 低饱和',
      hintTags: '用逗号分隔，最多 20 个',
      hintPrompt: '模型会原样取用这段提示词作为风格依据',
      previewTitle: '预览图',
      previewEmpty: '还没有预览图',
      previewNeedSave: '先保存资产，再上传预览图',
      uploadPreview: '上传预览图',
      replacePreview: '更换预览图',
      removePreview: '移除',
      previewType: '只支持 PNG / JPEG / WebP / GIF 图片',
      previewFailed: '预览图读取失败',
      previewSaved: '预览图已保存',
      save: '保存',
      saving: '保存中…',
      saved: '已保存',
      deleted: '已删除',
      delete: '删除',
      deleteConfirm: '确认删除这条资产？预览图也会一起删掉。',
      confirmDelete: '确认删除',
      cancel: '取消',
      deleting: '删除中…',
      requiredFields: '名称和生成提示词不能为空',
      discardConfirm: '当前修改还没保存，确定放弃吗？',
      cardNoPreview: '无预览图',
      missingPreview: '缺预览图',
      githubButton: 'GitHub 同步',
      githubTitle: 'GitHub 仓库链接',
      githubSubtitle: '从仓库里的资产清单读取角色形象、美学风格、配色主题与动画风格，合并进本地美学库。',
      githubRepo: '仓库地址',
      githubRepoPlaceholder: 'https://github.com/owner/repo 或 owner/repo',
      githubRef: '分支 / 标签 / commit',
      githubRefPlaceholder: '留空使用默认分支',
      githubPath: '仓库内路径',
      githubPathPlaceholder: '留空从仓库根目录查找清单；可填目录或 .json',
      githubOverwrite: '覆盖同名资产',
      githubOverwriteHint: '类别和名称都相同的本地资产会被覆盖；不勾选则跳过。',
      githubCheck: '读取仓库',
      githubChecking: '读取中…',
      githubSync: '同步到本地',
      githubSyncing: '同步中…',
      githubUnlink: '解除链接',
      githubUnlinked: '已解除 GitHub 链接，本地资产保留。',
      githubLinked: '已链接：{source}',
      githubManifest: '清单：{path}',
      githubFound: '发现 {total} 条资产（角色 {character} / 风格 {style} / 配色 {theme} / 动画 {animation}），其中 {previews} 条带可用预览图。',
      githubSyncDone: '已同步：新增 {added} 条，更新 {updated} 条，跳过 {skipped} 条；写入预览图 {previewsSaved} 张。',
      githubSample: '部分资产',
      githubWarnings: '提示（共 {count} 条）',
      githubLastSync: '上次同步：{time}',
      githubReq: '请填写 GitHub 仓库地址',
      sideTitle: '美学库引用',
      sideTabTitle: '美学库',
      sideSearch: '搜索资产…',
      sideTagFilter: '按标签筛选',
      sideTagClear: '清除',
      sideTagNoMatch: '没有同时包含这些标签的资产',
      sideLoading: '读取中…',
      sideEmpty: '没有匹配的资产',
      sideRefresh: '刷新',
      sideInsert: '引用',
      sideInserted: '已引用「{name}」',
      sideNoEditor: '没有找到输入框，请先打开对话页面',
      sideCopied: '未能写入输入框，引用内容已复制到剪贴板',
      sideError: '引用失败：{error}',
      sideGuideDesc: '浏览角色、风格、配色与动画，点一下把资产引用到当前输入框',
    }

    const EN = {
      title: 'Aesthetic Library',
      subtitle: 'Characters · Styles · Color themes · Animation styles — with previews and generation prompts the model can reuse in design work',
      searchPlaceholder: 'Search name, notes, tags or prompt',
      newAsset: 'New asset',
      back: 'Back to list',
      kind_character: 'Character',
      kind_style: 'Style',
      kind_theme: 'Color theme',
      kind_animation: 'Animation style',
      loading: 'Loading the library…',
      loadFailed: 'Failed to load: {error}',
      retry: 'Retry',
      emptyTitle: 'The library is empty',
      emptyBody: 'Start with one asset: a character look, an aesthetic style, a color theme or an animation style, each with a preview image and a ready-to-use generation prompt. The model checks this library before design-related work.',
      emptyKind_character: 'Appearance, outfit, temperament and art-direction prompt for a character',
      emptyKind_style: 'Art style, materials, lighting and composition prompt for a look',
      emptyKind_theme: 'A palette: primary, secondary, accent and where it fits',
      emptyKind_animation: 'Code animation, motion graphics and animated styles, previewed as playable GIFs',
      emptyCreate: 'Create the first asset',
      emptyList: 'No assets yet',
      noMatch: 'No matching assets',
      editorNew: 'New asset',
      editorUntitled: 'Untitled asset',
      fieldName: 'Name',
      fieldKind: 'Kind',
      fieldDescription: 'Notes',
      fieldPrompt: 'Generation prompt',
      fieldNegative: 'Negative prompt',
      fieldTags: 'Tags',
      placeholderName: 'Name this asset',
      placeholderDescription: 'Where it fits and how it should feel (optional)',
      placeholderPrompt: 'A concrete, ready-to-use generation prompt',
      placeholderNegative: 'What to avoid (optional)',
      placeholderTags: 'Comma separated, e.g. cool, watercolor, muted',
      hintTags: 'Comma separated, up to 20',
      hintPrompt: 'The model uses this prompt verbatim as its style reference',
      previewTitle: 'Preview',
      previewEmpty: 'No preview image yet',
      previewNeedSave: 'Save the asset before uploading a preview',
      uploadPreview: 'Upload preview',
      replacePreview: 'Replace preview',
      removePreview: 'Remove',
      previewType: 'PNG / JPEG / WebP / GIF only',
      previewFailed: 'Could not read the image',
      previewSaved: 'Preview saved',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved',
      deleted: 'Deleted',
      delete: 'Delete',
      deleteConfirm: 'Delete this asset? Its preview image is removed too.',
      confirmDelete: 'Confirm delete',
      cancel: 'Cancel',
      deleting: 'Deleting…',
      requiredFields: 'Name and generation prompt are required',
      discardConfirm: 'Discard unsaved changes?',
      cardNoPreview: 'No preview',
      missingPreview: 'Missing preview',
      githubButton: 'GitHub sync',
      githubTitle: 'Link a GitHub repository',
      githubSubtitle: 'Read a repository manifest and merge characters, styles, color themes and animation styles into the local library.',
      githubRepo: 'Repository',
      githubRepoPlaceholder: 'https://github.com/owner/repo or owner/repo',
      githubRef: 'Branch / tag / commit',
      githubRefPlaceholder: 'Leave empty for the default branch',
      githubPath: 'Repository path',
      githubPathPlaceholder: 'Leave empty to search the repo root; a directory or .json',
      githubOverwrite: 'Overwrite same-name assets',
      githubOverwriteHint: 'Local assets with the same kind and name are overwritten; unchecked skips them.',
      githubCheck: 'Inspect repository',
      githubChecking: 'Inspecting…',
      githubSync: 'Sync to library',
      githubSyncing: 'Syncing…',
      githubUnlink: 'Unlink',
      githubUnlinked: 'GitHub link removed; local assets are kept.',
      githubLinked: 'Linked: {source}',
      githubManifest: 'Manifest: {path}',
      githubFound: 'Found {total} assets (characters {character} / styles {style} / color themes {theme} / animations {animation}); {previews} have usable previews.',
      githubSyncDone: 'Synced: {added} added, {updated} updated, {skipped} skipped; {previewsSaved} previews saved.',
      githubSample: 'Sample assets',
      githubWarnings: 'Notes ({count})',
      githubLastSync: 'Last synced: {time}',
      githubReq: 'Enter a GitHub repository',
      sideTitle: 'Aesthetic Library — Reference',
      sideTabTitle: 'Aesthetic Library',
      sideSearch: 'Search assets…',
      sideTagFilter: 'Filter by tags',
      sideTagClear: 'Clear',
      sideTagNoMatch: 'No assets contain all selected tags',
      sideLoading: 'Loading…',
      sideEmpty: 'No matching assets',
      sideRefresh: 'Refresh',
      sideInsert: 'Reference',
      sideInserted: 'Referenced “{name}”',
      sideNoEditor: 'No composer found — open the conversation panel first',
      sideCopied: 'Could not write to the composer; reference copied to the clipboard',
      sideError: 'Reference failed: {error}',
      sideGuideDesc: 'Browse characters, styles, palettes and animations; click to reference one in the composer',
    }

    const CSS = [
      '.al-root{--al-bg:var(--dsw-alias-bg-base,#fff);--al-surface:var(--dsw-alias-bg-layer-1,#f5f6f8);--al-sunken:var(--dsw-alias-bg-layer-2,#eceef2);--al-line:var(--dsw-alias-border-l1,#e2e5ea);--al-line2:var(--dsw-alias-border-l2,#cdd2db);--al-text:var(--dsw-alias-label-primary,#1f2329);--al-muted:var(--dsw-alias-label-secondary,#666f7d);--al-accent:var(--dsw-alias-brand-primary,#3b66ff);--al-danger:var(--dsw-alias-state-error-primary,#c0392b);--al-ok:var(--dsw-alias-state-success-primary,#2f8f5b);height:100%;min-height:0;display:flex;flex-direction:column;background:var(--al-bg);color:var(--al-text);font-family:inherit;font-size:13px;line-height:1.55;box-sizing:border-box;container-type:inline-size}',
      '.al-root *,.al-root *::before,.al-root *::after{box-sizing:border-box}',
      '.al-root button,.al-root input,.al-root select,.al-root textarea{font:inherit;color:inherit}',
      '.al-root :focus-visible{outline:2px solid color-mix(in srgb,var(--al-accent) 55%,transparent);outline-offset:1px}',
      '.al-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding:18px 22px 14px;flex:0 0 auto}',
      '.al-title{margin:0;font-size:18px;font-weight:650;letter-spacing:.01em}',
      '.al-sub{margin:4px 0 0;font-size:12px;color:var(--al-muted)}',
      '.al-head-actions{display:flex;align-items:center;gap:8px;min-width:0}',
      '.al-search{width:220px;max-width:34vw;height:32px;padding:0 10px;border:1px solid var(--al-line2);border-radius:8px;background:transparent;font-size:12px}',
      '.al-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:1px solid var(--al-line2);border-radius:8px;background:transparent;font-size:12px;cursor:pointer;white-space:nowrap}',
      '.al-btn:hover:not(:disabled){background:var(--al-surface)}',
      '.al-btn:disabled{opacity:.45;cursor:default}',
      '.al-btn--primary{background:var(--al-accent);border-color:var(--al-accent);color:#fff}',
      '.al-btn--primary:hover:not(:disabled){background:color-mix(in srgb,var(--al-accent) 88%,#000)}',
      '.al-btn--danger{color:var(--al-danger);border-color:color-mix(in srgb,var(--al-danger) 40%,transparent)}',
      '.al-tabs{display:flex;gap:22px;padding:0 22px;border-bottom:1px solid var(--al-line);flex:0 0 auto;overflow-x:auto}',
      '.al-tab{appearance:none;border:0;background:transparent;padding:9px 0;font-size:13px;color:var(--al-muted);cursor:pointer;position:relative;white-space:nowrap}',
      '.al-tab:hover{color:var(--al-text)}',
      '.al-tab.on{color:var(--al-text);font-weight:600}',
      '.al-tab.on::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:2px;border-radius:2px;background:var(--al-accent)}',
      '.al-count{margin-left:6px;font-size:11px;color:var(--al-muted);font-variant-numeric:tabular-nums}',
      '.al-gallery{flex:1;min-height:0;overflow:auto;padding:16px 22px 30px}',
      '.al-masonry{columns:260px;column-gap:14px}',
      '.al-card{display:block;width:100%;break-inside:avoid;margin:0 0 14px;padding:0;border:1px solid var(--al-line);border-radius:14px;background:var(--al-surface);overflow:hidden;text-align:left;cursor:pointer;color:inherit}',
      '.al-card:hover{border-color:color-mix(in srgb,var(--al-accent) 45%,var(--al-line));box-shadow:0 6px 18px rgba(0,0,0,.06)}',
      '.al-card-img{display:block;width:100%;height:auto;background:var(--al-sunken)}',
      '.al-card-img--empty{display:grid;place-items:center;aspect-ratio:4/3;color:var(--al-muted)}',
      '.al-card-body{display:flex;flex-direction:column;gap:5px;padding:10px 12px 12px}',
      '.al-card-name{font-weight:600;font-size:13px;line-height:1.4;overflow-wrap:anywhere}',
      '.al-card-desc{font-size:11.5px;line-height:1.5;color:var(--al-muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
      '.al-card-body .al-badge{align-self:flex-start}',
      '.al-badge{flex:0 0 auto;font-size:10.5px;line-height:1.6;padding:0 7px;border-radius:999px;border:1px solid var(--al-line);color:var(--al-muted);white-space:nowrap}',
      '.al-liststate{padding:20px 16px;font-size:12px;color:var(--al-muted);text-align:center;display:flex;flex-direction:column;align-items:center;gap:8px}',
      '.al-editor{min-width:0;min-height:0;overflow:auto;padding:18px 22px 30px;display:flex;flex-direction:column;gap:14px}',
      '.al-editorhead{display:flex;align-items:center;justify-content:space-between;gap:10px}',
      '.al-editorhead h2{flex:1;min-width:0;margin:0;font-size:15px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.al-editgrid{display:grid;grid-template-columns:minmax(200px,300px) minmax(0,1fr);gap:20px;align-items:start}',
      '.al-previewcol{display:flex;flex-direction:column;gap:8px}',
      '.al-preview{width:100%;aspect-ratio:4/3;border:1px dashed var(--al-line2);border-radius:12px;background:var(--al-surface);overflow:hidden;display:grid;place-items:center;color:var(--al-muted)}',
      '.al-preview.has{border-style:solid;background:var(--al-sunken)}',
      '.al-preview img{width:100%;height:100%;object-fit:contain;display:block}',
      '.al-preview-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px;text-align:center;font-size:11.5px;line-height:1.5}',
      '.al-preview-actions{display:flex;gap:6px;flex-wrap:wrap}',
      '.al-fields{display:flex;flex-direction:column;gap:12px;min-width:0}',
      '.al-field{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.al-row2{display:grid;grid-template-columns:minmax(0,1fr) 150px;gap:10px}',
      '.al-label{font-size:12px;font-weight:600}',
      '.al-hint{font-size:11px;color:var(--al-muted);line-height:1.5}',
      '.al-input,.al-select,.al-textarea{width:100%;border:1px solid var(--al-line2);border-radius:8px;background:transparent;padding:7px 10px;font-size:12.5px;line-height:1.55}',
      '.al-input:focus,.al-select:focus,.al-textarea:focus{outline:none;border-color:var(--al-accent)}',
      '.al-textarea{resize:vertical;min-height:64px}',
      '.al-textarea--prompt{min-height:150px}',
      '.al-footer{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:2px}',
      '.al-notice{font-size:12px;padding:7px 10px;border-radius:8px;line-height:1.5}',
      '.al-notice--ok{color:var(--al-ok);background:color-mix(in srgb,var(--al-ok) 12%,transparent)}',
      '.al-notice--bad{color:var(--al-danger);background:color-mix(in srgb,var(--al-danger) 12%,transparent)}',
      '.al-github{min-width:0;min-height:0;overflow:auto;padding:18px 22px 30px;display:flex;flex-direction:column;gap:14px}',
      '.al-githubhead{display:flex;align-items:center;gap:10px}',
      '.al-githubhead h2{flex:1;min-width:0;margin:0;font-size:15px;font-weight:650}',
      '.al-githubcard{width:100%;padding:16px;border:1px solid var(--al-line);border-radius:14px;background:var(--al-surface);display:flex;flex-direction:column;gap:12px}',
      '.al-githubrow{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}',
      '.al-check{display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;cursor:pointer}',
      '.al-check input{width:14px;height:14px;accent-color:var(--al-accent)}',
      '.al-githubactions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.al-githubresult{width:100%;padding:14px 16px;border:1px solid var(--al-line);border-radius:14px;background:var(--al-surface);display:flex;flex-direction:column;gap:8px}',
      '.al-githubsrc{font-size:11.5px;color:var(--al-muted);line-height:1.55;overflow-wrap:anywhere}',
      '.al-githublist{margin:0;padding-left:18px;font-size:11.5px;line-height:1.6;color:var(--al-muted);overflow-wrap:anywhere}',
      '.al-empty-actions{display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}',
      '.al-empty{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:36px 24px;text-align:center}',
      '.al-empty h2{margin:0;font-size:16px;font-weight:650}',
      '.al-empty p{margin:0;max-width:44em;font-size:12.5px;color:var(--al-muted);line-height:1.7}',
      '.al-kinds{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;max-width:760px;width:100%;margin-top:4px}',
      '.al-kind{padding:12px;border:1px solid var(--al-line);border-radius:12px;background:var(--al-surface);display:flex;flex-direction:column;align-items:flex-start;gap:6px;text-align:left}',
      '.al-kind b{font-size:12.5px}',
      '.al-kind span{font-size:11.5px;color:var(--al-muted);line-height:1.55}',
      '@container (max-width:780px){.al-editgrid{grid-template-columns:minmax(0,1fr)}.al-preview{max-width:340px}}',
      '@container (max-width:620px){.al-head{flex-direction:column;align-items:flex-start}.al-head-actions{width:100%;flex-wrap:wrap}.al-search{width:100%;max-width:none}.al-kinds{grid-template-columns:minmax(0,1fr)}.al-row2,.al-githubrow{grid-template-columns:minmax(0,1fr)}.al-gallery{padding:12px 14px 24px}.al-editor,.al-github{padding:12px 14px 24px}}',
    ].join('')

    /** 一次管理接口调用；失败时抛出宿主返回的错误文本。 */
    async function call(payload) {
      const response = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        // 非 JSON 响应按请求失败处理。
      }
      if (data === null || typeof data !== 'object') throw new Error(`HTTP ${response.status}`)
      if (data.ok !== true) throw new Error(typeof data.error === 'string' && data.error !== '' ? data.error : `HTTP ${response.status}`)
      return data.value
    }

    /** 资产记录 → 编辑草稿。 */
    function toDraft(asset) {
      return {
        id: asset.id,
        kind: asset.kind,
        name: asset.name,
        description: asset.description,
        prompt: asset.prompt,
        negativePrompt: asset.negativePrompt,
        tagsText: Array.isArray(asset.tags) ? asset.tags.join(', ') : '',
        preview: asset.preview,
        updatedAt: asset.updatedAt,
      }
    }

    /** 新建草稿；未指定类别时默认美学风格。 */
    function blankDraft(kind) {
      return {
        id: null,
        kind: KINDS.includes(kind) ? kind : 'style',
        name: '',
        description: '',
        prompt: '',
        negativePrompt: '',
        tagsText: '',
        preview: null,
        updatedAt: '',
      }
    }

    function previewUrl(asset) {
      return `${PREVIEW}${encodeURIComponent(asset.id)}?v=${encodeURIComponent(asset.updatedAt || '')}`
    }

    function icon(kind, size) {
      const s = size || 16
      const base = {
        width: s,
        height: s,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      }
      if (kind === 'character') {
        return h('svg', base, h('circle', { cx: 12, cy: 8.5, r: 3.4 }), h('path', { d: 'M5 20c.8-3.6 3.5-5.6 7-5.6s6.2 2 7 5.6' }))
      }
      if (kind === 'style') {
        return h('svg', base, h('path', { d: 'M12 3l2.2 6.3L20.5 12l-6.3 2.2L12 20.5l-2.2-6.3L3.5 12l6.3-2.7z' }))
      }
      if (kind === 'theme') {
        return h('svg', base, h('circle', { cx: 8, cy: 10, r: 4.2 }), h('circle', { cx: 15.5, cy: 13.5, r: 4.2, strokeDasharray: '2.4 2.2' }))
      }
      if (kind === 'animation') {
        return h('svg', base, h('rect', { x: 4, y: 5, width: 16, height: 14, rx: 3 }), h('path', { d: 'M10 9.2l5 2.8-5 2.8z' }))
      }
      if (kind === 'plus') {
        return h('svg', base, h('path', { d: 'M12 5v14M5 12h14' }))
      }
      if (kind === 'back') {
        return h('svg', base, h('path', { d: 'M15 5l-7 7 7 7' }))
      }
      if (kind === 'image') {
        return h('svg', base, h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2.5 }), h('circle', { cx: 9, cy: 10, r: 1.8 }), h('path', { d: 'M4.5 17l4.7-4.4 3.8 3.4 2.6-2.2 4.4 4' }))
      }
      if (kind === 'library') {
        return h('svg', base, h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }), h('circle', { cx: 9, cy: 10, r: 2, fill: 'currentColor', stroke: 'none' }), h('path', { d: 'M9 16.2h6' }))
      }
      if (kind === 'github') {
        return h('svg', base,
          h('circle', { cx: 8, cy: 5.5, r: 2.1 }),
          h('circle', { cx: 16, cy: 9.5, r: 2.1 }),
          h('circle', { cx: 8, cy: 18.5, r: 2.1 }),
          h('path', { d: 'M8 7.6v8.8M8 12h4a4 4 0 0 0 4-4V7.6' }))
      }
      return h('svg', base, h('circle', { cx: 12, cy: 12, r: 7 }))
    }

    function PanelIcon(props) {
      return icon('library', props && props.size ? props.size : 18)
    }

    function kindLabel(t, kind) {
      return t(`kind_${kind}`)
    }

    function Panel(props) {
      const ctx = props.ctx
      const [assets, setAssets] = useState([])
      const [counts, setCounts] = useState({ character: 0, style: 0, theme: 0, animation: 0, total: 0 })
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState('')
      const [filter, setFilter] = useState('style')
      const [query, setQuery] = useState('')
      const [draft, setDraft] = useState(null)
      const [mode, setMode] = useState('view')
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const [confirmDelete, setConfirmDelete] = useState(false)
      const [githubOpen, setGithubOpen] = useState(false)
      const [refresh, setRefresh] = useState(0)
      const [, setLocaleTick] = useState(0)
      const dirtyRef = useRef(false)
      const fileRef = useRef(null)

      useEffect(() => {
        if (typeof ctx.locale.subscribe !== 'function') return undefined
        return ctx.locale.subscribe(() => setLocaleTick(tick => tick + 1))
      }, [])

      useEffect(() => {
        let alive = true
        let timer = null
        const run = async () => {
          setLoading(true)
          try {
            const value = await call({ action: 'list', kind: filter, query: query.trim() })
            if (!alive) return
            setAssets(Array.isArray(value.assets) ? value.assets : [])
            if (value.counts !== null && typeof value.counts === 'object') setCounts(value.counts)
            setLoadError('')
          } catch (error) {
            if (!alive) return
            setLoadError(error instanceof Error ? error.message : String(error))
          } finally {
            if (alive) setLoading(false)
          }
        }
        timer = setTimeout(() => { void run() }, query.trim() === '' ? 0 : 250)
        return () => {
          alive = false
          if (timer !== null) clearTimeout(timer)
        }
      }, [filter, query, refresh])

      const reload = () => setRefresh(value => value + 1)

      const selectAsset = (asset) => {
        if (dirtyRef.current && typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(ctx.locale.bind(NS)('discardConfirm'))) return
        dirtyRef.current = false
        setMode('view')
        setDraft(toDraft(asset))
        setNotice(null)
        setConfirmDelete(false)
      }

      const startNew = () => {
        if (dirtyRef.current && typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(ctx.locale.bind(NS)('discardConfirm'))) return
        dirtyRef.current = false
        setMode('new')
        setDraft(blankDraft(filter))
        setNotice(null)
        setConfirmDelete(false)
      }

      const backToGallery = () => {
        if (dirtyRef.current && typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(ctx.locale.bind(NS)('discardConfirm'))) return
        dirtyRef.current = false
        setMode('view')
        setDraft(null)
        setNotice(null)
        setConfirmDelete(false)
        reload()
      }

      const openGithub = () => {
        if (dirtyRef.current && typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(ctx.locale.bind(NS)('discardConfirm'))) return
        dirtyRef.current = false
        setMode('view')
        setDraft(null)
        setGithubOpen(true)
        setNotice(null)
        setConfirmDelete(false)
      }

      const editField = (key) => (event) => {
        dirtyRef.current = true
        const value = event.target.value
        setDraft(current => (current === null ? current : { ...current, [key]: value }))
        setNotice(null)
      }

      const save = async () => {
        if (draft === null || busy !== '') return
        const tt = ctx.locale.bind(NS)
        const name = draft.name.trim()
        const prompt = draft.prompt.trim()
        if (name === '' || prompt === '') {
          setNotice({ kind: 'bad', text: tt('requiredFields') })
          return
        }
        setBusy('save')
        setNotice(null)
        try {
          const asset = {
            kind: draft.kind,
            name,
            description: draft.description.trim(),
            prompt,
            negativePrompt: draft.negativePrompt.trim(),
            tags: draft.tagsText.split(/[,，]/).map(part => part.trim()).filter(Boolean),
          }
          const value = mode === 'new'
            ? await call({ action: 'create', asset })
            : await call({ action: 'update', id: draft.id, asset })
          dirtyRef.current = false
          setDraft(toDraft(value))
          setMode('view')
          setNotice({ kind: 'ok', text: tt('saved') })
          if (value.kind !== filter) setFilter(value.kind)
          else reload()
        } catch (error) {
          setNotice({ kind: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy('')
        }
      }

      const pickPreview = () => {
        if (fileRef.current !== null) fileRef.current.click()
      }

      const onFile = (event) => {
        const tt = ctx.locale.bind(NS)
        const file = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!file || draft === null || draft.id === null) return
        if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
          setNotice({ kind: 'bad', text: tt('previewType') })
          return
        }
        const assetId = draft.id
        setBusy('preview')
        setNotice(null)
        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = String(reader.result)
          void (async () => {
            try {
              const value = await call({ action: 'setPreview', id: assetId, dataUrl })
              setDraft(toDraft(value))
              setNotice({ kind: 'ok', text: tt('previewSaved') })
              reload()
            } catch (error) {
              setNotice({ kind: 'bad', text: error instanceof Error ? error.message : String(error) })
            } finally {
              setBusy('')
            }
          })()
        }
        reader.onerror = () => {
          setBusy('')
          setNotice({ kind: 'bad', text: tt('previewFailed') })
        }
        reader.readAsDataURL(file)
      }

      const removePreview = async () => {
        if (draft === null || draft.id === null || busy !== '') return
        const tt = ctx.locale.bind(NS)
        setBusy('preview')
        setNotice(null)
        try {
          const value = await call({ action: 'removePreview', id: draft.id })
          setDraft(toDraft(value))
          reload()
        } catch (error) {
          setNotice({ kind: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy('')
        }
      }

      const removeAsset = async () => {
        if (draft === null || draft.id === null || busy !== '') return
        const tt = ctx.locale.bind(NS)
        setBusy('delete')
        setNotice(null)
        try {
          await call({ action: 'delete', id: draft.id })
          dirtyRef.current = false
          setDraft(null)
          setMode('view')
          setConfirmDelete(false)
          setNotice({ kind: 'ok', text: tt('deleted') })
          reload()
        } catch (error) {
          setNotice({ kind: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy('')
        }
      }

      const tt = ctx.locale.bind(NS)
      const tabs = KINDS.map(kind => ({ id: kind, label: kindLabel(tt, kind), count: counts[kind] || 0 }))

      const empty = counts.total === 0 && draft === null && !loading

      let body
      if (empty && loadError !== '') {
        body = h('div', { className: 'al-empty' },
          h('h2', null, tt('title')),
          h('p', { role: 'alert' }, tt('loadFailed', { error: loadError })),
          h('button', { type: 'button', className: 'al-btn', onClick: reload }, tt('retry')))
      } else if (counts.total === 0 && draft === null && !loading) {
        body = h('div', { className: 'al-empty' },
          h('h2', null, tt('emptyTitle')),
          h('p', null, tt('emptyBody')),
          h('div', { className: 'al-kinds' },
            KINDS.map(kind => h('div', { key: kind, className: 'al-kind' },
              icon(kind, 20),
              h('b', null, kindLabel(tt, kind)),
              h('span', null, tt(`emptyKind_${kind}`))))),
          h('div', { className: 'al-empty-actions' },
            h('button', { type: 'button', className: 'al-btn al-btn--primary', onClick: startNew }, tt('emptyCreate')),
            h('button', { type: 'button', className: 'al-btn', onClick: openGithub },
              icon('github', 14),
              h('span', null, tt('githubButton')))))
      } else {
        let listContent
        if (loadError !== '' && assets.length === 0) {
          listContent = h('div', { className: 'al-liststate' },
            h('span', { role: 'alert' }, tt('loadFailed', { error: loadError })),
            h('button', { type: 'button', className: 'al-btn', onClick: reload }, tt('retry')))
        } else if (loading && assets.length === 0) {
          listContent = h('div', { className: 'al-liststate' }, tt('loading'))
        } else if (assets.length === 0) {
          listContent = h('div', { className: 'al-liststate' }, counts.total === 0 ? tt('emptyList') : tt('noMatch'))
        } else {
          listContent = h('div', { className: 'al-masonry' },
            assets.map(asset => h('button', {
              key: asset.id,
              type: 'button',
              className: 'al-card',
              onClick: () => selectAsset(asset),
            },
            asset.preview !== null
              ? h('img', { className: 'al-card-img', src: previewUrl(asset), alt: '', loading: 'lazy', decoding: 'async' })
              : h('span', { className: 'al-card-img al-card-img--empty' }, icon(asset.kind, 26)),
            h('span', { className: 'al-card-body' },
              h('span', { className: 'al-badge' }, kindLabel(tt, asset.kind)),
              h('span', { className: 'al-card-name' }, asset.name),
              h('span', { className: 'al-card-desc' }, asset.description !== '' ? asset.description : asset.prompt)))))
        }

        const galleryBody = h('div', { className: 'al-gallery' },
          notice !== null ? h('div', { className: `al-notice al-notice--${notice.kind}`, role: notice.kind === 'bad' ? 'alert' : 'status' }, notice.text) : null,
          listContent)

        if (draft !== null) {
          const title = draft.id === null ? tt('editorNew') : (draft.name.trim() === '' ? tt('editorUntitled') : draft.name)
          const hasPreview = draft.id !== null && draft.preview !== null
          const previewInner = hasPreview
            ? h('img', { src: previewUrl(draft), alt: draft.name })
            : h('div', { className: 'al-preview-empty' },
              icon('image', 26),
              h('span', null, draft.id === null ? tt('previewNeedSave') : tt('previewEmpty')))
          body = h('div', { className: 'al-editor' },
            h('div', { className: 'al-editorhead' },
              h('button', { type: 'button', className: 'al-btn', onClick: backToGallery },
                icon('back', 14),
                h('span', null, tt('back'))),
              h('h2', null, title),
              h('span', { className: 'al-badge' }, kindLabel(tt, draft.kind))),
            notice !== null ? h('div', { className: `al-notice al-notice--${notice.kind}`, role: notice.kind === 'bad' ? 'alert' : 'status' }, notice.text) : null,
            h('div', { className: 'al-editgrid' },
              h('div', { className: 'al-previewcol' },
                h('div', { className: `al-preview${hasPreview ? ' has' : ''}` }, previewInner),
                h('input', {
                  ref: fileRef,
                  type: 'file',
                  accept: 'image/png,image/jpeg,image/webp,image/gif',
                  style: { display: 'none' },
                  onChange: onFile,
                }),
                h('div', { className: 'al-preview-actions' },
                  h('button', {
                    type: 'button',
                    className: 'al-btn',
                    disabled: draft.id === null || busy !== '',
                    onClick: pickPreview,
                  }, hasPreview ? tt('replacePreview') : tt('uploadPreview')),
                  hasPreview ? h('button', {
                    type: 'button',
                    className: 'al-btn al-btn--danger',
                    disabled: busy !== '',
                    onClick: () => { void removePreview() },
                  }, tt('removePreview')) : null)),
              h('div', { className: 'al-fields' },
                h('div', { className: 'al-row2' },
                  h('label', { className: 'al-field' },
                    h('span', { className: 'al-label' }, tt('fieldName')),
                    h('input', {
                      className: 'al-input',
                      type: 'text',
                      value: draft.name,
                      placeholder: tt('placeholderName'),
                      onChange: editField('name'),
                    })),
                  h('label', { className: 'al-field' },
                    h('span', { className: 'al-label' }, tt('fieldKind')),
                    h('select', { className: 'al-select', value: draft.kind, onChange: editField('kind') },
                      KINDS.map(kind => h('option', { key: kind, value: kind }, kindLabel(tt, kind)))))),
                h('label', { className: 'al-field' },
                  h('span', { className: 'al-label' }, tt('fieldDescription')),
                  h('textarea', {
                    className: 'al-textarea',
                    rows: 2,
                    value: draft.description,
                    placeholder: tt('placeholderDescription'),
                    onChange: editField('description'),
                  })),
                h('label', { className: 'al-field' },
                  h('span', { className: 'al-label' }, tt('fieldPrompt')),
                  h('span', { className: 'al-hint' }, tt('hintPrompt')),
                  h('textarea', {
                    className: 'al-textarea al-textarea--prompt',
                    rows: 7,
                    value: draft.prompt,
                    placeholder: tt('placeholderPrompt'),
                    onChange: editField('prompt'),
                  })),
                h('label', { className: 'al-field' },
                  h('span', { className: 'al-label' }, tt('fieldNegative')),
                  h('textarea', {
                    className: 'al-textarea',
                    rows: 2,
                    value: draft.negativePrompt,
                    placeholder: tt('placeholderNegative'),
                    onChange: editField('negativePrompt'),
                  })),
                h('label', { className: 'al-field' },
                  h('span', { className: 'al-label' }, tt('fieldTags')),
                  h('input', {
                    className: 'al-input',
                    type: 'text',
                    value: draft.tagsText,
                    placeholder: tt('placeholderTags'),
                    onChange: editField('tagsText'),
                  }),
                  h('span', { className: 'al-hint' }, tt('hintTags')))),
              ),
            h('div', { className: 'al-footer' },
              h('div', null,
                draft.id !== null ? (confirmDelete
                  ? h('span', { style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } },
                    h('span', { className: 'al-hint' }, tt('deleteConfirm')),
                    h('button', {
                      type: 'button',
                      className: 'al-btn al-btn--danger',
                      disabled: busy !== '',
                      onClick: () => { void removeAsset() },
                    }, busy === 'delete' ? tt('deleting') : tt('confirmDelete')),
                    h('button', {
                      type: 'button',
                      className: 'al-btn',
                      disabled: busy !== '',
                      onClick: () => setConfirmDelete(false),
                    }, tt('cancel')))
                  : h('button', {
                    type: 'button',
                    className: 'al-btn al-btn--danger',
                    disabled: busy !== '',
                    onClick: () => setConfirmDelete(true),
                  }, tt('delete'))) : null),
              h('button', {
                type: 'button',
                className: 'al-btn al-btn--primary',
                disabled: busy !== '',
                onClick: () => { void save() },
              }, busy === 'save' ? tt('saving') : tt('save'))))
        } else {
          body = galleryBody
        }
      }

      const headerNav = h(React.Fragment, null,
        h('header', { className: 'al-head' },
          h('div', null,
            h('h1', { className: 'al-title' }, tt('title')),
            h('p', { className: 'al-sub' }, tt('subtitle'))),
          h('div', { className: 'al-head-actions' },
            h('input', {
              className: 'al-search',
              type: 'search',
              value: query,
              placeholder: tt('searchPlaceholder'),
              'aria-label': tt('searchPlaceholder'),
              onChange: event => setQuery(event.target.value),
            }),
            h('button', { type: 'button', className: 'al-btn', onClick: openGithub, title: tt('githubTitle') },
              icon('github', 14),
              h('span', null, tt('githubButton'))),
            h('button', { type: 'button', className: 'al-btn al-btn--primary', onClick: startNew },
              icon('plus', 14),
              h('span', null, tt('newAsset'))))),
        h('nav', { className: 'al-tabs' },
          tabs.map(tab => h('button', {
            key: tab.id,
            type: 'button',
            className: `al-tab${filter === tab.id ? ' on' : ''}`,
            onClick: () => { setFilter(tab.id); setNotice(null) },
          }, tab.label, h('span', { className: 'al-count' }, String(tab.count))))))

      return h('div', { className: 'al-root', 'data-dsh-aesthetic-library': '' },
        h('style', null, CSS),
        githubOpen
          ? h(GithubSyncPanel, {
            ctx,
            onBack: () => { setGithubOpen(false); reload() },
            onChanged: reload,
          })
          : (draft !== null ? body : h(React.Fragment, null, headerNav, body)))
    }

    // ── 右侧栏：选择资产并快速插入输入框 ──
    const RIGHT_TAB_ID = 'aesthetic-library-picker'
    const RIGHT_TAB_KIND = 'aesthetic-library-picker'

    const SIDEBAR_CSS = [
      '.alr-root{--alr-bg:var(--dsw-alias-bg-base,#fff);--alr-surface:var(--dsw-alias-bg-layer-1,#f5f6f8);--alr-sunken:var(--dsw-alias-bg-layer-2,#eceef2);--alr-line:var(--dsw-alias-border-l1,#e2e5ea);--alr-line2:var(--dsw-alias-border-l2,#cdd2db);--alr-text:var(--dsw-alias-label-primary,#1f2329);--alr-muted:var(--dsw-alias-label-secondary,#666f7d);--alr-accent:var(--dsw-alias-brand-primary,#3b66ff);--alr-danger:var(--dsw-alias-state-error-primary,#c0392b);position:absolute;top:0;left:0;right:0;bottom:0;min-height:0;display:flex;flex-direction:column;gap:8px;padding:10px 10px 12px;box-sizing:border-box;background:var(--alr-bg);color:var(--alr-text);font-family:inherit;font-size:12.5px;line-height:1.5}',
      '.alr-root *{box-sizing:border-box}',
      '.alr-root button,.alr-root input{font:inherit;color:inherit}',
      '.alr-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}',
      '.alr-title{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.alr-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px;padding:3px;border:1px solid var(--alr-line);border-radius:9px;background:var(--alr-surface)}',
      '.alr-tab{appearance:none;border:0;border-radius:6px;background:transparent;padding:4px 1px;font-size:10.5px;color:var(--alr-muted);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.alr-tab:hover{color:var(--alr-text)}',
      '.alr-tab.on{background:var(--alr-bg);color:var(--alr-text);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.08)}',
      '.alr-search{width:100%;height:30px;padding:0 8px;border:1px solid var(--alr-line2);border-radius:7px;background:transparent;font-size:12px;outline:none}',
      '.alr-search:focus{border-color:var(--alr-accent)}',
      '.alr-btn{flex:0 0 auto;height:25px;padding:0 8px;border:1px solid var(--alr-line2);border-radius:7px;background:transparent;font-size:11px;cursor:pointer;white-space:nowrap;color:inherit}',
      '.alr-btn:hover:not(:disabled){background:var(--alr-surface)}',
      '.alr-btn:disabled{opacity:.45;cursor:default}',
      '.alr-btn.on{background:color-mix(in srgb,var(--alr-accent) 12%,transparent);border-color:color-mix(in srgb,var(--alr-accent) 45%,var(--alr-line2));color:var(--alr-text);font-weight:600}',
      '.alr-list{flex:1;min-height:0;overflow:auto;padding-right:2px}',
      '.alr-masonry{columns:220px;column-gap:10px}',
      '.alr-card{display:block;width:100%;break-inside:avoid;margin:0 0 10px;padding:0;border:1px solid var(--alr-line);border-radius:12px;background:var(--alr-surface);overflow:hidden;text-align:left;cursor:pointer;color:inherit}',
      '.alr-card:hover:not(:disabled){border-color:color-mix(in srgb,var(--alr-accent) 45%,var(--alr-line));box-shadow:0 5px 16px rgba(0,0,0,.07)}',
      '.alr-card:disabled{opacity:.55;cursor:default}',
      '.alr-card-img{display:block;width:100%;height:auto;background:var(--alr-sunken)}',
      '.alr-card-img--empty{display:grid;place-items:center;aspect-ratio:4/3;color:var(--alr-muted)}',
      '.alr-card-body{display:flex;flex-direction:column;gap:2px;padding:7px 9px 8px}',
      '.alr-card-name{font-size:12.5px;font-weight:600;line-height:1.4;overflow-wrap:anywhere}',
      '.alr-tagbar{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:var(--alr-muted)}',
      '.alr-tagclear{flex:0 0 auto;border:0;background:transparent;padding:0;font-size:10.5px;color:var(--alr-accent);cursor:pointer}',
      '.alr-tags{display:flex;flex-wrap:wrap;gap:4px;max-height:88px;overflow:auto;padding-right:2px}',
      '.alr-tag{appearance:none;border:1px solid var(--alr-line);border-radius:999px;background:transparent;padding:2px 7px;font-size:10px;line-height:1.5;color:var(--alr-muted);cursor:pointer;white-space:nowrap}',
      '.alr-tag:hover{border-color:color-mix(in srgb,var(--alr-accent) 45%,var(--alr-line));color:var(--alr-text)}',
      '.alr-tag.on{background:color-mix(in srgb,var(--alr-accent) 12%,transparent);border-color:color-mix(in srgb,var(--alr-accent) 45%,var(--alr-line));color:var(--alr-text);font-weight:600}',
      '.alr-empty{padding:22px 10px;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;color:var(--alr-muted);font-size:12px}',
      '.alr-status{font-size:11px;line-height:1.5;padding:4px 2px 0;color:var(--alr-muted);overflow-wrap:anywhere}',
      '.alr-status.bad{color:var(--alr-danger)}',
    ].join('')

    /** 订阅语言切换，返回当前命名空间的 t。 */
    function useLibraryLocale(ctx) {
      const [, setTick] = useState(0)
      useEffect(() => {
        if (typeof ctx.locale.subscribe !== 'function') return undefined
        return ctx.locale.subscribe(() => setTick(tick => tick + 1))
      }, [])
      return ctx.locale.bind(NS)
    }

    /** 把宿主返回的 ISO 时间显示成本地可读格式。 */
    function formatTime(value) {
      if (typeof value !== 'string' || value === '') return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return value
      try {
        return date.toLocaleString()
      } catch {
        return value
      }
    }

    /** GitHub 仓库链接与同步面板。 */
    function GithubSyncPanel(props) {
      const ctx = props.ctx
      const tt = useLibraryLocale(ctx)
      const [repo, setRepo] = useState('')
      const [ref, setRef] = useState('')
      const [subpath, setSubpath] = useState('')
      const [overwrite, setOverwrite] = useState(true)
      const [saved, setSaved] = useState(null)
      const [result, setResult] = useState(null)
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const [loadingSource, setLoadingSource] = useState(true)

      useEffect(() => {
        let alive = true
        void (async () => {
          try {
            const value = await call({ action: 'githubSource' })
            if (!alive) return
            if (value !== null && typeof value === 'object') {
              setSaved(value)
              setRepo(typeof value.url === 'string' ? value.url : '')
              setRef(typeof value.ref === 'string' ? value.ref : '')
              setSubpath(typeof value.path === 'string' ? value.path : '')
            }
          } catch (error) {
            if (alive) setNotice({ kind: 'bad', text: error instanceof Error ? error.message : String(error) })
          } finally {
            if (alive) setLoadingSource(false)
          }
        })()
        return () => {
          alive = false
        }
      }, [])

      const run = async (kind) => {
        if (busy !== '') return
        const entry = repo.trim()
        if (entry === '') {
          setNotice({ kind: 'bad', text: tt('githubReq') })
          return
        }
        setBusy(kind)
        setNotice(null)
        try {
          const value = kind === 'sync'
            ? await call({ action: 'githubSync', repo: entry, ref: ref.trim(), path: subpath.trim(), overwrite })
            : await call({ action: 'githubInspect', repo: entry, ref: ref.trim(), path: subpath.trim() })
          setResult({ kind, value })
          if (value !== null && typeof value === 'object' && value.source) {
            setSaved(current => ({ ...(current || {}), ...value.source }))
          }
          if (kind === 'sync' && typeof props.onChanged === 'function') props.onChanged()
        } catch (error) {
          setNotice({ kind: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy('')
        }
      }

      const unlink = async () => {
        if (busy !== '') return
        setBusy('unlink')
        setNotice(null)
        try {
          await call({ action: 'githubUnlink' })
          setSaved(null)
          setResult(null)
          setNotice({ kind: 'ok', text: tt('githubUnlinked') })
        } catch (error) {
          setNotice({ kind: 'bad', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy('')
        }
      }

      const source = saved !== null && typeof saved === 'object' ? saved : null
      const linkedText = source !== null
        ? `${source.owner}/${source.repo}${source.ref ? `@${source.ref}` : ''}${source.path ? ` · ${source.path}` : ''}`
        : ''
      let resultView = null
      if (result !== null) {
        const value = result.value
        const counts = value.counts || { character: 0, style: 0, theme: 0, animation: 0, total: 0 }
        const warnings = Array.isArray(value.warnings) ? value.warnings : []
        resultView = h('div', { className: 'al-githubresult' },
          result.kind === 'sync'
            ? h('div', { className: 'al-notice al-notice--ok' }, tt('githubSyncDone', { ...value }))
            : h('div', { className: 'al-notice al-notice--ok' }, tt('githubFound', {
              total: counts.total || 0,
              character: counts.character || 0,
              style: counts.style || 0,
              theme: counts.theme || 0,
              animation: counts.animation || 0,
              previews: typeof value.previews === 'number' ? value.previews : 0,
            })),
          h('div', { className: 'al-githubsrc' }, tt('githubManifest', { path: value.source?.manifestPath || '' })),
          Array.isArray(value.sample) && value.sample.length > 0
            ? h('div', null,
              h('div', { className: 'al-label' }, tt('githubSample')),
              h('div', { className: 'al-hint' }, value.sample.map(item => `${kindLabel(tt, item.kind)} · ${item.name}`).join('、')))
            : null,
          warnings.length > 0
            ? h('div', null,
              h('div', { className: 'al-label' }, tt('githubWarnings', {
                count: typeof value.warningCount === 'number' ? value.warningCount : warnings.length,
              })),
              h('ul', { className: 'al-githublist' }, warnings.map((warning, index) => h('li', { key: index }, warning))))
            : null)
      }

      return h('div', { className: 'al-github' },
        h('div', { className: 'al-githubhead' },
          h('button', { type: 'button', className: 'al-btn', onClick: props.onBack },
            icon('back', 14),
            h('span', null, tt('back'))),
          h('h2', null, tt('githubTitle')),
          source !== null ? h('span', { className: 'al-badge' }, 'GitHub') : null),
        h('div', { className: 'al-githubcard' },
          h('p', { className: 'al-sub', style: { margin: 0 } }, tt('githubSubtitle')),
          source !== null
            ? h('div', { className: 'al-githubsrc' },
              tt('githubLinked', { source: linkedText }),
              typeof source.lastSyncAt === 'string' && source.lastSyncAt !== ''
                ? h(React.Fragment, null, ' · ', tt('githubLastSync', { time: formatTime(source.lastSyncAt) }))
                : null)
            : null,
          h('label', { className: 'al-field' },
            h('span', { className: 'al-label' }, tt('githubRepo')),
            h('input', {
              className: 'al-input',
              type: 'text',
              value: repo,
              placeholder: tt('githubRepoPlaceholder'),
              disabled: busy !== '',
              onChange: event => setRepo(event.target.value),
            })),
          h('div', { className: 'al-githubrow' },
            h('label', { className: 'al-field' },
              h('span', { className: 'al-label' }, tt('githubRef')),
              h('input', {
                className: 'al-input',
                type: 'text',
                value: ref,
                placeholder: tt('githubRefPlaceholder'),
                disabled: busy !== '',
                onChange: event => setRef(event.target.value),
              })),
            h('label', { className: 'al-field' },
              h('span', { className: 'al-label' }, tt('githubPath')),
              h('input', {
                className: 'al-input',
                type: 'text',
                value: subpath,
                placeholder: tt('githubPathPlaceholder'),
                disabled: busy !== '',
                onChange: event => setSubpath(event.target.value),
              }))),
          h('label', { className: 'al-check' },
            h('input', {
              type: 'checkbox',
              checked: overwrite,
              disabled: busy !== '',
              onChange: event => setOverwrite(event.target.checked),
            }),
            h('span', null, tt('githubOverwrite'))),
          h('div', { className: 'al-hint' }, tt('githubOverwriteHint')),
          h('div', { className: 'al-githubactions' },
            h('button', {
              type: 'button',
              className: 'al-btn',
              disabled: busy !== '' || loadingSource,
              onClick: () => { void run('inspect') },
            }, busy === 'inspect' ? tt('githubChecking') : tt('githubCheck')),
            h('button', {
              type: 'button',
              className: 'al-btn al-btn--primary',
              disabled: busy !== '' || loadingSource,
              onClick: () => { void run('sync') },
            }, busy === 'sync' ? tt('githubSyncing') : tt('githubSync')),
            source !== null
              ? h('button', {
                type: 'button',
                className: 'al-btn al-btn--danger',
                disabled: busy !== '',
                onClick: () => { void unlink() },
              }, busy === 'unlink' ? tt('deleting') : tt('githubUnlink'))
              : null)),
        notice !== null
          ? h('div', {
            className: `al-notice al-notice--${notice.kind}`,
            role: notice.kind === 'bad' ? 'alert' : 'status',
            style: { width: '100%' },
          }, notice.text)
          : null,
        resultView)
    }

    /** 找当前可见的会话输入框；与宿主 composer 的 DOM 标记保持一致。 */
    function findComposerEditor() {
      if (typeof document === 'undefined') return null
      const candidates = Array.from(document.querySelectorAll('[contenteditable="true"]'))
      const visible = candidates.filter((element) => {
        if (!element.isConnected) return false
        if (element.closest('[data-phase="settling"], [data-content-phase="settling"]') !== null) return false
        const view = element.ownerDocument && element.ownerDocument.defaultView
        if (view) {
          const style = view.getComputedStyle(element)
          if (style.display === 'none' || style.visibility !== 'visible') return false
        }
        const rect = element.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
      const scoped = visible.find(element => element.closest('[data-input-scroll]') !== null)
      if (scoped !== undefined) return scoped
      const lexical = visible.find(element => element.hasAttribute('data-lexical-editor'))
      return lexical !== undefined ? lexical : (visible[0] || null)
    }

    /** 走宿主粘贴通道把文本送进 composer，避免绕过编辑器状态。 */
    function pasteTextToEditor(editor, text) {
      const transfer = new DataTransfer()
      transfer.setData('text/plain', text)
      let event = null
      try {
        event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer })
      } catch {
        event = null
      }
      if (event === null || event.clipboardData !== transfer) {
        event = new Event('paste', { bubbles: true, cancelable: true })
        Object.defineProperty(event, 'clipboardData', { value: transfer })
      }
      editor.dispatchEvent(event)
    }

    /** 等输入框出现（切到会话页后可能需要几帧）。 */
    function waitForComposer(timeoutMs) {
      return new Promise((resolve) => {
        const deadline = Date.now() + timeoutMs
        const check = () => {
          const editor = findComposerEditor()
          if (editor !== null || Date.now() >= deadline) {
            resolve(editor)
            return
          }
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(check)
          else setTimeout(check, 50)
        }
        check()
      })
    }

    /** 切回会话面板，让输入框挂载出来。 */
    function goToConversation(ctx) {
      try {
        const layout = typeof ctx.get === 'function' ? ctx.get('layout') : undefined
        if (layout !== null && typeof layout?.selectPanel === 'function') layout.selectPanel('conversation')
      } catch {
        // 面板服务缺席时交给等待输入框失败后的兜底提示。
      }
    }

    /** 把一段文本插入当前输入框；找不到输入框时返回 false。 */
    async function insertComposerText(ctx, text) {
      let editor = findComposerEditor()
      if (editor === null) {
        goToConversation(ctx)
        editor = await waitForComposer(1400)
      }
      if (editor === null) return false
      try {
        editor.focus()
      } catch {
        // 焦点拿不到不影响粘贴。
      }
      pasteTextToEditor(editor, text)
      return true
    }

    /** 输入框不可用时的剪贴板兜底。 */
    async function copyToClipboard(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        // 浏览器可能拒绝剪贴板权限。
      }
      return false
    }

    // 输入框引用：chip 只占一个名字，提交时由 codec 展开成让模型取完整资产的指令。
    const ASSET_REFERENCE_SOURCE = 'aesthetic-library'

    function encodeAssetReference(data) {
      return JSON.stringify({ id: data.id, name: data.name, kind: data.kind, label: data.label })
    }

    function decodeAssetReference(ref) {
      try {
        const value = JSON.parse(ref)
        if (value !== null && typeof value === 'object' && typeof value.id === 'string' && value.id !== '') {
          return {
            id: value.id,
            name: typeof value.name === 'string' && value.name !== '' ? value.name : value.id,
            kind: typeof value.kind === 'string' ? value.kind : '',
            label: typeof value.label === 'string' && value.label !== '' ? value.label : (typeof value.name === 'string' ? value.name : value.id),
          }
        }
      } catch {
        // 手写或旧格式的引用按裸 id 处理。
      }
      const text = String(ref || '')
      return { id: text, name: text, kind: '', label: text }
    }

    function assetReferenceInstruction(data) {
      const name = data.name !== '' ? `「${data.name}」` : ''
      return `[美学库引用] ${name}（id: ${data.id}）；请用 aesthetic_library 工具 action="get"、id="${data.id}" 读取完整提示词与预览图，并把它作为本次任务的风格依据。`
    }

    function createAssetReferenceSource() {
      return {
        trigger: '@',
        name: ASSET_REFERENCE_SOURCE,
        order: 60,
        showGroupTitle: false,
        async candidates() {
          return []
        },
        onPick() {
          return undefined
        },
        codec: {
          clipboardText(ref) {
            return decodeAssetReference(ref).label
          },
          serialize(ref) {
            return Promise.resolve(assetReferenceInstruction(decodeAssetReference(ref)))
          },
        },
      }
    }

    /** 右侧栏 guide 入口图标。 */
    function RightSidebarIcon(props) {
      return icon('library', props && props.size ? props.size : 16)
    }

    /** 右侧栏标签标题。 */
    function RightSidebarTitle(props) {
      const tt = useLibraryLocale(props.ctx)
      return h('span', null, tt('sideTabTitle'))
    }

    /** 右侧栏：选择资产 → 以引用形式加入当前输入框。 */
    function RightSidebarPanel(props) {
      const ctx = props.ctx
      const inputActions = props.inputActions
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const tt = useLibraryLocale(ctx)
      const [kind, setKind] = useState('style')
      const [query, setQuery] = useState('')
      const [selectedTags, setSelectedTags] = useState([])
      const [assets, setAssets] = useState([])
      const [counts, setCounts] = useState({ character: 0, style: 0, theme: 0, animation: 0, total: 0 })
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [status, setStatus] = useState(null)
      const [busyId, setBusyId] = useState('')
      const [refresh, setRefresh] = useState(0)

      useEffect(() => {
        let alive = true
        let timer = null
        const run = async () => {
          setLoading(true)
          try {
            const value = await call({ action: 'list', kind, query: query.trim() })
            if (!alive) return
            setAssets(Array.isArray(value.assets) ? value.assets : [])
            if (value.counts !== null && typeof value.counts === 'object') setCounts(value.counts)
            setError('')
          } catch (reason) {
            if (!alive) return
            setError(reason instanceof Error ? reason.message : String(reason))
          } finally {
            if (alive) setLoading(false)
          }
        }
        timer = setTimeout(() => { void run() }, query.trim() === '' ? 0 : 250)
        return () => {
          alive = false
          if (timer !== null) clearTimeout(timer)
        }
      }, [kind, query, refresh])

      const insert = async (asset) => {
        if (busyId !== '') return
        setBusyId(asset.id)
        setStatus(null)
        try {
          const label = `${kindLabel(tt, asset.kind)} · ${asset.name}`
          const data = { id: asset.id, name: asset.name, kind: asset.kind, label }
          const reference = {
            source: ASSET_REFERENCE_SOURCE,
            ref: encodeAssetReference(data),
            label,
            clipboardText: label,
          }
          let inserted = false
          const actx = sessionId !== '' && ctx.sessions && typeof ctx.sessions.scope === 'function'
            ? ctx.sessions.scope(sessionId)
            : undefined
          if (inputActions && actx && typeof actx.bail === 'function'
            && typeof inputActions.captureInsertion === 'function') {
            // 直接向会话草稿插入一个引用 chip：输入框里只显示名字，提交时才展开指令。
            for (let attempt = 0; attempt < 2 && !inserted; attempt += 1) {
              try {
                inserted = actx.bail(actx, 'slash/input-insert-reference', {
                  reference,
                  span: inputActions.captureInsertion(),
                }) === true
              } catch {
                inserted = false
              }
            }
          }
          if (!inserted) {
            // 没有会话输入上下文时退回紧凑的引用文本（仍不含完整提示词）。
            const text = assetReferenceInstruction(data)
            if (inputActions && typeof inputActions.insertText === 'function'
              && typeof inputActions.captureInsertion === 'function') {
              for (let attempt = 0; attempt < 2 && !inserted; attempt += 1) {
                try {
                  inserted = inputActions.insertText(text, inputActions.captureInsertion()) === true
                } catch {
                  inserted = false
                }
              }
            }
            if (!inserted) inserted = await insertComposerText(ctx, text)
          }
          if (inserted) {
            setStatus({ kind: 'ok', text: tt('sideInserted', { name: asset.name }) })
            return
          }
          const copied = await copyToClipboard(assetReferenceInstruction(data))
          setStatus({ kind: copied ? 'ok' : 'bad', text: tt(copied ? 'sideCopied' : 'sideNoEditor') })
        } catch (reason) {
          setStatus({ kind: 'bad', text: tt('sideError', { error: reason instanceof Error ? reason.message : String(reason) }) })
        } finally {
          setBusyId('')
        }
      }

      const visibleAssets = selectedTags.length === 0
        ? assets
        : assets.filter(asset => selectedTags.every(tag => Array.isArray(asset.tags) && asset.tags.includes(tag)))
      const tagCounts = new Map()
      for (const asset of assets) {
        for (const tag of Array.isArray(asset.tags) ? asset.tags : []) {
          tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
        }
      }
      const tagOptions = [...new Set([
        ...selectedTags,
        ...assets.flatMap(asset => (Array.isArray(asset.tags) ? asset.tags : [])),
      ])].sort((a, b) => (tagCounts.get(b) || 0) - (tagCounts.get(a) || 0) || a.localeCompare(b, 'zh-Hans-CN'))
      const toggleTag = (tag) => {
        setSelectedTags(current => current.includes(tag)
          ? current.filter(item => item !== tag)
          : [...current, tag])
      }

      let listContent
      if (loading && assets.length === 0) {
        listContent = h('div', { className: 'alr-empty' }, tt('sideLoading'))
      } else if (error !== '' && assets.length === 0) {
        listContent = h('div', { className: 'alr-empty' },
          h('span', null, tt('loadFailed', { error })),
          h('button', { type: 'button', className: 'alr-btn', onClick: () => setRefresh(value => value + 1) }, tt('retry')))
      } else if (assets.length === 0) {
        listContent = h('div', { className: 'alr-empty' }, tt('sideEmpty'))
      } else if (visibleAssets.length === 0) {
        listContent = h('div', { className: 'alr-empty' }, tt('sideTagNoMatch'))
      } else {
        listContent = h('div', { className: 'alr-masonry' },
          visibleAssets.map(asset => h('button', {
            key: asset.id,
            type: 'button',
            className: 'alr-card',
            disabled: busyId !== '',
            title: tt('sideInsert'),
            onClick: () => { void insert(asset) },
          },
          asset.preview !== null
            ? h('img', { className: 'alr-card-img', src: previewUrl(asset), alt: '', loading: 'lazy', decoding: 'async' })
            : h('span', { className: 'alr-card-img alr-card-img--empty' }, icon(asset.kind, 22)),
          h('span', { className: 'alr-card-body' },
            h('span', { className: 'alr-card-name' }, asset.name)))))
      }

      return h('div', { className: 'alr-root' },
        h('style', null, SIDEBAR_CSS),
        h('div', { className: 'alr-head' },
          h('span', { className: 'alr-title' }, tt('sideTitle')),
          h('button', { type: 'button', className: 'alr-btn', disabled: loading, onClick: () => setRefresh(value => value + 1) }, tt('sideRefresh'))),
        h('div', { className: 'alr-tabs' },
          KINDS.map(item => h('button', {
            key: item,
            type: 'button',
            className: `alr-tab${kind === item ? ' on' : ''}`,
            onClick: () => { setKind(item); setSelectedTags([]); setStatus(null) },
          }, kindLabel(tt, item), ' ', String(counts[item] || 0)))),
        h('input', {
          className: 'alr-search',
          type: 'search',
          value: query,
          placeholder: tt('sideSearch'),
          'aria-label': tt('sideSearch'),
          onChange: event => setQuery(event.target.value),
        }),
        tagOptions.length > 0
          ? h(React.Fragment, null,
            h('div', { className: 'alr-tagbar' },
              h('span', null, tt('sideTagFilter')),
              selectedTags.length > 0
                ? h('button', { type: 'button', className: 'alr-tagclear', onClick: () => setSelectedTags([]) }, tt('sideTagClear'))
                : null),
            h('div', { className: 'alr-tags' },
              tagOptions.map(tag => h('button', {
                key: tag,
                type: 'button',
                className: `alr-tag${selectedTags.includes(tag) ? ' on' : ''}`,
                'aria-pressed': selectedTags.includes(tag),
                onClick: () => toggleTag(tag),
              }, tag))))
          : null,
        h('div', { className: 'alr-list' }, listContent),
        status !== null
          ? h('div', { className: `alr-status${status.kind === 'bad' ? ' bad' : ''}`, role: status.kind === 'bad' ? 'alert' : 'status' }, status.text)
          : null)
    }

    return {
      inject: ['slots', 'locale', 'sidebarRightTabs', 'inputTriggers', 'sessions'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'zh', ZH), 'dsh-aesthetic-library: zh dictionary')
        ctx.effect(() => ctx.locale.register(NS, 'en', EN), 'dsh-aesthetic-library: en dictionary')
        ctx.effect(() => ctx.inputTriggers.registerSource(createAssetReferenceSource()), 'dsh-aesthetic-library: reference codec')

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 46,
          label: () => ctx.locale.bind(NS)('title'),
        }, PanelIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, () => h(Panel, { ctx })))

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: RIGHT_TAB_ID,
          kind: RIGHT_TAB_KIND,
          multiple: false,
          title: () => ctx.locale.bind(NS)('sideTabTitle'),
          priority: 'extension',
          guide: [{
            id: RIGHT_TAB_ID,
            order: 60,
            title: () => ctx.locale.bind(NS)('sideTitle'),
            description: () => ctx.locale.bind(NS)('sideGuideDesc'),
            icon: RightSidebarIcon,
          }],
        }), 'dsh-aesthetic-library: right sidebar type')

        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: RIGHT_TAB_ID,
        }, (props) => h(RightSidebarPanel, { ctx, inputActions: props && props.inputActions, sessionId: props && props.sessionId })))

        ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: RIGHT_TAB_ID,
        }, () => h(RightSidebarTitle, { ctx })))
      },
    }
  },
})
