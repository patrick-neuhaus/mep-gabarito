import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { BBoxNorm } from "../../lib/coords";

interface BboxNumericEditorProps {
  bbox: BBoxNorm | null;
  disabled?: boolean;
  onCommit: (bbox: BBoxNorm) => void;
}

type BboxField = "yMin" | "xMin" | "yMax" | "xMax";

const fieldIndex: Record<BboxField, number> = {
  yMin: 0,
  xMin: 1,
  yMax: 2,
  xMax: 3,
};

const labels: Record<BboxField, string> = {
  yMin: "yMin",
  xMin: "xMin",
  yMax: "yMax",
  xMax: "xMax",
};

const minGap = 0.001;

export function BboxNumericEditor({ bbox, disabled = false, onCommit }: BboxNumericEditorProps) {
  const [values, setValues] = useState<Record<BboxField, string>>(emptyValues);
  const skipBlurCommit = useRef<BboxField | null>(null);

  useEffect(() => {
    if (bbox === null) {
      setValues(emptyValues());
      return;
    }

    setValues({
      yMin: format(bbox[0]),
      xMin: format(bbox[1]),
      yMax: format(bbox[2]),
      xMax: format(bbox[3]),
    });
  }, [bbox]);

  function commit(field: BboxField, raw: string) {
    if (bbox === null) {
      return;
    }

    const parsed = Number.parseFloat(raw.replace(",", "."));
    if (!Number.isFinite(parsed)) {
      restoreField(field);
      return;
    }

    const next = [...bbox] as BBoxNorm;
    next[fieldIndex[field]] = clampField(field, parsed, next);
    onCommit(next);
  }

  function restoreField(field: BboxField) {
    if (bbox === null) {
      return;
    }
    setValues((current) => ({
      ...current,
      [field]: format(bbox[fieldIndex[field]]),
    }));
  }

  function handleKeyDown(field: BboxField, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      commit(field, values[field]);
      event.currentTarget.blur();
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      skipBlurCommit.current = field;
      restoreField(field);
      event.currentTarget.blur();
    }
  }

  if (bbox === null) {
    return <p className="text-sm text-zinc-500">Selecione uma caixa.</p>;
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      {(Object.keys(labels) as BboxField[]).map((field) => (
        <label key={field} className="block">
          <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">{labels[field]}</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={1000}
            step={0.5}
            className="mt-1 h-9 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-cyan-400"
            value={values[field]}
            disabled={disabled}
            onChange={(event) => setValues((current) => ({ ...current, [field]: event.currentTarget.value }))}
            onBlur={(event) => {
              if (skipBlurCommit.current === field) {
                skipBlurCommit.current = null;
                return;
              }
              commit(field, event.currentTarget.value);
            }}
            onKeyDown={(event) => handleKeyDown(field, event)}
          />
        </label>
      ))}
    </div>
  );
}

function clampField(field: BboxField, value: number, bbox: BBoxNorm): number {
  const clean = round3(Math.max(0, Math.min(1000, value)));
  const [yMin, xMin, yMax, xMax] = bbox;

  if (field === "yMin") {
    return clamp(Math.min(clean, yMax - minGap));
  }
  if (field === "xMin") {
    return clamp(Math.min(clean, xMax - minGap));
  }
  if (field === "yMax") {
    return clamp(Math.max(clean, yMin + minGap));
  }
  return clamp(Math.max(clean, xMin + minGap));
}

function format(value: number): string {
  return String(round3(value));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1000, value));
}

function emptyValues(): Record<BboxField, string> {
  return {
    yMin: "",
    xMin: "",
    yMax: "",
    xMax: "",
  };
}
