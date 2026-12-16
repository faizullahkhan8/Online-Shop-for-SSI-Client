import express from "express";
import { isAuth, authorize } from "../middlewares/auth.middleware.js";
import {
    getMenus,
    getAdminMenus,
    createMenu,
    updateMenu,
    deleteMenu,
} from "../controllers/menu.controller.js";

const router = express.Router();
const noStore = (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
};

router.get("/admin", noStore, isAuth, authorize("admin"), getAdminMenus);

router
    .route("/")
    .get(noStore, getMenus)
    .post(isAuth, authorize("admin"), createMenu);

router
    .route("/:id")
    .put(isAuth, authorize("admin"), updateMenu)
    .delete(isAuth, authorize("admin"), deleteMenu);

export default router;
