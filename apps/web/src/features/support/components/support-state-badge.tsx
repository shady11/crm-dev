import {useTranslation} from "react-i18next";
import {Badge} from "@/components/ui/badge.tsx";
import {type SupportRequestRow, supportState} from "../api/support.api";

const VARIANTS = {WAITING: "warning", ANSWERED: "success", CLOSED: "secondary"} as const;

export function SupportStateBadge({request}: {request: Pick<SupportRequestRow, "status" | "awaitingSupport">}) {
    const {t} = useTranslation("support");
    const state = supportState(request);
    return <Badge variant={VARIANTS[state]}>{t(`state.${state}`)}</Badge>;
}
