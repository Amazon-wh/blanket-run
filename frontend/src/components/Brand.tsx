import { HeartHandshake } from 'lucide-react';
import { Link } from 'react-router-dom';

export function Brand() {
  return (
    <Link to="/" className="inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl text-lg font-extrabold tracking-tight">
      <span className="grid size-10 place-items-center rounded-xl bg-primary text-white">
        <HeartHandshake className="size-5" aria-hidden />
      </span>
      Blanket Run
    </Link>
  );
}
