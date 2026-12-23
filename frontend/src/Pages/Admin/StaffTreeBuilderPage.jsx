import { usePendingActions } from "../../hooks/usePendingActions";
import { PageLoading } from "../../Components/UI/PageLoading";
import { FormField, FieldLabel, FieldControl } from "../../UI/FormField";
import { useState, useEffect } from "react";
import { useGetStaff, useCreateStaff, useUpdateStaff, useDeleteStaff } from "../../api/hooks/staff.api";
import LoadingSpinner from "../../Components/LoadingSpinner";
import { Plus, Edit2, Trash2, X, Save } from "lucide-react";
import { getImageUrl } from "../../utils/imageHelper";
import TeamHeroEditor from "../../Components/Admin/TeamHeroEditor";
import LexicalEditor from "../../Components/LexicalEditor";

const StaffTreeBuilderPage = () => {
    const { data: staffList, loading: getLoading } = useGetStaff();
    const { createStaff, loading: createLoading } = useCreateStaff();
    const { updateStaff, loading: updateLoading } = useUpdateStaff();
    const { deleteStaff } = useDeleteStaff();
    const { pending, run, isLocked } = usePendingActions();

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingNode, setEditingNode] = useState(null);

    const [formData, setFormData] = useState({
        name: "",
        role: "",
        description: "",
        image: null,
        imageUrl: "",
        parentId: "",
    });

    const handleOpenModal = (node = null) => {
        if (node) {
            setEditingNode(node);
            setFormData({
                name: node.name,
                role: node.role,
                description: node.description || "",
                image: null,
                imageUrl: node.image || "",
                parentId: node.parentId || "",
            });
        } else {
            setEditingNode(null);
            setFormData({ name: "", role: "", description: "", image: null, imageUrl: "", parentId: "" });
        }
        setIsModalOpen(true);
    };

    const handleCloseModal = () => {
        setIsModalOpen(false);
        setEditingNode(null);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const formDataPayload = new FormData();

        const payloadData = {
            name: formData.name,
            role: formData.role,
            description: formData.description,
            parentId: formData.parentId || null,
        };

        if (formData.image instanceof File) {
            formDataPayload.append("image", formData.image);
        } else {
            payloadData.image = formData.imageUrl;
        }

        formDataPayload.append("data", JSON.stringify(payloadData));

        if (editingNode) {
            await updateStaff(editingNode._id, formDataPayload);
        } else {
            await createStaff(formDataPayload);
        }
        handleCloseModal();
    };

    const handleDelete = async (id) => {
        if (!isLocked(id) && window.confirm("Are you sure you want to delete this staff member? Any children will be moved to the top level.")) {
            await run(id, "Deleting…", () => deleteStaff(id));
        }
    };

    // Build tree
    const buildTree = (nodes, parentId = null) => {
        return nodes
            .filter((node) => node.parentId === parentId)
            .map((node) => ({
                ...node,
                children: buildTree(nodes, node._id),
            }));
    };

    const treeData = buildTree(staffList);

    const renderTree = (nodes, depth = 0) => {
        return nodes.map((node, index) => {
            const isLast = index === nodes.length - 1;
            return (
                <div key={node._id} className="mb-3 relative">
                    {/* Rounded Elbow connecting from spine to this card */}
                    {depth > 0 && (
                        <div
                            className="absolute border-b-2 border-l-2 border-gray-300 rounded-bl-xl z-[-1]"
                            style={{
                                left: `${depth * 48 - 12}px`,
                                width: '12px',
                                top: '24px',
                                height: '12px'
                            }}
                        />
                    )}

                    {/* Vertical line continuing down to the NEXT sibling */}
                    {depth > 0 && !isLast && (
                        <div
                            className="absolute bg-gray-300 z-[-1]"
                            style={{
                                left: `${depth * 48 - 12}px`,
                                width: '2px',
                                top: '36px',
                                bottom: '-36px'
                            }}
                        />
                    )}

                    <div
                        className="flex items-center justify-between p-4 bg-white border-2 border-gray-100 rounded-2xl shadow-sm hover:shadow-md hover:border-primary-light transition-all relative z-10 w-full max-w-2xl"
                        style={{ marginLeft: `${depth * 48}px` }}
                    >
                        <div className="flex items-center gap-4">
                            <img
                                src={getImageUrl(node.image) || "https://placehold.co/100x100?text=User"}
                                alt={node.name}
                                className="w-10 h-10 rounded-full object-cover border border-gray-200 shrink-0 relative z-10"
                            />
                            <div>
                                <p className="font-bold text-gray-900 leading-tight">{node.name}</p>
                                <p className="text-xs text-gray-500">{node.role}</p>
                            </div>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => handleOpenModal(node)} className="p-1.5 text-primary hover:bg-primary-pale rounded-md">
                                <Edit2 size={16} />
                            </button>
                            <button aria-label={pending[node._id] || "Delete item"} aria-busy={Boolean(pending[node._id])} disabled={Boolean(pending[node._id])} onClick={() => handleDelete(node._id)} className="p-1.5 text-red-600 hover:bg-red-50 rounded-md">
                                {pending[node._id] ? <span role="status">Deleting…</span> : <Trash2 size={16} />}
                            </button>
                        </div>
                    </div>
                    {node.children && node.children.length > 0 && (
                        <div className="mt-3 relative">
                            {/* Vertical line dropping from this parent down to its FIRST child's elbow */}
                            <div
                                className="absolute bg-gray-300 z-[-1]"
                                style={{
                                    left: `${depth * 48 + 36}px`,
                                    width: '2px',
                                    top: '-12px',
                                    height: '36px'
                                }}
                            />
                            <div className="relative z-10">
                                {renderTree(node.children, depth + 1)}
                            </div>
                        </div>
                    )}
                </div>
            );
        });
    };

    if (getLoading) return <PageLoading variant="builder" />;

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-display text-gray-900">Staff Tree Builder</h1>
                    <p className="text-sm text-gray-500 mt-1">Manage your organization's hierarchy</p>
                </div>
                <button
                    onClick={() => handleOpenModal()}
                    className="bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 shadow-sm shadow-primary/20 transition-colors"
                >
                    <Plus size={16} /> Add Staff Node
                </button>
            </div>

            <TeamHeroEditor />

            {<div className="bg-white p-6 md:p-8 rounded-2xl border-2 border-transparent shadow-sm transition-colors duration-200 min-h-[400px]">
                    {treeData.length === 0 ? (
                        <div className="text-center py-12 text-gray-400">
                            No staff nodes found. Click "Add Staff Node" to create the root.
                        </div>
                    ) : (
                        renderTree(treeData)
                    )}
                </div>}

            {/* Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
                        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
                            <h3 className="font-bold text-gray-900">
                                {editingNode ? "Edit Staff Node" : "Add Staff Node"}
                            </h3>
                            <button aria-label="Close" onClick={handleCloseModal} className="text-gray-400 hover:text-gray-600">
                                <X size={20} />
                            </button>
                        </div>
                        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
                            <FormField>
                                <FieldLabel className="block text-sm font-semibold text-gray-700 mb-1">Name</FieldLabel>
                                <FieldControl
                                    type="text"
                                    required
                                    value={formData.name}
                                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                    className="w-full px-4 py-2 border-2 border-gray-200 rounded-xl focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale transition-all"
                                    placeholder="John Doe"
                                />
                            </FormField>
                            <FormField>
                                <FieldLabel className="block text-sm font-semibold text-gray-700 mb-1">Role / Title</FieldLabel>
                                <FieldControl
                                    type="text"
                                    required
                                    value={formData.role}
                                    onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                                    className="w-full px-4 py-2 border-2 border-gray-200 rounded-xl focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale transition-all"
                                    placeholder="CEO"
                                />
                            </FormField>
                            <div>
                                <label className="block text-sm font-semibold text-gray-700 mb-1">Description</label>
                                <div className="border-2 border-gray-200 rounded-xl overflow-hidden focus-within:border-primary focus-within:ring-4 focus-within:ring-primary-pale transition-all">
                                    <LexicalEditor
                                        initialHtml={formData.description}
                                        onChange={(data) => setFormData({ ...formData, description: data.html })}
                                        placeholder="Enter description..."
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="block text-sm font-semibold text-gray-700 mb-1">Image (Upload or URL)</label>
                                <div className="space-y-2">
                                    <input
                                        type="file"
                                        accept="image/*"
                                        onChange={(e) => setFormData({ ...formData, image: e.target.files[0] })}
                                        className="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-primary-pale file:text-primary hover:file:bg-primary-light transition-colors cursor-pointer"
                                    />
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs text-gray-400 font-medium">OR provide an existing URL:</span>
                                    </div>
                                    <input
                                        type="text"
                                        value={formData.imageUrl}
                                        onChange={(e) => setFormData({ ...formData, imageUrl: e.target.value, image: null })}
                                        className="w-full px-4 py-2 border-2 border-gray-200 rounded-xl focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale transition-all text-sm"
                                        placeholder="https://..."
                                        disabled={!!formData.image}
                                    />
                                </div>
                                <p className="text-xs text-gray-400 mt-1">Leave both empty to use a placeholder image.</p>
                            </div>
                            <FormField>
                                <FieldLabel className="block text-sm font-semibold text-gray-700 mb-1">Reports To (Parent)</FieldLabel>
                                <FieldControl as="select"
                                    value={formData.parentId}
                                    onChange={(e) => setFormData({ ...formData, parentId: e.target.value })}
                                    className="w-full px-4 py-2 border-2 border-gray-200 rounded-xl focus:outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale transition-all"
                                >
                                    <option value="">None (Top Level)</option>
                                    {staffList.filter(s => s._id !== editingNode?._id).map((staff) => (
                                        <option key={staff._id} value={staff._id}>{staff.name} - {staff.role}</option>
                                    ))}
                                </FieldControl>
                            </FormField>

                            <div className="flex justify-end gap-3 pt-4">
                                <button
                                    type="button"
                                    onClick={handleCloseModal}
                                    className="px-4 py-2 text-sm font-semibold text-gray-600 bg-gray-100 rounded-xl hover:bg-gray-200"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={createLoading || updateLoading}
                                    className="px-4 py-2 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary-dark disabled:opacity-50 flex items-center gap-2"
                                >
                                    <Save size={16} /> Save Node
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StaffTreeBuilderPage;
