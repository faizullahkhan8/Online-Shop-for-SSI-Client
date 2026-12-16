import expressAsyncHandler from "express-async-handler";
import { getLocalCategoryModel, getLocalMenuModel, getLocalProductCollectionModel } from "../config/localDb.js";
import { ErrorResponse } from "../utils/ErrorResponse.js";
import { isCollectionId, isCollectionSlug } from "../services/productCollections.js";

async function readCollectionMenuTarget(MenuModel, collectionId, existing) {
    if (!isCollectionId(collectionId)) throw new ErrorResponse("Choose a product collection", 400);
    if (existing && existing.type !== "COLLECTION" && await MenuModel.exists({ parentId: existing._id })) {
        throw new ErrorResponse("Move the child items before changing this item to a collection", 400);
    }

    const collection = await getLocalProductCollectionModel().findById(collectionId).select("title slug visibility").lean();
    if (collection?.visibility === "discoverable" && isCollectionSlug(collection.slug)) {
        return { collectionId, link: "/collections/" + collection.slug, parentId: null, defaultTitle: collection.title };
    }
    if (existing?.type === "COLLECTION" && String(existing.collectionId) === collectionId.toLowerCase()) {
        return { collectionId, link: existing.link, parentId: null, defaultTitle: existing.title };
    }
    throw new ErrorResponse("Choose a Discoverable collection", 400);
}

async function ensureStandardMenuParent(MenuModel, parentId) {
    if (parentId && await MenuModel.exists({ _id: parentId, type: "COLLECTION" })) {
        throw new ErrorResponse("Product collection menu items cannot have children", 400);
    }
}

function collectionMenuTitle(title, defaultTitle) {
    if (title == null) return defaultTitle;
    if (typeof title !== "string") throw new ErrorResponse("Enter a valid menu title", 400);
    return title.trim() || defaultTitle;
}

export const getMenus = expressAsyncHandler((req, res) => sendMenus(res));
export const getAdminMenus = expressAsyncHandler((req, res) => sendMenus(res, true));

async function sendMenus(res, admin = false) {
    const MenuModel = getLocalMenuModel();
    if (!MenuModel) throw new ErrorResponse("Menu model not found", 500);

    const allItems = await MenuModel.find({}).sort({ order: 1, _id: 1 });
    const allMenus = allItems.filter(item => item.type !== "COLLECTION");
    const collectionItems = allItems.filter(item => item.type === "COLLECTION");
    const targetIds = collectionItems.map(item => item.collectionId).filter(Boolean);
    const publicTargets = targetIds.length ? await getLocalProductCollectionModel().find({
        _id: { $in: targetIds }, visibility: "discoverable",
    }).select("slug").lean() : [];
    const collectionPaths = new Map(publicTargets.filter(item => isCollectionSlug(item.slug))
        .map(item => [String(item._id), "/collections/" + item.slug]));
    const collections = collectionItems.flatMap(item => {
        const link = collectionPaths.get(String(item.collectionId));
        if (admin) return [{ ...item.toObject(), link: link || "", isVisible: Boolean(link) }];
        return link ? [{ _id: item._id, title: item.title, link }] : [];
    });

    const categoryIds = new Map();
    for (const item of allMenus) {
        const match = item.type === "CATEGORY" && /^\/products\?category=([a-f0-9]{24})$/i.exec(item.link);
        if (match) categoryIds.set(String(item._id), match[1].toLowerCase());
    }
    const categories = categoryIds.size ? await getLocalCategoryModel().find({
        _id: { $in: [...new Set(categoryIds.values())] },
        slug: { $type: "string" },
        isActive: { $ne: false },
    }).select("slug").lean() : [];
    const categorySlugs = new Map(categories.map(category => [String(category._id), category.slug]));

    const menuMap = new Map(allMenus.map(item => {
        const id = String(item._id);
        const slug = categorySlugs.get(categoryIds.get(id));
        return [id, { ...item.toObject(), link: slug ? "/categories/" + slug : item.link, children: [] }];
    }));
    const menus = [];
    for (const item of allMenus) {
        const menu = menuMap.get(String(item._id));
        const parent = menuMap.get(String(item.parentId));
        if (parent) parent.children.push(menu);
        else menus.push(menu);
    }
    res.json({ success: true, menus, collections });
}

export const createMenu = expressAsyncHandler(async (req, res) => {
    const MenuModel = getLocalMenuModel();
    if (!MenuModel) throw new ErrorResponse("Menu model not found", 500);

    const { title, type, link, collectionId, parentId, order } = req.body;
    if (type === "COLLECTION") {
        const { defaultTitle, ...target } = await readCollectionMenuTarget(MenuModel, collectionId);
        const menu = await MenuModel.create({ ...target, type, title: collectionMenuTitle(title, defaultTitle), order: order ?? 0 });
        return res.status(201).json({ success: true, menu });
    }
    await ensureStandardMenuParent(MenuModel, parentId);
    if (!title || !link) throw new ErrorResponse("Title and link are required", 400);
    const menu = await MenuModel.create({ title, type: type || "CUSTOM_LINK", link, parentId: parentId || null, order: order || 0 });
    return res.status(201).json({ success: true, menu });
});

export const updateMenu = expressAsyncHandler(async (req, res) => {
    const MenuModel = getLocalMenuModel();
    if (!MenuModel) throw new ErrorResponse("Menu model not found", 500);
    const menu = await MenuModel.findById(req.params.id);
    if (!menu) throw new ErrorResponse("Menu item not found", 404);

    const { title, type, link, collectionId, parentId, order } = req.body;
    const nextType = type || menu.type;
    if (nextType === "COLLECTION") {
        const targetId = collectionId ?? (menu.collectionId && String(menu.collectionId));
        const { defaultTitle, ...target } = await readCollectionMenuTarget(MenuModel, targetId, menu);
        const sameTarget = String(menu.collectionId) === targetId.toLowerCase();
        const nextTitle = title === undefined && sameTarget ? menu.title : collectionMenuTitle(title, defaultTitle);
        menu.set({ ...target, title: nextTitle });
    } else {
        const nextParent = parentId === undefined ? menu.parentId : parentId;
        await ensureStandardMenuParent(MenuModel, nextParent);
        menu.set({ title: title || menu.title, link: link || menu.link, parentId: nextParent, collectionId: undefined });
    }
    menu.type = nextType;
    menu.order = order !== undefined ? order : menu.order;
    await menu.save();
    res.json({ success: true, menu });
});

export const deleteMenu = expressAsyncHandler(async (req, res) => {
    const MenuModel = getLocalMenuModel();
    if (!MenuModel) throw new ErrorResponse("Menu model not found", 500);
    const menu = await MenuModel.findById(req.params.id);
    if (!menu) throw new ErrorResponse("Menu item not found", 404);

    const deleteChildren = async parentId => {
        const children = await MenuModel.find({ parentId });
        for (const child of children) {
            await deleteChildren(child._id);
            await child.deleteOne();
        }
    };
    await deleteChildren(menu._id);
    await menu.deleteOne();
    res.json({ success: true, data: {} });
});
