import { describe, expect, it } from "vitest";
import { pairFiles } from "./pairing";

// The 10 real file names from Jonas.
// PNG suffix: "_gabarito.png"
// JSON suffix: "_overlay_gabarito (1).json"  (note the duplicate marker)
const EXPECTED_KEYS = ["1_0", "1_1", "1_2", "1_3", "1_4", "1_5", "1_6", "1_7", "2_0", "2_1"];

function makeFiles(names: string[]): File[] {
  return names.map((name) => new File([], name));
}

const REAL_PNG_NAMES = EXPECTED_KEYS.map((k) => `${k}_gabarito.png`);
const REAL_JSON_NAMES = EXPECTED_KEYS.map((k) => `${k}_overlay_gabarito (1).json`);

describe("pairFiles", () => {
  it("matches all 10 pairs from real Jonas files, 0 unpaired", () => {
    const files = makeFiles([...REAL_PNG_NAMES, ...REAL_JSON_NAMES]);
    const { pairs, unpaired } = pairFiles(files);

    expect(unpaired).toHaveLength(0);
    expect(pairs).toHaveLength(10);

    const foundKeys = pairs.map((p) => p.key);
    for (const key of EXPECTED_KEYS) {
      expect(foundKeys).toContain(key);
    }
  });

  it("each pair has the correct png and json files", () => {
    const files = makeFiles([...REAL_PNG_NAMES, ...REAL_JSON_NAMES]);
    const { pairs } = pairFiles(files);

    for (const pair of pairs) {
      expect(pair.png.name).toMatch(/\.png$/);
      expect(pair.json.name).toMatch(/\.json$/);
      expect(pair.png.name).toContain(pair.key);
      expect(pair.json.name).toContain(pair.key);
    }
  });

  it("reports orphan PNG as unpaired", () => {
    const files = makeFiles([
      ...REAL_PNG_NAMES,
      ...REAL_JSON_NAMES,
      "orphan_gabarito.png",
    ]);
    const { pairs, unpaired } = pairFiles(files);

    expect(pairs).toHaveLength(10);
    expect(unpaired).toHaveLength(1);
    expect(unpaired[0].file.name).toBe("orphan_gabarito.png");
    expect(unpaired[0].reason).toMatch(/sem JSON/);
  });

  it("ignores non-png/json files silently", () => {
    const files = makeFiles([
      "1_0_gabarito.png",
      "1_0_overlay_gabarito.json",
      "readme.txt",
      "photo.jpg",
    ]);
    const { pairs, unpaired } = pairFiles(files);

    expect(pairs).toHaveLength(1);
    expect(pairs[0].key).toBe("1_0");
    expect(unpaired).toHaveLength(0);
  });

  it("handles plain basename (no _gabarito suffix) as key passthrough", () => {
    const files = makeFiles(["abc.png", "abc.json"]);
    const { pairs, unpaired } = pairFiles(files);

    expect(pairs).toHaveLength(1);
    expect(pairs[0].key).toBe("abc");
    expect(unpaired).toHaveLength(0);
  });
});
