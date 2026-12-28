/**
 * Passages a reader read and found unfit to show.
 *
 * The audit of 179 stored passages (Phase 0) showed that letter statistics cannot
 * separate a garbled passage from a readable one, so this list is the decision and
 * the score is only a queue: a person reads the passage and either leaves it or adds
 * its archive.org id here with what is wrong with it.
 *
 * The stored object keeps its passage. Removing an id re-shows the passage on the next
 * render, so every entry here is reversible and costs no re-sweep.
 */
export const WITHHELD_EXCERPTS: Record<string, string> = {
  "05_20251108": "كلمات غير عربية",
  "126832": "صفحة عنوان الرسالة",
  "1_20231026_20231026_1250": "كلمات غير عربية",
  "20201219_20201219_0415": "صفحة حقوق النشر",
  "20210115_20210115_1542": "كلمات غير عربية",
  "20210729_20210729_1518": "كلمات غير عربية",
  "20210911_20210911_1651": "كلمات غير عربية",
  "20221123_20221123_1729": "صفحة شكر",
  "20230712_20230712_2054": "كلمات غير عربية",
  "2024_20240813_20240813_2344": "تعليمات امتحان",
  "20250926_20250926_0932": "حواشٍ",
  "20251014_20251014_0544": "كلمات غير عربية",
  "20260226_20260226_2021": "صفحة حقوق النشر",
  "20261117_20261117_0422": "كلمات غير عربية",
  "2029907090528": "كلمات غير عربية",
  "47_20210104": "كلمات غير عربية",
  "9_20260216_202602": "حواشٍ",
  "AAlexandrina-027725": "قائمة أسماء",
  "AAlexandrina-069540": "كلمات غير عربية",
  "AAlexandrina-102904": "كلمات غير عربية",
  "AAlexandrina-135610": "كلمات غير عربية",
  "AAlexandrina-145759": "كلمات غير عربية",
  "AAlexandrina-224211": "كلمات غير عربية",
  "AAlexandrina-224213": "كلمات غير عربية",
  "AAlexandrina-410101": "قائمة مؤلفات",
  "Takrib_oussol": "كلمات غير عربية",
  "Tercha.amm2018_20180403_2049": "كلمات غير عربية",
  "YLL_0929": "كلمات غير عربية",
  "ahmedgamal_motabei_201705": "فهرس محتويات",
  "alfirdwsiy14674694697_gmail_201703": "كلمات غير عربية",
  "aqidah-11751": "كلمات غير عربية",
  "aqidah-13392": "كلمات غير عربية",
  "elshandawily14434": "فهرس محتويات",
  "elshandawily5847": "كلمات غير عربية",
  "hanafi_20150704_2151": "كلمات غير عربية",
  "my-item_20250123": "بيانات تواصل",
  "sert-ibn-hesham-ibnkatheer-lq": "قائمة مراجع",
};
