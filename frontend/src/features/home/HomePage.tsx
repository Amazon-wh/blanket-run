import { m, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowRight, Gift, PackageCheck, Truck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Brand } from '../../components/Brand';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/surfaces';
import { ROLE_HOME_PATH, useAuth } from '../../context/AuthContext';

const steps = [
  { title: 'Give what you can', description: 'Offer blankets or jackets and choose how to get them to a collection centre.', icon: Gift, color: 'bg-accent' },
  { title: 'Get supplies ready', description: 'Collection centres check what comes in and pack supplies for the shelters that need them.', icon: PackageCheck, color: 'bg-mint' },
  { title: 'Deliver to shelters', description: 'Volunteers pick up the supplies and bring them to shelters, where staff confirm what arrived.', icon: Truck, color: 'bg-muted' },
];

export function HomePage() {
  const { user, isCheckingAuth } = useAuth();
  const reduced = useReducedMotion();
  const accountLink = user ? ROLE_HOME_PATH[user.role] : '/login';
  const accountLabel = user ? 'Open dashboard' : 'Sign in';

  return (
    <>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-card focus:p-3">Skip to content</a>
      <header className="border-b border-border bg-card">
        <nav aria-label="Main navigation" className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Brand />
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <a href="#how-it-works" className="hidden min-h-11 items-center rounded-lg px-2 text-sm font-semibold hover:text-primary sm:inline-flex">How it works</a>
            {!isCheckingAuth && <Button asChild variant="outline"><Link to={accountLink}>{accountLabel}</Link></Button>}
          </div>
        </nav>
      </header>
      <main id="main-content">
        <section className="mx-auto grid max-w-7xl items-center gap-8 px-4 py-10 sm:px-8 sm:py-16 lg:grid-cols-2 lg:gap-14 lg:py-20">
          <m.div initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
            <h1 className="max-w-[12ch] text-5xl leading-[1.02] font-black tracking-[-0.055em] text-balance sm:text-6xl xl:text-7xl">
              Help someone <span className="text-primary">stay warm.</span>
            </h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted-foreground sm:text-xl">
              Blanket Run helps people give blankets and jackets and gets them to shelters that need them.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild className="min-h-12 px-5"><Link to="/login#demo">Try the demo <ArrowRight aria-hidden /></Link></Button>
              <Button asChild variant="outline" className="min-h-12 px-5"><a href="#how-it-works">How it works <ArrowDown aria-hidden /></a></Button>
            </div>
          </m.div>
          <img
            src={import.meta.env.BASE_URL + 'winter-volunteers.webp'}
            alt="Two volunteers pack colourful winter blankets into a donation box"
            width="1000"
            height="1000"
            fetchPriority="high"
            className="aspect-square w-full rounded-[2rem] bg-muted object-cover sm:rounded-[3rem]"
          />
        </section>
        <section id="how-it-works" className="scroll-mt-4 border-y border-border bg-card">
          <div className="mx-auto max-w-7xl px-4 py-12 sm:px-8 sm:py-16">
            <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">How it works</h2>
            <ol className="mt-6 grid gap-4 md:grid-cols-3">
              {steps.map(({ title, description, icon: Icon, color }) => (
                <li key={title}>
                  <Card className="h-full p-5 sm:p-6">
                    <span className={`mb-4 grid size-12 place-items-center rounded-2xl ${color}`}><Icon aria-hidden /></span>
                    <h3 className="text-lg font-extrabold">{title}</h3>
                    <p className="mt-2 leading-relaxed text-muted-foreground">{description}</p>
                  </Card>
                </li>
              ))}
            </ol>
          </div>
        </section>
        <section className="mx-auto max-w-7xl px-4 py-10 sm:px-8 sm:py-14">
          <div className="flex flex-wrap items-center justify-between gap-5 rounded-3xl bg-mint px-5 py-7 sm:px-8">
            <div>
              <h2 className="text-2xl font-extrabold tracking-tight">See how a delivery comes together</h2>
              <p className="mt-1 text-muted-foreground">Pick a role and try it with sample data.</p>
            </div>
            <Button asChild><Link to="/login#demo">Explore the demo <ArrowRight aria-hidden /></Link></Button>
          </div>
        </section>
      </main>
      <footer className="mx-auto max-w-7xl px-4 pb-8 sm:px-8"><Brand /></footer>
    </>
  );
}
