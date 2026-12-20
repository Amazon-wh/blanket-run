import { m, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowRight, ArrowUpRight, Gift, PackageCheck, Pause, Play, Snowflake, Truck } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Brand } from '../../components/Brand';
import { ReliefPoster, ReliefVisual, type ReliefStage } from '../../components/relief/ReliefVisual';
import { Button } from '../../components/ui/button';
import { cn } from '../../components/ui/cn';
import { useAuth } from '../../context/AuthContext';
import { LanguageSelector } from '../../locales/i18n';

const steps = [
  { id: 'give', label: 'Give', title: 'Give what you can', description: 'Offer blankets or jackets and choose how to get them to a collection centre.', icon: Gift, color: 'bg-accent' },
  { id: 'pack', label: 'Pack', title: 'Get supplies ready', description: 'Collection centres check what comes in and pack supplies for the shelters that need them.', icon: PackageCheck, color: 'bg-mint' },
  { id: 'deliver', label: 'Deliver', title: 'Deliver to shelters', description: 'Volunteers drop off supplies and shelter staff confirm what arrived.', icon: Truck, color: 'bg-sky' },
] as const;

const flakes = Array.from({ length: 20 }, (_, index) => ({
  left: `${(index * 37 + 5) % 100}%`,
  size: `${8 + (index * 7) % 13}px`,
  delay: `-${(index * 17) % 210 / 10}s`,
  duration: `${8 + index % 11}s`,
  drift: `${(index * 19) % 100 - 50}px`,
}));

const entrance = {
  initial: { opacity: 0.6, y: 10 },
  visible: { opacity: 1, y: 0 },
};

export function HomePage() {
  const { t } = useTranslation();
  const { user, isCheckingAuth } = useAuth();
  const reduced = useReducedMotion();
  const hero = useRef<HTMLElement>(null);
  const [selection, setSelection] = useState<{ stage: ReliefStage; manual: boolean; instant: boolean; request: number }>({ stage: 'give', manual: false, instant: false, request: 0 });
  const [settledRequest, setSettledRequest] = useState(-1);
  const [paused, setPaused] = useState(false);
  const [inView, setInView] = useState(false);
  const [sceneInView, setSceneInView] = useState(false);
  const hold = useRef({ request: -1, remaining: 2000 });
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const selected = steps.find((step) => step.id === selection.stage) ?? steps[0];
  const motionAllowed = !reduced && !paused && pageVisible;
  const playing = motionAllowed && sceneInView;

  useEffect(() => {
    const element = hero.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.1 });
    observer.observe(element);
    const updateVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (!playing || settledRequest !== selection.request) return;
    if (hold.current.request !== selection.request) hold.current = { request: selection.request, remaining: 2000 };
    const stageHold = hold.current;
    const started = performance.now();
    const timer = window.setTimeout(() => {
      setSelection(({ stage, request }) => {
        const next = (steps.findIndex((step) => step.id === stage) + 1) % steps.length;
        return { stage: steps[next].id, manual: false, instant: false, request: request + 1 };
      });
    }, stageHold.remaining);
    return () => {
      window.clearTimeout(timer);
      stageHold.remaining = Math.max(0, stageHold.remaining - (performance.now() - started));
    };
  }, [playing, selection.request, settledRequest]);

  return (
    <>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">{t('Skip to content')}</a>
      <header className="mx-auto max-w-app px-4 pt-3 sm:px-6 sm:pt-5">
        <nav aria-label={t('Main navigation')} className="app-navbar flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <Brand />
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <a href="#how-it-works" className="hidden min-h-11 items-center rounded-lg px-2 text-sm font-bold hover:text-primary md:inline-flex">{t('How it works')}</a>
            <LanguageSelector iconOnly />
            {!isCheckingAuth && !user && <Button asChild variant="outline"><Link to="/login">{t('Sign in')} <ArrowUpRight aria-hidden /></Link></Button>}
          </div>
        </nav>
      </header>
      <main id="main-content">
        <section ref={hero} className="relative isolate">
          {!reduced && <div aria-hidden="true" className="hero-snow pointer-events-none absolute inset-0 z-10 overflow-hidden" data-playing={motionAllowed && inView}>
            {flakes.map((flake, index) => (
              <Snowflake
                key={flake.left}
                className={cn('hero-snowflake', index >= 12 && 'hidden sm:block')}
                strokeWidth={1.65}
                style={{
                  left: flake.left,
                  '--flake-size': flake.size,
                  '--fall-duration': flake.duration,
                  '--fall-delay': flake.delay,
                  '--fall-drift': flake.drift,
                } as CSSProperties}
              />
            ))}
          </div>}
          <div className="mx-auto grid max-w-app items-center gap-7 px-4 pt-7 pb-12 sm:px-6 sm:pt-9 lg:grid-cols-[0.85fr_1.15fr] lg:gap-10 lg:pb-16">
            <div className="relative z-20 py-5 sm:py-8">
              <h1 className="max-w-[12ch] text-[clamp(3.15rem,6.1vw,6.2rem)] leading-[0.96] font-semibold tracking-[-0.049em] text-balance">
                <m.span initial={reduced ? false : entrance.initial} animate={entrance.visible}
                  transition={{ duration: 0.35, ease: 'easeOut' }} className="block">
                  {t('Help someone')}
                </m.span>
                <m.span initial={reduced ? false : entrance.initial} animate={entrance.visible}
                  transition={{ duration: 0.36, delay: 0.08, ease: 'easeOut' }} className="mt-1 block text-primary">
                  <span className="home-hero-highlight">{t('stay warm.')}</span>
                </m.span>
              </h1>
              <m.p initial={reduced ? false : entrance.initial} animate={entrance.visible}
                transition={{ duration: 0.34, delay: 0.16, ease: 'easeOut' }} className="mt-5 max-w-[36ch] text-lg leading-relaxed text-muted-foreground sm:text-xl">
                {t('Aashray gets donated blankets and jackets to shelters that need them.')}
              </m.p>
              <m.div initial={reduced ? false : entrance.initial} animate={entrance.visible}
                transition={{ duration: 0.34, delay: 0.23, ease: 'easeOut' }} className="mt-7 flex flex-wrap items-center gap-3">
                <Button asChild className="min-h-12 px-5"><Link to="/login#demo">{t('Try the demo')} <ArrowRight aria-hidden /></Link></Button>
                <Button asChild variant="ghost" className="min-h-12"><a href="#how-it-works">{t('How it works')} <ArrowDown aria-hidden /></a></Button>
              </m.div>
            </div>
            <div className={cn('relative z-20 rounded-[1.9rem] border border-foreground/10 p-2 transition-colors duration-300 sm:p-3', selected.color)}>
              <ReliefVisual stage={selection.stage} request={selection.request} active={playing} instant={selection.instant}
                wrap={!selection.manual && selection.stage === 'give'} onSettled={setSettledRequest} onVisibilityChange={setSceneInView}
                className="aspect-[5/4] rounded-[1.4rem] sm:aspect-[1.48]" />
              <div className="grid gap-3 px-2 pt-2.5 pb-1.5 sm:grid-cols-[1fr_auto] sm:items-center sm:px-3">
                <div className="grid min-w-0" aria-live={selection.manual ? 'polite' : 'off'} aria-atomic="true">
                  {steps.map((step) => (
                    <div key={step.id} className="invisible col-start-1 row-start-1" aria-hidden>
                      <p className="font-display text-lg leading-tight font-semibold">{t(step.title)}</p>
                      <p className="mt-0.5 max-w-[42ch] text-sm leading-snug">{t(step.description)}</p>
                    </div>
                  ))}
                  <m.div key={selected.id} initial={reduced || paused ? false : { opacity: 0.6, y: 4 }}
                    animate={entrance.visible} transition={{ duration: 0.22, ease: 'easeOut' }}
                    className="col-start-1 row-start-1">
                    <h2 className="text-lg leading-tight font-semibold">{t(selected.title)}</h2>
                    <p className="mt-0.5 max-w-[42ch] text-sm leading-snug text-foreground/85">{t(selected.description)}</p>
                  </m.div>
                </div>
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('Explore the supply journey')}>
                  {steps.map(({ id, label }) => (
                    <Button key={id} type="button" aria-pressed={selection.stage === id} variant={selection.stage === id ? 'default' : 'ghost'} className="px-3 aria-pressed:shadow-[0_2px_0_#24342d33]" onClick={() => setSelection((current) => ({ stage: id, manual: true, instant: paused, request: current.request + 1 }))}>
                      {t(label)}
                    </Button>
                  ))}
                  {!reduced && <Button
                    type="button"
                    variant="ghost"
                    className="size-11 px-0"
                    aria-label={t(paused ? 'Resume animations' : 'Pause animations')}
                    title={t(paused ? 'Resume animations' : 'Pause animations')}
                    onClick={() => setPaused((value) => !value)}
                  >
                    {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
                  </Button>}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-4 border-y border-border bg-card">
          <div className="mx-auto max-w-app px-4 py-10 sm:px-6 sm:py-14">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-5xl">{t('From your home to a shelter')}</h2>
            <ol className="mt-6 grid gap-4 md:grid-cols-3">
              {steps.map(({ id, title, description, icon: Icon, color }, index) => (
                <m.li key={id}
                  initial={reduced || paused ? false : entrance.initial}
                  whileInView={entrance.visible}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.36, delay: index * 0.07, ease: 'easeOut' }}
                  className={cn('sticker-surface grid min-w-0 grid-cols-[4.25rem_minmax(0,1fr)] items-start gap-3 p-3 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:gap-4 sm:p-4 md:grid-cols-1', color)}>
                  <div className="aspect-square overflow-hidden rounded-xl md:aspect-[1.7]">
                    <ReliefPoster stage={id} decorative />
                  </div>
                  <div className="min-w-0">
                    <h3 className="flex items-start gap-2 text-lg leading-tight font-semibold sm:text-xl">
                      <Icon className="mt-0.5 hidden size-5 shrink-0 text-primary md:block" aria-hidden />
                      {t(title)}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-foreground/85">{t(description)}</p>
                  </div>
                </m.li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-app px-4 py-9 sm:px-6 sm:py-12">
          <m.div initial={reduced || paused ? false : entrance.initial} whileInView={entrance.visible}
            viewport={{ once: true, amount: 0.25 }} transition={{ duration: 0.38, ease: 'easeOut' }}
            className="flex flex-wrap items-center justify-between gap-5 rounded-[1.8rem] bg-primary p-6 text-primary-foreground sm:p-9">
            <div>
              <h2 className="text-2xl font-semibold sm:text-4xl">{t('See how a delivery comes together')}</h2>
              <p className="mt-1 text-primary-foreground/85">{t('Pick a role and try it with sample data.')}</p>
            </div>
            <Button asChild className="bg-accent text-foreground hover:bg-accent/90"><Link to="/login#demo">{t('Explore the demo')} <ArrowRight aria-hidden /></Link></Button>
          </m.div>
        </section>
      </main>
      <footer className="border-t border-border bg-card">
        <div className="mx-auto max-w-app px-4 sm:px-6">
          <div className="grid gap-5 py-7 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-8 sm:py-9">
            <div className="space-y-2">
              <Brand />
              <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
                {t('Aashray gets donated blankets and jackets to shelters that need them.')}
              </p>
            </div>
            <nav aria-label={t('Footer navigation')} className="flex flex-wrap gap-x-5 gap-y-1">
              <a href="#how-it-works" className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline">
                {t('How it works')}
              </a>
              <Link to="/login#demo" className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-semibold text-primary underline-offset-4 hover:underline">
                {t('Explore the demo')} <ArrowUpRight className="size-4" aria-hidden />
              </Link>
            </nav>
          </div>
          <p className="border-t border-border py-4 text-sm text-muted-foreground">
            {t('Built for the Winter Hacks Hackathon')}
          </p>
        </div>
      </footer>
    </>
  );
}
