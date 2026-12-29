/**
 * Structures that used to count on their own and now are part of another: the heads of a muscle
 * that got its card. What a student had under the old key goes on under the new one.
 */
const MOVED: Record<string, string> = {
  'm-levatores-longi-costarum': 'm-levatores-breves-costarum',
  'm-deep-part-of-masseter': 'm-superficial-part-of-masseter',
  'm-inferior-head-of-lateral-pterygoid-muscle': 'm-superior-head-of-lateral-pterygoid-muscle',
  'm-oblique-part-of-cricothyroid-muscle': 'm-straight-part-of-cricothyroid-muscle',
  'm-thyro-epiglottic-part-of-thyro-arytenoid-muscle': 'm-external-part-of-thyro-arytenoid-muscle',
  'm-pubococcygeus-muscle': 'm-pubo-analis-muscle',
  'm-iliococcygeus-muscle': 'm-pubo-analis-muscle',
}
export const MOVED_KEYS = Object.keys(MOVED)
export const currentKey = (key: string): string => MOVED[key] ?? key
