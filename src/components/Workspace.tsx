import { Box, FolderOpen } from 'lucide-react';
import { Brand } from './Brand';
import { ModelViewer } from './ModelViewer';
import { CodePanel } from './CodePanel';
import { formatBytes } from '../lib/glb';
import type { LoadedModel } from '../types';

interface WorkspaceProps {
  model: LoadedModel;
  onPickFile: () => void;
  onGoHome: () => void;
}

export function Workspace({ model, onPickFile, onGoHome }: WorkspaceProps) {
  const { parsed } = model;
  const gltfVersion = parsed.json.asset?.version ?? '2.0';

  return (
    <div className="workspace">
      <header className="workspace-header">
        <div className="workspace-left">
          <button
            type="button"
            className="brand-button"
            onClick={onGoHome}
            title="返回上传页"
            aria-label="返回 GLB LAB 上传页"
          >
            <Brand compact />
          </button>
          <span className="header-divider" aria-hidden="true" />
          <div className="file-chip">
            <span className="file-chip-icon" aria-hidden="true">
              <Box size={17} strokeWidth={1.8} />
            </span>
            <div className="file-chip-copy">
              <span className="file-chip-name" title={model.fileName}>
                {model.fileName}
              </span>
              <span className="file-chip-meta">
                {formatBytes(model.fileSize)} · GLB v{parsed.version} · glTF {gltfVersion}
                {model.isSample ? ' · 示例模型' : ''}
              </span>
            </div>
          </div>
        </div>

        <div className="workspace-right">
          <span className="parse-status" title="文件已在本地完成解析">
            <span className="parse-status-dot" />
            解析完成
          </span>
          <button type="button" className="btn btn-outline btn-sm" onClick={onPickFile}>
            <FolderOpen size={15} strokeWidth={2.1} />
            更换文件
          </button>
        </div>
      </header>

      <main className="workspace-main">
        <section className="viewer-column" aria-label="3D 模型预览">
          <ModelViewer model={model} />
        </section>
        <section className="code-column" aria-label="解析代码与结构">
          <CodePanel model={model} />
        </section>
      </main>
    </div>
  );
}
