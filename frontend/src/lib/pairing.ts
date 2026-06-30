export interface PairInput {
  key: string;
  png: File;
  json: File;
}

export interface UnpairedFile {
  file: File;
  reason: string;
}

/** Strip trailing extension, then strip duplicate-suffix like " (1)". */
function basename(file: File): string {
  return file.name.replace(/\.[^.]+$/, "").replace(/\s*\(\d+\)$/, "");
}

/** Derive the shared key from a basename. */
function keyFromBasename(base: string): string {
  if (base.endsWith("_overlay_gabarito")) {
    return base.slice(0, -"_overlay_gabarito".length);
  }
  if (base.endsWith("_gabarito")) {
    return base.slice(0, -"_gabarito".length);
  }
  return base;
}

export function pairFiles(files: File[]): { pairs: PairInput[]; unpaired: UnpairedFile[] } {
  const pngMap = new Map<string, File>();
  const jsonMap = new Map<string, File>();

  for (const file of files) {
    const lower = file.name.toLowerCase();
    const base = basename(file);
    const key = keyFromBasename(base);

    if (lower.endsWith(".png")) {
      // Last file with the same key wins (handles duplicates gracefully).
      pngMap.set(key, file);
    } else if (lower.endsWith(".json")) {
      jsonMap.set(key, file);
    }
    // Other extensions silently ignored.
  }

  const pairs: PairInput[] = [];
  const unpaired: UnpairedFile[] = [];

  const allKeys = new Set([...pngMap.keys(), ...jsonMap.keys()]);

  for (const key of allKeys) {
    const png = pngMap.get(key);
    const json = jsonMap.get(key);

    if (png !== undefined && json !== undefined) {
      pairs.push({ key, png, json });
    } else if (png !== undefined) {
      unpaired.push({ file: png, reason: `PNG sem JSON correspondente (chave: ${key})` });
    } else if (json !== undefined) {
      unpaired.push({ file: json, reason: `JSON sem PNG correspondente (chave: ${key})` });
    }
  }

  // Stable sort: pairs by key, unpaired by file name.
  pairs.sort((a, b) => a.key.localeCompare(b.key));
  unpaired.sort((a, b) => a.file.name.localeCompare(b.file.name));

  return { pairs, unpaired };
}
