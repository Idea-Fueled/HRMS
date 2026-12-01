import cron from "node-cron";
import User from "../models/users/user.model.js";

/**
 * Executes monthly leave accrual for the current IST month ("YYYY-MM").
 * Idempotent per-user via `user.lastLeaveAccrualMonth` so no user is ever
 * double-credited in the same month even across restarts or manual triggers.
 *
 * Rules:
 * - Every 1st of month:
 *   - Casual Leave: +0.5
 *   - Earned Leave: +1.0
 * - Every 1st of April (Financial Year start):
 *   - Sick Leave: reset/credited to 6.0 upfront
 */
export const runMonthlyLeaveAccrual = async () => {
    try {
        const istDateStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // "YYYY-MM-DD"
        const [yearStr, monthStr] = istDateStr.split("-");
        const currentMonthKey = `${yearStr}-${monthStr}`; // e.g. "2026-12"
        const isApril = monthStr === "04";

        const users = await User.find({
            status: "active",
            lastLeaveAccrualMonth: { $ne: currentMonthKey }
        });

        if (users.length === 0) {
            console.log(`✅ Monthly Leave Accrual (${currentMonthKey}): All active employees already credited.`);
            return { month: currentMonthKey, updatedCount: 0 };
        }

        let updatedCount = 0;

        for (const user of users) {
            if (!user.leaveBalance) {
                user.leaveBalance = {
                    sick: { total: 6, used: 0, pending: 0 },
                    casual: { total: 0, used: 0, pending: 0 },
                    earned: { total: 0, used: 0, pending: 0 },
                    compOff: { total: 0, used: 0, pending: 0 },
                    partial: { total: 1, used: 0, pending: 0 }
                };
            }

            const prevCasual = Number(user.leaveBalance.casual?.total ?? 0);
            const prevEarned = Number(user.leaveBalance.earned?.total ?? 0);

            if (!user.leaveBalance.casual) user.leaveBalance.casual = { total: 0, used: 0, pending: 0 };
            if (!user.leaveBalance.earned) user.leaveBalance.earned = { total: 0, used: 0, pending: 0 };
            if (!user.leaveBalance.sick) user.leaveBalance.sick = { total: 6, used: 0, pending: 0 };

            user.leaveBalance.casual.total = parseFloat((prevCasual + 0.5).toFixed(1));
            user.leaveBalance.earned.total = parseFloat((prevEarned + 1.0).toFixed(1));

            if (isApril) {
                user.leaveBalance.sick.total = 6;
                user.leaveBalance.sick.used = 0;
                user.leaveBalance.sick.pending = 0;
            }

            user.lastLeaveAccrualMonth = currentMonthKey;
            user.markModified("leaveBalance");
            await user.save();
            updatedCount++;
        }

        console.log(`🎉 Monthly Leave Accrual (${currentMonthKey}) complete: Credited +0.5 Casual & +1.0 Earned for ${updatedCount} active employee(s).`);
        return { month: currentMonthKey, updatedCount };
    } catch (error) {
        console.error("❌ Error in Monthly Leave Accrual Cron:", error);
        return { month: null, updatedCount: 0, error: error.message };
    }
};

/**
 * Initialize Monthly Leave Accrual Scheduler:
 * Runs at 00:05 AM IST on the 1st of every month, plus an idempotent startup catch-up.
 */
export const initLeaveAccrualScheduler = () => {
    cron.schedule("5 0 1 * *", () => {
        console.log("⏰ 1st of Month 12:05 AM IST Trigger: Running Monthly Leave Accrual...");
        runMonthlyLeaveAccrual();
    }, {
        timezone: "Asia/Kolkata"
    });

    // Startup catch-up (runs 8s after boot so DB connection is ready)
    setTimeout(() => {
        runMonthlyLeaveAccrual();
    }, 8000);

    console.log("🚀 Monthly Leave Accrual Scheduler initialized (1st of every month at 12:05 AM IST).");
};
