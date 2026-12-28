import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkBurial } from "../src/kernel/audit.js";
import type { BurialBatch } from "../src/kernel/registry.js";

test("B4/B8 use only the current synthetic workspace snapshot", () => {
  const root = mkdtempSync(join(tmpdir(), "burial-fixture-"));
  try {
    mkdirSync(join(root, "memory"));
    mkdirSync(join(root, "fixture"));
    writeFileSync(join(root, "fixture", "package.json"), "{}");
    const file = "memory/2000-01-01.md";
    const note = join(root, file);
    const batch: BurialBatch = {
      batch: 1, repo: "fixture", date: "2000-01-01", context: "Synthetic test only",
      source: { file, heading: "Synthetic lesson" },
      errors: [{ wrong: "w", right: "r", category: "process" }],
    };
    assert.match(checkBurial([batch], root).find((v) => v.law === "B4")!.detail, /file missing/);
    writeFileSync(note, "### Synthetic lesson — one delivery errors across one classes\n");
    assert.equal(checkBurial([batch], root).some((v) => v.law === "B4" || v.law === "B8"), false);
    writeFileSync(note, "### A different heading\n");
    assert.match(checkBurial([batch], root).find((v) => v.law === "B4")!.detail, /heading.*not found/);
    writeFileSync(note, "### Synthetic lesson — two delivery errors across one classes\n");
    assert.match(checkBurial([batch], root).find((v) => v.law === "B8")!.detail, /states 2 处/);
    const traversal = { ...batch, source: { file: "../outside.md", heading: "Synthetic lesson" } };
    assert.match(checkBurial([traversal], root).find((v) => v.law === "B4")!.detail, /not a daily note/);
    const absolute = { ...batch, source: { file: note, heading: "Synthetic lesson" } };
    assert.match(checkBurial([absolute], root).find((v) => v.law === "B4")!.detail, /not a daily note/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("B4 refuses a daily-note symlink escaping the declared workspace", (t) => {
  const parent = mkdtempSync(join(tmpdir(), "burial-link-fixture-"));
  try {
    const root = join(parent, "repo");
    mkdirSync(join(root, "memory"), { recursive: true });
    mkdirSync(join(root, "fixture"));
    writeFileSync(join(root, "fixture", "package.json"), "{}");
    const outside = join(parent, "outside.md");
    writeFileSync(outside, "### Synthetic outside marker\n");
    const file = "memory/2000-01-01.md";
    try {
      symlinkSync(outside, join(root, file), "file");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPERM" ||
          (error as NodeJS.ErrnoException).code === "EACCES") {
        t.skip("symlink creation not permitted by this environment");
        return;
      }
      throw error;
    }
    const batch: BurialBatch = {
      batch: 1, repo: "fixture", date: "2000-01-01", context: "Synthetic test only",
      source: { file, heading: "Synthetic outside marker" },
      errors: [{ wrong: "w", right: "r", category: "process" }],
    };
    assert.match(checkBurial([batch], root).find((v) => v.law === "B4")!.detail, /not a regular workspace file/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
