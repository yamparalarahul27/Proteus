/**
 * The letter drawn on the fallback token mark: the symbol's first letter or
 * digit, so "$WIF" shows W. The mark itself is public/tokens/fallback.svg,
 * shown for any token without a logo of its own (sample tokens are fictional;
 * a live token's logo can be missing or fail to load).
 */
export const markLetter = (symbol: string) =>
  symbol.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "";
