import { clearTraces, useTraces } from '../api/traceLog'

export function TraceDrawer({ onClose }: { onClose: () => void }) {
  const traces = useTraces()

  return (
    <aside
      aria-label="Live SQL trace"
      className="fixed inset-y-0 right-0 z-40 flex w-[min(28rem,100vw)] flex-col bg-slate-900 text-slate-200 shadow-2xl"
    >
      <header className="flex items-center gap-2 border-b border-slate-700 px-4 py-3">
        <h2 className="flex-1 text-base font-semibold">Live SQL trace</h2>
        <button type="button" className="px-2 py-1 text-slate-400 hover:text-white" onClick={clearTraces}>
          Clear
        </button>
        <button type="button" aria-label="Close SQL trace" className="px-2 py-1 text-slate-400 hover:text-white" onClick={onClose}>
          ✕
        </button>
      </header>
      <ol className="flex-1 overflow-y-auto">
        {traces.length === 0 && <li className="p-4 text-slate-400">API calls appear here as you use the site.</li>}
        {traces.map((t) => {
          const failed = t.status === 0 || t.status >= 400
          return (
            <li key={t.id} className="border-b border-slate-800 px-4 py-3">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 font-medium break-words text-white">{t.action}</span>
                {t.durationMs !== null && <span className="text-xs text-slate-400 tabular-nums">{t.durationMs.toFixed(1)} ms</span>}
                <span className={`text-xs font-semibold ${failed ? 'text-red-400' : 'text-green-400'}`}>
                  {t.status === 0 ? 'No response' : t.status}
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs break-all text-slate-400">
                {t.method} {t.path}
              </p>
              {t.sql && <pre className="mt-2 font-mono text-xs break-words whitespace-pre-wrap text-sky-200">{t.sql}</pre>}
              {t.errorCode !== null && <p className="mt-2 font-mono text-xs text-red-300">SQL error {t.errorCode}</p>}
            </li>
          )
        })}
      </ol>
    </aside>
  )
}
