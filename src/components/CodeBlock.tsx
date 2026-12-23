import type { KeyboardEvent, MouseEvent } from 'react';
import { Highlight, type PrismTheme } from 'prism-react-renderer';
import type { InspectTarget, JsonLineIndex } from '../lib/inspect';

const codeTheme: PrismTheme = {
  plain: {
    color: '#d5dae3',
    backgroundColor: 'transparent',
  },
  styles: [
    {
      types: ['comment', 'prolog', 'doctype', 'cdata'],
      style: { color: '#5f6878', fontStyle: 'italic' },
    },
    {
      types: ['property', 'key', 'attr-name'],
      style: { color: '#9cc2ff' },
    },
    {
      types: ['string', 'char', 'attr-value', 'template-string', 'regex'],
      style: { color: '#b9e58e' },
    },
    {
      types: ['number', 'boolean', 'null', 'constant', 'symbol', 'unit'],
      style: { color: '#f3b56c' },
    },
    {
      types: ['keyword', 'atrule', 'selector'],
      style: { color: '#d4a5f7' },
    },
    {
      types: ['function', 'function-variable', 'method'],
      style: { color: '#82cfff' },
    },
    {
      types: ['class-name', 'builtin', 'maybe-class-name'],
      style: { color: '#f0d983' },
    },
    {
      types: ['operator', 'punctuation'],
      style: { color: '#818a99' },
    },
    {
      types: ['tag'],
      style: { color: '#f38ba8' },
    },
  ],
};

interface CodeBlockProps {
  code: string;
  language: 'json' | 'javascript';
  label: string;
  /** Present on the glTF JSON tab: maps lines to inspectable glTF entries. */
  lineIndex?: JsonLineIndex;
  selectedTarget?: InspectTarget | null;
  onSelectTarget?: (target: InspectTarget) => void;
}

export function CodeBlock({
  code,
  language,
  label,
  lineIndex,
  selectedTarget = null,
  onSelectTarget,
}: CodeBlockProps) {
  const source = code.endsWith('\n') ? code.slice(0, -1) : code;
  const inspectable = Boolean(lineIndex && onSelectTarget);
  const selectedKey = selectedTarget?.key ?? null;

  const hasTextSelection = () => {
    if (typeof window === 'undefined') return false;
    const selection = window.getSelection()?.toString() ?? '';
    return selection.trim().length > 0;
  };

  const handleLineClick = (event: MouseEvent<HTMLDivElement>, target: InspectTarget) => {
    // Let people select and copy snippets without toggling the highlight.
    if (hasTextSelection() || event.defaultPrevented) return;
    onSelectTarget?.(target);
  };

  const handleLineKeyDown = (event: KeyboardEvent<HTMLDivElement>, target: InspectTarget) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelectTarget?.(target);
  };

  return (
    <div className="code-scroll" tabIndex={0} role="region" aria-label={label}>
      <Highlight code={source} language={language} theme={codeTheme}>
        {({ tokens, getLineProps, getTokenProps }) => (
          <pre className={`code-pre ${inspectable ? 'is-inspectable' : ''}`}>
            {tokens.map((line, lineIndexInBlock) => {
              const lineNumber = lineIndexInBlock + 1;
              const lineProps = getLineProps({ line });
              const target = inspectable ? lineIndex!.lines[lineNumber] ?? null : null;
              const selected = Boolean(target && selectedKey !== null && target.key === selectedKey);
              const entryStart = Boolean(target && target.startLine === lineNumber);

              const classes = [
                'code-line',
                lineProps.className ?? '',
                target ? 'is-inspectable' : '',
                target ? `is-target-${target.type}` : '',
                selected ? 'is-selected' : '',
                selected && entryStart ? 'is-selected-start' : '',
                target && entryStart ? 'is-entry-start' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <div
                  key={lineIndexInBlock}
                  {...lineProps}
                  className={classes}
                  data-line={lineNumber}
                  data-target-key={target?.key}
                  role={target && entryStart ? 'button' : undefined}
                  tabIndex={target && entryStart ? 0 : undefined}
                  aria-pressed={target && entryStart ? selected : undefined}
                  aria-label={target && entryStart ? `在 3D 模型中高亮 ${target.label}` : undefined}
                  title={target && entryStart ? `点击高亮：${target.label}` : undefined}
                  onClick={
                    target
                      ? (event) => handleLineClick(event, target)
                      : undefined
                  }
                  onKeyDown={
                    target && entryStart
                      ? (event) => handleLineKeyDown(event, target)
                      : undefined
                  }
                >
                  <span className="code-ln" aria-hidden="true">
                    {lineNumber}
                  </span>
                  <span className="code-line-content">
                    {line.length === 0
                      ? '\u200b'
                      : line.map((token, tokenIndex) => (
                          <span key={tokenIndex} {...getTokenProps({ token })} />
                        ))}
                  </span>
                </div>
              );
            })}
          </pre>
        )}
      </Highlight>
    </div>
  );
}
