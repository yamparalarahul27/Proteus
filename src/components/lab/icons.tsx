// The Lab's icons: Kubai Icons' line set (MIT, kubai-icons-react), one family
// everywhere. Each keeps the name and props of the Phosphor icon it replaced,
// so a component imports from here and nothing else changes.
//
// Inside a button or link an icon acts out what it shows on hover, keyboard
// focus or tap: the wallet opens, the arrow moves on. Elsewhere it holds
// still, as do state glyphs (check, chevrons, loaders) and icons under
// [data-kubai-still], such as list rows. With reduced motion every icon
// stays at rest.
import type { KubaiIconComponent } from "kubai-icons-react/line";
import ArrowDownLeft from "kubai-icons-react/line/icons/arrow-down-left";
import ArrowDownRight from "kubai-icons-react/line/icons/arrow-down-right";
import ArrowLeft from "kubai-icons-react/line/icons/arrow-left";
import ArrowLeftRight from "kubai-icons-react/line/icons/arrow-left-right";
import ArrowRight from "kubai-icons-react/line/icons/arrow-right";
import ArrowUpRight from "kubai-icons-react/line/icons/arrow-up-right";
import BadgeAlert from "kubai-icons-react/line/icons/badge-alert";
import BadgeVerified from "kubai-icons-react/line/icons/badge-verified";
import Ban from "kubai-icons-react/line/icons/ban";
import Bell from "kubai-icons-react/line/icons/bell";
import BellOff from "kubai-icons-react/line/icons/bell-off";
import BellRing from "kubai-icons-react/line/icons/bell-ring";
import Binoculars from "kubai-icons-react/line/icons/binoculars";
import Calendar from "kubai-icons-react/line/icons/calendar";
import ChartBar from "kubai-icons-react/line/icons/chart-bar";
import ChartLine from "kubai-icons-react/line/icons/chart-line";
import Check from "kubai-icons-react/line/icons/check";
import ChevronDown from "kubai-icons-react/line/icons/chevron-down";
import ChevronLeft from "kubai-icons-react/line/icons/chevron-left";
import ChevronRight from "kubai-icons-react/line/icons/chevron-right";
import CircleAlert from "kubai-icons-react/line/icons/circle-alert";
import CircleCheck from "kubai-icons-react/line/icons/circle-check";
import CircleEllipsis from "kubai-icons-react/line/icons/circle-ellipsis";
import CircleHelp from "kubai-icons-react/line/icons/circle-help";
import CircleMinus from "kubai-icons-react/line/icons/circle-minus";
import CircleX from "kubai-icons-react/line/icons/circle-x";
import BookOpen from "kubai-icons-react/line/icons/book-open";
import Code from "kubai-icons-react/line/icons/code";
import Coins from "kubai-icons-react/line/icons/coins";
import Compass from "kubai-icons-react/line/icons/compass";
import Copy from "kubai-icons-react/line/icons/copy";
import Crosshair from "kubai-icons-react/line/icons/crosshair";
import DoorOpen from "kubai-icons-react/line/icons/door-open";
import Droplet from "kubai-icons-react/line/icons/droplet";
import Eye from "kubai-icons-react/line/icons/eye";
import EyeOff from "kubai-icons-react/line/icons/eye-off";
import Fingerprint from "kubai-icons-react/line/icons/fingerprint";
import Flask from "kubai-icons-react/line/icons/flask";
import Funnel from "kubai-icons-react/line/icons/funnel";
import Gauge from "kubai-icons-react/line/icons/gauge";
import GraduationCap from "kubai-icons-react/line/icons/graduation-cap";
import GripVertical from "kubai-icons-react/line/icons/grip-vertical";
import Hand from "kubai-icons-react/line/icons/hand";
import HandTap from "kubai-icons-react/line/icons/hand-tap";
import History from "kubai-icons-react/line/icons/history";
import Home from "kubai-icons-react/line/icons/home";
import Clock from "kubai-icons-react/line/icons/clock";
import Info from "kubai-icons-react/line/icons/info";
import Key from "kubai-icons-react/line/icons/key";
import Link from "kubai-icons-react/line/icons/link";
import LoaderCircle from "kubai-icons-react/line/icons/loader-circle";
import LogIn from "kubai-icons-react/line/icons/log-in";
import LogOut from "kubai-icons-react/line/icons/log-out";
import Minus from "kubai-icons-react/line/icons/minus";
import Notebook from "kubai-icons-react/line/icons/notebook";
import Pause from "kubai-icons-react/line/icons/pause";
import PenTool from "kubai-icons-react/line/icons/pen-tool";
import Play from "kubai-icons-react/line/icons/play";
import Plant from "kubai-icons-react/line/icons/plant";
import Plug from "kubai-icons-react/line/icons/plug";
import Plus from "kubai-icons-react/line/icons/plus";
import Power from "kubai-icons-react/line/icons/power";
import RadioTower from "kubai-icons-react/line/icons/radio-tower";
import Rocket from "kubai-icons-react/line/icons/rocket";
import Terminal from "kubai-icons-react/line/icons/terminal";
import Receipt from "kubai-icons-react/line/icons/receipt";
import RotateCcw from "kubai-icons-react/line/icons/rotate-ccw";
import RotateCw from "kubai-icons-react/line/icons/rotate-cw";
import Scale from "kubai-icons-react/line/icons/scale";
import Search from "kubai-icons-react/line/icons/search";
import Send from "kubai-icons-react/line/icons/send";
import ShieldAlert from "kubai-icons-react/line/icons/shield-alert";
import ShieldCheck from "kubai-icons-react/line/icons/shield-check";
import Signature from "kubai-icons-react/line/icons/signature";
import SkipForward from "kubai-icons-react/line/icons/skip-forward";
import Snowflake from "kubai-icons-react/line/icons/snowflake";
import SquareTerminal from "kubai-icons-react/line/icons/square-terminal";
import Target from "kubai-icons-react/line/icons/target";
import Timer from "kubai-icons-react/line/icons/timer";
import TrafficLight from "kubai-icons-react/line/icons/traffic-light";
import TrendingUp from "kubai-icons-react/line/icons/trending-up";
import TriangleAlert from "kubai-icons-react/line/icons/triangle-alert";
import UserRound from "kubai-icons-react/line/icons/user-round";
import Volume2 from "kubai-icons-react/line/icons/volume-2";
import VolumeX from "kubai-icons-react/line/icons/volume-x";
import Wallet from "kubai-icons-react/line/icons/wallet";
import WifiOff from "kubai-icons-react/line/icons/wifi-off";
import X from "kubai-icons-react/line/icons/x";

type IconProps = {
  /** Pixels, or a CSS length. Default 1em, as before. */
  size?: number | string;
  weight?: "thin" | "light" | "regular" | "bold" | "fill" | "duotone";
  className?: string;
  /** Icons are hidden from screen readers unless they carry a label. */
  "aria-hidden"?: boolean;
  "aria-label"?: string;
};

/**
 * Small icons get a heavier line so they read as strongly as the text beside
 * them (Kubai's advice: 2.5 at 16px, 2 at 24px).
 */
export const iconStroke = (size: number | string, weight: IconProps["weight"] = "regular") => {
  const px = typeof size === "number" ? size : 18;
  const base = px <= 16 ? 2.25 : px <= 20 ? 2 : 1.75;
  return base + (weight === "bold" ? 0.5 : weight === "light" ? -0.25 : weight === "thin" ? -0.5 : 0);
};

function icon(Kubai: KubaiIconComponent, name: string) {
  function LabIcon({ size = "1em", weight = "regular", className = "", "aria-label": label }: IconProps) {
    return (
      <Kubai
        size={size}
        strokeWidth={iconStroke(size, weight)}
        variant={weight === "fill" ? "fill" : weight === "duotone" ? "line-duo" : "outline"}
        trigger="auto"
        title={label}
        className={`lt-icon ${className}`}
      />
    );
  }
  LabIcon.displayName = name;
  return LabIcon;
}

export const ArrowClockwiseIcon = icon(RotateCw, "ArrowClockwiseIcon");
export const ArrowCounterClockwiseIcon = icon(RotateCcw, "ArrowCounterClockwiseIcon");
export const ArrowDownLeftIcon = icon(ArrowDownLeft, "ArrowDownLeftIcon");
export const ArrowDownRightIcon = icon(ArrowDownRight, "ArrowDownRightIcon");
export const ArrowLeftIcon = icon(ArrowLeft, "ArrowLeftIcon");
export const ArrowRightIcon = icon(ArrowRight, "ArrowRightIcon");
export const ArrowUpRightIcon = icon(ArrowUpRight, "ArrowUpRightIcon");
export const BellIcon = icon(Bell, "BellIcon");
export const BellSlashIcon = icon(BellOff, "BellSlashIcon");
export const BellRingingIcon = icon(BellRing, "BellRingingIcon");
export const BinocularsIcon = icon(Binoculars, "BinocularsIcon");
export const BroadcastIcon = icon(RadioTower, "BroadcastIcon");
export const CalendarBlankIcon = icon(Calendar, "CalendarBlankIcon");
export const CaretDownIcon = icon(ChevronDown, "CaretDownIcon");
export const CaretLeftIcon = icon(ChevronLeft, "CaretLeftIcon");
export const CaretRightIcon = icon(ChevronRight, "CaretRightIcon");
export const ChartBarIcon = icon(ChartBar, "ChartBarIcon");
export const ChartLineUpIcon = icon(ChartLine, "ChartLineUpIcon");
export const CheckIcon = icon(Check, "CheckIcon");
export const CheckCircleIcon = icon(CircleCheck, "CheckCircleIcon");
export const CircleNotchIcon = icon(LoaderCircle, "CircleNotchIcon");
export const ClockCountdownIcon = icon(Timer, "ClockCountdownIcon");
export const ClockCounterClockwiseIcon = icon(History, "ClockCounterClockwiseIcon");
export const BookOpenIcon = icon(BookOpen, "BookOpenIcon");
export const CodeIcon = icon(Code, "CodeIcon");
export const CoinsIcon = icon(Coins, "CoinsIcon");
export const CompassIcon = icon(Compass, "CompassIcon");
export const CopyIcon = icon(Copy, "CopyIcon");
export const CrosshairIcon = icon(Crosshair, "CrosshairIcon");
export const DoorOpenIcon = icon(DoorOpen, "DoorOpenIcon");
export const DotsThreeCircleIcon = icon(CircleEllipsis, "DotsThreeCircleIcon");
export const DropIcon = icon(Droplet, "DropIcon");
export const EyeIcon = icon(Eye, "EyeIcon");
export const EyeSlashIcon = icon(EyeOff, "EyeSlashIcon");
export const FingerprintIcon = icon(Fingerprint, "FingerprintIcon");
export const FlaskIcon = icon(Flask, "FlaskIcon");
export const FunnelIcon = icon(Funnel, "FunnelIcon");
export const GaugeIcon = icon(Gauge, "GaugeIcon");
export const GraduationCapIcon = icon(GraduationCap, "GraduationCapIcon");
export const RocketIcon = icon(Rocket, "RocketIcon");
export const TerminalIcon = icon(Terminal, "TerminalIcon");
export const HandIcon = icon(Hand, "HandIcon");
export const HandTapIcon = icon(HandTap, "HandTapIcon");
export const HouseIcon = icon(Home, "HouseIcon");
export const ClockIcon = icon(Clock, "ClockIcon");
export const GripIcon = icon(GripVertical, "GripIcon");
export const InfoIcon = icon(Info, "InfoIcon");
export const KeyIcon = icon(Key, "KeyIcon");
export const LinkSimpleIcon = icon(Link, "LinkSimpleIcon");
export const MagnifyingGlassIcon = icon(Search, "MagnifyingGlassIcon");
export const MinusIcon = icon(Minus, "MinusIcon");
export const MinusCircleIcon = icon(CircleMinus, "MinusCircleIcon");
export const NotebookIcon = icon(Notebook, "NotebookIcon");
export const PaperPlaneTiltIcon = icon(Send, "PaperPlaneTiltIcon");
export const PauseIcon = icon(Pause, "PauseIcon");
export const PenNibIcon = icon(PenTool, "PenNibIcon");
export const PlayIcon = icon(Play, "PlayIcon");
export const PlantIcon = icon(Plant, "PlantIcon");
export const PlugsIcon = icon(Plug, "PlugsIcon");
export const PlusIcon = icon(Plus, "PlusIcon");
export const PowerIcon = icon(Power, "PowerIcon");
export const ProhibitIcon = icon(Ban, "ProhibitIcon");
export const QuestionIcon = icon(CircleHelp, "QuestionIcon");
export const ReceiptIcon = icon(Receipt, "ReceiptIcon");
export const ScalesIcon = icon(Scale, "ScalesIcon");
export const SealCheckIcon = icon(BadgeVerified, "SealCheckIcon");
export const SealWarningIcon = icon(BadgeAlert, "SealWarningIcon");
export const ShieldCheckIcon = icon(ShieldCheck, "ShieldCheckIcon");
export const ShieldWarningIcon = icon(ShieldAlert, "ShieldWarningIcon");
export const SignInIcon = icon(LogIn, "SignInIcon");
export const SignOutIcon = icon(LogOut, "SignOutIcon");
export const SignatureIcon = icon(Signature, "SignatureIcon");
export const SkipForwardIcon = icon(SkipForward, "SkipForwardIcon");
export const SnowflakeIcon = icon(Snowflake, "SnowflakeIcon");
export const SpeakerHighIcon = icon(Volume2, "SpeakerHighIcon");
export const SpeakerSlashIcon = icon(VolumeX, "SpeakerSlashIcon");
export const StrategyIcon = icon(Target, "StrategyIcon");
export const SwapIcon = icon(ArrowLeftRight, "SwapIcon");
export const TerminalWindowIcon = icon(SquareTerminal, "TerminalWindowIcon");
export const TrafficSignalIcon = icon(TrafficLight, "TrafficSignalIcon");
export const TrendUpIcon = icon(TrendingUp, "TrendUpIcon");
export const UserCircleIcon = icon(UserRound, "UserCircleIcon");
export const WalletIcon = icon(Wallet, "WalletIcon");
export const WarningIcon = icon(TriangleAlert, "WarningIcon");
export const WarningCircleIcon = icon(CircleAlert, "WarningCircleIcon");
export const WifiSlashIcon = icon(WifiOff, "WifiSlashIcon");
export const XIcon = icon(X, "XIcon");
export const XCircleIcon = icon(CircleX, "XCircleIcon");

/**
 * Telegram's paper plane, which Kubai doesn't draw: the shape from Telegram's
 * own mark (as Simple Icons publishes it, CC0), placed in a 24-unit circle
 * where the mark has it. Drawn the size of a round Telegram-blue button or
 * TelegramMark, it is the real mark.
 */
const TELEGRAM_PLANE =
  "M16.906 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z";

export function TelegramPlaneIcon({ size = 18, className = "" }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d={TELEGRAM_PLANE} />
    </svg>
  );
}

/** GitHub's mark, in the text colour: the open-source repository's link. */
export function GithubMark({ size = 18, className = "" }: IconProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

/** The round mark, white plane on Telegram blue, for anywhere but its button. */
export function TelegramMark({ size = 18, className = "" }: IconProps) {
  return (
    <span className={`lt-tg-mark ${className}`} style={{ width: size, height: size }} aria-hidden>
      <TelegramPlaneIcon size="100%" />
    </span>
  );
}
