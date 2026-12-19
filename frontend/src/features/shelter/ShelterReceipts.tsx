import { Localized } from '../../locales/i18n';
import { Button } from '../../components/ui/button';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { dispatchApi, dispatchError } from '../../services/dispatchService';
import type { Delivery, ReceiptInput } from '../../types/domain';

const field = 'w-full rounded-lg border border-input px-3 py-2 text-sm';

function ReceiptForm({ delivery, busy, confirm }: { delivery: Delivery; busy: boolean; confirm: (input: ReceiptInput) => void }) {
  const receipt = delivery.pendingReceipt!;
  const [quantity, setQuantity] = useState(receipt.reportedQuantity);
  const mismatch = quantity !== receipt.reportedQuantity;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const notes = String(new FormData(event.currentTarget).get('notes')).trim() || undefined;
    confirm({ receiptId: receipt.receiptId, deliveredQuantity: quantity, notes });
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-slate-200 p-4">
      <h3 className="font-medium">{receipt.reportedQuantity} × {delivery.itemType.toLowerCase()} reported at drop-off</h3>
      <p className="text-sm text-muted-foreground">
        Centre {delivery.centerId} · <Link className="underline" to={`/shelter/requests/${delivery.requestId}`}>Request {delivery.requestId}</Link>
      </p>
      {receipt.notes && <p className="text-sm text-muted-foreground">{receipt.notes}</p>}
      <label className="block text-sm">Units received
        <input className={field} type="number" required min={0} max={receipt.reportedQuantity} value={Number.isNaN(quantity) ? '' : quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber)} />
      </label>
      <label className="block text-sm">{mismatch ? 'Quantity mismatch notes (required)' : 'Receipt notes'}
        <textarea className={field} name="notes" required={mismatch} maxLength={500} />
      </label>
      <Button className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={busy}>
        <Localized text="Confirm receipt" />
      </Button>
    </form>
  );
}

export function ShelterReceipts({ demo, actorId, shelterId, onConfirmed }: {
  demo: boolean; actorId: string; shelterId: string; onConfirmed: () => Promise<void>;
}) {
  const api = useMemo(() => dispatchApi(demo, actorId, shelterId), [demo, actorId, shelterId]);
  const [tasks, setTasks] = useState<Delivery[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const keys = useRef(new Map<string, string>());

  const load = useCallback(async (next?: string) => {
    const page = demo && !shelterId ? { data: [], nextCursor: undefined } : await api.tasks(next);
    setTasks((current) => next ? [...current, ...page.data] : page.data);
    setCursor(page.nextCursor);
  }, [api, demo, shelterId]);

  useEffect(() => { void load().catch((err: unknown) => setError(dispatchError(err))); }, [load]);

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
      await Promise.all([load(), onConfirmed()]);
    });
  }

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Confirm a delivery</h2>
        <Button variant="outline"  disabled={busy} onClick={() => void run(() => load())}>Refresh receipts</Button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {tasks.length === 0 && <p className="text-sm text-muted-foreground">No drop-offs awaiting confirmation.</p>}
      {tasks.map((delivery) => delivery.pendingReceipt &&
        <ReceiptForm key={delivery.pendingReceipt.receiptId} delivery={delivery} busy={busy} confirm={(input) => confirm(delivery, input)} />)}
      {cursor && <Button variant="outline"  disabled={busy} onClick={() => void run(() => load(cursor))}>Load more receipts</Button>}
    </section>
  );
}
