/** The most words of one search. */
export const MAX_FORGIVING_WORDS = 24

/** The condition a typed word becomes on each searchable column. */
export const writtenLike = (
  word: string
): { $re: string } | { $ilike: string } => ({ $ilike: `%${word}%` })
