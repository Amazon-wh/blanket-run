import { RotateCcw } from 'lucide-react';
import { Button } from './ui/button';
import { Alert } from './ui/surfaces';

export function DataModeBanner({ useMock, onResetMock }: { useMock: boolean; onResetMock?: () => void }) {
  if (!useMock || !onResetMock) return null;
  return (
    <Alert className="flex flex-wrap items-center justify-between gap-2 border-amber-200 bg-amber-50 text-amber-950">
      <p>You're using sample data. Your changes stay in this tab.</p>
      <Button type="button" variant="outline" onClick={onResetMock}><RotateCcw aria-hidden /> Reset demo data</Button>
    </Alert>
  );
}
