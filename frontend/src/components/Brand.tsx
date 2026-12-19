import { HeartHandshake } from 'lucide-react';
import { Link } from 'react-router-dom';

export function Brand({ onDark = false }: { onDark?: boolean }) {
  return (
    <Link to="/" className="inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl font-display text-xl font-semibold tracking-tight">
      <span className={`grid size-10 place-items-center rounded-xl ${onDark ? 'bg-accent text-foreground' : 'bg-primary text-primary-foreground'}`}>
        <HeartHandshake className="size-5" aria-hidden />
      </span>
      Blanket Run
    </Link>
  );
}
