import {forwardRef} from "react";
import type {Icon, IconProps} from "@phosphor-icons/react";
import {
    ArrowClockwiseIcon as ArrowClockwise,
    ArrowCounterClockwiseIcon as ArrowCounterClockwise,
    ArrowDownIcon as ArrowDown,
    ArrowDownRightIcon as ArrowDownRight,
    ArrowLeftIcon as ArrowLeft,
    ArrowRightIcon as ArrowRight,
    ArrowSquareOutIcon as ArrowSquareOut,
    ArrowUUpLeftIcon as ArrowUUpLeft,
    ArrowUUpRightIcon as ArrowUUpRight,
    ArrowUpIcon as ArrowUp,
    ArrowUpRightIcon as ArrowUpRight,
    ArrowsLeftRightIcon as ArrowsLeftRight,
    CaretDownIcon as CaretDown,
    CaretLeftIcon as CaretLeft,
    CaretRightIcon as CaretRight,
    CaretUpDownIcon as CaretUpDown,
    CheckIcon as Check,
    CircleIcon as Circle,
    CircleNotchIcon as CircleNotch,
    CornersInIcon as CornersIn,
    CornersOutIcon as CornersOut,
    CurrencyDollarIcon as CurrencyDollar,
    DotIcon as Dot,
    DotsSixVerticalIcon as DotsSixVertical,
    DotsThreeIcon as DotsThree,
    DotsThreeVerticalIcon as DotsThreeVertical,
    DownloadSimpleIcon as DownloadSimple,
    FunnelSimpleIcon as FunnelSimple,
    LinkIcon as Link,
    ListBulletsIcon as ListBullets,
    ListIcon as List,
    ListNumbersIcon as ListNumbers,
    MinusIcon as Minus,
    PercentIcon as Percent,
    PlusIcon as Plus,
    PulseIcon as Pulse,
    RepeatIcon as Repeat,
    SlidersHorizontalIcon as SlidersHorizontal,
    SpinnerIcon as Spinner,
    TextAlignCenterIcon as TextAlignCenter,
    TextAlignLeftIcon as TextAlignLeft,
    TextAlignRightIcon as TextAlignRight,
    TextBIcon as TextB,
    TextItalicIcon as TextItalic,
    TextTSlashIcon as TextTSlash,
    TextUnderlineIcon as TextUnderline,
    TrendUpIcon as TrendUp,
    UploadSimpleIcon as UploadSimple,
    XIcon as X,
} from "@phosphor-icons/react";

/**
 * Icons that are only lines: arrows, carets, plus, close and the like. The app
 * draws its icons in duotone (see main.tsx), and on these the second tone is
 * just a grey box behind the lines. Import them from here to keep them plain.
 */
const plain = (Glyph: Icon): Icon =>
    forwardRef<SVGSVGElement, IconProps>((props, ref) => <Glyph ref={ref} weight="regular" {...props} />);

export const ArrowClockwiseIcon = plain(ArrowClockwise);
export const ArrowCounterClockwiseIcon = plain(ArrowCounterClockwise);
export const ArrowDownIcon = plain(ArrowDown);
export const ArrowDownRightIcon = plain(ArrowDownRight);
export const ArrowLeftIcon = plain(ArrowLeft);
export const ArrowRightIcon = plain(ArrowRight);
export const ArrowSquareOutIcon = plain(ArrowSquareOut);
export const ArrowUUpLeftIcon = plain(ArrowUUpLeft);
export const ArrowUUpRightIcon = plain(ArrowUUpRight);
export const ArrowUpIcon = plain(ArrowUp);
export const ArrowUpRightIcon = plain(ArrowUpRight);
export const ArrowsLeftRightIcon = plain(ArrowsLeftRight);
export const CaretDownIcon = plain(CaretDown);
export const CaretLeftIcon = plain(CaretLeft);
export const CaretRightIcon = plain(CaretRight);
export const CaretUpDownIcon = plain(CaretUpDown);
export const CheckIcon = plain(Check);
export const CircleIcon = plain(Circle);
export const CircleNotchIcon = plain(CircleNotch);
export const CornersInIcon = plain(CornersIn);
export const CornersOutIcon = plain(CornersOut);
export const CurrencyDollarIcon = plain(CurrencyDollar);
export const DotIcon = plain(Dot);
export const DotsSixVerticalIcon = plain(DotsSixVertical);
export const DotsThreeIcon = plain(DotsThree);
export const DotsThreeVerticalIcon = plain(DotsThreeVertical);
export const DownloadSimpleIcon = plain(DownloadSimple);
export const FunnelSimpleIcon = plain(FunnelSimple);
export const LinkIcon = plain(Link);
export const ListBulletsIcon = plain(ListBullets);
export const ListIcon = plain(List);
export const ListNumbersIcon = plain(ListNumbers);
export const MinusIcon = plain(Minus);
export const PercentIcon = plain(Percent);
export const PlusIcon = plain(Plus);
export const PulseIcon = plain(Pulse);
export const RepeatIcon = plain(Repeat);
export const SlidersHorizontalIcon = plain(SlidersHorizontal);
export const SpinnerIcon = plain(Spinner);
export const TextAlignCenterIcon = plain(TextAlignCenter);
export const TextAlignLeftIcon = plain(TextAlignLeft);
export const TextAlignRightIcon = plain(TextAlignRight);
export const TextBIcon = plain(TextB);
export const TextItalicIcon = plain(TextItalic);
export const TextTSlashIcon = plain(TextTSlash);
export const TextUnderlineIcon = plain(TextUnderline);
export const TrendUpIcon = plain(TrendUp);
export const UploadSimpleIcon = plain(UploadSimple);
export const XIcon = plain(X);
