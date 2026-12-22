import express from "express";
import { isAuthenticated } from "../../middlewares/auth.middleware.js";
import {
    applyLeave,
    getLeaveSummary,
    getLeaveHistory,
    updateLeaveBalance,
    requestCompOffCredit,
    cancelLeave
} from "../../controllers/leaves/leave.controller.js";

const router = express.Router();

router.use(isAuthenticated);

router.post("/", applyLeave);
router.post("/request-comp-off-credit", requestCompOffCredit);
router.get("/summary/:employeeId", getLeaveSummary);
router.get("/history/:employeeId", getLeaveHistory);
router.put("/balance/:employeeId", updateLeaveBalance);
router.put("/:id/cancel", cancelLeave);

export default router;