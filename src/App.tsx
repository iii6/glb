import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { AlertCircle, LoaderCircle, X } from 'lucide-react';
import { Landing } from './components/Landing';
import { Workspace } from './components/Workspace';
import { DropOverlay } from './components/DropOverlay';
import { GLBParseError, parseGLB } from './lib/glb';
import { generateThreeCode } from './lib/codegen';
import type { LoadedModel } from './types';

const SAMPLE_FILE_NAME = 'DamagedHelmet.glb';

function hasFilePayload(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

export default function App() {
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const loadTokenRef = useRef(0);
  const modelIdRef = useRef(0);
  const dragDepthRef = useRef(0);

  const openPicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const loadModelFromFile = useCallback(async (file: File, isSample = false) => {
    setError(null);

    if (!/\.glb$/i.test(file.name)) {
      const ext = file.name.includes('.') ? `.${file.name.split('.').pop()}` : '无扩展名';
      setError(`仅支持 .glb 文件，当前选择的是「${file.name}」（${ext}）。请重新选择 GLB 模型。`);
      return;
    }

    if (file.size === 0) {
      setError(`「${file.name}」是一个空文件（0 字节），无法解析。`);
      return;
    }

    const token = loadTokenRef.current + 1;
    loadTokenRef.current = token;
    setBusyLabel(isSample ? '正在载入示例模型…' : `正在解析 ${file.name}…`);

    try {
      const buffer = await file.arrayBuffer();
      if (token !== loadTokenRef.current) return;

      const parsed = parseGLB(buffer);
      const threeCode = generateThreeCode(parsed, file.name);
      if (token !== loadTokenRef.current) return;

      modelIdRef.current += 1;
      setModel({
        id: `glb-${modelIdRef.current}`,
        fileName: file.name,
        fileSize: file.size,
        buffer,
        parsed,
        threeCode,
        isSample,
      });
    } catch (caught) {
      if (token !== loadTokenRef.current) return;
      if (caught instanceof GLBParseError) {
        setError(caught.message);
      } else if (caught instanceof Error) {
        setError(`读取文件失败：${caught.message}`);
      } else {
        setError('解析文件时发生未知错误，请重试。');
      }
    } finally {
      if (token === loadTokenRef.current) {
        setBusyLabel(null);
      }
    }
  }, []);

  const loadSample = useCallback(async () => {
    setError(null);
    const token = loadTokenRef.current + 1;
    loadTokenRef.current = token;
    setBusyLabel('正在载入示例模型…');

    try {
      const response = await fetch(`${import.meta.env.BASE_URL}models/${SAMPLE_FILE_NAME}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      if (token !== loadTokenRef.current) return;

      const file = new File([blob], SAMPLE_FILE_NAME, { type: 'model/gltf-binary' });
      await loadModelFromFile(file, true);
    } catch {
      if (token !== loadTokenRef.current) return;
      setBusyLabel(null);
      setError('示例模型加载失败。请检查网络连接，或直接上传本地 GLB 文件。');
    }
  }, [loadModelFromFile]);

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // Reset so picking the same file again still fires a change event.
      event.target.value = '';
      if (file) void loadModelFromFile(file);
    },
    [loadModelFromFile],
  );

  // Keep the page at the top when moving between landing and workspace,
  // or when loading another model while scrolled down on small screens.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [model]);

  // A workspace error toast must not block the UI forever; fade it out on its own.
  useEffect(() => {
    if (!error || !model) return;
    const timer = window.setTimeout(() => setError(null), 7000);
    return () => window.clearTimeout(timer);
  }, [error, model]);

  // File drag & drop anywhere in the page.
  useEffect(() => {
    const handleDragEnter = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setIsDragging(true);
    };

    const handleDragOver = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };

    const handleDragLeave = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragging(false);
    };

    const handleDrop = (event: DragEvent) => {
      if (!hasFilePayload(event)) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);

      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      // Prefer the first .glb when several files are dropped together.
      const file = files.find((item) => /\.glb$/i.test(item.name)) ?? files[0];
      void loadModelFromFile(file);
    };

    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);

    return () => {
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('drop', handleDrop);
    };
  }, [loadModelFromFile]);

  const goHome = useCallback(() => {
    loadTokenRef.current += 1;
    setBusyLabel(null);
    setError(null);
    setModel(null);
  }, []);

  return (
    <div className="app">
      {model ? (
        <Workspace key={model.id} model={model} onPickFile={openPicker} onGoHome={goHome} />
      ) : (
        <Landing
          onPickFile={openPicker}
          onLoadSample={() => void loadSample()}
          isBusy={busyLabel !== null}
          busyLabel={busyLabel}
          isDragging={isDragging}
          error={error}
        />
      )}

      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept=".glb,model/gltf-binary"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleInputChange}
      />

      {isDragging && <DropOverlay hasModel={model !== null} />}

      {model && busyLabel && (
        <div className="busy-overlay" role="status" aria-live="polite">
          <div className="busy-card">
            <LoaderCircle size={18} className="spin" />
            <span>{busyLabel}</span>
          </div>
        </div>
      )}

      {model && error && (
        <div className="toast toast--error" role="alert">
          <span className="toast-icon">
            <AlertCircle size={17} />
          </span>
          <div className="toast-copy">
            <strong>无法解析这个文件</strong>
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="toast-close"
            onClick={() => setError(null)}
            aria-label="关闭错误提示"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
