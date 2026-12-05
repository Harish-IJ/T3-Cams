import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_KEYBINDINGS,
  DEFAULT_RESOLVED_KEYBINDINGS,
  parseKeybindingShortcut,
} from "./keybindings.ts";

describe("DEFAULT_KEYBINDINGS", () => {
  it("default keybindings have no duplicate keys", () => {
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const rule of DEFAULT_KEYBINDINGS) {
      const signature = `${rule.key.toLowerCase()}|${rule.when ?? ""}`;
      if (seen.has(signature)) {
        duplicates.push(`${rule.command} (${signature})`);
      }
      seen.add(signature);
    }
    expect(duplicates).toEqual([]);
  });

  it("compiles every default keybinding rule including cams shortcuts", () => {
    expect(DEFAULT_RESOLVED_KEYBINDINGS).toHaveLength(DEFAULT_KEYBINDINGS.length);
    expect(parseKeybindingShortcut("mod+\\")).toEqual({
      key: "\\",
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      modKey: true,
    });
    expect(parseKeybindingShortcut("mod+shift+\\")).toEqual({
      key: "\\",
      metaKey: false,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      modKey: true,
    });
  });
});
