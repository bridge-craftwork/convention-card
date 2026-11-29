// @bridge-craftwork/convention-card: read and write convention cards
// against the spec, convert BBO, Bridgodex, BridgeWinners (Swan) and .bbsa cards, fill the ACBL
// PDFs and read them back. No framework and no network access; see
// docs/DESIGN.md, "The JavaScript library".

export { FIELDS, field, BBSA_MAP, BBSA_LAYOUT, CONVENTIONS, LEVEL_BANDS, levelBand, fieldLevel, REGULATORS, alertsFor, alertBadge, alertSummary } from './spec.js'
export { readPath, writePath } from './paths.js'
export { upgradeCardData, upgradeCard, migrateCardData, needsUpgrade, CARD_SCHEMA_VERSION } from './migrate.js'
export { toSchema3, fromSchema3, normalise, STORED_SCHEMA_VERSION } from './schema3.js'
export { ledCards, ledValue, sameLead } from './leads.js'
export { normalizeSuitShorthand, bidOf } from './suits.js'
export { setAssetLoader, TEMPLATE_FILES, FONT_FILE } from './assets.js'
export { encodeCardForUrl, decodeCardFromUrl } from './handoff.js'
export { checkCard, checkValue, cardValues, EXPORT_SCHEMA } from './checkCard.js'
export { compareCards } from './compareCards.js'
export { mergeCards, resolveConflicts } from './mergeCards.js'
export { findConventions, suggestConventions, acceptSuggestion, dismissSuggestion, askAgain, playsConvention, recogniseOnImport } from './recogniseConventions.js'
export { repeatedNoteLines, removeRepeatedNotes } from './noteRepeats.js'
export { textMapping, textMappingCounts, applyImplied } from './textMapping.js'
export { importCard, importCards, detectFormat, IMPORT_FORMATS } from './importCard.js'
export { exportRecord, exportAll, isBundle, planImport, BUNDLE_SCHEMA } from './cardBundle.js'

export { isBboCard, isBboFile, bboFileCards, importBboJson, exportBboCard, exportBboFile } from './bbo.js'
export { importBridgeodexJson, exportBridgodexJson } from './bridgodex.js'
export { importSwanJson, exportSwanJson, blankSwanCard } from './swan.js'
export { importBbsa, exportBbsa, parseBbsa } from './bbsa.js'
export { NT_DEFENSE_BIDS, KNOWN_NT_DEFENSES, findKnownDefense } from './ntDefenses.js'

export {
  buildAcblPdf,
  buildAcblClassicPdf,
  renderAcblPdfBytes,
  SECOND_PAGES,
  extractCardDataFromPdf,
  downloadAcblPdf,
  downloadAcblClassicPdf,
  downloadAcblFieldDebugPdf,
} from './acblClassicFillPdf.js'
export { buildAcblCardPdf, downloadAcblCardPdf } from './acblCardPdf.js'
export { notesPageContent } from './notesPage.js'
export { boldLead, circledLeads } from './leadDefaults.js'
