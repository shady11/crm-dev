import {useCallback} from "react";
import {useTranslation} from "react-i18next";
import {localizeTaskInValues, taskTitle, type TaskTitleSource} from "@/features/tasks/utils/task-title.ts";

export type {TaskTitleSource};

/** taskTitle() in the app's language. */
export function useTaskTitle() {
    const {t, i18n} = useTranslation("tasks");
    return useCallback((task: TaskTitleSource) => taskTitle(task, {t, exists: i18n.exists}), [t, i18n]);
}

/** localizeTaskInValues() in the app's language. */
export function useTaskTitleFromValues() {
    const {t, i18n} = useTranslation("tasks");
    return useCallback(
        (values: Record<string, unknown>, field: "taskTitle" | "task") =>
            localizeTaskInValues(values, field, {t, exists: i18n.exists}),
        [t, i18n],
    );
}
