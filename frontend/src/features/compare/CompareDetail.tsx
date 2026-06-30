import type { CompareResult, MatchedPair } from "../../lib/compare";
import type { Item } from "../../lib/parse";
import { CompareOverlay } from "./CompareOverlay";

interface CompareDetailProps {
  datasetName: string;
  row: number;
  col: number;
  planta: string | null;
  andar: string | null;
  tile_w: number;
  tile_h: number;
  overlap: number;
  imageWidth: number;
  imageHeight: number;
  gabaritoItems: Item[];
  iaItems: Item[];
  hasIa: boolean;
  result: CompareResult;
  onBack: () => void;
}

export function CompareDetail({
  datasetName,
  row,
  col,
  planta,
  andar,
  tile_w,
  tile_h,
  overlap,
  imageWidth,
  imageHeight,
  gabaritoItems,
  iaItems,
  hasIa,
  result,
  onBack,
}: CompareDetailProps) {
  const nomenclatura = result.matched.filter((pair) => pair.kind === "nomenclatura");
  const divergentes = result.matched.filter((pair) => pair.kind === "divergente");
  const matched =
    result.summary.matchedExato + result.summary.matchedNomenclatura + result.summary.matchedDivergente;
  const title = `Linha ${row} - Coluna ${col} - ${planta ?? "Planta"} ${andar ?? ""} | ${tile_w}x${tile_h} | overlap ${overlap}`;

  return (
    <main className="flex h-screen min-h-screen flex-col bg-zinc-950 text-zinc-50">
      <header className="flex h-auto min-h-16 flex-wrap items-center gap-3 gap-y-2 overflow-x-hidden bg-zinc-950 px-4 py-3">
        <button
          type="button"
          className="h-9 rounded-md border border-zinc-700 px-3 text-sm text-zinc-300 hover:border-zinc-500 hover:text-zinc-50"
          onClick={onBack}
        >
          Voltar
        </button>
        <div className="min-w-0 flex-1 basis-full sm:basis-0">
          <p className="truncate text-sm font-semibold text-zinc-100">{title}</p>
          <p className="text-xs text-zinc-500">
            imagem {imageWidth}x{imageHeight}px | {gabaritoItems.length} gab | {iaItems.length} IA | {matched} casados | {formatPct(result.summary.pctAcerto)} acerto
            {!hasIa ? " | sem extracao IA" : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <SummaryBadge label="Exato" value={result.summary.matchedExato} className="border-emerald-400/50 text-emerald-300" />
          <SummaryBadge label="Nomenclatura" value={result.summary.matchedNomenclatura} className="border-amber-400/50 text-amber-300" />
          <SummaryBadge label="Faltando" value={result.summary.missing} className="border-red-400/50 text-red-300" />
          <SummaryBadge label="Sobrando" value={result.summary.extra} className="border-fuchsia-400/50 text-fuchsia-300" />
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden border-t border-zinc-800 max-lg:overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)]">
        <section className="flex min-h-0 flex-col overflow-hidden p-4 max-lg:min-h-[60vh]">
          <CompareOverlay
            image={{
              datasetName,
              row,
              col,
              imageName: `${row}_${col}_gabarito.png`,
              width: imageWidth,
              height: imageHeight,
            }}
            result={result}
          />
        </section>

        <aside className="min-h-0 overflow-auto border-l border-zinc-800 bg-zinc-950 p-5">
          <section>
            <h2 className="text-sm font-semibold text-zinc-100">Quantidade por tag</h2>
            <div className="mt-3 max-h-64 overflow-y-auto overflow-hidden rounded-lg border border-zinc-800">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-10 bg-zinc-900 text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Tag</th>
                    <th className="px-3 py-2 text-right font-semibold">Gab</th>
                    <th className="px-3 py-2 text-right font-semibold">IA</th>
                    <th className="px-3 py-2 text-right font-semibold">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {result.byTag.map((tag) => (
                    <tr key={tag.tag} className="bg-zinc-950">
                      <td className="max-w-40 truncate px-3 py-2 text-zinc-100" title={tag.tag}>
                        {tag.tag}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-300">{tag.gabCount}</td>
                      <td className="px-3 py-2 text-right text-zinc-300">{tag.iaCount}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${deltaClass(tag.delta)}`}>
                        {tag.delta > 0 ? `+${tag.delta}` : tag.delta}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="mt-6">
            <h2 className="text-sm font-semibold text-zinc-100">Divergencias</h2>
            <div className="mt-3 space-y-4">
              <ItemDiffList title="Faltando no IA" tone="red" items={result.missing} />
              <ItemDiffList title="Sobrando no IA" tone="magenta" items={result.extra} />
              <PairDiffList title="Nomenclatura" tone="yellow" pairs={nomenclatura} />
              <PairDiffList title="Divergente" tone="orange" pairs={divergentes} />
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}

function SummaryBadge({ label, value, className }: { label: string; value: number; className: string }) {
  return (
    <div className={`rounded-md border bg-zinc-900 px-3 py-1.5 ${className}`}>
      <p className="text-[11px] uppercase tracking-wide opacity-80">{label}</p>
      <p className="text-sm font-semibold">{value}</p>
    </div>
  );
}

function ItemDiffList({ title, tone, items }: { title: string; tone: "red" | "magenta"; items: Item[] }) {
  const toneClass = tone === "red" ? "border-red-500/50 text-red-200" : "border-fuchsia-500/50 text-fuchsia-200";

  return (
    <section className={`rounded-lg border bg-zinc-900/60 p-3 ${toneClass}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs font-semibold">{items.length}</span>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">Nada encontrado.</p>
      ) : (
        <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
          {items.map((item, index) => (
            <li key={`${item.id}-${index}`} className="rounded-md border border-zinc-800 bg-zinc-950 p-2 text-sm text-zinc-200">
              <p className="truncate font-semibold" title={item.text}>
                {item.text || "sem texto"}
              </p>
              <p className="mt-1 text-xs text-zinc-500">{bboxText(item.bbox_2d)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PairDiffList({ title, tone, pairs }: { title: string; tone: "yellow" | "orange"; pairs: MatchedPair[] }) {
  const toneClass = tone === "yellow" ? "border-amber-400/50 text-amber-200" : "border-orange-400/50 text-orange-200";

  return (
    <section className={`rounded-lg border bg-zinc-900/60 p-3 ${toneClass}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs font-semibold">{pairs.length}</span>
      </div>
      {pairs.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">Nada encontrado.</p>
      ) : (
        <ul className="mt-3 max-h-72 space-y-2 overflow-y-auto pr-1">
          {pairs.map((pair, index) => (
            <li key={`${pair.gab.id}-${pair.ia.id}-${index}`} className="rounded-md border border-zinc-800 bg-zinc-950 p-2 text-sm">
              <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-2 gap-y-1">
                <span className="text-xs uppercase tracking-wide text-zinc-500">Gab</span>
                <span className="truncate text-zinc-100" title={pair.gab.text}>
                  {pair.gab.text || "sem texto"}
                </span>
                <span className="text-xs uppercase tracking-wide text-zinc-500">IA</span>
                <span className="truncate text-zinc-100" title={pair.ia.text}>
                  {pair.ia.text || "sem texto"}
                </span>
              </div>
              <p className="mt-2 text-xs text-zinc-500">
                IoU {formatPct(pair.iou)} | tipo {pair.typeEqual ? "ok" : "diferente"} | cor {pair.corEqual ? "ok" : "diferente"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function deltaClass(delta: number): string {
  if (delta === 0) {
    return "text-zinc-400";
  }
  return delta > 0 ? "text-fuchsia-300" : "text-red-300";
}

function bboxText(bbox: Item["bbox_2d"]): string {
  return `[${bbox.map((value) => Math.round(value)).join(", ")}]`;
}

function formatPct(value: number): string {
  return `${Math.round(value * 100)}%`;
}
