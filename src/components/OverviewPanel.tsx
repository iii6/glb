import { AlertTriangle, Check } from 'lucide-react';
import {
  formatBytes,
  formatHex,
  formatNumber,
  getDefaultSceneName,
  getSceneRootNames,
  type GLBChunkKind,
  type ParsedGLB,
} from '../lib/glb';

interface OverviewPanelProps {
  parsed: ParsedGLB;
}

interface ChunkRow {
  key: string;
  badge: string;
  kind: 'header' | GLBChunkKind;
  title: string;
  typeHex: string;
  description: string;
  size: number;
  offset: number;
}

function formatShare(bytes: number, total: number): string {
  if (total <= 0) return '0%';
  const share = (bytes / total) * 100;
  if (share > 0 && share < 0.01) return '<0.01%';
  return `${share.toFixed(2)}%`;
}

export function OverviewPanel({ parsed }: OverviewPanelProps) {
  const { json, stats, chunks, warnings, header } = parsed;
  const total = parsed.actualLength;
  const sceneIndex = typeof json.scene === 'number' ? json.scene : 0;
  const generators = json.asset?.generator || '未声明';

  const usedExtensions = Array.from(
    new Set([...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])]),
  );
  const requiredExtensions = new Set(json.extensionsRequired ?? []);

  const rows: ChunkRow[] = [
    {
      key: 'header',
      badge: 'HDR',
      kind: 'header',
      title: '文件头 Header',
      typeHex: formatHex(header.magic, 8),
      description: `魔数 "glTF" · 容器版本 ${parsed.version} · 声明总长度 ${formatNumber(header.length)} 字节`,
      size: 12,
      offset: 0,
    },
    ...chunks.map((chunk): ChunkRow => {
      if (chunk.kind === 'json') {
        return {
          key: `chunk-${chunk.index}`,
          badge: 'JSON',
          kind: 'json',
          title: 'JSON 分块 · glTF 文档',
          typeHex: chunk.typeHex,
          description: '场景、节点、网格、材质与动画的完整描述',
          size: chunk.byteLength,
          offset: chunk.offset,
        };
      }
      if (chunk.kind === 'bin') {
        return {
          key: `chunk-${chunk.index}`,
          badge: 'BIN',
          kind: 'bin',
          title: 'BIN 分块 · 二进制缓冲区',
          typeHex: chunk.typeHex,
          description: `${formatNumber(stats.bufferViews)} 个缓冲区视图 · 几何顶点、索引与内嵌纹理`,
          size: chunk.byteLength,
          offset: chunk.offset,
        };
      }
      return {
        key: `chunk-${chunk.index}`,
        badge: `#${chunk.index}`,
        kind: 'unknown',
        title: `未知分块 · ${chunk.typeLabel}`,
        typeHex: chunk.typeHex,
        description: '未识别的扩展分块，解析时已跳过',
        size: chunk.byteLength,
        offset: chunk.offset,
      };
    }),
  ];

  const rootNames = getSceneRootNames(parsed);

  const summaryItems: Array<{ label: string; value: string; title?: string }> = [
    { label: '生成器', value: generators, title: generators },
    {
      label: '默认场景',
      value: `${getDefaultSceneName(parsed)} · scene ${sceneIndex}`,
      title: rootNames.length > 0 ? `根节点：${rootNames.join('、')}` : undefined,
    },
    { label: '节点 / 网格', value: `${formatNumber(stats.nodes)} / ${formatNumber(stats.meshes)}` },
    { label: '图元 / 材质', value: `${formatNumber(stats.primitives)} / ${formatNumber(stats.materials)}` },
    { label: '三角面 / 顶点', value: `${formatNumber(stats.triangles)} / ${formatNumber(stats.vertices)}` },
    { label: '纹理 / 图像', value: `${formatNumber(stats.textures)} / ${formatNumber(stats.images)}` },
    { label: '动画 / 皮肤', value: `${formatNumber(stats.animations)} / ${formatNumber(stats.skins)}` },
    { label: '访问器 / 缓冲视图', value: `${formatNumber(stats.accessors)} / ${formatNumber(stats.bufferViews)}` },
  ];

  return (
    <div className="overview-scroll">
      <div className={`valid-card ${warnings.length > 0 ? 'has-warnings' : 'is-ok'}`}>
        <span className="valid-icon" aria-hidden="true">
          {warnings.length > 0 ? <AlertTriangle size={18} /> : <Check size={18} strokeWidth={2.6} />}
        </span>
        <div className="valid-copy">
          <strong>
            {warnings.length > 0 ? `解析完成，有 ${warnings.length} 条提示` : 'GLB 结构校验通过'}
          </strong>
          <p>
            GLB v{parsed.version} · binary glTF {json.asset?.version ?? '2.0'} · {chunks.length}{' '}
            个分块 · 长度声明{parsed.declaredLength === parsed.actualLength ? '一致' : '不一致'}
          </p>
        </div>
      </div>

      <section className="overview-section">
        <div className="overview-heading">
          <span>二进制布局</span>
          <span className="overview-mono">
            {formatNumber(total)} B · {formatBytes(total)}
          </span>
        </div>

        <div className="layout-bar" role="img" aria-label="GLB 各分块大小占比">
          {rows.map((row) => (
            <span
              key={row.key}
              className={`layout-seg layout-seg--${row.kind}`}
              style={{ flexGrow: Math.max(row.size, 1) }}
              title={`${row.badge} · ${formatBytes(row.size)} · ${formatShare(row.size, total)}`}
            />
          ))}
        </div>

        <div className="layout-legend">
          {rows.map((row) => (
            <span className="legend-item" key={row.key}>
              <span className={`legend-dot legend-dot--${row.kind}`} />
              <span className="legend-name">
                {row.kind === 'header' ? 'HEADER' : row.kind === 'json' ? 'JSON' : row.kind === 'bin' ? 'BIN' : row.badge}
              </span>
              <span className="legend-value">{formatBytes(row.size)}</span>
              <span className="legend-share">{formatShare(row.size, total)}</span>
            </span>
          ))}
        </div>

        <div className="chunk-list">
          {rows.map((row) => (
            <div className="chunk-row" key={row.key}>
              <span className={`chunk-badge chunk-badge--${row.kind}`}>{row.badge}</span>
              <div className="chunk-main">
                <div className="chunk-title">
                  <strong>{row.title}</strong>
                  <code>{row.typeHex}</code>
                </div>
                <p>{row.description}</p>
              </div>
              <div className="chunk-size">
                <strong>{formatNumber(row.size)} B</strong>
                <span>偏移 {formatHex(row.offset, 4)}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="overview-section">
        <div className="overview-heading">
          <span>glTF 摘要</span>
          <span className="overview-mono">binary glTF {json.asset?.version ?? '2.0'}</span>
        </div>
        <dl className="summary-grid">
          {summaryItems.map((item) => (
            <div className="summary-item" key={item.label} title={item.title}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="overview-section">
        <div className="overview-heading">
          <span>扩展与特性</span>
          <span className="overview-mono">
            {usedExtensions.length > 0 ? `${usedExtensions.length} 个扩展` : '核心规范'}
          </span>
        </div>
        {usedExtensions.length > 0 ? (
          <div className="ext-chips">
            {usedExtensions.map((ext) => (
              <span className="ext-chip" key={ext}>
                <code>{ext}</code>
                {requiredExtensions.has(ext) && <em>必需</em>}
              </span>
            ))}
          </div>
        ) : (
          <p className="overview-muted">
            未使用扩展，模型完全基于 glTF 2.0 核心规范，可被大多数加载器直接读取。
          </p>
        )}
      </section>

      {warnings.length > 0 && (
        <section className="overview-section">
          <div className="overview-heading">
            <span>解析提示</span>
            <span className="overview-mono">{warnings.length} 条</span>
          </div>
          <div className="warning-card">
            <div className="warning-card-head">
              <AlertTriangle size={15} />
              解析器发现以下需要注意的地方
            </div>
            <ul>
              {warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
