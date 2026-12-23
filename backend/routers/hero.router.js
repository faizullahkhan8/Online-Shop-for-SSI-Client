import express from "express";
import {
    getHeroSlides,
    createHeroSlide,
    updateHeroSlide,
    deleteHeroSlide,
} from "../controllers/hero.controller.js";
import {
    upload,
    handleOptionalBackgroundRemoval,
    imagekitUploadTo,
} from "../middlewares/multer.middleware.js";
import { authorize, isAuth } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.get("/", getHeroSlides);
router.post(
    "/",
    isAuth,
    authorize("admin"),
    upload.single("image"),
    handleOptionalBackgroundRemoval,
    imagekitUploadTo("/hero"),
    createHeroSlide,
);
router.put(
    "/:id",
    isAuth,
    authorize("admin"),
    upload.single("image"),
    handleOptionalBackgroundRemoval,
    imagekitUploadTo("/hero"),
    updateHeroSlide,
);
router.delete("/:id", isAuth, authorize("admin"), deleteHeroSlide);

export default router;
