import { useTranslation } from 'react-i18next';
import { Check, RefreshCw } from 'lucide-react';
import { SectionTitle } from '../../components/Workflow';
import { useRealtimeRefresh } from '../../services/realtimeClient';
import { Localized } from '../../locales/i18n';
import { Button } from '../../components/ui/button';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { dispatchApi, dispatchError } from '../../services/dispatchService';
import type { Delivery, ReceiptInput } from '../../types/domain';

const field = 'w-full rounded-lg border border-input px-3 py-2 text-sm';

function ReceiptForm({ delivery, busy, confirm }: { delivery: Delivery; busy: boolean; confirm: (input: ReceiptInput) => void }) {
  const { t } = useTranslation();
  const receipt = delivery.pendingReceipt!;
  const [quantity, setQuantity] = useState(receipt.reportedQuantity);
  const mismatch = quantity !== receipt.reportedQuantity;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const notes = String(new FormData(event.currentTarget).get('notes')).trim() || undefined;
    confirm({ receiptId: receipt.receiptId, deliveredQuantity: quantity, notes });
  }

  return (
    <form onSubmit={submit} className="sticker-surface space-y-3 bg-sky/45 p-4">
      <h3 className="text-xl font-semibold">{receipt.reportedQuantity} × {t(delivery.itemType)} · {t('Drop-off reported')}</h3>
      <p className="text-sm text-muted-foreground">
        Centre {delivery.centerId} · <Link className="underline" to={`/shelter/requests/${delivery.requestId}`}>Request {delivery.requestId}</Link>
      </p>
      {receipt.notes && <p className="text-sm text-muted-foreground">{receipt.notes}</p>}
      <label className="grid gap-1 text-sm font-bold">{t('Items received')}
        <input className={field} type="number" required min={0} max={receipt.reportedQuantity} value={Number.isNaN(quantity) ? '' : quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber)} />
      </label>
      <label className="grid gap-1 text-sm font-bold">{t(mismatch ? 'Explain why the counts differ' : 'Receipt notes (optional)')}
        <textarea className={field} name="notes" required={mismatch} maxLength={500} />
      </label>
      <Button className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={busy}>
        <Check aria-hidden /> <Localized text="Confirm receipt" />
      </Button>
    </form>
  );
}

export function ShelterReceipts({ demo, actorId, shelterId }: {
  demo: boolean; actorId: string; shelterId: string;
}) {
  const { t } = useTranslation();
  const api = useMemo(() => dispatchApi(demo, actorId, shelterId), [demo, actorId, shelterId]);
  const [tasks, setTasks] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const keys = useRef(new Map<string, string>());
  const revision = useRef(0);

  const load = useCallback(async (next?: string) => {
    const currentRevision = ++revision.current;
    const page = demo && !shelterId ? { data: [], nextCursor: undefined } : await api.tasks(next);
    if (currentRevision !== revision.current) return;
    setError('');
    setTasks((current) => next ? [...current, ...page.data] : page.data);
    setCursor(page.nextCursor);
  }, [api, demo, shelterId]);

  useEffect(() => {
    setLoading(true);
    void load().catch((err: unknown) => setError(dispatchError(err))).finally(() => setLoading(false));
  }, [load]);
  useRealtimeRefresh(() => {
    void load().catch((err: unknown) => setError(dispatchError(err)));
  }, ['delivery.status']);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(dispatchError(err));
    } finally {
      setBusy(false);
    }
  }

  function confirm(delivery: Delivery, input: ReceiptInput) {
    const fingerprint = JSON.stringify([delivery.deliveryId, input]);
    const key = keys.current.get(fingerprint) ?? crypto.randomUUID();
    keys.current.set(fingerprint, key);
    void run(async () => {
      const result = await api.complete(delivery.deliveryId, input, key);
      keys.current.delete(fingerprint);
      setTasks((previous) => previous.filter((task) => task.deliveryId !== delivery.deliveryId));
      setNotice(result.remainingQuantity > 0
        ? `Receipt saved. Units remaining with the volunteer: ${result.remainingQuantity}.`
        : 'Receipt saved. Delivery complete.');
      await load();
    });
  }

  return (
    <section className="paper-panel space-y-3 p-4 sm:p-5">
      <SectionTitle title="Confirm a delivery" description="Check what arrived against the drop-off record before confirming the quantities." action={<Button variant="outline" iconOnly aria-label={t('Refresh receipts')} title={t('Refresh receipts')} disabled={busy || loading} onClick={() => void run(() => load())}><RefreshCw aria-hidden /></Button>} />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {loading ? <p role="status">{t('Loading deliveries…')}</p> : !error && !tasks.some((task) => task.pendingReceipt) && <p className="rounded-xl bg-mint p-3 text-sm">{t('No drop-offs awaiting confirmation.')}</p>}
      {tasks.map((delivery) => delivery.pendingReceipt &&
        <ReceiptForm key={delivery.pendingReceipt.receiptId} delivery={delivery} busy={busy} confirm={(input) => confirm(delivery, input)} />)}
      {cursor && <Button variant="outline"  disabled={busy} onClick={() => void run(() => load(cursor))}>Load more receipts</Button>}
    </section>
  );
}
