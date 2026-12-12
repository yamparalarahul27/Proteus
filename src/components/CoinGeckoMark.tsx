import Image from "next/image";

/**
 * CoinGecko's symbol from its brand kit, unaltered, as its attribution guide
 * asks. It sits beside the "Data by CoinGecko API" words, which name it, so
 * the image itself is decoration.
 */
export function CoinGeckoMark({ size = 16 }: { size?: number }) {
  return <Image className="cg-mark" src="/brand/coingecko.svg" width={size} height={size} alt="" />;
}
