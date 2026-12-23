import Pagination from "../../Components/Pagination.jsx";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import { useState, useEffect } from "react";
import { useGetAllUsers } from "../../api/hooks/user.api";
import { User } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import apiClient from "../../api/apiClient";
import { roleLabels } from "../../utils/staffAccess";
import { usePendingActions } from "../../hooks/usePendingActions";
import Button from "../../UI/Button";

function RoleCell({ user }) {
    const [role, setRole] = useState(user.role);
    const [error, setError] = useState("");
    const { pending, run } = usePendingActions();
    const queryClient = useQueryClient();
    if (user.role === "admin") return <span className="font-semibold text-primary-dark">Administrator</span>;
    const busy = Boolean(pending[user._id]);
    const save = event => {
        event.preventDefault();
        if (role === user.role) return;
        void run(user._id, "Saving…", async () => {
            setError("");
            try {
                await apiClient.patch(`/users/${user._id}/role`, { role, expectedRole: user.role });
                await queryClient.invalidateQueries({ queryKey: ["users"] });
            } catch (failure) {
                setError(failure.response?.data?.message || "Could not confirm the role change.");
                if (!failure.response || failure.response.status === 409) void queryClient.invalidateQueries({ queryKey: ["users"] });
            }
        });
    };
    return <form onSubmit={save} className="min-w-44 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
            <select aria-label={`Role for ${user.name}`} className="min-h-10 rounded-lg border bg-white px-2" value={role}
                disabled={busy} onChange={event => setRole(event.target.value)}>
                {Object.entries(roleLabels).filter(([key]) => key !== "admin").map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            {role !== user.role && <Button type="submit" variant="outline" size="sm" loading={busy}>{busy ? "Saving…" : "Save role"}</Button>}
        </div>
        {error && <p role="alert" className="text-xs text-red-800">{error}</p>}
    </form>;
}

const UserListPage = () => {
    const [page, setPage] = useState(1);
    const { data, loading: loading, error: queryError } = useGetAllUsers(page);
    const users = data?.users || [];

    if (queryError) return <QueryError />;

    if (loading) return <PageLoading variant="table" />;

    return (
        <div className="space-y-6">
            <header className="flex items-end justify-between pb-4 border-b border-gray-200">
                <div>
                    <h2 className="text-2xl font-semibold text-gray-900">
                        Users
                    </h2>
                    <p className="text-sm text-gray-500 mt-1">
                        Manage user accounts. Changing a role signs that account out.
                    </p>
                </div>
            </header>

            <div className="bg-white rounded-2xl border border-gray-200 shadow-sm transition-colors duration-200 overflow-hidden overflow-hidden">
                <div role="region" aria-label="Users table" tabIndex={0} className="overflow-x-auto">
                    <table className="w-full border-collapse">
                        <thead>
                            <tr className="bg-gray-50/50">
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 border-b border-gray-200">
                                    Name
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 border-b border-gray-200">
                                    Email
                                </th>
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 border-b border-gray-200">
                                    Phone
                                </th>

                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 border-b border-gray-200">
                                    Role
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-sm">
                            {loading && users.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="py-16 text-center"
                                    >
                                        <div className="flex flex-col items-center gap-3">
                                            <div className="w-8 h-8 border-2 border-gray-200 border-t-primary rounded-full animate-spin" />
                                            <p className="text-sm text-gray-500">
                                                Loading users...
                                            </p>
                                        </div>
                                    </td>
                                </tr>
                            ) : users.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan={5}
                                        className="py-16 text-center"
                                    >
                                        <p className="text-sm text-gray-500">
                                            No users found
                                        </p>
                                    </td>
                                </tr>
                            ) : (
                                users.map((u) => (
                                    <tr
                                        key={u._id}
                                        className="group hover:bg-gray-50 transition-colors"
                                    >
                                        <td className="px-6 py-4">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center text-gray-500 group-hover:bg-primary-pale group-hover:text-primary transition-colors">
                                                    <User size={18} />
                                                </div>
                                                <span className="font-medium text-gray-900">
                                                    {u.name}
                                                </span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-4 text-gray-600">
                                            {u.email}
                                        </td>
                                        <td className="px-6 py-4 text-gray-600">
                                            {u.phone || "—"}
                                        </td>

                                        <td className="px-6 py-4">
                                            <RoleCell key={`${u._id}:${u.role}`} user={u} />
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
            <Pagination currentPage={page} totalPages={data?.pagination?.totalPages} onPageChange={setPage} />
        </div>
    );
};

export default UserListPage;
