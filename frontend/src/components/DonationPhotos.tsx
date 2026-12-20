import { useEffect, useState } from 'react';
import { Image, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getStaffPhotoOverview, listDonationPhotoUrls } from '../services/logisticsService';
import type { Donation, DonationPhotoOverview } from '../types/domain';
import { Button } from './ui/button';

function PhotoOverview({ overview }: { overview: DonationPhotoOverview }) {
  const { t } = useTranslation();
  return <div className="space-y-1 rounded-xl bg-mint/70 p-3">
    <h3 className="flex items-center gap-2 font-semibold"><Sparkles className="size-4" aria-hidden />
      {t(overview.sample ? 'Sample AI condition overview' : 'AI condition overview')}
    </h3>
    <p lang={overview.language} className="text-sm leading-relaxed">{overview.summary}</p>
    <p className="text-xs text-muted-foreground">{t('Photo observations only. The centre confirms condition in person.')}</p>
  </div>;
}

export function DonationPhotos({ donation, useMock, staff = false }: { donation: Donation; useMock: boolean; staff?: boolean }) {
  const { t } = useTranslation();
  const [urls, setUrls] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<number>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [overview, setOverview] = useState<DonationPhotoOverview | null>(null);
  const [checkingOverview, setCheckingOverview] = useState(false);
  const hasPhotos = Boolean(donation.photoKeys?.length);
  const donationId = donation.donationId;
  useEffect(() => {
    if (!staff || !hasPhotos) return;
    let cancelled = false;
    let timer: number | undefined;
    let remaining = 6;
    setOverview(null);
    setCheckingOverview(true);
    async function checkOverview() {
      const next = await getStaffPhotoOverview(donationId, useMock).catch(() => null);
      if (cancelled) return;
      if (next) setOverview(next);
      if (!next && !useMock && --remaining > 0) {
        timer = window.setTimeout(() => void checkOverview(), 5000);
      } else {
        setCheckingOverview(false);
      }
    }
    void checkOverview();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [staff, donationId, hasPhotos, useMock]);

  useEffect(() => {
    setError(false);
    setUrls([]);
    setExpanded(undefined);
    if (!donation.photoKeys?.length) {
      setLoading(false);
      return;
    }
    let disposed = false;
    let loaded: string[] = [];
    const release = () => loaded.filter((url) => url.startsWith('blob:')).forEach((url) => URL.revokeObjectURL(url));
    setLoading(true);
    void listDonationPhotoUrls(donation, useMock).then((result) => {
      loaded = result;
      if (disposed) release();
      else setUrls(result);
    }).catch(() => {
      if (!disposed) setError(true);
    }).finally(() => {
      if (!disposed) setLoading(false);
    });
    return () => { disposed = true; release(); };
  }, [donation, useMock, attempt]);

  return <section className="space-y-3">
    <h3 className="flex items-center gap-2 font-semibold"><Image className="size-4" aria-hidden /> {t('Donation photos')}</h3>
    {loading && <p role="status" className="text-sm">{t('Loading photos…')}</p>}
    {!loading && (error || !urls.length) && <p className="text-sm text-muted-foreground">
      {t(error ? 'Unable to load donation photos.' : 'No photos available for this donation.')}
    </p>}
    {error && <Button type="button" variant="outline" onClick={() => setAttempt((value) => value + 1)}>{t('Try again')}</Button>}
    {!!urls.length && <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {urls.map((url, index) => <button type="button" key={url} aria-pressed={expanded === index}
        aria-label={t('Enlarge donation photo {{number}}', { number: index + 1 })}
        onClick={() => setExpanded((previous) => previous === index ? undefined : index)}
        className="aspect-square overflow-hidden rounded-xl border border-border aria-pressed:border-primary">
        <img src={url} alt="" className="size-full object-cover" onError={() => setError(true)} />
      </button>)}
    </div>}
    {expanded !== undefined && urls[expanded] && <img src={urls[expanded]} className="max-h-80 w-full rounded-xl bg-muted object-contain"
      alt={t('Donation photo {{number}}', { number: expanded + 1 })} />}
    {staff && hasPhotos && (overview ? <PhotoOverview overview={overview} /> : <p role="status" className="text-sm text-muted-foreground">
      {t(checkingOverview ? 'Checking for the AI condition overview…' : 'AI overview is not available yet. You can still inspect the photos.')}
    </p>)}
  </section>;
}
