import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { initSchema, seedInitialData } from './database';
import { resolveBrandExpansionSlug, seedBrandExpansionPacks } from './brandExpansionSeed';
import { importBrandDesignPack } from '../services/brand_studio_service';

function makeFreshTempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dashamarg-exp-seed-'));
  const dbPath = path.join(dir, 'test.db');
  const db = new Database(dbPath);
  initSchema(db);
  seedInitialData(db);
  return {
    db,
    cleanup: () => {
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('resolveBrandExpansionSlug maps all 5 brands strictly and ignores custom brands', () => {
  assert.equal(resolveBrandExpansionSlug('Rashifal', '["rashifal"]'), 'rashifal');
  assert.equal(resolveBrandExpansionSlug('Daily Panchang', null), 'panchang');
  assert.equal(resolveBrandExpansionSlug('Ank Jyotish', '["numerology"]'), 'numerology');
  assert.equal(resolveBrandExpansionSlug('Dosh & Upay', '["dosh_upay"]'), 'dosh_upay');
  assert.equal(resolveBrandExpansionSlug('Vastu & Daily Life Rules', '["vastu"]'), 'vastu');
  assert.equal(resolveBrandExpansionSlug('Vedic Wisdom', '["knowledge"]'), null);
  assert.equal(resolveBrandExpansionSlug('Custom Mix', '["rashifal","panchang"]'), null);
});

test('seedBrandExpansionPacks seeds designs, hooks, and 1,500 Dosh & Upay entries idempotently and restores all 372 designs', () => {
  const { db, cleanup } = makeFreshTempDb();
  try {
    // initSchema already auto-creates & seeds Dosh & Upay (Brand 10)
    const duBrand = db.prepare(`SELECT id FROM brand_groups WHERE group_key = 'brand_dosh_upay'`).get() as { id: number };
    assert.ok(duBrand?.id, 'Dosh & Upay brand should be auto-seeded by initSchema');

    const countDesigns = (id: number, like: string) =>
      (db.prepare(`SELECT COUNT(*) AS c FROM brand_designs WHERE brand_group_id = ? AND template_id LIKE ?`).get(id, like) as { c: number }).c;
    const countAllActiveDesigns = (id: number) =>
      (db.prepare(`SELECT COUNT(*) AS c FROM brand_designs WHERE brand_group_id = ? AND is_active = 1`).get(id) as { c: number }).c;
    const countHooks = (id: number, lang: string) =>
      (db.prepare(`SELECT COUNT(*) AS c FROM phrases WHERE brand_group_id = ? AND language = ? AND is_active = 1`).get(id, lang) as { c: number }).c;
    const countDoshEntries = (disc: string) =>
      (db.prepare(`SELECT COUNT(*) AS c FROM dosh_upay_entries WHERE brand_group_id = ? AND discipline = ? AND is_active = 1`).get(duBrand.id, disc) as { c: number }).c;

    assert.equal(countAllActiveDesigns(duBrand.id), 372);
    assert.equal(countDesigns(duBrand.id, 'du_%'), 300);
    assert.equal(countDesigns(duBrand.id, 'vs_%'), 0);
    assert.equal(countHooks(duBrand.id, 'hi'), 1000);
    assert.equal(countHooks(duBrand.id, 'en'), 1000);
    assert.equal(countDoshEntries('astrology'), 900);
    assert.equal(countDoshEntries('numerology'), 600);

    const insertBrand = db.prepare(`
      INSERT INTO brand_groups (group_key, name, content_types_json, language_scope)
      VALUES (?, ?, ?, 'common')
    `);
    const rfId = Number(insertBrand.run('b_rf', 'Rashifal', '["rashifal"]').lastInsertRowid);
    const pnId = Number(insertBrand.run('b_pn', 'Panchang', '["panchang"]').lastInsertRowid);
    const nmId = Number(insertBrand.run('b_nm', 'Numerology', '["numerology"]').lastInsertRowid);
    const customId = Number(insertBrand.run('b_cu', 'Knowledge Studio', '["knowledge"]').lastInsertRowid);

    const first = seedBrandExpansionPacks(db);
    assert.equal(first.brandsProcessed, 4); // 3 added + existing Dosh & Upay
    assert.equal(first.designsInserted, 900);
    assert.equal(first.hooksInserted, 1800);
    assert.equal(first.entriesInserted, 0);

    // Re-running must be a zero-change no-op
    const second = seedBrandExpansionPacks(db);
    assert.equal(second.designsInserted, 0);
    assert.equal(second.hooksInserted, 0);
    assert.equal(second.entriesInserted, 0);

    assert.equal(countDesigns(rfId, 'rf_%'), 300);
    assert.equal(countDesigns(rfId, 'pn_%'), 0);
    assert.equal(countDesigns(rfId, 'nm_%'), 0);
    assert.equal(countDesigns(pnId, 'pn_%'), 300);
    assert.equal(countDesigns(nmId, 'nm_%'), 300);
    assert.equal(countDesigns(customId, '%'), 0);

    assert.equal(countHooks(rfId, 'hi'), 300);
    assert.equal(countHooks(rfId, 'en'), 300);
    assert.equal(countHooks(pnId, 'hi'), 300);
    assert.equal(countHooks(pnId, 'en'), 300);
    assert.equal(countHooks(nmId, 'hi'), 300);
    assert.equal(countHooks(nmId, 'en'), 300);

    // Simulate clearing all Rashifal designs and restoring via all372 button
    db.prepare(`DELETE FROM brand_designs WHERE brand_group_id = ?`).run(rfId);
    const restored = importBrandDesignPack(db, rfId, 'all372');
    assert.equal(restored.added, 372);
    assert.equal(restored.totalActive, 372);
    assert.equal(countDesigns(rfId, 'rf_%'), 300);
    assert.equal(countDesigns(rfId, 'pn_%'), 0);
    assert.equal(countDesigns(rfId, 'nm_%'), 0);

    // Restore expansion300 after clearing custom brand stays isolated at 0
    const customExp = importBrandDesignPack(db, customId, 'expansion300');
    assert.equal(customExp.added, 0);
    assert.equal(customExp.totalActive, 0);
  } finally {
    cleanup();
  }
});
