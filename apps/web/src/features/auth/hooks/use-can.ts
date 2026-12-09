import {useCallback} from "react";
import {hasPermission} from "@/features/auth/access.ts";
import {useAuth} from "@/features/auth/hooks/use-auth.ts";

/**
 * can("leads.create") — whether the signed-in user holds a permission (any
 * of a list). What hides add, edit and delete controls from someone who may
 * only look, including every user of a company whose trial has ended (their
 * session carries only view permissions).
 */
export function useCan() {
    const {user} = useAuth();
    return useCallback(
        (permission: string | readonly string[]) =>
            typeof permission === "string"
                ? hasPermission(user, permission)
                : permission.some((key) => hasPermission(user, key)),
        [user],
    );
}
