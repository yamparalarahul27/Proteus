import type { CheckKey } from "@/lib/lab/plan";
import { ChartBarIcon, DropIcon, KeyIcon, PlantIcon, ScalesIcon, SnowflakeIcon } from "./icons";
import type { Icon } from "./ui";

/** One icon per screen check, the same everywhere a check shows. */
export const CHECK_ICONS: Record<CheckKey, Icon> = {
  liquidity: DropIcon,
  volume: ChartBarIcon,
  age: PlantIcon,
  mint: KeyIcon,
  freeze: SnowflakeIcon,
  price: ScalesIcon,
};
