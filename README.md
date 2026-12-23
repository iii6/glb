# GLB LAB · 3D 模型解析工作台

上传一个 `.glb` 文件，在同一个界面里看到 **实时 3D 预览** 与 **解析出的数据/代码**：glTF JSON 源码、可直接运行的 Three.js 场景代码，以及 GLB 二进制分块与结构报告。

所有解析、代码生成与渲染都在浏览器本地完成，文件不会上传到任何服务器。

**在线访问**：<https://iii6.github.io/glb/>（由 GitHub Pages 托管，推送 `main` 分支后自动部署）

## 功能

- **上传与校验**：点击选择或全页拖拽 `.glb`；校验文件头（魔数 `glTF`、容器版本、总长度）、分块边界、JSON 合法性，错误信息会具体指出问题（例如「文件魔数不匹配，读到 0x…」）。同时给出警告类提示，如末尾多余字节、未知分块、未对齐分块、BIN 分块偏小等。
- **3D 预览**（Three.js r188）：
  - 基于物理的材质与环境光照（`RoomEnvironment` + PMREM），ACES 色调映射、软阴影；
  - 轨道控制（旋转 / 缩放 / 平移）、自动旋转、线框模式、地面网格、重置视角、全屏；
  - 按模型包围盒自动取景；
  - 骨骼/变形动画：自动识别 `animations`，可切换片段、播放/暂停、拖动进度；
  - 按需启用 Draco、KTX2 / Basis、Meshopt 解码器（本地资源位于 `public/vendor/`）。
- **解析输出**
  - **glTF JSON**：格式化后的完整 JSON，带行号与语法高亮，可复制 / 下载为 `.gltf.json`；**点击任意条目即可在左侧 3D 模型中高亮对应部件**；
  - **Three.js**：根据当前模型动态生成的独立场景脚本（含渲染器、灯光、阴影、自动取景、动画播放；若模型使用了 Draco / KTX2 / Meshopt 扩展会自动装配对应 loader），可复制 / 下载为 `.three.js`；
  - **文件概览**：二进制布局条、HEADER / JSON / BIN / 未知分块明细、glTF 摘要、扩展与特性、结构警告，可复制 / 下载文本报告。
- **代码 ↔ 模型联动**：在 `glTF JSON` 标签页点击条目，3D 预览会压暗其余部件，并用青柠色脉冲发光 + 线框圈出相关网格；可点击浮层上的「聚焦」把镜头对准该部件，按 `Esc`、点击浮层 `×` 或再次点击同一行清除高亮。
- **响应式**：桌面端左右分屏；窄屏（≤1180px）自动改为上下布局，手机端可完整浏览与操作。
- **示例模型**：内置 `DamagedHelmet.glb`，无需准备文件即可体验。

## 快速开始

需要 Node.js 20+（建议 22+）。

```bash
npm install      # 安装依赖
npm run dev      # 启动开发服务器：http://localhost:5199
npm run build    # 类型检查 + 生产构建到 dist/
npm run preview  # 预览生产构建
npm test         # 运行 Vitest 单元测试
```

> 开发服务器固定使用 `5199` 端口（`strictPort`），避免与其他本地项目常用的 `5173` 冲突；可在 `vite.config.ts` 中修改。`npm run preview` 预览的是带 `/glb/` 前缀的生产构建，地址为 `http://localhost:4174/glb/`。

## 部署（GitHub Pages）

仓库：<https://github.com/iii6/glb> · 在线地址：<https://iii6.github.io/glb/>

- `.github/workflows/deploy.yml` 会在每次推送到 `main` 时自动执行：安装依赖 → 运行测试 → 构建 → 上传并部署到 GitHub Pages（也可在 Actions 页面手动触发）。
- GitHub Pages 项目站点位于 `/glb/` 子路径，因此 `vite.config.ts` 在生产构建时设置 `base: '/glb/'`；本地 `npm run dev` 仍使用根路径 `/`。
- 示例模型、解码器与报告下载均使用相对 `base` 的地址，无需额外配置即可在子路径下正常工作。
- 首次部署前需在仓库 Settings → Pages 中将 Source 设为 **GitHub Actions**（本仓库已通过 API 完成设置）。

### 点击代码，高亮模型部件

在 `glTF JSON` 标签页中，带灰色小圆点的行是「可定位条目」；点击条目内任意一行即可在 3D 视图中高亮对应部件，点击条目的首行还支持键盘 `Enter` / `Space`。左侧浮层会显示当前高亮对象、图元数量，并提供「聚焦」与「清除」。

映射规则（`src/lib/inspect.ts`）：

| glTF 条目 | 3D 中高亮的内容 |
| --- | --- |
| `scenes[i]` | 场景根节点及其所有后代节点引用的网格 |
| `nodes[i]` | 该节点及后代节点引用的网格 |
| `meshes[i]` / `meshes[i].primitives[j]` | 对应网格 / 单个图元 |
| `materials[i]` | 所有使用该材质的图元 |
| `accessors[i]` / `bufferViews[i]` / `buffers[i]` | 通过顶点属性、索引、稀疏数据、材质贴图间接引用它们的图元 |
| `textures[i]` / `images[i]` / `samplers[i]` | 通过材质贴图引用它们的图元 |
| `skins[i]` | 使用该蒙皮的节点所带的网格 |
| `animations[i]` | 动画驱动的骨骼及父节点上的网格；若驱动的是蒙皮关节（通常与网格节点不是父子关系），则通过 `skins[].joints` 找到对应的蒙皮网格 |
| `cameras[i]` / 未被场景使用的资源 | 不关联可见网格时提示「未关联可见网格」，不影响模型显示 |

高亮期间其余网格会被压暗；具有 PBR 材质的部件会脉冲发光，非蒙皮/非变形网格还会叠加青柠色线框。切换线框模式或清除高亮后，原始材质会完整恢复。被多个节点复用的网格（例如车轮）会同时高亮所有实例，浮层按实际网格实例数显示。

### 生成代码的使用方法

在「Three.js」标签页点击下载，得到例如 `DamagedHelmet.three.js`。把它和同名 GLB 模型放在同一目录，然后：

```bash
npm install three
npx vite   # 或任意静态 HTTP 服务器
```

打开页面即可看到与工作台一致的渲染效果。生成代码默认通过 CDN 加载 Draco / KTX2 解码器（仅当模型需要时）；也可以替换为本地 `public/vendor/` 路径。

## 项目结构

```
.github/workflows/deploy.yml       # GitHub Pages 自动构建与部署
public/
  favicon.svg
  models/DamagedHelmet.glb        # 内置示例模型（Khronos glTF-Sample-Assets）
  vendor/draco/*                  # Draco 解码器
  vendor/basis/*                  # KTX2 / Basis 转码器
src/
  App.tsx                         # 页面状态：上传、校验、示例、拖拽、错误提示
  components/
    Landing.tsx                   # 落地页（标题、上传面板、特性条）
    Workspace.tsx                 # 工作台头部、左右分栏与高亮选中状态
    ModelViewer.tsx               # Three.js 场景、工具栏、动画条、统计栏、部件高亮浮层
    CodePanel.tsx                 # JSON / Three.js / 概览 标签页、定位提示栏与复制下载
    CodeBlock.tsx                 # Prism 高亮 + 行号 + 可点击定位的 JSON 行
    OverviewPanel.tsx             # 二进制布局与 glTF 摘要
    DropOverlay.tsx               # 全页拖拽提示层
    Brand.tsx
  lib/
    glb.ts                        # 自行实现的 GLB 解析器、统计、错误与报告生成
    codegen.ts                    # Three.js 场景代码生成
    inspect.ts                    # glTF JSON 行 ↔ 条目的索引及条目 → 图元/网格的解析
    browser.ts                    # 剪贴板 / 文件下载
    glb.test.ts                   # 解析器与代码生成测试
    inspect.test.ts               # 代码定位与部件映射测试
  styles/                         # base / landing / workspace / code / overview / responsive
  types.ts
```

## 解析器行为（`src/lib/glb.ts`）

`parseGLB(input)` 接受 `ArrayBuffer | Uint8Array`，校验失败时抛出带 `code` 的 `GLBParseError`：

| code | 含义 |
| --- | --- |
| `TOO_SMALL` | 不足 12 字节的 GLB 文件头 |
| `BAD_MAGIC` | 魔数不是 `glTF`（`0x46546C67`） |
| `UNSUPPORTED_VERSION` | 容器版本不是 2 |
| `BAD_LENGTH` | 声明总长度小于 12 字节 |
| `TRUNCATED` | 声明长度大于实际长度、分块头或分块数据越界 |
| `BAD_CHUNK` | 首个分块不是 JSON、重复 JSON 分块 |
| `MISSING_JSON` | 没有任何分块 / 缺少 JSON 分块 |
| `BAD_JSON` | JSON 解析失败、根不是对象、缺少 `asset.version` |
| `UNSUPPORTED_GLTF` | `asset.version` 不是 2.x |

解析成功后会计算网格 / 图元 / 三角面（按 `TRIANGLES`、`TRIANGLE_STRIP`、`TRIANGLE_FAN` 绘制模式）/ 顶点 / 材质 / 纹理 / 动画 / 蒙皮等统计，并给出非致命警告。

## 测试

`npm test` 会运行 40 个用例（`src/lib/glb.test.ts` 27 个 + `src/lib/inspect.test.ts` 13 个）：

- 真实示例 `DamagedHelmet.glb`：头部与分块布局、字节精确覆盖、统计值（15,452 三角面 / 14,556 顶点）、结构报告；
- 合成 GLB：上述全部错误码、尾随字节、未知分块、BIN 偏小、4 字节对齐警告、三角面统计；
- 代码生成：为示例模型和带 Draco/KTX2/Meshopt/动画的合成文档生成代码，并用 `node --check` 验证生成结果是合法 ES Module；
- 代码定位：真实示例 JSON 的行 → 条目映射（材质、网格、图元、节点、纹理、图像、访问器缓冲、缓冲区及非条目行），以及多部件合成场景中各条目类型 → 图元键的解析（场景 / 节点层级、网格、图元、材质、访问器 / 缓冲区 / 贴图链路、蒙皮、经由关节的动画、越界目标与同一行内的嵌套覆盖）。

## 技术栈

React 19 · TypeScript · Vite 8 · Three.js 0.188 · lucide-react · prism-react-renderer · Vitest · 本地字体（Inter / Space Grotesk / JetBrains Mono，`@fontsource-variable`）

## 第三方资源

- `DamagedHelmet.glb`：来自 [Khronos glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets)（作者 theblueturtle_，CC BY 4.0）。
- Draco 解码器与 Basis 转码器：来自 Three.js 示例资源（Apache-2.0 / BSD 类许可，详见各自文件头）。
