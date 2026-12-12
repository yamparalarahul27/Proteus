// Icons that move: Kubai Icons' line set (MIT, kubai-icons-react). Each acts
// out what it shows (the wallet opens, the arrow nudges on, the copy sheets
// shift) when its button or link is hovered or focused by keyboard, and taps
// play it on touch. With reduced motion they hold still.
//
// They take the same props as the Phosphor icons they replace, so a control
// swaps its import and nothing else. Static marks, such as panel titles and
// state glyphs, stay on Phosphor: Kubai's "auto" trigger only plays inside a
// control anyway.
import type { KubaiIconComponent } from "kubai-icons-react/line";
import ArrowLeftRight from "kubai-icons-react/line/icons/arrow-left-right";
import ArrowRight from "kubai-icons-react/line/icons/arrow-right";
import ArrowUpRight from "kubai-icons-react/line/icons/arrow-up-right";
import BadgeVerified from "kubai-icons-react/line/icons/badge-verified";
import Coins from "kubai-icons-react/line/icons/coins";
import Compass from "kubai-icons-react/line/icons/compass";
import Copy from "kubai-icons-react/line/icons/copy";
import Eye from "kubai-icons-react/line/icons/eye";
import Fingerprint from "kubai-icons-react/line/icons/fingerprint";
import Gauge from "kubai-icons-react/line/icons/gauge";
import RotateCw from "kubai-icons-react/line/icons/rotate-cw";
import ShieldCheck from "kubai-icons-react/line/icons/shield-check";
import Target from "kubai-icons-react/line/icons/target";
import Wallet from "kubai-icons-react/line/icons/wallet";

type MotionIconProps = {
  size?: number;
  weight?: "thin" | "light" | "regular" | "bold" | "fill" | "duotone";
  className?: string;
};

/**
 * Small icons get a heavier line so they read as strongly as the text beside
 * them (Kubai's advice: 2.5 at 16px, 2 at 24px).
 */
export const motionStroke = (size: number, weight: MotionIconProps["weight"] = "regular") =>
  (size <= 16 ? 2.25 : size <= 20 ? 2 : 1.75) + (weight === "bold" ? 0.5 : 0);

function motion(Icon: KubaiIconComponent, name: string) {
  function MotionIcon({ size = 20, weight = "regular", className = "" }: MotionIconProps) {
    return (
      <Icon
        size={size}
        strokeWidth={motionStroke(size, weight)}
        variant={weight === "fill" ? "fill" : weight === "duotone" ? "line-duo" : "outline"}
        trigger="auto"
        className={`lt-motion ${className}`}
      />
    );
  }
  MotionIcon.displayName = name;
  return MotionIcon;
}

// The dock.
export const GaugeMotion = motion(Gauge, "GaugeMotion");
export const TargetMotion = motion(Target, "TargetMotion");
export const CoinsMotion = motion(Coins, "CoinsMotion");
export const ShieldCheckMotion = motion(ShieldCheck, "ShieldCheckMotion");
export const BadgeVerifiedMotion = motion(BadgeVerified, "BadgeVerifiedMotion");
export const ArrowLeftRightMotion = motion(ArrowLeftRight, "ArrowLeftRightMotion");

// Buttons and links.
export const CompassMotion = motion(Compass, "CompassMotion");
export const WalletMotion = motion(Wallet, "WalletMotion");
export const EyeMotion = motion(Eye, "EyeMotion");
export const CopyMotion = motion(Copy, "CopyMotion");
export const ArrowRightMotion = motion(ArrowRight, "ArrowRightMotion");
export const ArrowUpRightMotion = motion(ArrowUpRight, "ArrowUpRightMotion");
export const FingerprintMotion = motion(Fingerprint, "FingerprintMotion");
export const RotateCwMotion = motion(RotateCw, "RotateCwMotion");
