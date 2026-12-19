# dsh-aesthetic-library

DeepSeek Harness 的美学库插件：把一个可复用的美术风格库交给模型，也让主人能在界面里管理它。

## 它做什么

- **四种资产**：角色形象（`character`）、美学风格（`style`）、配色主题（`theme`）、动画风格（`animation`）。
- **每条资产带**：名称、说明、生成提示词、负面提示词、标签、一张预览图；预览支持 PNG / JPEG / WebP / GIF，动画风格可以直接用 GIF 动图。
- **管理界面**：左侧栏「美学库」入口 → 主面板。按类别与关键词浏览，卡片以瀑布流展示；点开卡片进入详情页，编辑字段、上传/更换/移除预览图、保存或删除，详情页可返回列表。
- **右侧栏引用**：在右侧栏的引导页点「美学库引用」打开面板；资产以卡片瀑布流展示，卡片只保留预览图与标题，可按类别、关键词以及多个标签的组合筛选；点一下就把对应资产以引用 chip 加入会话输入框（输入框里只显示资产名，提交时由 codec 展开为让模型用 `aesthetic_library` 读取完整提示词与预览图的指令；无法插入 chip 时退回紧凑引用文本或复制到剪贴板）。
- **GitHub 仓库同步**：主面板的「GitHub 同步」可链接一个 GitHub 仓库，读取仓库里的资产清单并把资产与预览图合并进本地库。已链接的仓库会记在本地；下次可一键再同步，不依赖每次重新填地址。
- **模型指导**：注册工具 `aesthetic_library`，并在系统提示词里提示模型「做任何设计相关任务前先查美学库」。命中时模型能拿到完整提示词，预览图会作为图片附件随工具结果返回。
- **空库可用**：不预置任何资产；空库时模型会被要求如实说明，不编造资产。

## 安装

在 DSH 里用插件管理器安装本目录：

```
plugin_manager install_bundle target=<本目录的绝对路径>
```

装好后在「设置 → 插件」里能看到「美学库」条目，左侧栏出现入口图标。数据默认落在 `<DSH_HOME>/aesthetic-library/`。

## 模型工具 `aesthetic_library`

| 参数 | 说明 |
| --- | --- |
| `action` | `list` 检索 / `get` 取完整内容 / `githubInspect` 检查仓库 / `githubSync` 同步仓库 |
| `kind` | `character` / `style` / `theme` / `animation`（仅 `list`） |
| `query` | 按名称、说明、提示词、标签检索（仅 `list`） |
| `limit` | `list` 最多列出多少条，默认 20，上限 50 |
| `id` / `ids` | `get` 时指定一条或多条资产 |
| `repo` / `ref` / `path` | GitHub 仓库位置（`githubInspect` / `githubSync`）；`repo` 省略时使用已链接仓库 |
| `overwrite` | `githubSync` 时是否覆盖类别和名称都相同的本地资产，默认 `true` |

`list` 返回摘要（id、类别、名称、说明、标签、有无预览图）；`get` 返回完整提示词、负面提示词、标签、预览图本地路径，并把预览图作为图片附加到工具结果。`githubInspect` 只读取清单并报告数量与警告；`githubSync` 才写本地库。

## 美学风格示例

每条风格资产都由名称、说明、生成提示词、负面提示词、标签和预览图组成。下面是几种不同方向的示例（提示词为节选；每条资产的负面提示词通常会排除低分辨率、水印、肢体畸形等）。示例图都是同一场景在不同风格下的预览。

### Frutiger Aero

![Frutiger Aero 风格示意](examples/styles/frutiger-aero.webp)

- **说明**：2000 年代中期至 2010 年代初的数字乌托邦美学；清澈天蓝与青绿、鲜绿草坪、水泡露珠、透明玻璃与果冻质感、高光反射和拟物化界面。
- **标签**：`Frutiger Aero`、`千禧年`、`玻璃质感`、`拟物化`、`高饱和`、`数字乌托邦`
- **提示词（节选）**：画面澄澈、明亮、乐观，像被阳光照透的玻璃与清水：以清澈的钴蓝、天蓝和青绿为主色，配鲜嫩的草坪绿与纯白高光；透明水泡、玻璃球、露珠、光滑弧面与流动的极光渐变；自然与科技融合，像 2007 年前后 Windows Vista/7 Aero、早期 iOS 与 Web 2.0 商业插画般洁净、通透、充满未来希望感。

### 宋式美学

![宋式美学风格示意](examples/styles/song-style.webp)

- **说明**：清雅克制的东方生活美学；天青、月白、汝窑灰、茶褐与一点朱砂，线条纤细、疏朗留白、青瓷原木与竹。
- **标签**：`国风`、`宋式`、`极简`、`青瓷`、`雅致`
- **提示词（节选）**：极简、清雅、克制的东方生活美学，取宋代瓷器、宋画与园林的审美；低饱和的天青、月白、汝窑灰、茶褐、墨黑与一点朱砂，线条纤细干净，大面积留白与不对称平衡；材质强调素纸、绢本、青瓷、原木与竹，安静、内省、雅致，不做繁复装饰。

### 双色剪影海报

![双色剪影海报风格示意](examples/styles/silhouette-poster.webp)

- **说明**：只用两种主色构成画面，人物、建筑、山峦以整块剪影与负形呈现；轮廓鲜明、版式大胆，带复古丝网印刷或现代极简海报感。
- **标签**：`剪影`、`海报`、`双色`、`版式`、`复古印刷`
- **提示词（节选）**：只用两种主色，例如墨黑与米白、深蓝与橙红；人物、建筑、山峦或场景以整块剪影和负形呈现；轮廓鲜明、版式大胆，可加入少量网点、颗粒或扁平几何形状，视觉冲击力强。

### 超扁平

![超扁平风格示意](examples/styles/superflat.webp)

- **说明**：保留清楚的平涂轮廓，让前后景挤在同一图层；明亮原色、无透视的平面空间、可爱又疏离的动漫人物与花朵图案。
- **标签**：`绘画`、`超扁平`、`波普`
- **提示词（节选）**：保留清楚的平涂轮廓，让前后景挤在同一图层；明亮原色、无透视的平面空间、可爱又疏离的动漫人物与花朵图案，线条纯粹，波普与御宅文化混合。

### 赛博朋克

![赛博朋克风格示意](examples/styles/cyberpunk.webp)

- **说明**：在高墙与霓虹之间，看见技术落到街头；高密度未来都市、巨构建筑、狭窄街道、霓虹粉紫与青蓝、雨夜反光。
- **标签**：`科幻`、`赛博朋克`、`霓虹`
- **提示词（节选）**：高密度未来都市、巨构建筑与狭窄街道，霓虹粉紫、青蓝与暗黑底色；全息招牌、雨夜反光、电线与机械义体，强烈的赛博霓虹光影，潮湿、拥挤、技术下沉的街头感。

### 科研机制示意图

![科研机制示意图风格示意](examples/styles/mechanism-diagram.webp)

- **说明**：BioRender 式科研机制示意图；白底扁平矢量、圆润图标、统一描边、柔和低饱和配色与清晰箭头／流程线，适合论文机制图、图形摘要与基金申请配图。
- **标签**：`科研`、`机制图`、`BioRender`、`扁平矢量`、`图形摘要`
- **提示词（节选）**：白色背景上的扁平矢量科学插画，细胞、蛋白、器官、分子等元素被简化为圆润干净的图标；统一粗细的深灰轮廓线，柔和的低饱和配色（蓝、青、绿、珊瑚、淡紫），清晰的箭头、虚线、连接线、流程路径与局部放大圆框；大量留白、网格对齐，不使用写实纹理与重阴影，整体清晰、精确、整洁，像高质量论文机制图与图形摘要。

## GitHub 仓库格式

仓库至少需要一个资产清单文件。设置 `path` 为目录时，按顺序查找 `aesthetic-library.json`、`library.json`、`manifest.json`；设置 `path` 为 `.json` 文件时直接读取它。

清单可以是资产数组，也可以是 `{ "version": 1, "assets": [...] }`：

```json
{
  "version": 1,
  "assets": [
    {
      "kind": "style",
      "name": "Frutiger Aero",
      "description": "大气、明亮、带一点怀旧的未来感",
      "prompt": "Frutiger Aero style, glossy blue, ...",
      "negativePrompt": "…",
      "tags": ["Aero", "2000s"],
      "preview": "previews/frutiger-aero.webp"
    }
  ]
}
```

- `kind` 必须是 `character` / `style` / `theme` / `animation`；`name` 与 `prompt` 必填，其余字段可选。
- `tags` 支持数组或逗号分隔字符串；兼容 `negative_prompt` 写法。
- `preview` 可为仓库相对路径（相对清单所在目录）、`https://raw.githubusercontent.com/...` 地址，或本地库导出的 `{"file":"<id>.png"}` 形式（解析到 `previews/` 下）。不支持仓库外的图片域名；预览图会被校验为 PNG / JPEG / WebP / GIF。
- 也可以直接把本地 `<dataDir>/library.json` 与 `previews/` 放进仓库根目录，插件能按同样方式读取。
- 合并规则是按 `kind + name` 匹配本地资产：`overwrite=true` 更新，否则跳过；不会删除本地已存在的其他资产。
- 仓库 URL 可写成 `https://github.com/owner/repo`、`owner/repo`，或带 `/tree/<ref>/<path>` 的链接；分支名含 `/` 时请拆开填 `ref`。未填 `ref` 时通过 GitHub API 获取默认分支。
- 需要私有仓库时，在 `githubTokenEnv` 指定的环境变量或 DSH 凭据里放入 GitHub token；token 不会写入链接配置文件。
- 同步通过 GitHub 的 tar.gz 仓库归档读取数据（单次上限 256 MB），不依赖 `raw.githubusercontent.com`；仓库里不要放无关的大文件。

## 数据布局

```
<dataDir>/library.json          # { version: 1, assets: [...] }
<dataDir>/previews/<id>.<ext>   # png / jpg / webp / gif
<dataDir>/github-source.json    # 可选：已链接的 GitHub 仓库与上次同步摘要
```

写操作串行执行，JSON 先写临时文件再改名。库文件损坏时会明确报错，不会静默清空。

## 配置（cordis.patch.yml）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `dataDir` | `null` | 数据目录；`null` 用 `<DSH_HOME>/aesthetic-library` |
| `maxPreviewBytes` | `5242880` | 单张预览图字节上限（1 KiB–50 MiB） |
| `maxToolImages` | `4` | `get` 时单次最多附带几张预览图（0–16） |
| `githubTokenEnv` | `GITHUB_TOKEN` | 读取 GitHub token 的环境变量 / DSH 凭据名；用于私有仓库与 API 限流 |

## 路由

- `POST /dsh-aesthetic-library/api`：管理操作（`list` / `get` / `create` / `update` / `delete` / `setPreview` / `removePreview` / `githubSource` / `githubUnlink` / `githubInspect` / `githubSync`）
- `GET /dsh-aesthetic-library/preview/<id>`：读取预览图

## 测试

```
cd dsh-aesthetic-library
npm test
```

覆盖存储增删改查、校验、预览图读写与清理、并发写、损坏检测、管理路由、GitHub 清单解析与同步、链接配置、客户端槽位注册与引用 codec。
