import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import apiClient from "../api/apiClient";

export default function PromotionPreferences({ userId }) {
    const client = useQueryClient();
    const queryKey = ["promotion-preferences", userId];
    const url = "/users/promotion-preferences";
    const query = useQuery({ queryKey, queryFn: async () => (await apiClient.get(url)).data });
    const save = useMutation({
        mutationFn: async preferences => (await apiClient.put(url, preferences)).data,
        onSuccess: result => client.setQueryData(queryKey, result),
    });
    return <section aria-labelledby="promotion-preferences-heading" className="mt-8 space-y-3 border-t border-gray-200 pt-6">
        <h3 id="promotion-preferences-heading" className="text-lg font-bold text-gray-900">Offers and promotions</h3>
        <p className="text-sm text-gray-600">Choose how to receive offers. Turn off a channel here to unsubscribe from it.</p>
        {query.isPending && <p role="status" className="text-sm text-gray-600">Loading preferences…</p>}
        {query.isError && <button type="button" className="min-h-11 font-semibold text-primary-dark underline" onClick={() => query.refetch()}>Reload preferences</button>}
        {query.data && <div className="flex flex-wrap gap-4">
            {["email", "sms"].map(channel => {
                const { preferences, available } = query.data;
                const checked = preferences[channel];
                return <label key={channel} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-gray-800">
                    <input type="checkbox" checked={checked} disabled={save.isPending || (!checked && !available[channel])}
                        onChange={event => save.mutate({ ...preferences, [channel]: event.target.checked })} />
                    {channel === "email" ? "Email offers" : "SMS offers"}
                    {!checked && !available[channel] && <span className="text-xs font-normal text-gray-600">Verify contact first</span>}
                </label>;
            })}
        </div>}
        {save.isPending && <p role="status" className="text-sm text-gray-600">Saving preferences…</p>}
        {save.isSuccess && <p role="status" className="text-sm text-green-800">Preferences saved.</p>}
        {save.error && <p role="alert" className="text-sm text-red-700">{save.error.response?.data?.message || "Could not save preferences."}</p>}
    </section>;
}
