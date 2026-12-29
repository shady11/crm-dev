import {type FormEvent, useState} from "react";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {ClockIcon, EnvelopeSimpleIcon, PencilSimpleIcon, PhoneIcon, TelegramLogoIcon, WhatsappLogoIcon} from "@phosphor-icons/react";
import {Button} from "@/components/ui/button.tsx";
import {Card} from "@/components/ui/card.tsx";
import {
    Dialog,
    DialogBody,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import {Field, FieldGroup, FieldLabel} from "@/components/ui/field.tsx";
import {Input} from "@/components/ui/input.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {phoneLink, whatsappNumber} from "@/features/payment-reminders/utils/contact-links.ts";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {getSupportContacts, type SupportContacts, updateSupportContacts} from "../api/support.api";

const FIELDS = [
    {name: "phone", type: "tel", placeholder: "+996 700 000 000"},
    {name: "whatsapp", type: "tel", placeholder: "+996 700 000 000"},
    {name: "telegram", type: "text", placeholder: "@username"},
    {name: "email", type: "email", placeholder: "support@example.com"},
    {name: "hours", type: "text", placeholder: undefined},
] as const;

/** How to reach support outside the CRM. The operator fills it in; companies see it once there is something. */
export function SupportContactsCard({canEdit}: {canEdit: boolean}) {
    const {t} = useTranslation("support");
    const [editing, setEditing] = useState(false);
    const {data: contacts} = useQuery({queryKey: ["support", "contacts"], queryFn: getSupportContacts});

    if (!contacts) return null;
    const isEmpty = Object.values(contacts).every((value) => !value);
    if (isEmpty && !canEdit) return null;

    const links = [
        contacts.phone && {icon: PhoneIcon, label: contacts.phone, href: phoneLink(contacts.phone)},
        contacts.whatsapp && {icon: WhatsappLogoIcon, label: "WhatsApp", href: `https://wa.me/${whatsappNumber(contacts.whatsapp)}`},
        contacts.telegram && {icon: TelegramLogoIcon, label: "Telegram", href: `https://t.me/${contacts.telegram}`},
        contacts.email && {icon: EnvelopeSimpleIcon, label: contacts.email, href: `mailto:${contacts.email}`},
    ].filter((link) => !!link);

    return (
        <Card className="gap-3 px-4 py-4">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 className="font-semibold">{t("contacts.title")}</h3>
                    {isEmpty ? (
                        <p className="text-sm text-muted-foreground">{t("contacts.empty")}</p>
                    ) : contacts.hours ? (
                        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <ClockIcon className="size-4 shrink-0" />
                            {contacts.hours}
                        </p>
                    ) : null}
                </div>
                {canEdit && (
                    <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                        <PencilSimpleIcon className="size-4" />
                        {isEmpty ? t("contacts.add") : t("contacts.edit")}
                    </Button>
                )}
            </div>
            {links.length > 0 && (
                <div className="flex flex-wrap gap-2">
                    {links.map(({icon: Icon, label, href}) => (
                        <Button key={href} variant="outline" asChild className="max-w-full">
                            <a href={href} {...(href.startsWith("https") ? {target: "_blank", rel: "noopener noreferrer"} : {})}>
                                <Icon className="size-4" />
                                <span className="truncate">{label}</span>
                            </a>
                        </Button>
                    ))}
                </div>
            )}
            {canEdit && <ContactsDialog open={editing} contacts={contacts} onClose={() => setEditing(false)} />}
        </Card>
    );
}

function ContactsDialog({open, contacts, onClose}: {open: boolean; contacts: SupportContacts; onClose: () => void}) {
    const {t} = useTranslation("support");
    const {t: tCommon} = useTranslation("common");
    const queryClient = useQueryClient();

    const save = useMutation({
        mutationFn: updateSupportContacts,
        onSuccess: (data) => {
            queryClient.setQueryData(["support", "contacts"], data);
            onClose();
            toast.success({title: t("contacts.saved")});
        },
        onError: (error) => toast.error({title: t("contacts.error"), description: apiErrorMessage(error)}),
    });

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const values = FIELDS.map(({name}) => [name, String(form.get(name) ?? "").trim() || null]);
        save.mutate(Object.fromEntries(values) as SupportContacts);
    }

    return (
        <Dialog open={open} onOpenChange={(details) => !details.open && onClose()} lazyMount unmountOnExit>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("contacts.title")}</DialogTitle>
                    <DialogDescription>{t("contacts.dialogDescription")}</DialogDescription>
                </DialogHeader>
                <form onSubmit={submit} className="contents">
                    <DialogBody className="pb-4">
                        <FieldGroup>
                            {FIELDS.map(({name, type, placeholder}) => (
                                <Field key={name}>
                                    <FieldLabel>{t(`contacts.fields.${name}`)}</FieldLabel>
                                    <Input
                                        name={name}
                                        type={type}
                                        maxLength={150}
                                        placeholder={placeholder ?? t("contacts.hoursPlaceholder")}
                                        defaultValue={contacts[name] ?? ""}
                                    />
                                </Field>
                            ))}
                        </FieldGroup>
                    </DialogBody>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>{tCommon("actions.cancel")}</Button>
                        <Button type="submit" disabled={save.isPending}>{tCommon("actions.save")}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
