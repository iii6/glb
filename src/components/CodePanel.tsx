import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, MousePointerClick, X } from 'lucide-react';
import { CodeBlock } from './CodeBlock';
import { OverviewPanel } from './OverviewPanel';
import { copyText, downloadTextFile } from '../lib/browser';
import { formatBytes, formatReport } from '../lib/glb';
import { safeFileBase } from '../lib/codegen';
import type { InspectTarget, JsonLineIndex } from '../lib/inspect';
import type { LoadedModel } from '../types';

type TabId = 'json' | 'three' | 'overview';
type CopyState = 'idle' | 'copied' | 'failed';

const TABS: Array<{ id: TabId; label: string; badge: string; badgeClass: string }> = [
  { id: 'json', label: 'glTF JSON', badge: '{}', badgeClass: 'badge--json' },
  { id: 'three', label: 'Three.js', badge: 'JS', badgeClass: 'badge--js' },
  { id: 'overview', label: '文件概览', badge: 'GL', badgeClass: 'badge--overview' },
];

interface OutputInfo {
  text: string;
  fileName: string;
  mime: string;
  meta: string;
  tabLabel: string;
  language: 'json' | 'javascript' | null;
}

interface CodePanelProps {
  model: LoadedModel;
  jsonIndex: JsonLineIndex;
  selectedTarget: InspectTarget | null;
  /** Number of model primitives matched by the selected target. */
  highlightCount: number;
  onSelectTarget: (target: InspectTarget) => void;
  onClearTarget: () => void;
}

export function CodePanel({
  model,
  jsonIndex,
  selectedTarget,
  highlightCount,
  onSelectTarget,
  onClearTarget,
}: CodePanelProps) {
  const { parsed, threeCode, fileName } = model;
  const [tab, setTab] = useState<TabId>('json');
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const resetTimerRef = useRef<number | null>(null);

  const outputs = useMemo<Record<TabId, OutputInfo>>(() => {
    const base = safeFileBase(fileName);
    const jsonLines = parsed.jsonText.replace(/\n$/, '').split('\n').length;
    const threeLines = threeCode.replace(/\n$/, '').split('\n').length;
    const report = formatReport(parsed, fileName);

    return {
      json: {
        text: parsed.jsonText,
        fileName: `${base}.gltf.json`,
        mime: 'application/json',
        meta: `JSON · ${parsed.jsonText.length > 0 ? jsonLines.toLocaleString('en-US') : 0} 行 · ${formatBytes(parsed.jsonByteLength)} 分块数据`,
        tabLabel: 'glTF JSON 源码',
        language: 'json',
      },
      three: {
        text: threeCode,
        fileName: `${base}.three.js`,
        mime: 'text/javascript',
        meta: `JavaScript · ${threeLines.toLocaleString('en-US')} 行 · 可直接运行的场景代码`,
        tabLabel: '生成的 Three.js 代码',
        language: 'javascript',
      },
      overview: {
        text: report,
        fileName: `${base}.report.txt`,
        mime: 'text/plain',
        meta: `结构报告 · ${parsed.chunks.length} 个分块 · ${
          parsed.warnings.length > 0 ? `${parsed.warnings.length} 条提示` : '校验通过'
        }`,
        tabLabel: 'GLB 文件结构概览',
        language: null,
      },
    };
  }, [fileName, parsed, threeCode]);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const current = outputs[tab];

  const selectTab = (next: TabId) => {
    setTab(next);
    setCopyState('idle');
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  const scheduleReset = () => {
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      resetTimerRef.current = null;
    }, 1900);
  };

  const handleCopy = async () => {
    const ok = await copyText(current.text);
    setCopyState(ok ? 'copied' : 'failed');
    scheduleReset();
  };

  const handleDownload = () => {
    downloadTextFile(current.fileName, current.text, current.mime);
  };

  return (
    <div className="code-panel">
      <div className="code-tabs-row">
        <div className="code-tabs" role="tablist" aria-label="解析输出视图">
          {TABS.map((item) => {
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`code-tab-${item.id}`}
                aria-selected={selected}
                aria-controls="code-view-panel"
                tabIndex={selected ? 0 : -1}
                className={`code-tab ${selected ? 'is-active' : ''}`}
                onClick={() => selectTab(item.id)}
              >
                <span className={`tab-badge ${item.badgeClass}`} aria-hidden="true">
                  {item.badge}
                </span>
                <span className="tab-label">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="code-actions">
          <button
            type="button"
            className={`code-action ${copyState === 'copied' ? 'is-success' : ''} ${
              copyState === 'failed' ? 'is-failed' : ''
            }`}
            onClick={() => void handleCopy()}
            title={`复制当前 ${current.tabLabel}`}
            aria-label={`复制${current.tabLabel}`}
          >
            {copyState === 'copied' ? (
              <Check size={14} strokeWidth={2.4} />
            ) : (
              <Copy size={14} strokeWidth={1.9} />
            )}
            <span>
              {copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制'}
            </span>
          </button>
          <button
            type="button"
            className="code-action"
            onClick={handleDownload}
            title={`下载 ${current.fileName}`}
            aria-label={`下载 ${current.fileName}`}
          >
            <Download size={14} strokeWidth={1.9} />
            <span>下载</span>
          </button>
        </div>
      </div>

      <div className="code-filebar">
        <span className="filebar-name" title={current.fileName}>
          <span className={`filebar-dot filebar-dot--${tab}`} aria-hidden="true" />
          {current.fileName}
        </span>
        <span className="filebar-meta">{current.meta}</span>
      </div>

      {tab === 'json' && (
        <div className={`inspect-bar ${selectedTarget ? 'has-target' : ''}`} aria-live="polite">
          {selectedTarget ? (
            <>
              <span className="inspect-bar-live" aria-hidden="true" />
              <span className="inspect-bar-label">
                正在高亮 <strong>{selectedTarget.label}</strong>
                <span className="inspect-bar-count">
                  {highlightCount > 0 ? `${highlightCount} 个图元` : '未关联可见网格'}
                </span>
              </span>
              <button
                type="button"
                className="inspect-bar-clear"
                onClick={onClearTarget}
                title="清除高亮（Esc）"
              >
                <X size={12} strokeWidth={2.2} />
                <span>清除</span>
              </button>
            </>
          ) : (
            <>
              <MousePointerClick size={13} strokeWidth={1.9} aria-hidden="true" />
              <span className="inspect-bar-label">
                点击任意 JSON 条目，在左侧 3D 模型中高亮对应部件
              </span>
            </>
          )}
        </div>
      )}

      <div
        className="code-content"
        id="code-view-panel"
        role="tabpanel"
        aria-labelledby={`code-tab-${tab}`}
      >
        {tab === 'overview' || !current.language ? (
          <OverviewPanel parsed={parsed} />
        ) : (
          <CodeBlock
            key={`${model.id}-${tab}`}
            code={current.text}
            language={current.language}
            label={current.tabLabel}
            lineIndex={tab === 'json' ? jsonIndex : undefined}
            selectedTarget={tab === 'json' ? selectedTarget : null}
            onSelectTarget={tab === 'json' ? onSelectTarget : undefined}
          />
        )}
      </div>
    </div>
  );
}
