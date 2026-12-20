import { Link } from 'react-router-dom';

export function Brand() {
  return (
    <Link to="/" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg font-display text-[1.4rem] leading-none font-semibold tracking-tight text-primary">
      <img src="/aashray-mark.png" alt="" width={36} height={36} className="size-9 shrink-0" />
      Aashray
    </Link>
  );
}
