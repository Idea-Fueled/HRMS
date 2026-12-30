import User from "../../models/users/user.model.js";
import Leave from "../../models/leaves/leave.model.js";
import Attendance from "../../models/attendance/attendance.model.js";
import Performance from "../../models/performance/performance.model.js";
import Email from "../../models/emails/email.model.js";
import { emitToUser } from "../../socket/socket.js";
import { dispatchExternalEmail } from "../../services/email.service.js";

// Helper function to seed mock team data if DB has only the logged-in user
const seedMockDataIfNeeded = async (currentUserId) => {
    return;
};

// Helper function to get caller's assigned visible/team employee IDs
const getHrVisibleFilter = async (currentUserId) => {
    if (!currentUserId) return [];
    const currentUser = await User.findById(currentUserId).select("role visibleEmployees permissions managerId dottedManagerId department").lean();
    if (!currentUser) return [];

    // Global Admin / Admin / Management or trio emails have full company-wide visibility
    const globalAdmins = ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com"];
    const isGlobal = currentUser.role === "global_admin" || currentUser.role === "admin" || currentUser.role === "management" ||
        (currentUser.email && globalAdmins.includes(currentUser.email.toLowerCase()));

    if (isGlobal) {
        return null;
    }

    // HR user: ONLY see their assigned visible employees (if none assigned, see 0 employees)
    if (currentUser.role === "hr") {
        if (currentUser.visibleEmployees && currentUser.visibleEmployees.length > 0) {
            return currentUser.visibleEmployees.map(id => id.toString());
        }
        return [];
    }

    // Check if user has myTeam permission (if regular employee or intern)
    const mt = currentUser.permissions?.myTeam;
    const hasMyTeamPerm = typeof mt === "boolean" ? mt : (typeof mt === "object" && mt !== null ? mt.access === true : false);

    if ((currentUser.role === "employee" || currentUser.role === "intern") && !hasMyTeamPerm) {
        return [];
    }

    // Manager / Management / Team Lead / Permitted Employee: find direct reports
    const directReports = await User.find({
        $or: [
            { managerId: currentUser._id },
            { dottedManagerId: currentUser._id }
        ]
    }).select("_id").lean();

    if (directReports.length > 0) {
        return directReports.map(d => d._id.toString());
    }

    // If no direct reports, show peers under same manager
    if (currentUser.managerId) {
        const peers = await User.find({
            $or: [
                { managerId: currentUser.managerId },
                { _id: currentUser._id }
            ]
        }).select("_id").lean();
        if (peers.length > 0) return peers.map(d => d._id.toString());
    }

    if (currentUser.department) {
        const deptMembers = await User.find({
            department: currentUser.department
        }).select("_id").lean();
        if (deptMembers.length > 0) return deptMembers.map(d => d._id.toString());
    }

    return [currentUser._id.toString()];
};

/* ─────────────────────────────────────────────
   TEAM SUMMARY ENDPOINT
───────────────────────────────────────────── */
export const getTeamSummary = async (req, res) => {
    try {
        const userId = req.user?.id || req.user?.userId;
        await seedMockDataIfNeeded(userId);

        const hrVisibleIds = await getHrVisibleFilter(userId);

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const userFilter = hrVisibleIds ? { _id: { $in: hrVisibleIds } } : {};
        const activeUserFilter = hrVisibleIds ? { status: "active", _id: { $in: hrVisibleIds } } : { status: "active" };

        const [
            totalEmployees,
            activeEmployees,
            onLeaveToday,
            wfhToday,
            newJoiners,
            pendingApprovals,
            onLeaveList,
            wfhList,
            newJoinersList,
            pendingApprovalsList,
            allEmployeesList,
            activeEmployeesList
        ] = await Promise.all([
            User.countDocuments(userFilter),
            User.countDocuments(activeUserFilter),
            Leave.countDocuments({ status: "approved", leaveType: { $ne: "wfh" }, startDate: { $lte: today }, endDate: { $gte: today }, ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) }),
            Attendance.countDocuments({ date: today, workMode: { $regex: /work from home|wfh/i }, ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) }),
            User.countDocuments({ joiningDate: { $gte: thirtyDaysAgo }, ...userFilter }),
            Leave.countDocuments({ status: "pending", ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) }),
            Leave.find({ status: "approved", leaveType: { $ne: "wfh" }, startDate: { $lte: today }, endDate: { $gte: today }, ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) })
                .populate("employeeId", "firstName lastName fullName email department designation profilePicture employeeId")
                .limit(50)
                .lean(),
            Attendance.find({ date: today, workMode: { $regex: /work from home|wfh/i }, ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) })
                .populate("employeeId", "firstName lastName fullName email department designation profilePicture employeeId")
                .limit(50)
                .lean(),
            User.find({ joiningDate: { $gte: thirtyDaysAgo }, ...userFilter }, "firstName lastName fullName email department designation profilePicture employeeId status joiningDate")
                .limit(50)
                .lean(),
            Leave.find({ status: "pending", ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) })
                .populate("employeeId", "firstName lastName fullName email department designation profilePicture employeeId")
                .limit(50)
                .lean(),
            User.find(userFilter, "firstName lastName fullName email department designation profilePicture employeeId status joiningDate")
                .limit(200)
                .lean(),
            User.find(activeUserFilter, "firstName lastName fullName email department designation profilePicture employeeId status joiningDate")
                .limit(200)
                .lean()
        ]);

        // Aggregate Department distribution
        const deptDistribution = await User.aggregate([
            ...(hrVisibleIds ? [{ $match: { _id: { $in: hrVisibleIds.map(id => User.mongoose?.Types?.ObjectId?.createFromHexString ? User.mongoose.Types.ObjectId.createFromHexString(id) : id) } } }] : []),
            { $group: { _id: "$department", count: { $sum: 1 } } }
        ]);

        const totalForDept = totalEmployees || 1;
        const formattedDepts = deptDistribution.map(d => ({
            label: d._id || "Other",
            count: d.count,
            percentage: Math.round((d.count / totalForDept) * 100)
        })).sort((a, b) => b.count - a.count);

        // Aggregate Statuses
        const statusDistribution = await User.aggregate([
            ...(hrVisibleIds ? [{ $match: { _id: { $in: hrVisibleIds.map(id => User.mongoose?.Types?.ObjectId?.createFromHexString ? User.mongoose.Types.ObjectId.createFromHexString(id) : id) } } }] : []),
            { $group: { _id: "$status", count: { $sum: 1 } } }
        ]);

        const formattedStatuses = statusDistribution.map(s => {
            let label = "Active";
            let color = "bg-[#A5CF83]";
            if (s._id === "inactive") {
                label = "Inactive";
                color = "bg-[#E89951]";
            } else if (s._id === "on_notice") {
                label = "On Notice";
                color = "bg-[#FEEC41]";
            }
            return {
                label,
                count: s.count,
                pct: Math.round((s.count / totalForDept) * 100),
                color
            };
        }).sort((a, b) => b.count - a.count);

        return res.status(200).json({
            success: true,
            summary: {
                totalEmployees,
                activeEmployees,
                onLeaveToday,
                wfhToday,
                newJoiners,
                pendingApprovals,
                departments: formattedDepts,
                statuses: formattedStatuses,
                details: {
                    allEmployees: allEmployeesList,
                    activeEmployees: activeEmployeesList,
                    onLeave: onLeaveList.map(l => ({
                        ...((l.employeeId && typeof l.employeeId === 'object') ? l.employeeId : {}),
                        leaveType: l.type,
                        startDate: l.startDate,
                        endDate: l.endDate
                    })),
                    wfh: wfhList.map(a => ({
                        ...((a.employeeId && typeof a.employeeId === 'object') ? a.employeeId : {}),
                        workMode: a.workMode
                    })),
                    newJoiners: newJoinersList,
                    pendingApprovals: pendingApprovalsList.map(l => ({
                        ...((l.employeeId && typeof l.employeeId === 'object') ? l.employeeId : {}),
                        leaveType: l.type,
                        startDate: l.startDate,
                        endDate: l.endDate,
                        appliedDate: l.createdAt
                    }))
                }
            }
        });
    } catch (err) {
        console.error("Get Team Summary Error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/* ─────────────────────────────────────────────
   TEAM MEMBERS ENDPOINT
───────────────────────────────────────────── */
export const getTeamMembers = async (req, res) => {
    try {
        const userId = req.user?.id || req.user?.userId;
        await seedMockDataIfNeeded(userId);

        const hrVisibleIds = await getHrVisibleFilter(userId);
        const query = hrVisibleIds ? { _id: { $in: hrVisibleIds } } : {};

        const members = await User.find(query)
            .populate("managerId", "fullName firstName lastName email designation department profilePicture employeeId")
            .sort({ fullName: 1 });

        const formattedMembers = members.map(m => {
            const mgrName = m.managerId 
                ? (m.managerId.fullName || `${m.managerId.firstName || ""} ${m.managerId.lastName || ""}`.trim())
                : "";
            return {
                _id: m._id,
                id: m.employeeId || `EMP-${m._id.toString().substring(0, 4).toUpperCase()}`,
                name: m.fullName || `${m.firstName || ""} ${m.lastName || ""}`.trim(),
                email: m.email,
                profilePicture: m.profilePicture || "",
                dept: m.department || "General",
                department: m.department || "General",
                title: m.designation || "Employee",
                designation: m.designation || "Employee",
                managerId: m.managerId ? (m.managerId._id || m.managerId) : null,
                manager: mgrName || "None",
                managerName: mgrName || "None",
                type: m.employementType === "full_time" ? "Full Time" : m.employementType === "intern" ? "Intern" : m.employementType === "contract" ? "Contract" : "Part Time",
                status: m.status === "active" ? "Active" : m.status === "on_notice" ? "On Notice" : "Inactive"
            };
        });

        // Resolve reporting manager of the caller
        let reportingManager = null;
        const caller = await User.findById(userId)
            .populate("managerId", "fullName firstName lastName email designation department profilePicture employeeId")
            .lean();

        if (caller?.managerId && typeof caller.managerId === "object") {
            const rmName = caller.managerId.fullName || `${caller.managerId.firstName || ""} ${caller.managerId.lastName || ""}`.trim();
            reportingManager = {
                _id: caller.managerId._id,
                id: caller.managerId.employeeId,
                name: rmName,
                fullName: rmName,
                email: caller.managerId.email,
                designation: caller.managerId.designation || "Technical Team Lead",
                department: caller.managerId.department || caller.department || "Software Development",
                profilePicture: caller.managerId.profilePicture || ""
            };
        } else if (formattedMembers.length > 0) {
            // If caller does not have direct managerId, check if team members have a common reporting manager
            const memberWithMgr = formattedMembers.find(m => m.manager && m.manager !== "None");
            if (memberWithMgr && memberWithMgr.managerId) {
                const foundMgr = await User.findById(memberWithMgr.managerId).select("fullName firstName lastName email designation department profilePicture employeeId").lean();
                if (foundMgr) {
                    const rmName = foundMgr.fullName || `${foundMgr.firstName || ""} ${foundMgr.lastName || ""}`.trim();
                    reportingManager = {
                        _id: foundMgr._id,
                        id: foundMgr.employeeId,
                        name: rmName,
                        fullName: rmName,
                        email: foundMgr.email,
                        designation: foundMgr.designation || "Technical Team Lead",
                        department: foundMgr.department || caller?.department || "Software Development",
                        profilePicture: foundMgr.profilePicture || ""
                    };
                }
            }
        }

        return res.status(200).json({
            success: true,
            reportingManager,
            members: formattedMembers
        });
    } catch (err) {
        console.error("Get Team Members Error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/* ─────────────────────────────────────────────
   TEAM ATTENDANCE ENDPOINT
───────────────────────────────────────────── */
export const getTeamAttendance = async (req, res) => {
    try {
        const userId = req.user?.id || req.user?.userId;
        await seedMockDataIfNeeded(userId);

        const hrVisibleIds = await getHrVisibleFilter(userId);

        if (Array.isArray(hrVisibleIds) && hrVisibleIds.length === 0) {
            return res.status(200).json({
                success: true,
                stats: {
                    present: 0,
                    absent: 0,
                    wfh: 0,
                    late: 0
                },
                logs: []
            });
        }

        const istDateStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [y, m, d] = istDateStr.split("-").map(Number);
        const todayUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
        const todayLocal = new Date();
        todayLocal.setHours(0, 0, 0, 0);

        const startOfDay = new Date(todayUtc.getTime() - 6 * 3600 * 1000);
        const endOfDay = new Date(todayUtc.getTime() + 24 * 3600 * 1000);

        const userQuery = hrVisibleIds ? { status: "active", _id: { $in: hrVisibleIds } } : { status: "active" };

        const activeUsers = await User.find(userQuery);
        const activeUserIds = activeUsers.map(u => u._id);

        const attendanceLogs = await Attendance.find({
            employeeId: { $in: activeUserIds },
            $or: [
                { date: todayUtc },
                { date: todayLocal },
                { date: { $gte: startOfDay, $lte: endOfDay } },
                { firstClockIn: { $gte: startOfDay, $lte: endOfDay } }
            ]
        });
        const leavesToday = await Leave.find({
            status: "approved",
            leaveType: { $ne: "wfh" },
            startDate: { $lte: endOfDay },
            endDate: { $gte: startOfDay },
            employeeId: { $in: activeUserIds }
        });

        let presentCount = 0;
        let absentCount = 0;
        let wfhCount = 0;
        let lateCount = 0;

        const formattedLogs = activeUsers.map(user => {
            const att = attendanceLogs.find(a => a.employeeId.toString() === user._id.toString());
            const onLeave = leavesToday.find(l => l.employeeId.toString() === user._id.toString());

            let status = "Absent";
            let checkIn = "-- : --";
            let checkOut = "-- : --";
            let hours = "00h 00m";
            let mode = "--";

            if (att) {
                const deptLower = (user.department || "").trim().toLowerCase();
                const isSales = deptLower.includes("sales");
                const userNameLower = `${user.fullName || ""} ${user.firstName || ""} ${user.lastName || ""}`.toLowerCase();
                const userEmailLower = (user.email || "").toLowerCase();
                const isPrashant = Boolean(
                    (user.employeeId && String(user.employeeId).toUpperCase() === "IF-015") ||
                    userNameLower.includes("prashant") ||
                    userEmailLower.includes("prashant")
                );

                if (att.workMode && att.workMode.toLowerCase().includes("home")) {
                    status = "WFH";
                    wfhCount++;
                } else {
                    status = "On Time";
                    presentCount++;
                }

                checkIn = att.firstClockIn ? new Date(att.firstClockIn).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "-- : --";
                checkOut = att.lastClockOut ? new Date(att.lastClockOut).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "-- : --";

                if (att.totalWorkMinutes) {
                    const h = Math.floor(att.totalWorkMinutes / 60);
                    const m = att.totalWorkMinutes % 60;
                    hours = `${h}h ${m}m`;
                }
                mode = att.workMode || "Office";

                // Punctuality check:
                // 1. Prashant Kumar or Sales team employees NEVER show as Late (always On Time)
                // 2. Others: Late ONLY if clock-in is strictly after 10:00 AM IST
                if (att.firstClockIn) {
                    if (isPrashant || isSales) {
                        status = "On Time";
                    } else {
                        const istParts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "numeric", hour12: false }).formatToParts(new Date(att.firstClockIn));
                        const istHour = Number(istParts.find(p => p.type === "hour")?.value || 0);
                        const istMin = Number(istParts.find(p => p.type === "minute")?.value || 0);
                        const totalMins = istHour * 60 + istMin;
                        const tenAM = 10 * 60; // 600 mins

                        if (totalMins > tenAM) {
                            const lateDiff = totalMins - tenAM;
                            const lateH = Math.floor(lateDiff / 60);
                            const lateM = lateDiff % 60;
                            const lateStr = lateH > 0 ? `${lateH}h ${lateM}m` : `${lateM}m`;
                            status = `Late by ${lateStr}`;
                            lateCount++;
                        } else {
                            status = "On Time";
                        }
                    }
                }
            } else if (onLeave) {
                status = "On Leave";
                absentCount++;
            } else {
                absentCount++;
            }

            return {
                userId: user._id.toString(),
                name: user.fullName || `${user.firstName} ${user.lastName}`,
                dept: user.department || "Engineering",
                profilePicture: user.profilePicture || "",
                checkIn,
                checkOut,
                hours,
                mode,
                status,
                movementLogs: att ? att.logs.map(l => ({
                    time: new Date(l.timestamp).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }),
                    type: l.action === "clock_in" ? "IN" : "OUT"
                })) : []
            };
        });

        return res.status(200).json({
            success: true,
            stats: {
                present: presentCount,
                absent: absentCount,
                wfh: wfhCount,
                late: lateCount
            },
            logs: formattedLogs
        });
    } catch (err) {
        console.error("Get Team Attendance Error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/* ─────────────────────────────────────────────
   TEAM LEAVES ENDPOINT
───────────────────────────────────────────── */
export const getTeamLeaves = async (req, res) => {
    try {
        const userId = req.user?.id || req.user?.userId;
        await seedMockDataIfNeeded(userId);

        const hrVisibleIds = await getHrVisibleFilter(userId);
        const leaveQuery = hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {};
        const memberQuery = hrVisibleIds ? { _id: { $in: hrVisibleIds } } : { status: "active" };

        const [leaves, teamMembers] = await Promise.all([
            Leave.find(leaveQuery)
                .populate("employeeId", "fullName firstName lastName employeeId department designation profilePicture")
                .populate("managerApproval.actionBy", "fullName firstName lastName employeeId")
                .populate("adminApproval.actionBy", "fullName firstName lastName employeeId")
                .populate("approvedBy", "fullName firstName lastName employeeId")
                .populate("cancelledBy", "fullName firstName lastName employeeId")
                .sort({ createdAt: -1 }),
            User.find(memberQuery)
                .select("fullName firstName lastName employeeId department designation profilePicture leaveBalance status")
                .sort({ fullName: 1 })
                .lean()
        ]);

        const memberBalances = teamMembers.map(m => {
            const cl = m.leaveBalance?.casual || { total: 2.5, used: 0 };
            const sl = m.leaveBalance?.sick || { total: 6, used: 0 };
            const el = m.leaveBalance?.earned || { total: 5, used: 0 };
            const co = m.leaveBalance?.compOff || { total: 0, used: 0 };

            const clRem = Math.max(0, (cl.total ?? 2.5) - (cl.used ?? 0));
            const slRem = Math.max(0, (sl.total ?? 6) - (sl.used ?? 0));
            const elRem = Math.max(0, (el.total ?? 5) - (el.used ?? 0));
            const coRem = Math.max(0, (co.total ?? 0) - (co.used ?? 0));

            const totalAllocated = (cl.total ?? 2.5) + (sl.total ?? 6) + (el.total ?? 5) + (co.total ?? 0);
            const totalUsed = (cl.used ?? 0) + (sl.used ?? 0) + (el.used ?? 0) + (co.used ?? 0);
            const totalRemaining = clRem + slRem + elRem + coRem;

            return {
                _id: m._id,
                id: m.employeeId || `EMP-${m._id.toString().substring(0, 4).toUpperCase()}`,
                name: m.fullName || `${m.firstName || ""} ${m.lastName || ""}`.trim(),
                department: m.department || "General",
                designation: m.designation || "Staff Member",
                profilePicture: m.profilePicture || "",
                status: m.status || "active",
                casual: { total: cl.total ?? 2.5, used: cl.used ?? 0, remaining: clRem },
                sick: { total: sl.total ?? 6, used: sl.used ?? 0, remaining: slRem },
                earned: { total: el.total ?? 5, used: el.used ?? 0, remaining: elRem },
                compOff: { total: co.total ?? 0, used: co.used ?? 0, remaining: coRem },
                summary: {
                    totalAllocated,
                    totalUsed,
                    totalRemaining: Math.round(totalRemaining * 10) / 10
                }
            };
        });

        const formattedLeaves = leaves.map(l => {
            const emp = l.employeeId;
            const name = emp ? (emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim()) : "Unknown Employee";
            const code = emp ? emp.employeeId : "";
            const dept = emp ? emp.department : "General";
            const designation = emp ? emp.designation : "";
            const profilePicture = emp ? emp.profilePicture : "";

            let displayType = "Casual Leave";
            if (l.leaveType === "wfh") displayType = "Work From Home";
            else if (l.leaveType === "sick_leave") displayType = "Sick Leave";
            else if (l.leaveType === "earned_leave") displayType = "Earned Leave";
            else if (l.leaveType === "unpaid_leave") displayType = "Unpaid Leave";
            else if (l.leaveType === "partial_leave") displayType = "Partial Day";
            else if (l.leaveType === "comp_off" || l.leaveType === "comp_off_leave") displayType = "Comp Off";

            const startStr = l.startDate ? new Date(l.startDate).toISOString().split("T")[0] : "";
            const endStr = l.endDate ? new Date(l.endDate).toISOString().split("T")[0] : "";

            const days = l.totalDays !== undefined && l.totalDays !== null && !isNaN(l.totalDays)
                ? l.totalDays
                : 1;

            let formattedStatus = "Pending";
            const rawSt = (l.status || "").toLowerCase();
            if (rawSt === "manager_approved") formattedStatus = "Manager Approved";
            else if (rawSt === "approved") formattedStatus = "Approved";
            else if (rawSt === "rejected") formattedStatus = "Rejected";
            else if (rawSt === "cancelled") formattedStatus = "Cancelled";

            return {
                _id: l._id,
                employeeId: emp?._id,
                name,
                code,
                dept,
                designation,
                profilePicture,
                type: displayType,
                leaveType: displayType,
                rawType: l.leaveType,
                start: startStr,
                end: endStr,
                startDate: l.startDate,
                endDate: l.endDate,
                partialTiming: l.partialTiming || (l.partialMinutes ? `${l.partialMinutes} mins` : ""),
                totalDays: days,
                duration: l.leaveType === "partial_leave" || Number(days) === 0.25 ? "2 Hours" : `${days} Day${days !== 1 ? 's' : ''}`,
                status: formattedStatus,
                rawStatus: rawSt,
                reason: l.reason || "No reason specified",
                remarks: l.remarks || "",
                appliedDate: l.createdAt ? new Date(l.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Kolkata" }) : "—",
                createdAt: l.createdAt,
                managerApproval: l.managerApproval || { status: "pending" },
                adminApproval: l.adminApproval || { status: "pending" },
                approvedBy: l.approvedBy,
                cancelledBy: l.cancelledBy,
                cancelledAt: l.cancelledAt,
                cancellationReason: l.cancellationReason || ""
            };
        });

        // Count summaries
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const [pending, approved, rejected, onLeave] = await Promise.all([
            Leave.countDocuments({ status: { $in: ["pending", "manager_approved"] }, ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) }),
            Leave.countDocuments({ status: "approved", ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) }),
            Leave.countDocuments({ status: { $in: ["rejected", "cancelled"] }, ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) }),
            Leave.countDocuments({ status: "approved", leaveType: { $ne: "wfh" }, startDate: { $lte: today }, endDate: { $gte: today }, ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) })
        ]);

        return res.status(200).json({
            success: true,
            stats: { pending, approved, rejected, onLeave },
            teamBalances: memberBalances,
            leaves: formattedLeaves
        });
    } catch (err) {
        console.error("Get Team Leaves Error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/* ─────────────────────────────────────────────
   TEAM PERFORMANCE ENDPOINT
───────────────────────────────────────────── */
export const getTeamPerformance = async (req, res) => {
    try {
        const userId = req.user?.id || req.user?.userId;
        await seedMockDataIfNeeded(userId);

        const hrVisibleIds = await getHrVisibleFilter(userId);
        const perfQuery = hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {};

        const reviews = await Performance.find(perfQuery)
            .populate("employeeId", "fullName department profilePicture")
            .populate("reviewerId", "fullName")
            .sort({ createdAt: -1 });

        const formattedPerformance = reviews.map(r => ({
            name: r.employeeId ? r.employeeId.fullName : "Unknown Employee",
            dept: r.employeeId ? r.employeeId.department : "General",
            profilePicture: r.employeeId ? r.employeeId.profilePicture : "",
            quarter: r.quarter,
            rating: `${r.rating}/5`,
            reviewer: r.reviewerId ? r.reviewerId.fullName : "System",
            date: new Date(r.reviewDate).toISOString().split("T")[0],
            status: r.status
        }));

        // Stat metrics
        const outstanding = await Performance.countDocuments({ status: "Outstanding", ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) });
        const exceeds = await Performance.countDocuments({ status: "Exceeds Expectations", ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) });
        const meets = await Performance.countDocuments({ status: "Meets Expectations", ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) });
        const needsImprovement = await Performance.countDocuments({ status: "Needs Improvement", ...(hrVisibleIds ? { employeeId: { $in: hrVisibleIds } } : {}) });

        // Department distributions
        const deptPerformance = await Performance.aggregate([
            {
                $lookup: {
                    from: "users",
                    localField: "employeeId",
                    foreignField: "_id",
                    as: "employee"
                }
            },
            { $unwind: "$employee" },
            {
                $group: {
                    _id: "$employee.department",
                    avgRating: { $avg: "$rating" },
                    count: { $sum: 1 }
                }
            }
        ]);

        const formattedDepts = deptPerformance.map(d => ({
            label: d._id || "Other",
            avg: Math.round(d.avgRating * 10) / 10,
            count: d.count
        })).sort((a, b) => b.avg - a.avg);

        return res.status(200).json({
            success: true,
            stats: {
                outstanding,
                exceeds,
                meets,
                needsImprovement
            },
            reviews: formattedPerformance,
            departments: formattedDepts
        });
    } catch (err) {
        console.error("Get Team Performance Error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};

/* ─────────────────────────────────────────────
   LEAVE DECISION NOTIFICATION HELPER
   Sends email + in-app notification to:
   1) Specific Employee, 2) Reporting Manager, 3) All Global Admins
───────────────────────────────────────────── */
export const sendLeaveDecisionNotification = async ({ leave, applicant, actorId, decisionStatus, note }) => {
    try {
        const actor = actorId ? await User.findById(actorId).select("fullName firstName lastName email role profilePicture").lean() : null;
        const actorName = actor?.fullName || `${actor?.firstName || ""} ${actor?.lastName || ""}`.trim() || "HR / Manager";
        const applicantName = applicant?.fullName || `${applicant?.firstName || ""} ${applicant?.lastName || ""}`.trim() || "Employee";
        const applicantEmpId = applicant?.employeeId || "—";

        const globalAdminEmails = ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com", "prashant@ideafueled.com", "puneet@ideafueled.com"];
        const globalAdmins = await User.find({
            $or: [
                { role: { $in: ["global_admin", "admin", "management"] } },
                { email: { $in: globalAdminEmails } }
            ]
        }).select("_id email fullName role").lean();

        const assignedHrs = applicant?._id
            ? await User.find({ role: "hr", visibleEmployees: applicant._id }).select("_id email fullName role").lean()
            : [];

        const recipientUserIds = new Set();
        // 1. Specific Employee
        if (applicant?._id) recipientUserIds.add(applicant._id.toString());
        // 2. Reporting Manager (and dotted manager if any)
        if (applicant?.managerId) recipientUserIds.add(applicant.managerId.toString());
        if (applicant?.dottedManagerId) recipientUserIds.add(applicant.dottedManagerId.toString());
        // 3. Global Admins
        globalAdmins.forEach(ga => {
            if (ga?._id) recipientUserIds.add(ga._id.toString());
        });
        // 4. Assigned HR(s)
        assignedHrs.forEach(hr => {
            if (hr?._id) recipientUserIds.add(hr._id.toString());
        });

        const recipients = await User.find({ _id: { $in: Array.from(recipientUserIds) } })
            .select("_id email fullName role")
            .lean();

        const isWfh = leave.leaveType === "wfh";
        const isPartial = leave.leaveType === "partial_leave";
        const formattedLeaveType = isWfh
            ? "Work From Home"
            : isPartial
            ? "Partial Leave (2 Hours)"
            : String(leave.leaveType || "Leave").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

        const startStr = leave.startDate ? new Date(leave.startDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
        const endStr = leave.endDate ? new Date(leave.endDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : startStr;
        const datesDisplay = (!isPartial && endStr !== startStr) ? `${startStr} to ${endStr}` : startStr;
        const daysCount = leave.totalDays !== undefined && leave.totalDays !== null ? leave.totalDays : 1;

        const statusConfig = {
            approved: {
                label: "Approved",
                headerBg: "#ECFDF5",
                accentColor: "#059669",
                badgeBg: "#ECFDF5",
                badgeColor: "#065F46",
                badgeBorder: "#A7F3D0"
            },
            manager_approved: {
                label: "Manager Approved (Pending Admin Approval)",
                headerBg: "#EFF6FF",
                accentColor: "#2D79C7",
                badgeBg: "#EFF6FF",
                badgeColor: "#1E40AF",
                badgeBorder: "#BFDBFE"
            },
            rejected: {
                label: "Rejected",
                headerBg: "#FFF1F2",
                accentColor: "#E11D48",
                badgeBg: "#FFF1F2",
                badgeColor: "#9F1239",
                badgeBorder: "#FECDD3"
            },
            cancelled: {
                label: "Cancelled",
                headerBg: "#FFFBEB",
                accentColor: "#D97706",
                badgeBg: "#FFFBEB",
                badgeColor: "#92400E",
                badgeBorder: "#FDE68A"
            }
        }[decisionStatus] || {
            label: decisionStatus,
            headerBg: "#F8FAFC",
            accentColor: "#2D79C7",
            badgeBg: "#F8FAFC",
            badgeColor: "#334155",
            badgeBorder: "#E2E8F0"
        };

        const requestLabel = isWfh ? "Work From Home" : "Leave";
        const subject = `${requestLabel} ${statusConfig.label}: ${applicantName} (${applicantEmpId})${isWfh ? "" : ` - ${formattedLeaveType}`}`;
        const snippet = `${applicantName}'s ${formattedLeaveType} (${datesDisplay}) has been ${statusConfig.label} by ${actorName}.${note ? ` Note: ${note}` : ""}`;

        const cleanNote = (note || "").trim();
        const noteLabel = decisionStatus === "rejected"
            ? "Rejection Reason:"
            : decisionStatus === "cancelled"
            ? "Cancellation Reason:"
            : "Note / Remarks:";
        const noteRowHtml = cleanNote ? `
            <tr>
                <td style="padding: 8px 0; color: #64748B; font-weight: 600; vertical-align: top;">${noteLabel}</td>
                <td style="padding: 8px 0; color: ${decisionStatus === "rejected" ? "#9F1239" : "#1E293B"}; font-weight: 600; white-space: pre-line;">${cleanNote}</td>
            </tr>
        ` : "";

        const emailHtml = `
            <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
                <div style="background-color: ${statusConfig.headerBg}; border-bottom: 3px solid ${statusConfig.accentColor}; padding: 22px 24px; color: #0F172A;">
                    <h2 style="margin: 0; font-size: 20px; font-weight: 700; color: #0F172A;">${requestLabel} Request ${statusConfig.label}</h2>
                    <p style="margin: 6px 0 0 0; font-size: 13px; color: #334155; font-weight: 600;">${formattedLeaveType} • ${datesDisplay}</p>
                </div>

                <div style="padding: 24px;">
                    <p style="font-size: 14px; color: #374151; margin-top: 0;">
                        Hello,
                    </p>
                    <p style="font-size: 14px; color: #374151;">
                        The ${isWfh ? "Work From Home" : "leave"} request for <strong>${applicantName}</strong> (${applicantEmpId}) has been
                        <span style="display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: ${statusConfig.badgeBg}; color: ${statusConfig.badgeColor}; border: 1px solid ${statusConfig.badgeBorder};">
                            ${statusConfig.label}
                        </span>
                        by <strong>${actorName}</strong>.
                    </p>

                    <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 20px 0;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                            <tr>
                                <td style="padding: 6px 0; color: #64748B; font-weight: 600; width: 150px;">Employee:</td>
                                <td style="padding: 6px 0; color: #1E293B; font-weight: 700;">${applicantName} (${applicantEmpId})</td>
                            </tr>
                            <tr>
                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Leave Type:</td>
                                <td style="padding: 6px 0; color: #2D79C7; font-weight: 700;">${formattedLeaveType}</td>
                            </tr>
                            <tr>
                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Dates:</td>
                                <td style="padding: 6px 0; color: #1E293B;">${datesDisplay}</td>
                            </tr>
                            <tr>
                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Duration:</td>
                                <td style="padding: 6px 0; color: #1E293B; font-weight: 700;">${isPartial ? "2 Hours" : `${daysCount} Day(s)`}</td>
                            </tr>
                            <tr>
                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Action Taken By:</td>
                                <td style="padding: 6px 0; color: #1E293B; font-weight: 600;">${actorName}</td>
                            </tr>
                            ${noteRowHtml}
                        </table>
                    </div>

                    <div style="text-align: center; margin-top: 20px;">
                        <a href="${(process.env.FRONTEND_URL || "https://hrms.ideafueled.com").replace(/\/$/, "")}/me" style="background: #2D79C7; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 10px 20px; border-radius: 6px; display: inline-block;">
                            View in HRMS
                        </a>
                    </div>
                </div>

                <div style="background: #F1F5F9; padding: 12px 24px; text-align: center; font-size: 11px; color: #94A3B8; border-top: 1px solid #E2E8F0;">
                    Idea-Fueled HRMS Automated Notification
                </div>
            </div>
        `;

        for (const rec of recipients) {
            const recEmail = (rec.email || "").toLowerCase();
            if (!recEmail) continue;

            const emailDoc = new Email({
                sender: actor?._id || applicant._id,
                senderEmail: actor?.email || "noreply@ideafueled.com",
                senderName: actorName,
                senderAvatar: actor?.profilePicture || "",
                senderRole: actor?.role || "management",
                to: [recEmail],
                subject,
                body: emailHtml,
                snippet,
                priority: "high",
                labels: ["Leave", "Notification", `Leave-${statusConfig.label}`, `LeaveId:${leave._id}`],
                userStates: [{
                    user: rec._id,
                    email: recEmail,
                    folder: "inbox",
                    isRead: false
                }]
            });
            emailDoc.threadId = emailDoc._id;
            await emailDoc.save();

            emitToUser({ userId: rec._id, email: recEmail }, "new_email", {
                email: emailDoc,
                unreadCount: 1
            });

            try {
                await dispatchExternalEmail({
                    to: recEmail,
                    subject,
                    body: emailHtml
                });
            } catch (extErr) {
                console.warn("External leave decision email skipped/failed for", recEmail, extErr.message);
            }
        }
    } catch (notifErr) {
        console.error("Failed to dispatch leave decision notification:", notifErr);
    }
};

/* ─────────────────────────────────────────────
   UPDATE LEAVE STATUS ENDPOINT
───────────────────────────────────────────── */
export const updateLeaveStatus = async (req, res) => {
    try {
        const { id } = req.params;
        const { status, remarks } = req.body;
        const cleanRemarks = typeof remarks === "string" ? remarks.trim() : "";
        const callerId = req.user?.id || req.user?.userId;
        const callerRole = (req.user?.role || "").toLowerCase();
        const callerEmail = (req.user?.email || "").toLowerCase();
        const globalAdmins = ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com"];
        const isGlobalAdmin = callerRole === "global_admin" || callerRole === "admin" || callerRole === "management" || globalAdmins.includes(callerEmail);

        const normalizedStatus = (status || "").toLowerCase();

        if (!["approved", "rejected", "cancelled"].includes(normalizedStatus)) {
            return res.status(400).json({ success: false, message: "Invalid status option. Choose approved, rejected, or cancelled." });
        }

        if (normalizedStatus === "rejected" && !cleanRemarks) {
            return res.status(400).json({
                success: false,
                message: "Rejection reason / note is mandatory when rejecting a leave request."
            });
        }

        const leave = await Leave.findById(id);
        if (!leave) {
            return res.status(404).json({ success: false, message: "Leave request not found." });
        }

        const user = await User.findById(leave.employeeId);
        if (!user) {
            return res.status(404).json({ success: false, message: "Associated employee not found." });
        }

        const isWfh = leave.leaveType === "wfh";
        let key = "";
        if (leave.leaveType === "sick_leave") key = "sick";
        else if (leave.leaveType === "casual_leave") key = "casual";
        else if (leave.leaveType === "earned_leave") key = "earned";
        else if (leave.leaveType === "comp_off" || leave.leaveType === "comp_off_leave") key = "compOff";
        else if (leave.leaveType === "partial_leave") key = "partial";

        const days = leave.totalDays !== undefined && leave.totalDays !== null && !isNaN(leave.totalDays)
            ? Number(leave.totalDays)
            : 1;

        // HELPER: Assign Work From Home in Attendance records for each approved date in [startDate, endDate]
        const assignWfhAttendanceForLeave = async () => {
            const startStr = new Date(leave.startDate).toISOString().split("T")[0];
            const endStr = new Date(leave.endDate || leave.startDate).toISOString().split("T")[0];
            const [sy, sm, sd] = startStr.split("-").map(Number);
            const [ey, em, ed] = endStr.split("-").map(Number);
            let cur = new Date(Date.UTC(sy, sm - 1, sd));
            const endUtc = new Date(Date.UTC(ey, em - 1, ed));

            while (cur <= endUtc) {
                const dayUtc = new Date(cur.getTime());
                const dayStart = new Date(cur.getTime() - 6 * 3600 * 1000);
                const dayEnd = new Date(cur.getTime() + 18 * 3600 * 1000);

                let att = await Attendance.findOne({
                    employeeId: leave.employeeId,
                    $or: [
                        { date: dayUtc },
                        { date: { $gte: dayStart, $lte: dayEnd } }
                    ]
                }).sort({ date: -1, updatedAt: -1 });

                if (att) {
                    att.workMode = "Work From Home";
                    att.wfhMessage = leave.reason || att.wfhMessage || "Work From Home";
                    if (!att.status || att.status === "absent") att.status = "present";
                    await att.save();
                } else {
                    await Attendance.create({
                        employeeId: leave.employeeId,
                        date: dayUtc,
                        status: "present",
                        workMode: "Work From Home",
                        wfhMessage: leave.reason || "Work From Home",
                        logs: []
                    });
                }
                cur.setUTCDate(cur.getUTCDate() + 1);
            }
        };

        // HELPER: Revert WFH Attendance records when an approved WFH is cancelled
        const revertWfhAttendanceForLeave = async () => {
            const startStr = new Date(leave.startDate).toISOString().split("T")[0];
            const endStr = new Date(leave.endDate || leave.startDate).toISOString().split("T")[0];
            const [sy, sm, sd] = startStr.split("-").map(Number);
            const [ey, em, ed] = endStr.split("-").map(Number);
            let cur = new Date(Date.UTC(sy, sm - 1, sd));
            const endUtc = new Date(Date.UTC(ey, em - 1, ed));

            while (cur <= endUtc) {
                const dayUtc = new Date(cur.getTime());
                const dayStart = new Date(cur.getTime() - 6 * 3600 * 1000);
                const dayEnd = new Date(cur.getTime() + 18 * 3600 * 1000);

                const att = await Attendance.findOne({
                    employeeId: leave.employeeId,
                    workMode: "Work From Home",
                    $or: [
                        { date: dayUtc },
                        { date: { $gte: dayStart, $lte: dayEnd } }
                    ]
                });

                if (att) {
                    if ((!att.logs || att.logs.length === 0) && !att.firstClockIn) {
                        await Attendance.deleteOne({ _id: att._id });
                    } else {
                        att.workMode = "Office";
                        att.wfhMessage = "";
                        await att.save();
                    }
                }
                cur.setUTCDate(cur.getUTCDate() + 1);
            }
        };

        // HELPER FUNCTIONS FOR BALANCE UPDATES (never modify balances for WFH)
        const refundLeaveBalance = (wasFullyApproved = false) => {
            if (isWfh) return;
            if (key && user.leaveBalance && user.leaveBalance[key]) {
                if (key !== "partial") {
                    user.leaveBalance[key].total = parseFloat(((user.leaveBalance[key].total || 0) + days).toFixed(1));
                    if (wasFullyApproved) {
                        user.leaveBalance[key].used = Math.max(0, parseFloat(((user.leaveBalance[key].used || 0) - days).toFixed(1)));
                    } else {
                        user.leaveBalance[key].pending = Math.max(0, parseFloat(((user.leaveBalance[key].pending || 0) - days).toFixed(1)));
                    }
                } else {
                    if (wasFullyApproved) {
                        user.leaveBalance.partial.used = Math.max(0, (user.leaveBalance.partial.used || 0) - 1);
                    } else {
                        user.leaveBalance.partial.pending = Math.max(0, (user.leaveBalance.partial.pending || 0) - 1);
                    }
                }
            }
            if (wasFullyApproved) {
                user.usedLeaves = Math.max(0, parseFloat(((user.usedLeaves || 0) - days).toFixed(1)));
            } else {
                user.pendingLeaves = Math.max(0, parseFloat(((user.pendingLeaves || 0) - days).toFixed(1)));
            }
            user.markModified("leaveBalance");
        };

        const finalizeApprovalBalance = () => {
            if (isWfh) return;
            if (key && user.leaveBalance && user.leaveBalance[key]) {
                user.leaveBalance[key].pending = Math.max(0, parseFloat(((user.leaveBalance[key].pending || 0) - (key === "partial" ? 1 : days)).toFixed(1)));
                if (key === "partial") {
                    user.leaveBalance.partial.used = (user.leaveBalance.partial.used || 0) + 1;
                } else {
                    user.leaveBalance[key].used = parseFloat(((user.leaveBalance[key].used || 0) + days).toFixed(1));
                }
            }
            user.pendingLeaves = Math.max(0, parseFloat(((user.pendingLeaves || 0) - days).toFixed(1)));
            user.usedLeaves = parseFloat(((user.usedLeaves || 0) + days).toFixed(1));
            user.markModified("leaveBalance");
        };

        // SCENARIO 1: CANCELLATION (Global Admin cancelling an approved or pending leave/WFH)
        if (normalizedStatus === "cancelled") {
            if (!isGlobalAdmin) {
                return res.status(403).json({ success: false, message: "Unauthorized: Only Global Admins can cancel requests." });
            }

            if (leave.status === "cancelled") {
                return res.status(400).json({ success: false, message: "This request is already cancelled." });
            }

            const wasApproved = leave.status === "approved";
            if (isWfh && wasApproved) {
                await revertWfhAttendanceForLeave();
            } else if (!isWfh) {
                refundLeaveBalance(wasApproved);
                await user.save();
            }

            leave.status = "cancelled";
            leave.cancelledBy = callerId;
            leave.cancelledAt = new Date();
            leave.cancellationReason = cleanRemarks || "Cancelled by Global Admin";
            await leave.save();

            sendLeaveDecisionNotification({
                leave,
                applicant: user,
                actorId: callerId,
                decisionStatus: "cancelled",
                note: leave.cancellationReason
            });

            return res.status(200).json({
                success: true,
                message: isWfh
                    ? "Work From Home request cancelled successfully."
                    : "Leave successfully cancelled and days refunded to employee.",
                leave
            });
        }

        // SCENARIO 2: REJECTION (By Manager or Global Admin)
        if (normalizedStatus === "rejected") {
            if (isGlobalAdmin) {
                leave.adminApproval = {
                    status: "rejected",
                    actionBy: callerId,
                    actionAt: new Date(),
                    remarks: cleanRemarks
                };
            } else {
                leave.managerApproval = {
                    status: "rejected",
                    actionBy: callerId,
                    actionAt: new Date(),
                    remarks: cleanRemarks
                };
            }

            // If leave was pending, manager_approved, or approved, credit/refund the days back (skip for WFH)
            if (!isWfh && ["pending", "manager_approved", "approved"].includes(leave.status)) {
                refundLeaveBalance(leave.status === "approved");
                await user.save();
            } else if (isWfh && leave.status === "approved") {
                await revertWfhAttendanceForLeave();
            }

            leave.status = "rejected";
            leave.remarks = cleanRemarks || leave.remarks || "";
            await leave.save();

            sendLeaveDecisionNotification({
                leave,
                applicant: user,
                actorId: callerId,
                decisionStatus: "rejected",
                note: cleanRemarks
            });

            return res.status(200).json({
                success: true,
                message: isWfh
                    ? "Work From Home request rejected."
                    : "Leave request rejected and days refunded to employee.",
                leave
            });
        }

        // SCENARIO 3: APPROVAL
        if (normalizedStatus === "approved") {
            if (isGlobalAdmin) {
                // Global Admin approves: FINAL APPROVAL!
                leave.adminApproval = {
                    status: "approved",
                    actionBy: callerId,
                    actionAt: new Date(),
                    remarks: cleanRemarks
                };
                leave.approvedBy = callerId;
                leave.remarks = cleanRemarks || leave.remarks || "";

                if (leave.status !== "approved") {
                    if (isWfh) {
                        await assignWfhAttendanceForLeave();
                    } else {
                        finalizeApprovalBalance();
                        await user.save();
                    }
                }

                leave.status = "approved";
                await leave.save();

                sendLeaveDecisionNotification({
                    leave,
                    applicant: user,
                    actorId: callerId,
                    decisionStatus: "approved",
                    note: cleanRemarks
                });

                return res.status(200).json({
                    success: true,
                    message: isWfh
                        ? "Work From Home request approved and assigned to employee."
                        : "Leave request fully approved by Global Admin.",
                    leave
                });
            } else {
                // Non-Global Admin (Manager) approves:
                // Status moves to manager_approved, WAITING for Global Admin approval!
                leave.managerApproval = {
                    status: "approved",
                    actionBy: callerId,
                    actionAt: new Date(),
                    remarks: cleanRemarks
                };
                leave.status = "manager_approved";
                leave.remarks = cleanRemarks || leave.remarks || "";
                await leave.save();

                sendLeaveDecisionNotification({
                    leave,
                    applicant: user,
                    actorId: callerId,
                    decisionStatus: "manager_approved",
                    note: cleanRemarks
                });

                return res.status(200).json({
                    success: true,
                    message: isWfh
                        ? "Work From Home approved by Manager. Waiting for final Global Admin approval."
                        : "Leave approved by Manager. Waiting for final Global Admin approval.",
                    leave
                });
            }
        }
    } catch (err) {
        console.error("Update Leave Status Error:", err);
        return res.status(500).json({ success: false, message: err.message });
    }
};
