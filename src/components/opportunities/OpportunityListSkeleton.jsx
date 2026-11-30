/**
 * Skeleton grid matching OpportunityList + OpportunityCard dimensions
 * to prevent layout shift and replace the full-area spinner during loading.
 */
export default function OpportunityListSkeleton({ count = 6 }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Cargando oportunidades"
      className="animate-pulse motion-reduce:animate-none"
    >
      <span className="sr-only">Cargando oportunidades...</span>

      {/* Placeholder del resumen de resultados */}
      <div className="flex justify-between items-center">
        <div className="h-5 w-48 rounded-md bg-slate-200/80" />
        <div className="h-5 w-24 rounded-md bg-slate-200/70" />
      </div>

      {/* Grid idéntico al de OpportunityList */}
      <div className="mt-6 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
        {Array.from({ length: count }).map((_, index) => (
          <div
            key={index}
            aria-hidden="true"
            className="bg-white rounded-lg overflow-hidden shadow-sm border border-gray-200"
          >
            {/* Cabecera de imagen + badges */}
            <div className="relative h-40 w-full bg-slate-200/80">
              <div className="absolute top-3 left-3 h-6 w-24 rounded-full bg-white/80" />
              <div className="absolute top-3 right-3 h-6 w-20 rounded-full bg-white/80" />
            </div>

            {/* Cuerpo de la tarjeta */}
            <div className="p-4">
              {/* Título */}
              <div className="space-y-2 mb-2">
                <div className="h-6 w-4/5 rounded-md bg-slate-200" />
                <div className="h-6 w-3/5 rounded-md bg-slate-200" />
              </div>

              {/* Organización */}
              <div className="pb-2 mb-3 border-b border-slate-100">
                <div className="h-4 w-1/2 rounded bg-slate-200/80" />
              </div>

              {/* Descripción */}
              <div className="space-y-1.5 mb-4">
                <div className="h-3.5 w-full rounded bg-slate-100" />
                <div className="h-3.5 w-5/6 rounded bg-slate-100" />
              </div>

              {/* Metadatos */}
              <div className="flex flex-col space-y-2.5 mb-4">
                <div className="flex items-center gap-2">
                  <div className="h-4 w-4 rounded bg-slate-200 shrink-0" />
                  <div className="h-4 w-3/4 rounded bg-slate-200/80" />
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-4 w-4 rounded bg-slate-200 shrink-0" />
                  <div className="h-4 w-1/2 rounded bg-slate-200/80" />
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-4 w-4 rounded bg-slate-200 shrink-0" />
                  <div className="h-4 w-2/5 rounded bg-slate-200/80" />
                </div>
              </div>

              {/* Botones de acción */}
              <div className="flex gap-3">
                <div className="flex-1 h-12 rounded-xl bg-primary/15" />
                <div className="w-14 h-12 rounded-xl bg-slate-100 border border-slate-200" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
