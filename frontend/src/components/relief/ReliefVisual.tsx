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

export function ReliefVisual({ stage, className, active = true, instant = false, wrap = false, request = 0, onSettled, onVisibilityChange }: {
  stage: ReliefStage;
  className?: string;
  active?: boolean;
  instant?: boolean;
  wrap?: boolean;
  request?: number;
  onSettled?: (request: number) => void;
  onVisibilityChange?: (visible: boolean) => void;
}) {
  const reduced = useReducedMotion();
  const frame = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [hasEntered, setHasEntered] = useState(false);
  const [available, setAvailable] = useState(false);
  const [failed, setFailed] = useState(false);
  const ready = useCallback(() => setAvailable(true), []);
  const unavailable = useCallback(() => { setFailed(true); setAvailable(false); }, []);

  useEffect(() => {
    const element = frame.current;
    if (!element || reduced) return;
    const observer = new IntersectionObserver(([entry]) => {
      const visible = entry.isIntersecting && entry.intersectionRatio >= 0.05;
      setInView(visible);
      onVisibilityChange?.(visible);
      if (visible) setHasEntered(true);
    }, { threshold: 0.05 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [reduced, onVisibilityChange]);

  useEffect(() => {
    if (reduced) setAvailable(false);
    if (reduced || failed) onSettled?.(request);
  }, [reduced, failed, request, onSettled]);

  const showCanvas = hasEntered && !reduced && !failed;
  const posters: ReliefStage[] = onSettled ? ['give', 'pack', 'deliver'] : [stage];
  return (
    <div ref={frame} data-art={artwork[stage].tone} className={cn('relief-visual relative isolate aspect-square overflow-hidden rounded-[2rem]', className)}>
      {posters.map((poster) => (
        <ReliefPoster
          key={poster}
          stage={poster}
          decorative={poster !== stage}
          className={cn('absolute inset-0', (poster !== stage || (showCanvas && available)) && 'opacity-0')}
        />
      ))}
      {showCanvas && <Suspense fallback={null}>
        <Canvas stage={stage} request={request} active={active && inView} instant={instant} wrap={wrap}
          onReady={ready} onUnavailable={unavailable} onSettled={onSettled} />
      </Suspense>}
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
