import { RotateCcw, RotateCw } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';

export type ReliefStage = 'give' | 'pack' | 'deliver';
const Canvas = lazy(() => import('./ReliefCanvas').catch(() => ({ default: UnavailableCanvas })));

function UnavailableCanvas({ onUnavailable }: { onUnavailable: () => void }) {
  useEffect(onUnavailable, [onUnavailable]);
  return <></>;
}

const artwork: Record<ReliefStage, { tone: string; description: string }> = {
  give: { tone: 'give', description: 'Folded winter blankets' },
  pack: { tone: 'pack', description: 'A box packed with blankets' },
  deliver: { tone: 'deliver', description: 'A delivery van next to a shelter' },
};

export function ReliefPoster({ stage, className, decorative = false }: { stage: ReliefStage; className?: string; decorative?: boolean }) {
  const { t } = useTranslation();
  return <img
    src={import.meta.env.BASE_URL + `relief-${stage}.webp`}
    alt={decorative ? '' : t(artwork[stage].description)}
    width={620}
    height={620}
    className={cn('size-full object-cover', className)}
  />;
}

export function ReliefVisual({ stage, className }: { stage: ReliefStage; className?: string }) {
  return <SceneFrame key={stage} stage={stage} className={className} />;
}

function SceneFrame({ stage, className }: { stage: ReliefStage; className?: string }) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const frame = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [available, setAvailable] = useState(false);
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  const ready = useCallback(() => setAvailable(true), []);
  const unavailable = useCallback(() => { setFailed(true); setAvailable(false); }, []);

  useEffect(() => {
    const element = frame.current;
    if (!element || reduced) return;
    const observer = new IntersectionObserver(([entry]) => {
      setInView(entry.isIntersecting);
      if (!entry.isIntersecting) setAvailable(false);
    }, { threshold: 0.05 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [reduced]);

  const interactive = inView && !reduced && !failed;
  return (
    <div ref={frame} data-art={artwork[stage].tone} className={cn('relief-visual relative isolate aspect-square overflow-hidden rounded-[2rem]', className)}>
      <ReliefPoster stage={stage} className={cn('absolute inset-0 transition-opacity', available && interactive && 'opacity-0')} />
      {interactive && <Suspense fallback={null}><Canvas stage={stage} turn={turn} onReady={ready} onUnavailable={unavailable} /></Suspense>}
      {available && interactive && (
        <div className="absolute right-3 bottom-3 z-10 flex gap-2">
          <Button type="button" variant="outline" className="size-11 px-0" aria-label={t('Rotate left')} onClick={() => setTurn((value) => value - 1)}><RotateCcw aria-hidden /></Button>
          <Button type="button" variant="outline" className="size-11 px-0" aria-label={t('Rotate right')} onClick={() => setTurn((value) => value + 1)}><RotateCw aria-hidden /></Button>
        </div>
      )}
    </div>
  );
}

export function ScenePreview({ stage, label }: { stage: ReliefStage; label: string }) {
  const [open, setOpen] = useState(false);
  const { t } = useTranslation();
  return (
    <section className="paper-panel p-4">
      <Button type="button" variant="outline" className="w-full justify-start" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {t(open ? 'Close preview' : label)}
      </Button>
      {open && <ReliefVisual stage={stage} className="mt-3 aspect-[4/3] w-full" />}
    </section>
  );
}
