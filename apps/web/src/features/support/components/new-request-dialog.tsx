import {type FormEvent} from "react";
import {useMutation, useQueryClient} from "@tanstack/react-query";
import {useTranslation} from "react-i18next";
import {Button} from "@/components/ui/button.tsx";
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
import {Textarea} from "@/components/ui/textarea.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {apiErrorMessage} from "@/lib/api-error.ts";
import {createSupportRequest} from "../api/support.api";

type Props = {open: boolean; onClose: () => void; onCreated: (id: string) => void};

export function NewRequestDialog({open, onClose, onCreated}: Props) {
    const {t} = useTranslation("support");
    const {t: tCommon} = useTranslation("common");
    const queryClient = useQueryClient();

    const send = useMutation({
        mutationFn: createSupportRequest,
        onSuccess: (request) => {
            queryClient.setQueryData(["support", "request", request.id], request);
            void queryClient.invalidateQueries({queryKey: ["support", "requests"]});
            onCreated(request.id);
            toast.success({title: t("new.sent"), description: t("new.sentDescription")});
        },
        onError: (error) => toast.error({title: t("chat.error"), description: apiErrorMessage(error)}),
    });

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const subject = String(form.get("subject")).trim();
        const message = String(form.get("message")).trim();
        if (subject && message) send.mutate({subject, message});
    }

    return (
        <Dialog open={open} onOpenChange={(details) => !details.open && onClose()} lazyMount unmountOnExit>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t("new.title")}</DialogTitle>
                    <DialogDescription>{t("new.description")}</DialogDescription>
                </DialogHeader>
                <form onSubmit={submit} className="contents">
                    <DialogBody className="pb-4">
                        <FieldGroup>
                            <Field required>
                                <FieldLabel>{t("new.subject")}</FieldLabel>
                                <Input name="subject" maxLength={150} placeholder={t("new.subjectPlaceholder")} />
                            </Field>
                            <Field required>
                                <FieldLabel>{t("new.message")}</FieldLabel>
                                <Textarea name="message" rows={5} maxLength={4000} placeholder={t("new.messagePlaceholder")} />
                            </Field>
                        </FieldGroup>
                    </DialogBody>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>{tCommon("actions.cancel")}</Button>
                        <Button type="submit" disabled={send.isPending}>{t("chat.send")}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
