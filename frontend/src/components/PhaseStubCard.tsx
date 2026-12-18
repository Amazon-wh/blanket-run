import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

interface EndpointBadge {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
}

interface PhaseStubCardProps {
  title: string;
  phaseBadge: string;
  description: string;
  endpoints: EndpointBadge[];
  nextTasks: string[];
  quickLinks?: Array<{ label: string; to: string }>;
  children?: ReactNode;
}

const METHOD_STYLES: Record<EndpointBadge['method'], string> = {
  GET: 'bg-sky-100 text-sky-800',
  POST: 'bg-emerald-100 text-emerald-800',
  PATCH: 'bg-amber-100 text-amber-800',
  DELETE: 'bg-rose-100 text-rose-800',
};

export function PhaseStubCard({
  title,
  phaseBadge,
  description,
  endpoints,
  nextTasks,
  quickLinks,
  children,
}: PhaseStubCardProps) {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
          <span className="inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900">
            {phaseBadge}
          </span>
        </div>
        <p className="mt-2 text-sm text-slate-600">{description}</p>

        {quickLinks && quickLinks.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {quickLinks.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="inline-flex items-center rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {link.label}
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">
            Planned API Endpoints
          </h2>
          <ul className="mt-3 space-y-2">
            {endpoints.map((ep) => (
              <li
                key={`${ep.method}-${ep.path}`}
                className="flex items-center gap-2 text-xs font-mono text-slate-700"
              >
                <span
                  className={`rounded px-1.5 py-0.5 font-semibold ${METHOD_STYLES[ep.method]}`}
                >
                  {ep.method}
                </span>
                <span>{ep.path}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">
            Next Build Tasks
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-600 list-disc pl-5">
            {nextTasks.map((task) => (
              <li key={task}>{task}</li>
            ))}
          </ul>
        </section>
      </div>

      {children}
    </div>
  );
}
