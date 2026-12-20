import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { BrandIdentity } from '../../shared/brandIsolation';
import type { BroadcastPanchangRow, BroadcastReelMeta } from '../../shared/videoDesignSystem';
import type { SocialFormat, SocialSlideSpec } from '../engines/social_carousel_composer';
import type { VideoSlideSpec } from '../engines/video_engine';
import { selectUniquePhrase } from '../engines/uniqueness_engine';

export interface DoshUpayEntryRow {
  id: number;
  entry_key: string;
  brand_group_id: number | null;
  discipline: 'astrology' | 'numerology';
  category: string;
  severity_label: string;
  planet_or_number: string;
  name_hi: string;
  name_en: string;
  summary_hi: string;
  summary_en: string;
  symptom_hi: string;
  symptom_en: string;
  remedy_1_hi: string;
  remedy_1_en: string;
  remedy_2_hi: string;
  remedy_2_en: string;
  mantra_hi: string;
  mantra_en: string;
  best_day_hi: string;
  best_day_en: string;
  caution_hi: string;
  caution_en: string;
  tags_json: string;
}

export interface VastuRuleEntryRow {
  id: number;
  entry_key: string;
  brand_group_id: number | null;
  zone: string;
  element: string;
  category: string;
  rule_type: 'do' | 'dont' | 'tip' | 'correction';
  title_hi: string;
  title_en: string;
  rule_hi: string;
  rule_en: string;
  why_hi: string;
  why_en: string;
  correction_hi: string;
  correction_en: string;
  best_direction_hi: string;
  best_direction_en: string;
  avoid_note_hi: string;
  avoid_note_en: string;
  tags_json: string;
}

function selectDoshEntry(
  db: Database.Database,
  brandGroupId: number | null | undefined,
  signOrFilter?: string
): DoshUpayEntryRow {
  const filter = (signOrFilter || '').trim().toLowerCase();
  let row: DoshUpayEntryRow | undefined;

  if (filter && filter !== 'auto' && filter !== 'dosh-auto') {
    const cleanCat = filter.replace(/^dosh-/, '').replace(/-/g, '_');
    row = db
      .prepare(
        `SELECT * FROM dosh_upay_entries
         WHERE is_active = 1
           AND (? IS NULL OR brand_group_id = ? OR brand_group_id IS NULL)
           AND (LOWER(entry_key) = ? OR LOWER(category) LIKE ? OR LOWER(discipline) = ?)
         ORDER BY COALESCE(last_used_at, '1970-01-01') ASC, id ASC LIMIT 1`
      )
      .get(brandGroupId ?? null, brandGroupId ?? null, filter, `%${cleanCat}%`, cleanCat) as DoshUpayEntryRow | undefined;
  }

  if (!row) {
    row = db
      .prepare(
        `SELECT * FROM dosh_upay_entries
         WHERE is_active = 1
           AND (? IS NULL OR brand_group_id = ? OR brand_group_id IS NULL)
         ORDER BY COALESCE(last_used_at, '1970-01-01') ASC, id ASC LIMIT 1`
      )
      .get(brandGroupId ?? null, brandGroupId ?? null) as DoshUpayEntryRow | undefined;
  }

  if (!row) {
    throw new Error('No active Dosh & Upay entries found in database.');
  }
  return row;
}

function selectVastuEntry(
  db: Database.Database,
  brandGroupId: number | null | undefined,
  signOrFilter?: string
): VastuRuleEntryRow {
  const filter = (signOrFilter || '').trim().toLowerCase();
  let row: VastuRuleEntryRow | undefined;

  if (filter && filter !== 'auto' && filter !== 'vastu-auto') {
    const cleanZone = filter.replace(/^vastu-/, '').toUpperCase();
    row = db
      .prepare(
        `SELECT * FROM vastu_rules_entries
         WHERE is_active = 1
           AND (? IS NULL OR brand_group_id = ? OR brand_group_id IS NULL)
           AND (LOWER(entry_key) = ? OR UPPER(zone) = ? OR LOWER(category) LIKE ?)
         ORDER BY COALESCE(last_used_at, '1970-01-01') ASC, id ASC LIMIT 1`
      )
      .get(brandGroupId ?? null, brandGroupId ?? null, filter, cleanZone, `%${cleanZone.toLowerCase()}%`) as VastuRuleEntryRow | undefined;
  }

  if (!row) {
    row = db
      .prepare(
        `SELECT * FROM vastu_rules_entries
         WHERE is_active = 1
           AND (? IS NULL OR brand_group_id = ? OR brand_group_id IS NULL)
         ORDER BY COALESCE(last_used_at, '1970-01-01') ASC, id ASC LIMIT 1`
      )
      .get(brandGroupId ?? null, brandGroupId ?? null) as VastuRuleEntryRow | undefined;
  }

  if (!row) {
    throw new Error('Vastu & Daily Life Rules catalog is not yet populated (scheduled for Phase 2).');
  }
  return row;
}

function buildDoshSidebarRows(entry: DoshUpayEntryRow, isHi: boolean): BroadcastPanchangRow[] {
  return [
    {
      icon: 'moon',
      label: isHi ? 'विधा' : 'Discipline',
      value: entry.discipline === 'astrology' ? (isHi ? 'वैदिक ज्योतिष' : 'Astrology') : (isHi ? 'अंक ज्योतिष' : 'Numerology'),
    },
    {
      icon: 'sunrise',
      label: isHi ? 'ग्रह / अंक' : 'Planet / #',
      value: entry.planet_or_number.slice(0, 18),
    },
    {
      icon: 'star',
      label: isHi ? 'शुभ वार' : 'Best Day',
      value: (isHi ? entry.best_day_hi : entry.best_day_en).slice(0, 18),
    },
    {
      icon: 'lotus',
      label: isHi ? 'तीव्रता' : 'Focus Level',
      value:
        entry.severity_label === 'focused'
          ? isHi ? 'विशेष ध्यान' : 'Focused'
          : entry.severity_label === 'mild'
            ? isHi ? 'सौम्य' : 'Mild'
            : isHi ? 'मध्यम' : 'Moderate',
    },
  ];
}

function buildVastuSidebarRows(entry: VastuRuleEntryRow, isHi: boolean): BroadcastPanchangRow[] {
  return [
    { icon: 'sunrise', label: isHi ? 'दिशा क्षेत्र' : 'Zone', value: entry.zone.toUpperCase() },
    { icon: 'lotus', label: isHi ? 'तत्व' : 'Element', value: entry.element.slice(0, 16) },
    { icon: 'star', label: isHi ? 'नियम प्रकार' : 'Rule Type', value: entry.rule_type.toUpperCase() },
    { icon: 'kalash', label: isHi ? 'श्रेणी' : 'Category', value: entry.category.slice(0, 16) },
  ];
}

function makeSeedHex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function buildDoshUpayVideoSlides(
  db: Database.Database,
  params: {
    brandGroupId?: number | null;
    identity: BrandIdentity;
    date: string;
    locationName: string;
    language: 'hi' | 'en';
    signOrNumber?: string;
    claimHook?: boolean;
  }
) {
  const isHi = params.language === 'hi';
  const entry = selectDoshEntry(db, params.brandGroupId, params.signOrNumber);
  const pickedHook = selectUniquePhrase(db, {
    language: params.language,
    category: 'opening_hook',
    seedHex: makeSeedHex(`du|${params.brandGroupId ?? 0}|${params.date}|${entry.entry_key}|${params.language}`),
    referenceDateStr: params.date,
    recordUsage: Boolean(params.claimHook),
    brandGroupId: params.brandGroupId ?? null,
    strictBrandOnly: Boolean(params.brandGroupId),
  });
  const hookText = pickedHook?.phrase?.text || (isHi ? entry.summary_hi : entry.summary_en);

  const emblemKey = entry.discipline === 'numerology' ? 'dosh-num' : 'dosh-astro';
  const entryName = isHi ? entry.name_hi : entry.name_en;
  const entrySummary = isHi ? entry.summary_hi : entry.summary_en;
  const entrySymptom = isHi ? entry.symptom_hi : entry.symptom_en;
  const rem1 = isHi ? entry.remedy_1_hi : entry.remedy_1_en;
  const rem2 = isHi ? entry.remedy_2_hi : entry.remedy_2_en;
  const mantra = isHi ? entry.mantra_hi : entry.mantra_en;
  const caution = isHi ? entry.caution_hi : entry.caution_en;
  const bestDay = isHi ? entry.best_day_hi : entry.best_day_en;
  const shortTitle = entryName.split('·')[0].trim();

  const baseMeta: BroadcastReelMeta = {
    contentType: entry.discipline === 'numerology' ? 'numerology' : 'rashifal',
    slideVariant: 'single',
    dateLabel: params.date,
    weekdayLabel: bestDay,
    titleTop: params.identity.brandWordmark,
    titleMain: isHi ? 'दोष एवं उपाय' : 'Dosh & Upay',
    titleAmp: entry.discipline === 'astrology' ? (isHi ? 'ज्योतिष' : 'Astrology') : (isHi ? 'अंक' : 'Numerology'),
    titleTagline: isHi ? 'सही समझ · शांत वैदिक समाधान' : 'Calm Clarity · Authentic Remedies',
    panchangHeader: isHi ? 'मुख्य विवरण' : 'Remedy Overview',
    panchangRows: buildDoshSidebarRows(entry, isHi),
    emblemKey,
    emblemCaption: entry.planet_or_number,
    featureTitle: shortTitle,
    guidanceText: hookText,
    remedyLabel: isHi ? 'प्रमुख उपाय' : 'Key Remedy',
    remedyText: rem1,
    luckyPrimaryLabel: isHi ? 'शुभ वार' : 'Best Day',
    luckyPrimaryValue: bestDay.split(' ')[0],
    luckySecondaryLabel: isHi ? 'विधा' : 'Focus',
    luckySecondaryValue: entry.discipline === 'astrology' ? (isHi ? 'ज्योतिष' : 'Jyotish') : (isHi ? 'अंक' : 'Number'),
    ctaTagline: params.identity.ctaTagline || (isHi ? 'रोज़ पाएं शांत वैदिक उपाय' : 'Daily Calm Vedic Remedies'),
    ctaSubscribeText: params.identity.ctaSubscribeLabel || (isHi ? 'फॉलो करें' : 'FOLLOW'),
    ctaSubscribeSub: params.identity.handleLabel || '@doshupay',
    showSubscribeCta: true,
    brandWordmark: params.identity.brandWordmark,
    brandWebsite: params.identity.websiteLabel,
    brandHandle: params.identity.handleLabel,
  };

  const slides: VideoSlideSpec[] = [
    {
      kicker: isHi ? 'दोष एवं उपाय' : 'DOSH & UPAY',
      headline: entryName,
      bodyText: hookText,
      badgeText: isHi ? 'दोष एवं उपाय' : 'DOSH & UPAY',
      signOrNumber: entry.entry_key,
      durationSec: 4.5,
      stage: 'opening',
      narrationText: hookText,
      broadcastMeta: { ...baseMeta, guidanceText: hookText },
    },
    {
      kicker: isHi ? 'संकेत एवं अर्थ' : 'SIGNS & MEANING',
      headline: entryName,
      bodyText: `${entrySummary} ${isHi ? 'प्रमुख संकेत:' : 'Key Pattern:'} ${entrySymptom}`,
      badgeText: isHi ? 'संकेत' : 'PATTERN',
      signOrNumber: entry.entry_key,
      durationSec: 5.5,
      stage: 'main',
      narrationText: `${entrySummary} ${entrySymptom}`,
      broadcastMeta: { ...baseMeta, guidanceText: `${entrySummary} ${entrySymptom}` },
    },
    {
      kicker: isHi ? 'दो सरल उपाय' : 'TWO REMEDIES',
      headline: isHi ? 'सरल एवं सात्त्विक उपाय' : 'Simple Sattvic Remedies',
      bodyText: `1. ${rem1} 2. ${rem2} ${isHi ? 'मंत्र:' : 'Mantra:'} ${mantra}`,
      badgeText: isHi ? 'उपाय' : 'REMEDY',
      signOrNumber: entry.entry_key,
      durationSec: 6.0,
      stage: 'info',
      narrationText: `${rem1}. ${rem2}. ${mantra}`,
      broadcastMeta: { ...baseMeta, featureTitle: isHi ? 'सरल उपाय' : 'Daily Remedies', guidanceText: `${rem1} · ${rem2}`, remedyText: mantra },
    },
    {
      kicker: isHi ? 'संतुलित संदेश' : 'MINDFUL NOTE',
      headline: params.identity.brandWordmark,
      bodyText: caution,
      closingMessage: params.identity.handleLabel,
      badgeText: isHi ? 'संदेश' : 'NOTE',
      signOrNumber: entry.entry_key,
      durationSec: 4.0,
      stage: 'closing',
      narrationText: caution,
      broadcastMeta: { ...baseMeta, featureTitle: isHi ? 'सावधानी एवं संदेश' : 'Mindful Guidance', guidanceText: caution },
    },
  ];

  const tags = [
    '#DoshUpay',
    entry.discipline === 'astrology' ? '#VedicAstrology' : '#Numerology',
    '#VedicRemedies',
    params.identity.hashtagBase,
  ].filter(Boolean);

  return {
    title: entryName,
    slides,
    defaultCaption: `${hookText}\n\n${entryName}\n• ${rem1}\n• ${rem2}\n${isHi ? 'मंत्र:' : 'Mantra:'} ${mantra}\n\n${caution}`,
    defaultHashtags: Array.from(new Set(tags)).join(' '),
    hookInfo: {
      phraseId: pickedHook?.phrase?.id ?? null,
      phraseKey: pickedHook?.phrase?.phrase_key || entry.entry_key,
      hookText,
      freshCount: Math.max(0, (pickedHook?.totalCandidates ?? 0) - (pickedHook?.blockedCooldownCount ?? 0)),
      totalPool: pickedHook?.totalCandidates ?? 0,
      sourceLabel: `${params.identity.brandWordmark} Hooks`,
    },
  };
}

export function buildVastuVideoSlides(
  db: Database.Database,
  params: {
    brandGroupId?: number | null;
    identity: BrandIdentity;
    date: string;
    locationName: string;
    language: 'hi' | 'en';
    signOrNumber?: string;
    claimHook?: boolean;
  }
) {
  const isHi = params.language === 'hi';
  const entry = selectVastuEntry(db, params.brandGroupId, params.signOrNumber);
  const pickedHook = selectUniquePhrase(db, {
    language: params.language,
    category: 'opening_hook',
    seedHex: makeSeedHex(`vs|${params.brandGroupId ?? 0}|${params.date}|${entry.entry_key}|${params.language}`),
    referenceDateStr: params.date,
    recordUsage: Boolean(params.claimHook),
    brandGroupId: params.brandGroupId ?? null,
    strictBrandOnly: Boolean(params.brandGroupId),
  });
  const hookText = pickedHook?.phrase?.text || (isHi ? entry.rule_hi : entry.rule_en);
  const title = isHi ? entry.title_hi : entry.title_en;
  const ruleText = isHi ? entry.rule_hi : entry.rule_en;
  const whyText = isHi ? entry.why_hi : entry.why_en;
  const correction = isHi ? entry.correction_hi : entry.correction_en;
  const emblemKey = `vastu-${entry.zone.toLowerCase()}`;

  const baseMeta: BroadcastReelMeta = {
    contentType: 'panchang',
    slideVariant: 'single',
    dateLabel: params.date,
    weekdayLabel: isHi ? entry.best_direction_hi : entry.best_direction_en,
    titleTop: params.identity.brandWordmark,
    titleMain: isHi ? 'वास्तु नियम' : 'Vastu Rules',
    titleAmp: entry.zone.toUpperCase(),
    titleTagline: isHi ? 'संतुलित घर · शांत ऊर्जा' : 'Balanced Space · Calm Energy',
    panchangHeader: isHi ? 'दिशा विवरण' : 'Zone Overview',
    panchangRows: buildVastuSidebarRows(entry, isHi),
    emblemKey,
    emblemCaption: entry.zone.toUpperCase(),
    featureTitle: title,
    guidanceText: hookText,
    remedyLabel: isHi ? 'सरल सुधार' : 'Simple Fix',
    remedyText: correction,
    luckyPrimaryLabel: isHi ? 'तत्व' : 'Element',
    luckyPrimaryValue: entry.element,
    luckySecondaryLabel: isHi ? 'क्षेत्र' : 'Zone',
    luckySecondaryValue: entry.zone.toUpperCase(),
    ctaTagline: params.identity.ctaTagline || (isHi ? 'दैनिक वास्तु एवं जीवन नियम' : 'Daily Vastu & Harmony Rules'),
    ctaSubscribeText: params.identity.ctaSubscribeLabel || (isHi ? 'फॉलो करें' : 'FOLLOW'),
    ctaSubscribeSub: params.identity.handleLabel || '@vasturules',
    showSubscribeCta: true,
    brandWordmark: params.identity.brandWordmark,
    brandWebsite: params.identity.websiteLabel,
    brandHandle: params.identity.handleLabel,
  };

  const slides: VideoSlideSpec[] = [
    {
      kicker: isHi ? 'वास्तु नियम' : 'VASTU RULE',
      headline: title,
      bodyText: hookText,
      badgeText: isHi ? 'वास्तु' : 'VASTU',
      signOrNumber: entry.entry_key,
      durationSec: 4.5,
      stage: 'opening',
      narrationText: hookText,
      broadcastMeta: baseMeta,
    },
    {
      kicker: isHi ? 'नियम एवं कारण' : 'RULE & WHY',
      headline: title,
      bodyText: `${ruleText} ${whyText}`,
      badgeText: entry.zone.toUpperCase(),
      signOrNumber: entry.entry_key,
      durationSec: 5.5,
      stage: 'main',
      narrationText: `${ruleText} ${whyText}`,
      broadcastMeta: { ...baseMeta, guidanceText: `${ruleText} ${whyText}` },
    },
    {
      kicker: isHi ? 'सरल सुधार' : 'PRACTICAL FIX',
      headline: isHi ? 'बिना तोड़-फोड़ सुधार' : 'Non-Demolition Correction',
      bodyText: correction,
      badgeText: isHi ? 'सुधार' : 'FIX',
      signOrNumber: entry.entry_key,
      durationSec: 5.0,
      stage: 'info',
      narrationText: correction,
      broadcastMeta: { ...baseMeta, guidanceText: correction },
    },
  ];

  return {
    title,
    slides,
    defaultCaption: `${hookText}\n\n${title}\n• ${ruleText}\n• ${correction}`,
    defaultHashtags: Array.from(new Set(['#VastuShastra', '#VastuTips', '#DailyLifeRules', params.identity.hashtagBase])).join(' '),
    hookInfo: {
      phraseId: pickedHook?.phrase?.id ?? null,
      phraseKey: pickedHook?.phrase?.phrase_key || entry.entry_key,
      hookText,
      freshCount: Math.max(0, (pickedHook?.totalCandidates ?? 0) - (pickedHook?.blockedCooldownCount ?? 0)),
      totalPool: pickedHook?.totalCandidates ?? 0,
      sourceLabel: `${params.identity.brandWordmark} Hooks`,
    },
  };
}

export function buildDoshUpayCarouselDeckData(
  db: Database.Database,
  params: {
    brandGroupId?: number | null;
    date: string;
    locationName: string;
    language: 'hi' | 'en' | 'common';
    format: SocialFormat;
    mediaType: 'image' | 'carousel';
    signOrNumber?: string;
    handleLabel: string;
  }
) {
  const isHi = params.language !== 'en';
  const entry = selectDoshEntry(db, params.brandGroupId, params.signOrNumber);
  const name = isHi ? entry.name_hi : entry.name_en;
  const summary = isHi ? entry.summary_hi : entry.summary_en;
  const symptom = isHi ? entry.symptom_hi : entry.symptom_en;
  const rem1 = isHi ? entry.remedy_1_hi : entry.remedy_1_en;
  const rem2 = isHi ? entry.remedy_2_hi : entry.remedy_2_en;
  const mantra = isHi ? entry.mantra_hi : entry.mantra_en;
  const bestDay = isHi ? entry.best_day_hi : entry.best_day_en;
  const caution = isHi ? entry.caution_hi : entry.caution_en;
  const topicLabel = entry.discipline === 'astrology'
    ? (isHi ? 'ज्योतिष दोष एवं उपाय' : 'Astrology Dosh & Upay')
    : (isHi ? 'अंक दोष एवं उपाय' : 'Numerology Balance');

  const rawSlides = [
    { badge: topicLabel, heading: name, body: summary, keyPoint: `${isHi ? 'शुभ वार:' : 'Best Day:'} ${bestDay}` },
    { badge: isHi ? 'प्रमुख संकेत' : 'Key Pattern', heading: isHi ? 'पहचानें संतुलन का संकेत' : 'Recognize the Pattern', body: symptom, keyPoint: entry.planet_or_number },
    { badge: isHi ? 'सरल उपाय' : 'Remedies', heading: isHi ? '2 प्रामाणिक सात्त्विक उपाय' : '2 Grounded Sattvic Remedies', body: `1. ${rem1}\n\n2. ${rem2}`, keyPoint: mantra },
    { badge: isHi ? 'मंत्र एवं संदेश' : 'Mantra & Note', heading: mantra, body: caution, keyPoint: `${isHi ? 'नियमित दिन:' : 'Practice Day:'} ${bestDay}` },
  ];
  const chosen = params.mediaType === 'image' ? [rawSlides[0]] : rawSlides;

  const slides = chosen.map((s, idx) => ({
    index: idx + 1,
    total: chosen.length,
    badge: s.badge,
    kicker: topicLabel,
    heading: s.heading,
    body: s.body,
    keyPoint: s.keyPoint,
  }));

  const specs: SocialSlideSpec[] = chosen.map((s, idx) => {
    const isCover = chosen.length > 1 && idx === 0;
    const isLast = chosen.length > 1 && idx === chosen.length - 1;
    return {
      kind: isCover ? 'cover' : isLast ? 'closing_cta' : 'text_feature',
      format: params.format,
      slideIndex: idx + 1,
      totalSlides: chosen.length,
      isHindi: isHi,
      topicLabel,
      dateLabel: params.date,
      locationLabel: params.locationName,
      kicker: s.badge,
      heading: s.heading,
      subheading: isCover ? entry.planet_or_number : undefined,
      body: s.body,
      remedyLabel: isHi ? 'मुख्य बिंदु' : 'Key Note',
      remedyText: s.keyPoint,
      handleLabel: params.handleLabel,
    };
  });

  db.prepare(`UPDATE dosh_upay_entries SET last_used_at = datetime('now'), use_count = use_count + 1 WHERE id = ?`).run(entry.id);

  return {
    title: name,
    caption: `${name}\n\n${summary}\n• ${rem1}\n• ${rem2}\n${mantra}\n\n${caution}`,
    hashtags: `#DoshUpay #${entry.discipline === 'astrology' ? 'VedicAstrology' : 'Numerology'} #VedicRemedies`,
    slides,
    specs,
  };
}

export function buildVastuCarouselDeckData(
  db: Database.Database,
  params: {
    brandGroupId?: number | null;
    date: string;
    locationName: string;
    language: 'hi' | 'en' | 'common';
    format: SocialFormat;
    mediaType: 'image' | 'carousel';
    signOrNumber?: string;
    handleLabel: string;
  }
) {
  const isHi = params.language !== 'en';
  const entry = selectVastuEntry(db, params.brandGroupId, params.signOrNumber);
  const title = isHi ? entry.title_hi : entry.title_en;
  const rule = isHi ? entry.rule_hi : entry.rule_en;
  const why = isHi ? entry.why_hi : entry.why_en;
  const correction = isHi ? entry.correction_hi : entry.correction_en;
  const topicLabel = isHi ? `वास्तु नियम · ${entry.zone}` : `Vastu Rule · ${entry.zone}`;

  const rawSlides = [
    { badge: topicLabel, heading: title, body: rule, keyPoint: entry.element },
    { badge: isHi ? 'तर्क एवं प्रभाव' : 'Why It Matters', heading: title, body: why, keyPoint: isHi ? entry.best_direction_hi : entry.best_direction_en },
    { badge: isHi ? 'सरल सुधार' : 'Simple Correction', heading: isHi ? 'बिना तोड़-फोड़ उपाय' : 'Non-Demolition Fix', body: correction, keyPoint: isHi ? entry.avoid_note_hi : entry.avoid_note_en },
  ];
  const chosen = params.mediaType === 'image' ? [rawSlides[0]] : rawSlides;

  const slides = chosen.map((s, idx) => ({
    index: idx + 1,
    total: chosen.length,
    badge: s.badge,
    kicker: topicLabel,
    heading: s.heading,
    body: s.body,
    keyPoint: s.keyPoint,
  }));

  const specs: SocialSlideSpec[] = chosen.map((s, idx) => ({
    kind: chosen.length > 1 && idx === 0 ? 'cover' : chosen.length > 1 && idx === chosen.length - 1 ? 'closing_cta' : 'text_feature',
    format: params.format,
    slideIndex: idx + 1,
    totalSlides: chosen.length,
    isHindi: isHi,
    topicLabel,
    dateLabel: params.date,
    locationLabel: params.locationName,
    kicker: s.badge,
    heading: s.heading,
    body: s.body,
    remedyLabel: isHi ? 'सुझाव' : 'Tip',
    remedyText: s.keyPoint,
    handleLabel: params.handleLabel,
  }));

  db.prepare(`UPDATE vastu_rules_entries SET last_used_at = datetime('now'), use_count = use_count + 1 WHERE id = ?`).run(entry.id);

  return {
    title,
    caption: `${title}\n\n${rule}\n${correction}`,
    hashtags: '#VastuShastra #VastuTips #DailyLifeRules',
    slides,
    specs,
  };
}
