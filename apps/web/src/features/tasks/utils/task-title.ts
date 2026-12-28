export type TaskTitleSource = {
    title: string;
    templateKey?: string | null;
    templateParams?: Record<string, unknown> | null;
};

/** The part of i18next these need, in React or in the service worker. */
export type Translator = {
    t: (key: string, values?: Record<string, unknown>) => string;
    exists: (key: string, values?: Record<string, unknown>) => boolean;
};

/**
 * E2E-9: a task's title in the reader's language. Tasks the system makes
 * ("Call …", "Confirm documents for deal …") carry a template key and values
 * next to their English title; anything else, or a key this build doesn't
 * know, shows the stored title.
 */
export function taskTitle(task: TaskTitleSource, {t, exists}: Translator): string {
    if (!task.templateKey) return task.title;
    const key = `tasks:autoTitles.${task.templateKey}`;
    const values = task.templateParams ?? {};
    return exists(key, values) ? t(key, values) : task.title;
}

/**
 * The same, for a notification or activity that names a task: its values
 * carry the task's own template next to the English title.
 */
export function localizeTaskInValues(
    values: Record<string, unknown>,
    field: "taskTitle" | "task",
    translator: Translator,
) {
    const templateKey = values.taskTemplateKey;
    if (typeof templateKey !== "string" || typeof values[field] !== "string") return;
    values[field] = taskTitle({
        title: values[field],
        templateKey,
        templateParams: (values.taskTemplateParams as Record<string, unknown>) ?? null,
    }, translator);
}
