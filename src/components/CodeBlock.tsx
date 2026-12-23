import { Highlight, type PrismTheme } from 'prism-react-renderer';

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
}

export function CodeBlock({ code, language, label }: CodeBlockProps) {
  const source = code.endsWith('\n') ? code.slice(0, -1) : code;

  return (
    <div className="code-scroll" tabIndex={0} role="region" aria-label={label}>
      <Highlight code={source} language={language} theme={codeTheme}>
        {({ tokens, getLineProps, getTokenProps }) => (
          <pre className="code-pre">
            {tokens.map((line, lineIndex) => {
              const lineProps = getLineProps({ line });
              return (
                <div key={lineIndex} {...lineProps} className={`code-line ${lineProps.className ?? ''}`}>
                  <span className="code-ln" aria-hidden="true">
                    {lineIndex + 1}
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
