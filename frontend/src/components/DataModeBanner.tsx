interface DataModeBannerProps {
  useMock: boolean;
  onResetMock?: () => void;
}

export function DataModeBanner({ useMock, onResetMock }: DataModeBannerProps) {
  if (!useMock) {
    return null;
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
      <div>
        <span className="font-semibold">Demo Adapter Active:</span> Running
        against seeded browser state (Phase 1 backend routes for donations,
        inventory, bundles, and requests are pending Track B/D). Changes made
        here persist across role switches in this tab.
      </div>
      {onResetMock && (
        <button
          type="button"
          onClick={onResetMock}
          className="rounded-md border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
        >
          Reset Demo Data
        </button>
      )}
    </div>
  );
}
