import { categoryPath } from "../../utils/categoryPath.js";
import { PageLoading } from "../../Components/UI/PageLoading";
import { QueryError } from "../../UI/QueryState";
import { FormField, FieldLabel, FieldControl } from "../../UI/FormField";
import { useState } from "react";
import { toast } from "react-toastify";
import {
    useGetMenus,
    useCreateMenu,
    useUpdateMenu,
    useDeleteMenu
} from "../../api/hooks/menu.api.js";
import {
    Plus,
    Edit,
    Trash2,
    ListTree,
    Link as LinkIcon,
    FileText,
    FolderTree,
    Layers,
    ChevronDown,
    ChevronRight,
    Save,
    X,
    Loader
} from "lucide-react";
import { useGetAllCategories } from "../../api/hooks/category.api";
import { useCollections } from "../../api/hooks/collection.api";
import { usePendingActions } from "../../hooks/usePendingActions";

const linkTypes = [
    { type: "CATEGORY", label: "Product Category", icon: FolderTree },
    { type: "COLLECTION", label: "Product Collection", icon: Layers },
    { type: "CUSTOM_LINK", label: "Custom URL", icon: LinkIcon },
    { type: "PAGE", label: "Static Page", icon: FileText },
];

const MenuBuilderPage = () => {
    const { data: menuData, loading: fetchLoading, error: queryError } = useGetMenus(true);
    const { createMenu, loading: createLoading } = useCreateMenu();
    const { updateMenu, loading: updateLoading } = useUpdateMenu();
    const { deleteMenu } = useDeleteMenu();
    const { pending, run, isLocked } = usePendingActions();
    const { data: categoriesData } = useGetAllCategories();

    const menus = menuData?.menus || [];
    const collectionMenus = menuData?.collections || [];
    const categories = categoriesData?.categories || [];
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [expandedNodes, setExpandedNodes] = useState(new Set());

    const [formData, setFormData] = useState({
        title: "",
        type: "CUSTOM_LINK",
        link: "",
        collectionId: "",
        parentId: "",
        order: 0,
    });

    const isCollection = formData.type === "COLLECTION";
    const {
        data: collectionsData, isPending: collectionsLoading, isError: collectionsError, refetch: reloadCollections,
    } = useCollections(true, isFormOpen && isCollection);
    const discoverable = (collectionsData?.collections || []).filter(collection => collection.visibility === "discoverable");
    const retainedTarget = isCollection && formData.collectionId && formData.collectionId === editingItem?.collectionId
        && !discoverable.some(collection => collection._id === formData.collectionId);

    const selectType = type => {
        if (type === formData.type) return;
        setFormData(previous => ({
            ...previous, type, link: "",
            collectionId: type === "COLLECTION" ? editingItem?.collectionId || "" : "",
            parentId: type === "COLLECTION" ? "" : previous.parentId,
            order: type === "COLLECTION" && !editingItem
                ? Math.max(-1, ...collectionMenus.map(item => item.order)) + 1 : previous.order,
        }));
    };

    const selectCollection = id => {
        const choice = discoverable.find(collection => collection._id === id);
        const previousChoice = discoverable.find(collection => collection._id === formData.collectionId);
        setFormData({
            ...formData, collectionId: id,
            title: !formData.title.trim() || formData.title === previousChoice?.title ? choice?.title || "" : formData.title,
        });
    };

    const handleOpenForm = (item = null, parentId = "") => {
        if (item) {
            setEditingItem(item);
            setFormData({
                title: item.title,
                type: item.type,
                link: item.link,
                collectionId: item.collectionId || "",
                parentId: item.parentId || "",
                order: item.order,
            });
        } else {
            setEditingItem(null);
            setFormData({
                title: "",
                type: "CUSTOM_LINK",
                link: "",
                collectionId: "",
                parentId,
                order: 0,
            });
        }
        setIsFormOpen(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (createLoading || updateLoading) return;
        try {
            if (editingItem) {
                await updateMenu(editingItem._id, formData);
                toast.success("Menu item updated");
            } else {
                await createMenu(formData);
                toast.success("Menu item created");
            }
            setIsFormOpen(false);
        } catch (error) {
            toast.error(error.response?.data?.message || "Operation failed");
        }
    };

    const handleDelete = async (node) => {
        const prompt = node.type === "COLLECTION" ? "Remove this collection from the storefront menu?"
            : "Are you sure? This will also delete all sub-menus.";
        if (isLocked(node._id) || !window.confirm(prompt)) return;
        try {
            const result = await run(node._id, "Deleting…", () => deleteMenu(node._id));
            if (result?.success) toast.success("Menu deleted");
        } catch (error) {
            toast.error("Failed to delete menu");
        }
    };

    const toggleExpand = (id) => {
        const newExpanded = new Set(expandedNodes);
        if (newExpanded.has(id)) {
            newExpanded.delete(id);
        } else {
            newExpanded.add(id);
        }
        setExpandedNodes(newExpanded);
    };

    const getIconForType = (type) => {
        switch (type) {
            case "CATEGORY": return <FolderTree size={16} className="text-blue-500" />;
            case "COLLECTION": return <Layers size={16} className="text-primary-dark" />;
            case "CUSTOM_LINK": return <LinkIcon size={16} className="text-purple-500" />;
            case "PAGE": return <FileText size={16} className="text-green-500" />;
            default: return <LinkIcon size={16} />;
        }
    };

    // Helper to generate a flat list of potential parents
    const getParentOptions = (nodes, prefix = "", excludeId = null) => {
        let options = [];
        nodes.forEach(node => {
            if (node._id === excludeId) return; // Prevent setting self or children as parent
            options.push({ _id: node._id, label: prefix + node.title });
            if (node.children?.length > 0) {
                options = [...options, ...getParentOptions(node.children, prefix + "â€” ", excludeId)];
            }
        });
        return options;
    };

    const parentOptions = getParentOptions(menus, "", editingItem?._id);

    const renderTree = (nodes, depth = 0) => {
        if (!nodes || nodes.length === 0) return null;

        return (
            <div className="flex flex-col gap-2">
                {nodes.map(node => {
                    const hasChildren = node.children && node.children.length > 0;
                    const isExpanded = expandedNodes.has(node._id);

                    return (
                        <div key={node._id} className="flex flex-col gap-2">
                            <div
                                className={`flex flex-wrap items-center justify-between gap-2 p-4 bg-white border-2 border-gray-100 rounded-2xl shadow-sm hover:shadow-md hover:border-primary-light transition-all`}
                                style={{ marginLeft: `${depth * 24}px` }}
                            >
                                <div className="flex min-w-0 flex-wrap items-center gap-3">
                                    {hasChildren ? (
                                        <button onClick={() => toggleExpand(node._id)} className="text-gray-400 hover:text-gray-600">
                                            {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                                        </button>
                                    ) : (
                                        <span className="w-[18px]"></span>
                                    )}
                                    <div className="flex items-center gap-2">
                                        {getIconForType(node.type)}
                                        <span className="font-semibold text-gray-800">{node.title}</span>
                                    </div>
                                    <span className="text-xs text-gray-400 bg-gray-50 px-2 py-0.5 rounded border border-gray-100">
                                        {node.type === "COLLECTION" && !node.isVisible ? "Hidden from storefront" : node.link}
                                    </span>
                                    <span className="text-xs text-gray-400 font-mono">
                                        Order: {node.order}
                                    </span>
                                </div>

                                <div className="flex items-center gap-2">
                                    {node.type !== "COLLECTION" && (
                                        <button onClick={() => handleOpenForm(null, node._id)}
                                            className="text-xs font-medium text-primary hover:text-blue-800 bg-primary-pale px-2 py-1 rounded">
                                            Add Child
                                        </button>
                                    )}
                                    <button aria-label="Edit"
                                        onClick={() => handleOpenForm(node)}
                                        className="text-gray-500 hover:text-gray-700 bg-gray-50 p-1.5 rounded"
                                    >
                                        <Edit size={16} />
                                    </button>
                                    <button aria-label={pending[node._id] || "Delete item"} disabled={Boolean(pending[node._id])}
                                        onClick={() => handleDelete(node)}
                                        className="text-red-500 hover:text-red-700 bg-red-50 p-1.5 rounded"
                                    >
                                        {pending[node._id] ? <Loader size={16} className="animate-spin" /> : <Trash2 size={16} />}
                                    </button>
                                </div>
                            </div>

                            {hasChildren && isExpanded && (
                                renderTree(node.children, depth + 1)
                            )}
                        </div>
                    );
                })}
            </div>
        );
    };

    if (queryError) return <QueryError />;

    if (fetchLoading) return <PageLoading variant="builder" />;

    return (
        <div className="p-6 max-w-5xl mx-auto">
            <div className="flex justify-between items-end mb-6">
                <div>
                    <h1 className="text-3xl font-display text-gray-900 flex items-center gap-2">
                        <ListTree className="text-primary" /> Menu Builder
                    </h1>
                    <p className="text-gray-500 text-sm mt-1">Design and arrange your header navigation</p>
                </div>
                <button
                    onClick={() => handleOpenForm(null)}
                    className="bg-primary hover:bg-primary-dark text-white px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 shadow-sm hover:shadow-lg hover:shadow-primary/30 transition-all hover:-translate-y-0.5"
                >
                    <Plus size={18} /> Add Menu Item
                </button>
            </div>

            {menus.length === 0 ? (
                <div className="bg-white border-2 border-dashed border-gray-200 rounded-2xl p-12 text-center flex flex-col items-center">
                    <ListTree size={48} className="text-gray-300 mb-4" />
                    <h3 className="text-lg font-bold text-gray-900 mb-1">No Menu Items</h3>
                    <p className="text-gray-500 text-sm mb-4">Start building your navigation menu by adding your first item.</p>
                    <button
                        onClick={() => handleOpenForm(null)}
                        className="bg-gray-900 hover:bg-gray-800 text-white px-4 py-2 rounded-lg font-medium transition-colors text-sm"
                    >
                        Add Item
                    </button>
                </div>
            ) : (
                <div className="bg-white shadow-sm border border-gray-200 hover:shadow-md transition-all duration-300 rounded-2xl p-6 md:p-8">
                    {renderTree(menus)}
                </div>
            )}

            <section aria-labelledby="collection-menu-heading" className="mt-6 rounded-2xl border border-gray-200 bg-white p-6">
                <h2 id="collection-menu-heading" className="mb-3 flex items-center gap-2 font-bold text-gray-900">
                    <Layers size={20} className="text-primary-dark" aria-hidden="true" />
                    Collections
                </h2>
                {collectionMenus.length ? renderTree(collectionMenus) : (
                    <p className="text-sm text-gray-500">Choose Product Collection when adding a menu item to show it in the storefront dropdown.</p>
                )}
            </section>

            {/* Premium Modal Form */}
            {isFormOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="flex justify-between items-center p-6 border-b border-gray-100 bg-white">
                            <div>
                                <h3 className="font-bold text-gray-900 text-xl">
                                    {editingItem ? "Edit Menu Item" : "Create New Menu Item"}
                                </h3>
                                <p className="text-sm text-gray-500 mt-1">Configure how this link will appear in your website navigation.</p>
                            </div>
                            <button aria-label="Close" onClick={() => setIsFormOpen(false)} className="text-gray-400 hover:text-gray-700 hover:bg-gray-100 p-2 rounded-full transition-colors">
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-6 overflow-y-auto">

                            {/* Section 1: Basic Info */}
                            <FormField className="flex flex-col gap-2">
                                <FieldLabel className="text-sm font-bold text-gray-800">Display Title</FieldLabel>
                                <FieldControl
                                    type="text"
                                    required={!isCollection}
                                    value={formData.title}
                                    onChange={e => setFormData({...formData, title: e.target.value})}
                                    placeholder="e.g., Winter Collection"
                                    className="border-2 border-gray-200 rounded-xl p-3 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale transition-all bg-white"
                                />
                                <span className="text-xs text-gray-500">This is the exact text the user will see in the header.</span>
                            </FormField>

                            <hr className="border-gray-100" />

                            <fieldset>
                                <legend className="mb-2 text-sm font-bold text-gray-800">What should this link to?</legend>
                                <div className="grid grid-cols-2 gap-3">
                                    {linkTypes.map(({ type, label, icon: Icon }) => (
                                        <label key={type} className="cursor-pointer">
                                            <input type="radio" name="menu-link-type" className="peer sr-only"
                                                checked={type === formData.type} onChange={() => selectType(type)} />
                                            <span className="flex h-full items-center gap-2 rounded-xl border border-gray-200 p-3 text-sm font-semibold text-gray-900 peer-checked:border-primary peer-checked:bg-primary-pale peer-focus-visible:outline-2 peer-focus-visible:outline-primary">
                                                <Icon size={18} className="shrink-0 text-primary-dark" aria-hidden="true" /> {label}
                                            </span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>

                            {/* Section 3: Dynamic Link Input */}
                            <div className="bg-gray-50 rounded-xl p-5 border border-gray-100">
                                {isCollection ? (
                                    <FormField className="flex flex-col gap-2">
                                        <FieldLabel className="text-sm font-bold text-gray-800">Select Product Collection</FieldLabel>
                                        <FieldControl as="select" value={formData.collectionId} required
                                            disabled={collectionsLoading || collectionsError}
                                            onChange={e => selectCollection(e.target.value)}
                                            className="rounded-xl border-2 border-gray-200 bg-white p-3 text-sm">
                                            <option value="">{collectionsLoading ? "Loading collections..." : "Choose a collection"}</option>
                                            {retainedTarget && <option value={formData.collectionId}>{editingItem.title} (hidden from storefront)</option>}
                                            {discoverable.map(collection => (
                                                <option key={collection._id} value={collection._id}>{collection.title}</option>
                                            ))}
                                        </FieldControl>
                                        {collectionsError ? (
                                            <button type="button" onClick={() => reloadCollections()} className="self-start text-sm font-semibold text-primary-dark">
                                                Could not load collections. Retry
                                            </button>
                                        ) : !collectionsLoading && discoverable.length === 0 && (
                                            <p className="text-xs text-gray-500">Set a collection to Discoverable to add it to the menu.</p>
                                        )}
                                    </FormField>
                                ) : formData.type === "CATEGORY" ? (
                                    <FormField className="flex flex-col gap-2">
                                        <FieldLabel className="text-sm font-bold text-gray-800">Select Target Category</FieldLabel>
                                        <FieldControl as="select"
                                            value={formData.link}
                                            onChange={e => setFormData({...formData, link: e.target.value})}
                                            className="border-2 border-gray-200 rounded-xl p-3 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale bg-white shadow-sm transition-all"
                                            required
                                        >
                                            <option value="">-- Click to choose a category --</option>
                                            {categories.map(cat => (
                                                <option key={cat._id} value={categoryPath(cat)}>
                                                    {cat.name}
                                                </option>
                                            ))}
                                        </FieldControl>
                                    </FormField>
                                ) : (
                                    <FormField className="flex flex-col gap-2">
                                        <FieldLabel className="text-sm font-bold text-gray-800">Target URL Path</FieldLabel>
                                        <div className="flex items-center">
                                            <span className="bg-gray-100 border border-gray-200 border-r-0 rounded-l-xl p-3 text-sm text-gray-500 shrink-0">
                                                https://yourdomain.com
                                            </span>
                                            <FieldControl
                                                type="text"
                                                required
                                                value={formData.link}
                                                onChange={e => setFormData({...formData, link: e.target.value})}
                                                placeholder={formData.type === "PAGE" ? "/about-us" : "/products?tags=sale"}
                                                className="border-2 border-gray-200 rounded-r-xl p-3 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale bg-white flex-1 min-w-0 transition-all"
                                            />
                                        </div>
                                        <span className="text-xs text-gray-500 mt-1">Always start with a forward slash (/).</span>
                                    </FormField>
                                )}
                            </div>

                            <hr className="border-gray-100" />

                            {/* Section 4: Structure & Ordering */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                {!isCollection && <FormField className="flex flex-col gap-2">
                                    <FieldLabel className="text-sm font-bold text-gray-800">Nest Under (Parent)</FieldLabel>
                                    <FieldControl as="select"
                                        value={formData.parentId}
                                        onChange={e => setFormData({...formData, parentId: e.target.value})}
                                        className="border-2 border-gray-200 rounded-xl p-3 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale bg-white transition-all"
                                    >
                                        <option value="">[ Top Level Menu ]</option>
                                        {parentOptions.map(opt => (
                                            <option key={opt._id} value={opt._id}>{opt.label}</option>
                                        ))}
                                    </FieldControl>
                                    <span className="text-xs text-gray-500">Leave as Top Level to show directly on the main header.</span>
                                </FormField>}

                                <FormField className="flex flex-col gap-2">
                                    <FieldLabel className="text-sm font-bold text-gray-800">Display Order</FieldLabel>
                                    <div className="relative">
                                        <FieldControl
                                            type="number"
                                            value={formData.order}
                                            onChange={e => setFormData({...formData, order: Number(e.target.value)})}
                                            className="border-2 border-gray-200 rounded-xl p-3 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary-pale w-full pr-12 transition-all bg-white"
                                        />
                                    </div>
                                    <span className="text-xs text-gray-500">Lower numbers appear first{isCollection ? " in the Collections dropdown" : " from left to right"}.</span>
                                </FormField>
                            </div>

                            {/* Actions */}
                            <div className="flex justify-end gap-3 mt-2 pt-6 border-t border-gray-100">
                                <button
                                    type="button"
                                    onClick={() => setIsFormOpen(false)}
                                    className="px-6 py-2.5 text-sm font-bold text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={createLoading || updateLoading || (isCollection && (collectionsLoading || collectionsError || !formData.collectionId))}
                                    className="bg-primary hover:bg-primary-dark shadow-lg shadow-primary/30 text-white px-8 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-all disabled:opacity-70 hover:-translate-y-0.5 active:translate-y-0"
                                >
                                    {(createLoading || updateLoading) ? <Loader size={18} className="animate-spin" /> : <Save size={18} />}
                                    Save Menu Item
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default MenuBuilderPage;
