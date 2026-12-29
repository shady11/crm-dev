import {
    BellIcon,
    CalendarCheckIcon,
    CalendarDotsIcon,
    CalendarPlusIcon,
    CalendarXIcon,
    CardholderIcon,
    InstagramLogoIcon,
    LifebuoyIcon,
    CheckCircleIcon,
    ClockIcon,
    FileArrowUpIcon,
    GaugeIcon,
    HandCoinsIcon,
    NotePencilIcon,
    SealPercentIcon,
    TagIcon,
    UserPlusIcon,
    WarningCircleIcon,
} from "@phosphor-icons/react";

export const NotificationType = {
    TASK_ASSIGNED: "TASK_ASSIGNED",
    TASK_DUE_SOON: "TASK_DUE_SOON",
    TASK_OVERDUE: "TASK_OVERDUE",
    DEAL_STATUS_CHANGED: "DEAL_STATUS_CHANGED",
    RESERVATION_EXPIRING: "RESERVATION_EXPIRING",
    PAYMENT_RECEIVED: "PAYMENT_RECEIVED",
    DOCUMENT_UPLOADED: "DOCUMENT_UPLOADED",
    TASK_ESCALATED: "TASK_ESCALATED",
    PAYMENT_DUE_SOON: "PAYMENT_DUE_SOON",
    PAYMENT_OVERDUE: "PAYMENT_OVERDUE",
    DISCOUNT_APPROVAL_REQUESTED: "DISCOUNT_APPROVAL_REQUESTED",
    DISCOUNT_DECIDED: "DISCOUNT_DECIDED",
    LEAD_REASSIGNED: "LEAD_REASSIGNED",
    DEAL_REASSIGNED: "DEAL_REASSIGNED",
    UNIT_PRICE_CHANGE_REQUESTED: "UNIT_PRICE_CHANGE_REQUESTED",
    UNIT_PRICE_CHANGE_DECIDED: "UNIT_PRICE_CHANGE_DECIDED",
    UNIT_PRICE_CHANGED: "UNIT_PRICE_CHANGED",
    RESERVATION_EXTENSION_REQUESTED: "RESERVATION_EXTENSION_REQUESTED",
    RESERVATION_EXTENDED: "RESERVATION_EXTENDED",
    PAYMENT_SCHEDULE_NEEDED: "PAYMENT_SCHEDULE_NEEDED",
    PAYMENT_SCHEDULE_CREATED: "PAYMENT_SCHEDULE_CREATED",
    INSTAGRAM_MESSAGE: "INSTAGRAM_MESSAGE",
    SUPPORT_MESSAGE: "SUPPORT_MESSAGE",
    // Platform operator only.
    PLAN_REQUESTED: "PLAN_REQUESTED",
    PLAN_REQUEST_RESOLVED: "PLAN_REQUEST_RESOLVED",
    PLAN_LIMIT_REACHED: "PLAN_LIMIT_REACHED",
    SUBSCRIPTION_ENDING: "SUBSCRIPTION_ENDING",
    SUBSCRIPTION_EXPIRED: "SUBSCRIPTION_EXPIRED",
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const NotificationEntityType = {
    LEAD: "LEAD", TASK: "TASK", DEAL: "DEAL", CLIENT: "CLIENT", DOCUMENT: "DOCUMENT", PAYMENT_SCHEDULE: "PAYMENT_SCHEDULE",
    UNIT_PRICE_REQUEST: "UNIT_PRICE_REQUEST", UNIT: "UNIT",
    COMPANY: "COMPANY", PLAN_REQUEST: "PLAN_REQUEST",
    INSTAGRAM_CONVERSATION: "INSTAGRAM_CONVERSATION",
    SUPPORT_REQUEST: "SUPPORT_REQUEST",
} as const;
export type NotificationEntityType = (typeof NotificationEntityType)[keyof typeof NotificationEntityType];

export const NOTIFICATION_VISUALS: Record<NotificationType, { icon: typeof BellIcon; bg: string }> = {
    TASK_ASSIGNED: { icon: NotePencilIcon, bg: "bg-blue-500" },
    TASK_DUE_SOON: { icon: ClockIcon, bg: "bg-amber-400" },
    TASK_OVERDUE: { icon: WarningCircleIcon, bg: "bg-rose-400" },
    DEAL_STATUS_CHANGED: { icon: CheckCircleIcon, bg: "bg-emerald-400" },
    RESERVATION_EXPIRING: { icon: ClockIcon, bg: "bg-amber-400" },
    PAYMENT_RECEIVED: { icon: HandCoinsIcon, bg: "bg-emerald-500" },
    DOCUMENT_UPLOADED: { icon: FileArrowUpIcon, bg: "bg-gray-400" },
    TASK_ESCALATED: { icon: WarningCircleIcon, bg: "bg-rose-500" },
    PAYMENT_DUE_SOON: { icon: CalendarDotsIcon, bg: "bg-amber-400" },
    PAYMENT_OVERDUE: { icon: CalendarXIcon, bg: "bg-rose-500" },
    DISCOUNT_APPROVAL_REQUESTED: { icon: SealPercentIcon, bg: "bg-amber-500" },
    DISCOUNT_DECIDED: { icon: SealPercentIcon, bg: "bg-blue-500" },
    LEAD_REASSIGNED: { icon: UserPlusIcon, bg: "bg-blue-500" },
    DEAL_REASSIGNED: { icon: UserPlusIcon, bg: "bg-blue-500" },
    UNIT_PRICE_CHANGE_REQUESTED: { icon: TagIcon, bg: "bg-amber-500" },
    UNIT_PRICE_CHANGE_DECIDED: { icon: TagIcon, bg: "bg-blue-500" },
    UNIT_PRICE_CHANGED: { icon: TagIcon, bg: "bg-gray-400" },
    RESERVATION_EXTENSION_REQUESTED: { icon: CalendarPlusIcon, bg: "bg-amber-500" },
    RESERVATION_EXTENDED: { icon: CalendarPlusIcon, bg: "bg-blue-500" },
    PAYMENT_SCHEDULE_NEEDED: { icon: CalendarDotsIcon, bg: "bg-amber-500" },
    PAYMENT_SCHEDULE_CREATED: { icon: CalendarDotsIcon, bg: "bg-blue-500" },
    INSTAGRAM_MESSAGE: { icon: InstagramLogoIcon, bg: "bg-pink-500" },
    SUPPORT_MESSAGE: { icon: LifebuoyIcon, bg: "bg-blue-500" },
    PLAN_REQUESTED: { icon: CardholderIcon, bg: "bg-amber-500" },
    PLAN_REQUEST_RESOLVED: { icon: CardholderIcon, bg: "bg-gray-400" },
    PLAN_LIMIT_REACHED: { icon: GaugeIcon, bg: "bg-rose-400" },
    SUBSCRIPTION_ENDING: { icon: CalendarCheckIcon, bg: "bg-amber-400" },
    SUBSCRIPTION_EXPIRED: { icon: CalendarXIcon, bg: "bg-rose-500" },
};

/**
 * Icon and colour for a notification. Falls back to a plain bell for a type
 * this build doesn't know yet: the API can add types before the web app
 * ships, and one unknown row used to crash the whole bell.
 */
export function notificationVisual(type: string) {
    return NOTIFICATION_VISUALS[type as NotificationType] ?? { icon: BellIcon, bg: "bg-gray-400" };
}