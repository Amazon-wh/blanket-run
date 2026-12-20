import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { renderQrToken } from '../services/qrService';

interface QrCodeDisplayProps {
  tokenId: string;
  size?: number;
}

export function QrCodeDisplay({ tokenId, size = 112 }: QrCodeDisplayProps) {
  const { t } = useTranslation();
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');

  useEffect(() => {
    let cancelled = false;
    setSvgMarkup('');
    setCopyState('idle');
    renderQrToken(tokenId, size)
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
      setCopyState('copied');
    } catch {
      setCopyState('manual');
    }
  };

  return (
    <div className="flex min-w-0 flex-col items-center gap-2">
      <div
        className="rounded-lg border border-slate-200 bg-white p-1.5 shadow-xs"
        style={{ width: size + 12, height: size + 12 }}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
        role="img"
        aria-label={t('Bundle QR code')}
      />
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="min-h-11 rounded-md px-2 text-xs font-bold text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
      >
        {t(copyState === 'copied' ? 'Pickup code copied' : 'Copy pickup code')}
      </button>
      <span role="status" className="sr-only">{copyState === 'copied' && t('Pickup code copied')}</span>
      {copyState === 'manual' && <code className="max-w-full select-all break-all text-center text-xs">{tokenId}</code>}
    </div>
  );
}
