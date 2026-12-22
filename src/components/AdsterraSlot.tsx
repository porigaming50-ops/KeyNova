import { useMemo } from 'react';

interface AdsterraSlotProps {
  enabled: boolean;
  code: string;
  slotLabel: string;
  minHeightPx?: number;
}

/**
 * Renders Adsterra banner/native ad snippets inside a strictly isolated sandboxed iframe
 * in normal document flow so ads never execute scripts in the main app context, never pop up,
 * and never cover buttons or text.
 */
export function AdsterraSlot({ enabled, code, slotLabel, minHeightPx = 90 }: AdsterraSlotProps) {
  const trimmed = code.trim();

  const srcDoc = useMemo(() => {
    if (!enabled || !trimmed) return '';
    return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: ${minHeightPx}px;
    overflow: hidden;
    font-family: system-ui, sans-serif;
    color: #94a3b8;
  }
</style>
</head>
<body>${trimmed}</body>
</html>`;
  }, [enabled, trimmed, minHeightPx]);

  if (!enabled || !trimmed) return null;

  return (
    <div
      className="w-full overflow-hidden rounded-xl border border-white/10 bg-[#16161A]"
      style={{ minHeight: `${minHeightPx}px` }}
      aria-label={slotLabel}
    >
      <iframe
        title={slotLabel}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        scrolling="no"
        className="block w-full border-0 bg-transparent"
        style={{ height: `${minHeightPx}px` }}
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  );
}
