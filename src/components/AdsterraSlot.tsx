import { useEffect, useId, useMemo, useRef, useState } from 'react';

interface AdsterraSlotProps {
  enabled: boolean;
  code: string;
  slotLabel: string;
  minHeightPx?: number;
  variant?: 'banner300x250' | 'native' | 'socialbar';
}

/**
 * Renders Adsterra banner/native/social-bar snippets inside an isolated sandboxed iframe
 * in normal document flow so ads never cover the site name, buttons, or card text.
 * Native Banner auto-expands height via ResizeObserver + postMessage so mobile page
 * scrolling is never trapped inside an inner iframe scrollbar.
 */
export function AdsterraSlot({
  enabled,
  code,
  slotLabel,
  minHeightPx = 90,
  variant = 'native',
}: AdsterraSlotProps) {
  const trimmed = code.trim();
  const slotId = useId();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number>(minHeightPx);

  useEffect(() => {
    setMeasuredHeight(minHeightPx);
  }, [minHeightPx, trimmed]);

  useEffect(() => {
    if (variant !== 'native' || !enabled || !trimmed) return;
    const onMessage = (event: MessageEvent) => {
      if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: string; slotId?: string; height?: number } | null;
      if (!data || data.type !== 'aquakey-ad-height' || data.slotId !== slotId) return;
      if (typeof data.height === 'number' && Number.isFinite(data.height)) {
        const clamped = Math.max(minHeightPx, Math.min(1200, Math.ceil(data.height)));
        setMeasuredHeight(clamped);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [enabled, minHeightPx, slotId, trimmed, variant]);

  const srcDoc = useMemo(() => {
    if (!enabled || !trimmed) return '';
    const isNative = variant === 'native';
    const alignRule = variant === 'socialbar' ? 'flex-start' : 'center';
    const escapedSlotId = JSON.stringify(slotId);
    const autoHeightScript = isNative
      ? `<script>
(function() {
  var id = ${escapedSlotId};
  function sendHeight() {
    var root = document.getElementById('ad-root');
    var h = Math.max(
      root ? root.scrollHeight : 0,
      document.body ? document.body.scrollHeight : 0,
      document.documentElement ? document.documentElement.scrollHeight : 0
    );
    if (h > 0 && window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'aquakey-ad-height', slotId: id, height: h + 16 }, '*');
    }
  }
  window.addEventListener('load', sendHeight);
  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(sendHeight);
    ro.observe(document.documentElement);
  }
  if (typeof MutationObserver !== 'undefined') {
    var mo = new MutationObserver(sendHeight);
    mo.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true });
  }
  setTimeout(sendHeight, 300);
  setTimeout(sendHeight, 1000);
  setTimeout(sendHeight, 2500);
  setTimeout(sendHeight, 5000);
})();
</script>`
      : '';

    return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: ${isNative ? '8px' : '0'};
    width: 100%;
    min-height: ${minHeightPx}px;
    background: transparent;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: ${alignRule};
    overflow-x: hidden;
    overflow-y: ${isNative ? 'hidden' : 'hidden'};
    font-family: system-ui, -apple-system, sans-serif;
    color: #94a3b8;
  }
  #ad-root {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  iframe, img { max-width: 100% !important; }
</style>
</head>
<body><div id="ad-root">${trimmed}</div>${autoHeightScript}</body>
</html>`;
  }, [enabled, trimmed, minHeightPx, variant, slotId]);

  if (!enabled || !trimmed) return null;

  if (variant === 'socialbar') {
    if (minHeightPx <= 0) return null;
    return (
      <div
        className="relative isolate z-0 w-full overflow-hidden border-b border-white/5 bg-[#0E0E10] transition-[height] duration-150"
        style={{ height: `${minHeightPx}px` }}
        aria-label={slotLabel}
      >
        <iframe
          ref={iframeRef}
          title={slotLabel}
          srcDoc={srcDoc}
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          scrolling="no"
          className="block h-full w-full border-0 bg-transparent"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </div>
    );
  }

  if (variant === 'banner300x250') {
    return (
      <div className="relative isolate z-0 flex w-full justify-center" aria-label={slotLabel}>
        <div
          className="w-full max-w-[318px] overflow-hidden rounded-xl border border-white/10 bg-[#16161A] p-2"
          style={{ minHeight: `${minHeightPx + 18}px` }}
        >
          <iframe
            ref={iframeRef}
            title={slotLabel}
            srcDoc={srcDoc}
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            scrolling="no"
            className="mx-auto block w-full max-w-[300px] border-0 bg-transparent"
            style={{ height: `${minHeightPx}px` }}
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative isolate z-0 w-full overflow-hidden rounded-xl border border-white/10 bg-[#16161A] transition-[height] duration-200"
      style={{ minHeight: `${minHeightPx}px` }}
      aria-label={slotLabel}
    >
      <iframe
        ref={iframeRef}
        title={slotLabel}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        scrolling="no"
        className="block w-full border-0 bg-transparent"
        style={{ height: `${measuredHeight}px` }}
        referrerPolicy="no-referrer-when-downgrade"
      />
    </div>
  );
}
