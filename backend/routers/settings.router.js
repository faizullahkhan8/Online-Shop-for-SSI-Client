import { Router } from "express";
import { isAuth, authorize } from "../middlewares/auth.middleware.js";
import { getEmailMailboxes, getEmailSettings, saveEmailSettings, testEmailSettings } from "../controllers/emailSettings.controller.js";
import { getNotificationSettings, getVerificationChannels, saveNotificationRule, testNotificationRule, previewEmailTemplate } from "../controllers/notificationSettings.controller.js";
import { queueSupportReply } from "../controllers/manualNotifications.controller.js";
import { authLimit } from "../middlewares/securityLimits.js";
import {
    getSettings,
    getAdminSettings,
    updateSettings,
    testSmsSettings,
    getSmsAttempts,
} from "../controllers/settings.controller.js";

const router = new Router();

router.get("/", getSettings);
router.get("/admin", isAuth, authorize("admin"), getAdminSettings);
router.post("/sms/test", isAuth, authorize("admin"), testSmsSettings);
router.get("/sms/attempts", isAuth, authorize("admin"), getSmsAttempts);
router.get("/email", isAuth, authorize("admin"), getEmailSettings);
router.put("/email", isAuth, authorize("admin"), saveEmailSettings);
router.post("/email/test", isAuth, authorize("admin"), testEmailSettings);
router.get("/email/connections/:id/mailboxes", isAuth, authorize("admin"), getEmailMailboxes);
router.get("/verification-channels", getVerificationChannels);
router.get("/notifications", isAuth, authorize("admin"), getNotificationSettings);
router.route("/notifications/:event/email-preview").all(isAuth, authorize("admin")).get(previewEmailTemplate).post(previewEmailTemplate);
router.post("/notifications/support/reply", isAuth, authorize("admin"), authLimit("support-reply", 12, 3600000), queueSupportReply);
router.put("/notifications/:event", isAuth, authorize("admin"), saveNotificationRule);
router.post("/notifications/:event/test", isAuth, authorize("admin"), testNotificationRule);
router.put("/", isAuth, authorize("admin"), updateSettings);

export default router;
