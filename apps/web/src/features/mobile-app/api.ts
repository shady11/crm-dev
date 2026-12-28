import {api} from "@/lib/api";

const URL = "/notifications/push";

export async function getPushKey() {
    const response = await api.get<{publicKey: string}>(`${URL}/key`);
    return response.data.publicKey;
}

export async function savePushSubscription(subscription: PushSubscription, language: string) {
    const {endpoint, keys} = subscription.toJSON();
    await api.put(`${URL}/subscription`, {endpoint, keys, language});
}

/** `token` when the caller is signing out and the stored one is about to go. */
export async function removePushSubscription(endpoint: string, token?: string) {
    await api.delete(`${URL}/subscription`, {
        data: {endpoint},
        headers: token ? {Authorization: `Bearer ${token}`} : undefined,
    });
}
