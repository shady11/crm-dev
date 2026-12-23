import * as React from "react"
import {useMemo} from "react"
import {cn} from "@/lib/utils"
import {Button} from "@/components/ui/button.tsx"
import {Field, FieldError, FieldGroup, FieldLabel,} from "@/components/ui/field.tsx"
import {Input} from "@/components/ui/input.tsx"
import {z} from "zod";
import {useNavigate} from "react-router-dom";
import {useForm} from "react-hook-form";
import {zodResolver} from "@hookform/resolvers/zod";
import {useMutation} from "@tanstack/react-query";
import {login} from "@/features/auth/api/auth.api.ts";
import {authStorage} from "@/features/auth/utils/auth-storage.ts";
import {WarningIcon} from "@phosphor-icons/react";
import {CircleNotchIcon} from "@/components/ui/line-icons.tsx";
import {Alert, AlertDescription, AlertTitle} from "@/components/ui/alert.tsx";
import {toast} from "@/components/ui/toast.tsx";
import {isAxiosError} from "axios";
import {useTranslation} from "react-i18next";
import {KeregeLogo} from "@/components/shared/kerege-logo.tsx";

type LoginFormValues = {
    email: string;
    password: string;
};

export function LoginForm({
                              className,
                              ...props
                          }: React.ComponentProps<"div">) {

    const { t } = useTranslation("auth");
    const navigate = useNavigate();

    // Rebuilt whenever the language changes, so a validation message that
    // fired before a language switch doesn't stay frozen in the old language.
    const loginSchema = useMemo(() => z.object({
        email: z.email(t("login.validation.invalidEmail")),
        password: z.string().min(6, t("login.validation.passwordMin")),
    }), [t]);

    const form = useForm<LoginFormValues>({
        resolver: zodResolver(loginSchema),
        defaultValues: {
            email: "",
            password: "",
        },
    });

    const mutation = useMutation({
        mutationFn: login,
        onSuccess: (data) => {
            authStorage.setToken(data.accessToken);

            toast.success({
                title: t("login.success"),
            });

            // "/" is RoleLanding: the dashboard, or the platform dashboard for a SUPER_ADMIN.
            navigate("/");
        },
    });

    const onSubmit = (values: LoginFormValues) => {
        mutation.mutate(values);
    };

    const errors = form.formState.errors;
    const companyInactive =
        isAxiosError<{code?: string}>(mutation.error) && mutation.error.response?.data?.code === "COMPANY_INACTIVE";

    return (
        <div className={cn("w-full max-w-[420px]", className)} {...props}>
            {/* One card, as in the reference design's sign-in dialog. */}
            <form
                className={cn(
                    "flex flex-col px-8 py-10",
                    "rounded-[12px] border border-panel-border",
                    "bg-card",
                )}
                onSubmit={form.handleSubmit(onSubmit)}
                noValidate
            >
                <div className="flex justify-center pt-4 pb-6">
                    <KeregeLogo className="h-5" />
                </div>

                <h1 className="mt-2 text-center text-[22px] leading-tight font-semibold tracking-[-0.02em]">{t("login.title")}</h1>

                <FieldGroup className="mt-9 gap-6">
                    <Field invalid={!!errors.email}>
                        <FieldLabel htmlFor="email">{t("login.emailLabel")}</FieldLabel>
                        <Input
                            id="email"
                            type="email"
                            autoComplete="username"
                            autoFocus
                            disabled={mutation.isPending}
                            aria-invalid={!!errors.email}
                            {...form.register("email")}
                        />
                        <FieldError>{errors.email?.message}</FieldError>
                    </Field>
                    <Field invalid={!!errors.password}>
                        <FieldLabel htmlFor="password">{t("login.passwordLabel")}</FieldLabel>
                        <Input
                            id="password"
                            type="password"
                            autoComplete="current-password"
                            disabled={mutation.isPending}
                            aria-invalid={!!errors.password}
                            {...form.register("password")}
                        />
                        <FieldError>{errors.password?.message}</FieldError>
                    </Field>
                </FieldGroup>

                {mutation.isError && (
                    <Alert variant="destructive" className="mt-6">
                        <WarningIcon />
                        {/* SA-12: a suspended company's users are told so, not "wrong password". */}
                        <AlertTitle>
                            {companyInactive ? t("login.companyInactiveTitle") : t("login.failedTitle")}
                        </AlertTitle>
                        <AlertDescription>
                            {companyInactive
                                ? t("login.companyInactiveDescription")
                                : t("login.failedDescription")}
                        </AlertDescription>
                    </Alert>
                )}

                <Button
                    type="submit"
                    className="mt-9 w-full"
                    disabled={mutation.isPending}
                >
                    {mutation.isPending && <CircleNotchIcon className="mr-2 h-4 w-4 animate-spin" />}
                    {t("login.submit")}
                </Button>
            </form>
        </div>
    )
}
