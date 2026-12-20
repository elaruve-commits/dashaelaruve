import type Database from 'better-sqlite3';
import {
  BrandExpansionSlug,
  getBrandExpansionTemplateIdsBySlug,
  isBrandExpansionTemplateId,
} from '../../shared/brandDesignExpansion';
import { KEPT_LORD_KEY_SET } from '../../shared/templateRotation';
import { TEMPLATE_LIST } from '../../shared/videoDesignSystem';
import { buildAllBrandExpansionHooks } from './brandExpansionHooks';
import { buildDoshUpayCatalog } from './doshUpayCatalog';
import { buildDoshUpayHooks } from './doshUpayHooks';

export function ensureDoshUpayBrandAndBaseDesigns(db: Database.Database): number {
  const existingBrand = db
    .prepare(
      `SELECT id FROM brand_groups WHERE group_key = 'brand_dosh_upay' OR LOWER(name) = 'dosh & upay' LIMIT 1`
    )
    .get() as { id: number } | undefined;

  let brandId = existingBrand?.id;
  if (!brandId) {
    db.prepare(
      `INSERT OR IGNORE INTO content_categories (slug, name, content_source, description, is_active)
       VALUES ('dosh_upay', 'Dosh & Upay', 'dosh_upay', 'Astrology & Numerology Dosh analysis and calm Vedic remedies (zero Vastu).', 1)`
    ).run();
    const catRow = db
      .prepare(`SELECT id FROM content_categories WHERE slug = 'dosh_upay' LIMIT 1`)
      .get() as { id: number } | undefined;

    const info = db
      .prepare(
        `INSERT INTO brand_groups (
          group_key, name, language_scope, content_types_json, sign_mode, video_format,
          voice_provider, include_videos, include_carousels, include_images, is_enabled,
          notes, category_id, auto_generate_enabled, auto_post_enabled,
          brand_wordmark, handle_label, website_label, cta_tagline, cta_subscribe_label,
          cta_subscribe_sub, hashtag_base, rotation_pool, rotation_lord_key,
          avoid_same_day_repeats, avoid_prev_day_streak
        ) VALUES (
          'brand_dosh_upay', 'Dosh & Upay', 'common', '["dosh_upay"]', 'none', 'vertical',
          'edge_neural_swara', 1, 1, 1, 1,
          'Strictly Astrology & Numerology Dosh and Vedic Remedies (zero Vastu).', ?, 0, 0,
          'Dosh & Upay', '@doshupay', 'doshupay.com', 'सही समझ · शांत वैदिक समाधान', 'FOLLOW',
          'Daily Dosh & Upay', '#DoshUpay', 'all', 'all', 1, 1
        )`
      )
      .run(catRow?.id ?? null);
    brandId = Number(info.lastInsertRowid);
  }

  // Seed the 72 base non-expansion templates once (idempotent by brand_group_id + template_id)
  const existsPair = db.prepare(
    `SELECT design_key FROM brand_designs WHERE brand_group_id = ? AND template_id = ? LIMIT 1`
  );
  const insertBase = db.prepare(
    `INSERT OR IGNORE INTO brand_designs (
      design_key, brand_group_id, template_id, display_name, deity_key, is_light_theme, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, 1)`
  );
  const baseTemplates = TEMPLATE_LIST.filter(
    (t) => KEPT_LORD_KEY_SET.has(t.deityKey) && !isBrandExpansionTemplateId(t.id)
  );
  const tx = db.transaction(() => {
    for (const tpl of baseTemplates) {
      if (existsPair.get(brandId!, tpl.id)) continue;
      insertBase.run(
        `b${brandId}:${tpl.id}`,
        brandId!,
        tpl.id,
        `${tpl.name} (Dosh & Upay)`,
        tpl.deityKey,
        tpl.colors.isLightTheme ? 1 : 0
      );
    }
  });
  tx();

  return brandId;
}

export function resolveBrandExpansionSlug(
  brandName?: string | null,
  contentTypesJson?: string | null
): BrandExpansionSlug | null {
  const nameLower = (brandName || '').trim().toLowerCase();
  if (nameLower.includes('rashifal')) return 'rashifal';
  if (nameLower.includes('panchang')) return 'panchang';
  if (nameLower.includes('numerology')) return 'numerology';
  if (nameLower.includes('dosh') || nameLower.includes('upay')) return 'dosh_upay';
  if (nameLower.includes('vastu')) return 'vastu';

  if (contentTypesJson) {
    try {
      const types = JSON.parse(contentTypesJson) as unknown;
      if (Array.isArray(types)) {
        const lower = types.map((t) => String(t).toLowerCase());
        if (lower.length === 1) {
          if (lower[0] === 'rashifal') return 'rashifal';
          if (lower[0] === 'panchang') return 'panchang';
          if (lower[0] === 'numerology') return 'numerology';
          if (lower[0] === 'dosh_upay') return 'dosh_upay';
          if (lower[0] === 'vastu') return 'vastu';
        }
      }
    } catch {
      // Ignore malformed JSON; return null safely.
    }
  }
  return null;
}

/**
 * Idempotently seeds the 300 brand-exclusive designs, bilingual hooks, and domain catalogs
 * (1,500 Dosh & Upay entries + 2,000 hooks for Dosh & Upay; 600 hooks each for Rashifal/Panchang/Numerology).
 *
 * Safe to call on every server boot (zero duplicates, zero cross-brand leakage).
 */
export function seedBrandExpansionPacks(
  db: Database.Database,
  options?: { brandGroupId?: number; reactivateExisting?: boolean }
): { designsInserted: number; hooksInserted: number; entriesInserted: number; brandsProcessed: number } {
  const rows = options?.brandGroupId
    ? (db
        .prepare(
          `SELECT id, name, content_types_json FROM brand_groups WHERE id = ?`
        )
        .all(options.brandGroupId) as Array<{
        id: number;
        name: string;
        content_types_json: string | null;
      }>)
    : (db
        .prepare(`SELECT id, name, content_types_json FROM brand_groups ORDER BY id`)
        .all() as Array<{
        id: number;
        name: string;
        content_types_json: string | null;
      }>);

  if (rows.length === 0) {
    return { designsInserted: 0, hooksInserted: 0, entriesInserted: 0, brandsProcessed: 0 };
  }

  const templateMap = new Map<string, (typeof TEMPLATE_LIST)[number]>(
    TEMPLATE_LIST.map((t) => [t.id, t])
  );
  const allHooks = buildAllBrandExpansionHooks();

  const insertDesignIgnore = db.prepare(`
    INSERT OR IGNORE INTO brand_designs (
      design_key, brand_group_id, template_id, display_name, deity_key, is_light_theme, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, 1)
  `);
  const insertDesignRestore = db.prepare(`
    INSERT INTO brand_designs (
      design_key, brand_group_id, template_id, display_name, deity_key, is_light_theme, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(design_key) DO UPDATE SET is_active = 1, updated_at = datetime('now')
  `);

  const existsDesignByPair = db.prepare(`
    SELECT design_key FROM brand_designs WHERE brand_group_id = ? AND template_id = ? LIMIT 1
  `);

  const insertHookIgnore = db.prepare(`
    INSERT OR IGNORE INTO phrases (
      phrase_key, language, category, sentiment, planet, house, text, tags, cooldown_days, brand_group_id, is_active
    ) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, 1)
  `);

  const insertDoshEntryIgnore = db.prepare(`
    INSERT OR IGNORE INTO dosh_upay_entries (
      entry_key, brand_group_id, discipline, category, severity_label, planet_or_number,
      name_hi, name_en, summary_hi, summary_en, symptom_hi, symptom_en,
      remedy_1_hi, remedy_1_en, remedy_2_hi, remedy_2_en,
      mantra_hi, mantra_en, best_day_hi, best_day_en, caution_hi, caution_en,
      tags_json, cooldown_days, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  let designsInserted = 0;
  let hooksInserted = 0;
  let entriesInserted = 0;
  let brandsProcessed = 0;

  const tx = db.transaction(() => {
    for (const brand of rows) {
      const slug = resolveBrandExpansionSlug(brand.name, brand.content_types_json);
      if (!slug) continue;
      brandsProcessed += 1;

      const templateIds = getBrandExpansionTemplateIdsBySlug(slug);
      for (const tplId of templateIds) {
        const tpl = templateMap.get(tplId);
        if (!tpl) continue;
        const designKey = `b${brand.id}:${tpl.id}`;
        if (options?.reactivateExisting) {
          const prev = db
            .prepare(`SELECT design_key, is_active FROM brand_designs WHERE brand_group_id = ? AND template_id = ? LIMIT 1`)
            .get(brand.id, tpl.id) as { design_key: string; is_active: number } | undefined;
          if (prev) {
            db.prepare(`UPDATE brand_designs SET is_active = 1, updated_at = datetime('now') WHERE design_key = ?`).run(
              prev.design_key
            );
            if (!prev.is_active) designsInserted += 1;
          } else {
            insertDesignRestore.run(
              designKey,
              brand.id,
              tpl.id,
              `${tpl.name} (${brand.name})`,
              tpl.deityKey,
              tpl.colors.isLightTheme ? 1 : 0
            );
            designsInserted += 1;
          }
        } else {
          if (existsDesignByPair.get(brand.id, tpl.id)) continue;
          const r = insertDesignIgnore.run(
            designKey,
            brand.id,
            tpl.id,
            `${tpl.name} (${brand.name})`,
            tpl.deityKey,
            tpl.colors.isLightTheme ? 1 : 0
          );
          designsInserted += r.changes;
        }
      }

      if (slug === 'dosh_upay') {
        const doshHooks = buildDoshUpayHooks();
        for (const h of doshHooks) {
          const r = insertHookIgnore.run(
            h.phrase_key,
            h.language,
            h.category,
            h.sentiment,
            h.text,
            JSON.stringify(h.tags),
            h.cooldown_days,
            brand.id
          );
          hooksInserted += r.changes;
        }
        const doshEntries = buildDoshUpayCatalog();
        for (const e of doshEntries) {
          const r = insertDoshEntryIgnore.run(
            e.entry_key,
            brand.id,
            e.discipline,
            e.category,
            e.severity_label,
            e.planet_or_number,
            e.name_hi,
            e.name_en,
            e.summary_hi,
            e.summary_en,
            e.symptom_hi,
            e.symptom_en,
            e.remedy_1_hi,
            e.remedy_1_en,
            e.remedy_2_hi,
            e.remedy_2_en,
            e.mantra_hi,
            e.mantra_en,
            e.best_day_hi,
            e.best_day_en,
            e.caution_hi,
            e.caution_en,
            JSON.stringify(e.tags),
            e.cooldown_days
          );
          entriesInserted += r.changes;
        }
      } else if (slug !== 'vastu') {
        const brandHooks = allHooks.filter((h) => h.brandSlug === slug);
        for (const h of brandHooks) {
          const r = insertHookIgnore.run(
            h.phrase_key,
            h.language,
            h.category,
            h.sentiment,
            h.text,
            JSON.stringify(h.tags),
            h.cooldown_days,
            brand.id
          );
          hooksInserted += r.changes;
        }
      }
    }
  });
  tx();

  return { designsInserted, hooksInserted, entriesInserted, brandsProcessed };
}
