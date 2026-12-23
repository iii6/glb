import { UploadCloud } from 'lucide-react';

interface DropOverlayProps {
  hasModel: boolean;
}

export function DropOverlay({ hasModel }: DropOverlayProps) {
  return (
    <div className="drop-overlay" aria-hidden="true">
      <div className="drop-overlay-card">
        <span className="drop-overlay-icon">
          <UploadCloud size={30} strokeWidth={1.7} />
        </span>
        <strong>松开鼠标，载入新模型</strong>
        <span>
          {hasModel ? '将替换当前打开的模型与解析结果' : '支持 .glb 文件 · glTF 2.0'}
        </span>
      </div>
    </div>
  );
}
