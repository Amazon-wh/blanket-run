import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeDisplayProps {
  tokenId: string;
  size?: number;
}

export function QrCodeDisplay({ tokenId, size = 112 }: QrCodeDisplayProps) {
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(tokenId, {
      type: 'svg',
      width: size,
      margin: 1,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((svg) => {
        if (!cancelled) setSvgMarkup(svg);
      })
      .catch(() => {
        if (!cancelled) setSvgMarkup('');
      });
    return () => {
      cancelled = true;
    };
  }, [tokenId, size]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(tokenId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div
        className="rounded-lg border border-slate-200 bg-white p-1.5 shadow-xs"
        style={{ width: size + 12, height: size + 12 }}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
        aria-label={`QR code for token ${tokenId}`}
      />
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="text-[11px] font-mono text-slate-600 hover:text-slate-900 underline decoration-dotted"
      >
        {copied ? 'Copied token!' : tokenId}
      </button>
    </div>
  );
}
