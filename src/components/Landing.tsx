import type { KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Box,
  Braces,
  Check,
  Code2,
  Cuboid,
  FolderOpen,
  Lock,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { Brand } from './Brand';

interface LandingProps {
  onPickFile: () => void;
  onLoadSample: () => void;
  isBusy: boolean;
  busyLabel: string | null;
  isDragging: boolean;
  error: string | null;
}

const FEATURES = [
  {
    no: '01',
    icon: Braces,
    title: '读懂每一个字节',
    text: '校验魔数、版本与长度，拆解 JSON 与 BIN 分块，得到完整的 glTF JSON、二进制布局和结构报告。',
  },
  {
    no: '02',
    icon: Cuboid,
    title: 'PBR 实时预览',
    text: '基于 Three.js 的物理渲染环境，支持轨道控制、自动旋转、线框、网格切换与骨骼动画播放。',
  },
  {
    no: '03',
    icon: Code2,
    title: '即取即用的代码',
    text: '自动生成可直接运行的 Three.js 场景代码，按模型扩展按需装配 Draco、KTX2 与 Meshopt 加载器。',
  },
];

const HERO_POINTS = ['浏览器本地解析', '支持 PBR 与骨骼动画', '代码一键复制 / 下载'];

export function Landing({
  onPickFile,
  onLoadSample,
  isBusy,
  busyLabel,
  isDragging,
  error,
}: LandingProps) {
  const handleDropzoneKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isBusy) onPickFile();
    }
  };

  return (
    <div className="landing">
      <div className="landing-backdrop" aria-hidden="true">
        <div className="orb orb--lime" />
        <div className="orb orb--blue" />
        <svg className="wire-cube" viewBox="0 0 420 420" fill="none">
          <g stroke="currentColor" strokeWidth="1">
            <path d="M210 32 366 122v180L210 392 54 302V122L210 32Z" />
            <path d="M54 122 210 212l156-90M210 212v180" />
            <path d="M210 92 300 144v104l-90 52-90-52V144l90-52Z" strokeDasharray="5 7" />
            <path d="M300 144 366 122M300 248l66 54M120 144 54 122M120 248l-66 54M210 300v92" strokeDasharray="3 8" />
            <circle cx="210" cy="32" r="4" fill="currentColor" />
            <circle cx="366" cy="122" r="4" fill="currentColor" />
            <circle cx="366" cy="302" r="4" fill="currentColor" />
            <circle cx="210" cy="392" r="4" fill="currentColor" />
            <circle cx="54" cy="302" r="4" fill="currentColor" />
            <circle cx="54" cy="122" r="4" fill="currentColor" />
            <circle cx="210" cy="212" r="4" fill="currentColor" />
          </g>
        </svg>
      </div>

      <header className="landing-header">
        <Brand />
        <div className="landing-header-meta">
          <span className="header-spec">GLB · glTF 2.0</span>
          <span className="local-pill">
            <Lock size={12} strokeWidth={2.2} />
            100% 本地解析
          </span>
        </div>
      </header>

      <main className="landing-main">
        <section className="hero">
          <div className="eyebrow">
            <span className="eyebrow-line" />
            GLB PARSER &amp; 3D VIEWER
          </div>
          <h1 className="hero-title">
            把 GLB 拆开看，
            <br />
            模型与<span className="accent-word">代码</span>同屏。
          </h1>
          <p className="hero-lead">
            上传一个 GLB 文件，实时预览 3D 模型，同时查看解析出的 glTF JSON、二进制分块详情，以及可直接运行的
            Three.js 场景代码。
          </p>
          <ul className="hero-points">
            {HERO_POINTS.map((point) => (
              <li key={point}>
                <span className="point-check">
                  <Check size={11} strokeWidth={3} />
                </span>
                {point}
              </li>
            ))}
          </ul>
          <div className="hero-stack">
            <span className="stack-label">OUTPUT</span>
            <span className="stack-item">
              <span className="stack-dot stack-dot--amber" />
              glTF JSON
            </span>
            <span className="stack-item">
              <span className="stack-dot stack-dot--blue" />
              BIN 分块
            </span>
            <span className="stack-item">
              <span className="stack-dot stack-dot--lime" />
              Three.js
            </span>
          </div>
        </section>

        <section className="upload-column" aria-label="上传 GLB 文件">
          <div className={`upload-shell ${isDragging ? 'is-dragging' : ''} ${error ? 'has-error' : ''}`}>
            <div className="upload-shell-top">
              <span className="upload-kicker">
                <span className="pulse-dot" />
                DROP ZONE
              </span>
              <span className="upload-kicker upload-kicker--right">.GLB / glTF 2.0</span>
            </div>

            <div
              className="dropzone"
              role="button"
              tabIndex={0}
              aria-label="选择或拖入 GLB 文件"
              aria-disabled={isBusy}
              onClick={() => {
                if (!isBusy) onPickFile();
              }}
              onKeyDown={handleDropzoneKeyDown}
            >
              <span className="corner corner--tl" aria-hidden="true" />
              <span className="corner corner--tr" aria-hidden="true" />
              <span className="corner corner--bl" aria-hidden="true" />
              <span className="corner corner--br" aria-hidden="true" />

              <div className="drop-visual" aria-hidden="true">
                <Cuboid size={42} strokeWidth={1.15} />
                <span className="drop-visual-badge">
                  <UploadCloud size={14} strokeWidth={2.2} />
                </span>
              </div>

              <h2 className="drop-title">
                {isBusy
                  ? busyLabel ?? '正在读取文件…'
                  : isDragging
                    ? '松开鼠标，开始解析'
                    : '拖拽 GLB 文件到这里'}
              </h2>
              <p className="drop-sub">
                或点击任意位置选择本地文件 · 单文件 · 无需上传服务器
              </p>

              <span className="btn btn-primary drop-cta">
                <FolderOpen size={16} strokeWidth={2.2} />
                选择 GLB 文件
              </span>
            </div>

            {error && (
              <div className="upload-error" role="alert">
                <AlertCircle size={16} strokeWidth={2.2} />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              className="sample-btn"
              onClick={onLoadSample}
              disabled={isBusy}
            >
              <span className="sample-icon" aria-hidden="true">
                <Box size={18} strokeWidth={1.8} />
              </span>
              <span className="sample-copy">
                <strong>没有现成的模型？先看看示例</strong>
                <small>DamagedHelmet.glb · PBR 金属材质 · 3.6 MB</small>
              </span>
              <span className="sample-go">
                <Sparkles size={13} />
                载入示例
                <ArrowUpRight size={13} />
              </span>
            </button>
          </div>

          <p className="local-note">
            <ShieldCheck size={14} />
            文件只在浏览器本地解析，不会上传到任何服务器。
          </p>
        </section>
      </main>

      <section className="feature-strip" aria-label="功能特性">
        {FEATURES.map(({ no, icon: Icon, title, text }) => (
          <article className="feature-card" key={no}>
            <span className="feature-no">{no}</span>
            <div className="feature-copy">
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
            <span className="feature-icon" aria-hidden="true">
              <Icon size={18} strokeWidth={1.7} />
            </span>
          </article>
        ))}
      </section>

      <footer className="landing-footer">
        <span>GLB LAB · 2026</span>
        <span>PARSE · INSPECT · RENDER</span>
      </footer>
    </div>
  );
}
