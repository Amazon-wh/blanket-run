import { m, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowRight, ArrowUpRight, Gift, PackageCheck, Truck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Brand } from '../../components/Brand';
import { ReliefPoster, ReliefVisual, type ReliefStage } from '../../components/relief/ReliefVisual';
import { Button } from '../../components/ui/button';
import { cn } from '../../components/ui/cn';
import { ROLE_HOME_PATH, useAuth } from '../../context/AuthContext';
import { LanguageSelector } from '../../locales/i18n';

const steps = [
  { id: 'give', label: 'Give', title: 'Give what you can', description: 'Offer blankets or jackets and choose how to get them to a collection centre.', icon: Gift, color: 'bg-accent' },
  { id: 'pack', label: 'Pack', title: 'Get supplies ready', description: 'Collection centres check what comes in and pack supplies for the shelters that need them.', icon: PackageCheck, color: 'bg-mint' },
  { id: 'deliver', label: 'Deliver', title: 'Deliver to shelters', description: 'Volunteers drop off supplies and shelter staff confirm what arrived.', icon: Truck, color: 'bg-sky' },
] as const;

export function HomePage() {
  const { t } = useTranslation();
  const { user, isCheckingAuth } = useAuth();
  const reduced = useReducedMotion();
  const [stage, setStage] = useState<ReliefStage>('give');
  const selected = steps.find((step) => step.id === stage) ?? steps[0];
  const accountLink = user ? ROLE_HOME_PATH[user.role] : '/login';
  const accountLabel = user ? 'Open dashboard' : 'Sign in';

  return (
    <>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">{t('Skip to content')}</a>
      <header className="border-b border-border">
        <nav aria-label={t('Main navigation')} className="mx-auto flex max-w-[82rem] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <Brand />
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <a href="#how-it-works" className="hidden min-h-11 items-center rounded-lg px-2 text-sm font-bold hover:text-primary md:inline-flex">{t('How it works')}</a>
            <LanguageSelector />
            {!isCheckingAuth && <Button asChild variant="outline"><Link to={accountLink}>{t(accountLabel)} <ArrowUpRight aria-hidden /></Link></Button>}
          </div>
        </nav>
      </header>
      <main id="main-content">
        <section className="mx-auto grid max-w-[82rem] items-center gap-7 px-4 pt-7 pb-12 sm:px-8 sm:pt-9 lg:grid-cols-[0.85fr_1.15fr] lg:gap-10 lg:pb-16">
          <m.div initial={reduced ? false : { opacity: 0.75, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="py-5 sm:py-8">
            <h1 className="max-w-[12ch] text-[clamp(3.15rem,6.1vw,6.2rem)] leading-[0.96] font-semibold tracking-[-0.049em] text-balance">
              {t('Help someone')} <span className="block text-primary">{t('stay warm.')}</span>
            </h1>
            <p className="mt-5 max-w-[36ch] text-lg leading-relaxed text-muted-foreground sm:text-xl">
              {t('Blanket Run gets donated blankets and jackets to shelters that need them.')}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button asChild className="min-h-12 px-5"><Link to="/login#demo">{t('Try the demo')} <ArrowRight aria-hidden /></Link></Button>
              <Button asChild variant="ghost" className="min-h-12"><a href="#how-it-works">{t('How it works')} <ArrowDown aria-hidden /></a></Button>
            </div>
          </m.div>
          <div className={cn('rounded-[1.9rem] border border-foreground/10 p-2 sm:p-3', selected.color)}>
            <ReliefVisual stage={stage} className="aspect-[5/4] rounded-[1.4rem] sm:aspect-[1.48]" />
            <div className="grid gap-3 px-2 pt-2.5 pb-1.5 sm:grid-cols-[1fr_auto] sm:items-center sm:px-3">
              <div aria-live="polite">
                <h2 className="text-lg leading-tight font-semibold">{t(selected.title)}</h2>
                <p className="mt-0.5 max-w-[42ch] text-sm leading-snug text-foreground/85">{t(selected.description)}</p>
              </div>
              <div className="flex items-center gap-1" role="group" aria-label={t('Explore the supply journey')}>
                {steps.map(({ id, label }) => (
                  <Button key={id} type="button" aria-pressed={stage === id} variant={stage === id ? 'default' : 'ghost'} className="px-3" onClick={() => setStage(id)}>
                    {t(label)}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-4 border-y border-border bg-card">
          <div className="mx-auto max-w-[82rem] px-4 py-10 sm:px-8 sm:py-14">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-5xl">{t('From your home to a shelter')}</h2>
            <ol className="mt-5 divide-y divide-border sm:mt-7">
              {steps.map(({ id, title, description, icon: Icon, color }) => (
                <li key={id} className="grid grid-cols-[4.25rem_1fr] items-center gap-4 py-4 sm:grid-cols-[7rem_1fr_auto] sm:gap-6">
                  <div className={cn('aspect-square overflow-hidden rounded-2xl', color)}><ReliefPoster stage={id} decorative /></div>
                  <div>
                    <h3 className="text-xl leading-tight font-semibold sm:text-2xl">{t(title)}</h3>
                    <p className="mt-1 max-w-lg leading-relaxed text-muted-foreground">{t(description)}</p>
                  </div>
                  <Icon className="hidden size-7 text-primary sm:block" aria-hidden />
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-[82rem] px-4 py-9 sm:px-8 sm:py-12">
          <div className="flex flex-wrap items-center justify-between gap-5 rounded-[1.8rem] bg-primary p-6 text-primary-foreground sm:p-9">
            <div>
              <h2 className="text-2xl font-semibold sm:text-4xl">{t('See how a delivery comes together')}</h2>
              <p className="mt-1 text-primary-foreground/85">{t('Pick a role and try it with sample data.')}</p>
            </div>
            <Button asChild className="bg-accent text-foreground hover:bg-accent/90"><Link to="/login#demo">{t('Explore the demo')} <ArrowRight aria-hidden /></Link></Button>
          </div>
        </section>
      </main>
      <footer className="mx-auto max-w-[82rem] px-4 pb-8 sm:px-8"><Brand /></footer>
    </>
  );
}
