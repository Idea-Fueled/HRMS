import Attendance from "../../models/attendance/attendance.model.js";
import User from "../../models/users/user.model.js";
import Leave from "../../models/leaves/leave.model.js";
import Email from "../../models/emails/email.model.js";
import { dispatchExternalEmail } from "../../services/email.service.js";

/**
 * Format minutes into "Xh Ym" or "0h"
 */
export const formatMinutesToHoursMins = (minutes = 0) => {
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (h === 0 && m === 0) return "0h";
    if (m === 0) return `${h}h`;
    if (h === 0) return `${m}m`;
    return `${h}h ${m}m`;
};

/**
 * Format minutes into decimal hours rounded to 1 decimal place (e.g. 8.5)
 */
export const formatMinutesToDecimalHours = (minutes = 0) => {
    const total = Math.max(0, Number(minutes) || 0);
    return Number((total / 60).toFixed(1));
};

/**
 * Filter helper to strictly exclude Management users (roles: global_admin, admin OR department: Management)
 */
export const isManagementUser = (user) => {
    if (!user) return false;
    const role = (user.role || "").trim().toLowerCase();
    const dept = (user.department || "").trim().toLowerCase();
    const designation = (user.designation || "").trim().toLowerCase();
    return role === "global_admin" || role === "admin" || dept === "management" || designation === "ceo" || designation === "co-founder";
};

/**
 * Get date range for Monday - Friday of a given week.
 * If baseDate is not provided, defaults to current week.
 */
export const getWeekDays = (baseDate = new Date()) => {
    const d = new Date(baseDate);
    const day = d.getDay(); // 0 is Sunday, 1 is Monday...
    // Distance to Monday (if Sunday, -6; else 1 - day)
    const diffToMonday = day === 0 ? -6 : 1 - day;
    
    const monday = new Date(d);
    monday.setDate(d.getDate() + diffToMonday);
    monday.setHours(0, 0, 0, 0);

    const friday = new Date(monday);
    friday.setDate(monday.getDate() + 4);
    friday.setHours(23, 59, 59, 999);

    // Days array for Mon - Fri
    const days = [];
    const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
    const dayKeys = ["mon", "tue", "wed", "thu", "fri"];

    for (let i = 0; i < 5; i++) {
        const cur = new Date(monday);
        cur.setDate(monday.getDate() + i);
        days.push({
            key: dayKeys[i],
            label: dayNames[i],
            shortLabel: dayNames[i].substring(0, 3),
            dateStr: cur.toISOString().split("T")[0],
            date: cur
        });
    }

    return { monday, friday, days };
};

/**
 * Helper to get weeks in a month
 */
export const getMonthWeeks = (year, month) => {
    // month is 1-indexed (1 to 12)
    const firstDay = new Date(year, month - 1, 1);
    const lastDay = new Date(year, month, 0, 23, 59, 59, 999);
    const totalDays = lastDay.getDate();

    const weeks = [];
    let currentStart = 1;
    let weekIndex = 1;

    while (currentStart <= totalDays) {
        let currentEnd = currentStart + 6;
        if (currentEnd > totalDays) {
            currentEnd = totalDays;
        }

        const startD = new Date(year, month - 1, currentStart, 0, 0, 0, 0);
        const endD = new Date(year, month - 1, currentEnd, 23, 59, 59, 999);

        const startFormatted = startD.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
        const endFormatted = endD.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });

        weeks.push({
            weekNum: weekIndex,
            label: `Week ${weekIndex} (${startFormatted} - ${endFormatted})`,
            shortLabel: `W${weekIndex}`,
            startDate: startD,
            endDate: endD,
            startDay: currentStart,
            endDay: currentEnd
        });

        currentStart = currentEnd + 1;
        weekIndex++;
    }

    return { firstDay, lastDay, weeks };
};

/**
 * Calculate weekly attendance data for all active non-management employees
 */
export const computeWeeklyData = async (weekBaseDate = new Date(), departmentFilter = "") => {
    const { monday, friday, days } = getWeekDays(weekBaseDate);

    // Active employees excluding global_admin, admin and Management department
    const userQuery = {
        status: { $in: ["active", "Active"] },
        role: { $nin: ["global_admin", "admin"] },
        department: { $not: { $regex: /^management$/i } }
    };
    if (departmentFilter && departmentFilter !== "All") {
        userQuery.department = departmentFilter;
    }

    let employees = await User.find(userQuery)
        .select("_id employeeId fullName firstName lastName email department designation profilePicture role")
        .sort({ employeeId: 1 })
        .lean();

    // In-memory strict guard to guarantee no management personnel slip through
    employees = employees.filter(e => !isManagementUser(e));

    // Query attendance records for this Mon-Fri window
    const attendanceRecords = await Attendance.find({
        date: { $gte: monday, $lte: friday }
    }).lean();

    // Query approved or pending short / partial leaves for this Mon-Fri window
    const shortLeavesDocs = await Leave.find({
        leaveType: "partial_leave",
        status: { $in: ["approved", "manager_approved", "pending"] },
        startDate: { $lte: friday },
        endDate: { $gte: monday }
    }).populate("employeeId", "employeeId fullName firstName lastName department designation role email").lean();

    const shortLeaves = shortLeavesDocs
        .filter(l => l.employeeId && !isManagementUser(l.employeeId))
        .map(l => {
            const emp = l.employeeId;
            const lDate = new Date(l.startDate);
            const dateFormatted = lDate.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });
            return {
                _id: l._id,
                employeeId: emp.employeeId || "N/A",
                fullName: emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
                department: emp.department || "General",
                dateStr: lDate.toISOString().split("T")[0],
                dateFormatted,
                partialTiming: l.partialTiming || "Partial Day",
                partialMinutes: l.partialMinutes || 0,
                partialDisplay: l.partialMinutes ? formatMinutesToHoursMins(l.partialMinutes) : (l.partialTiming || "Short Leave"),
                reason: l.reason || "Short Leave",
                status: l.status
            };
        })
        .sort((a, b) => new Date(a.dateStr) - new Date(b.dateStr));

    // Map: employeeId -> dateStr -> record
    const attendanceMap = new Map();
    for (const record of attendanceRecords) {
        const empIdStr = record.employeeId.toString();
        if (!attendanceMap.has(empIdStr)) {
            attendanceMap.set(empIdStr, new Map());
        }
        const recordDateStr = new Date(record.date).toISOString().split("T")[0];
        attendanceMap.get(empIdStr).set(recordDateStr, record);
    }

    let orgTotalWorkMinutes = 0;
    let orgTotalBreakMinutes = 0;
    let orgTotalOvertimeMinutes = 0;
    const allLateArrivals = [];

    const employeeRows = employees.map(emp => {
        const empIdStr = emp._id.toString();
        const empAttendance = attendanceMap.get(empIdStr) || new Map();

        const dailyData = {};
        let totalWorkMins = 0;
        let totalBreakMins = 0;
        let totalOvertimeMins = 0;
        let daysPresentCount = 0;
        const empLateOccurrences = [];

        // Punctuality policy: Prashant & Sales team members are excluded from late tracking
        const isPrashant = (emp.email && (emp.email.toLowerCase().includes("prashant.kumar") || emp.email.toLowerCase().includes("prashant@"))) || 
                           (emp.fullName && emp.fullName.toLowerCase().includes("prashant"));
        const isSales = (emp.department || "").toLowerCase().includes("sales");

        days.forEach(day => {
            const att = empAttendance.get(day.dateStr);
            const workMins = att ? (Number(att.totalWorkMinutes) || 0) : 0;
            const breakMins = att ? (Number(att.totalBreakMinutes) || 0) : 0;
            // Overtime: daily work hours above 8 hours (480 minutes)
            const overtimeMins = Math.max(0, workMins - 480);

            if (att && (att.status === "present" || att.status === "half_day" || workMins > 0)) {
                daysPresentCount++;
            }

            // Check if employee arrived late (strictly after 10:00 AM IST = 600 minutes)
            let isLate = false;
            let lateDiff = 0;
            let lateDisplay = "";
            let clockInTimeStr = "";

            if (att && att.firstClockIn && !isPrashant && !isSales) {
                const istParts = new Intl.DateTimeFormat("en-US", {
                    timeZone: "Asia/Kolkata",
                    hour: "numeric",
                    minute: "numeric",
                    hour12: false
                }).formatToParts(new Date(att.firstClockIn));
                const istHour = Number(istParts.find(p => p.type === "hour")?.value || 0);
                const istMin = Number(istParts.find(p => p.type === "minute")?.value || 0);
                const totalClockInMins = istHour * 60 + istMin;
                const tenAM = 10 * 60; // 600 mins

                if (totalClockInMins > tenAM) {
                    isLate = true;
                    lateDiff = totalClockInMins - tenAM;
                    const lateH = Math.floor(lateDiff / 60);
                    const lateM = lateDiff % 60;
                    lateDisplay = lateH > 0 ? `${lateH}h ${lateM}m` : `${lateM}m`;
                    clockInTimeStr = new Date(att.firstClockIn).toLocaleTimeString("en-US", {
                        timeZone: "Asia/Kolkata",
                        hour: "numeric",
                        minute: "2-digit",
                        hour12: true
                    });

                    const lateObj = {
                        employeeId: emp.employeeId,
                        fullName: emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
                        department: emp.department || "General",
                        dateStr: day.dateStr,
                        dayLabel: day.shortLabel,
                        dateFormatted: day.date.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" }),
                        clockInTime: clockInTimeStr,
                        lateMinutes: lateDiff,
                        lateDisplay: lateDisplay
                    };

                    empLateOccurrences.push(lateObj);
                    allLateArrivals.push(lateObj);
                }
            }

            dailyData[day.key] = {
                date: day.dateStr,
                label: day.label,
                status: att?.status || "absent",
                workMinutes: workMins,
                workHours: formatMinutesToDecimalHours(workMins),
                workDisplay: formatMinutesToHoursMins(workMins),
                breakMinutes: breakMins,
                breakHours: formatMinutesToDecimalHours(breakMins),
                breakDisplay: formatMinutesToHoursMins(breakMins),
                overtimeMinutes: overtimeMins,
                overtimeHours: formatMinutesToDecimalHours(overtimeMins),
                overtimeDisplay: formatMinutesToHoursMins(overtimeMins),
                firstClockIn: att?.firstClockIn || null,
                lastClockOut: att?.lastClockOut || null,
                isLate,
                lateMinutes: lateDiff,
                lateDisplay,
                clockInTime: clockInTimeStr
            };

            totalWorkMins += workMins;
            totalBreakMins += breakMins;
            totalOvertimeMins += overtimeMins;
        });

        orgTotalWorkMinutes += totalWorkMins;
        orgTotalBreakMinutes += totalBreakMins;
        orgTotalOvertimeMinutes += totalOvertimeMins;

        const targetMins = 2400; // 40 hours = 2400 mins
        const compliancePct = Math.min(100, Math.round((totalWorkMins / targetMins) * 100));
        const shortMinutes = Math.max(0, targetMins - totalWorkMins);

        return {
            _id: emp._id,
            employeeId: emp.employeeId,
            fullName: emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
            email: emp.email,
            department: emp.department,
            designation: emp.designation,
            profilePicture: emp.profilePicture,
            days: dailyData,
            totalWorkMinutes: totalWorkMins,
            totalWorkHours: formatMinutesToDecimalHours(totalWorkMins),
            totalWorkDisplay: formatMinutesToHoursMins(totalWorkMins),
            totalBreakMinutes: totalBreakMins,
            totalBreakHours: formatMinutesToDecimalHours(totalBreakMins),
            totalBreakDisplay: formatMinutesToHoursMins(totalBreakMins),
            totalOvertimeMinutes: totalOvertimeMins,
            totalOvertimeHours: formatMinutesToDecimalHours(totalOvertimeMins),
            totalOvertimeDisplay: formatMinutesToHoursMins(totalOvertimeMins),
            daysPresent: daysPresentCount,
            targetHours: 40,
            compliancePercentage: compliancePct,
            shortMinutes,
            shortDisplay: formatMinutesToHoursMins(shortMinutes),
            isShortOf40Hours: totalWorkMins < targetMins,
            lateCount: empLateOccurrences.length,
            lateOccurrences: empLateOccurrences
        };
    });

    // Sort late arrivals chronologically then by employee name
    allLateArrivals.sort((a, b) => {
        if (a.dateStr === b.dateStr) {
            return a.fullName.localeCompare(b.fullName);
        }
        return new Date(a.dateStr) - new Date(b.dateStr);
    });

    // Employees short of 40 hours, ordered lowest work hours first
    const shortHoursEmployees = employeeRows
        .filter(e => e.isShortOf40Hours)
        .map(e => ({
            employeeId: e.employeeId,
            fullName: e.fullName,
            department: e.department || "General",
            designation: e.designation || "",
            totalWorkMinutes: e.totalWorkMinutes,
            totalWorkDisplay: e.totalWorkDisplay,
            shortMinutes: e.shortMinutes,
            shortDisplay: e.shortDisplay,
            compliancePercentage: e.compliancePercentage,
            daysPresent: e.daysPresent
        }))
        .sort((a, b) => a.totalWorkMinutes - b.totalWorkMinutes);

    const totalEmployeesCount = employees.length;
    const avgWorkHours = totalEmployeesCount > 0 
        ? formatMinutesToDecimalHours(orgTotalWorkMinutes / totalEmployeesCount) 
        : 0;

    return {
        weekRange: {
            mondayStr: monday.toISOString().split("T")[0],
            fridayStr: friday.toISOString().split("T")[0],
            formatted: `${monday.toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} - ${friday.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`
        },
        days,
        employees: employeeRows,
        lateArrivals: allLateArrivals,
        shortHoursEmployees,
        shortLeaves,
        summary: {
            totalEmployees: totalEmployeesCount,
            totalWorkHours: formatMinutesToDecimalHours(orgTotalWorkMinutes),
            totalWorkDisplay: formatMinutesToHoursMins(orgTotalWorkMinutes),
            totalBreakHours: formatMinutesToDecimalHours(orgTotalBreakMinutes),
            totalBreakDisplay: formatMinutesToHoursMins(orgTotalBreakMinutes),
            totalOvertimeHours: formatMinutesToDecimalHours(orgTotalOvertimeMinutes),
            totalOvertimeDisplay: formatMinutesToHoursMins(orgTotalOvertimeMinutes),
            avgWorkHours,
            lateArrivalsCount: allLateArrivals.length,
            shortHoursCount: shortHoursEmployees.length,
            shortLeavesCount: shortLeaves.length
        }
    };
};

/**
 * Calculate monthly attendance data for all active non-management employees
 */
export const computeMonthlyData = async (year, month, departmentFilter = "") => {
    const { firstDay, lastDay, weeks } = getMonthWeeks(Number(year), Number(month));

    const userQuery = {
        status: { $in: ["active", "Active"] },
        role: { $nin: ["global_admin", "admin"] },
        department: { $not: { $regex: /^management$/i } }
    };
    if (departmentFilter && departmentFilter !== "All") {
        userQuery.department = departmentFilter;
    }

    let employees = await User.find(userQuery)
        .select("_id employeeId fullName firstName lastName email department designation profilePicture role")
        .sort({ employeeId: 1 })
        .lean();

    employees = employees.filter(e => !isManagementUser(e));

    // Query approved or pending short / partial leaves for this month
    const monthlyShortLeavesDocs = await Leave.find({
        leaveType: "partial_leave",
        status: { $in: ["approved", "manager_approved", "pending"] },
        startDate: { $lte: lastDay },
        endDate: { $gte: firstDay }
    }).populate("employeeId", "employeeId fullName firstName lastName department designation role email").lean();

    const monthlyShortLeaves = monthlyShortLeavesDocs
        .filter(l => l.employeeId && !isManagementUser(l.employeeId))
        .map(l => {
            const emp = l.employeeId;
            const lDate = new Date(l.startDate);
            const dateFormatted = lDate.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });
            return {
                _id: l._id,
                employeeId: emp.employeeId || "N/A",
                fullName: emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
                department: emp.department || "General",
                dateStr: lDate.toISOString().split("T")[0],
                dateFormatted,
                partialTiming: l.partialTiming || "Partial Day",
                partialMinutes: l.partialMinutes || 0,
                partialDisplay: l.partialMinutes ? formatMinutesToHoursMins(l.partialMinutes) : (l.partialTiming || "Short Leave"),
                reason: l.reason || "Short Leave",
                status: l.status
            };
        })
        .sort((a, b) => new Date(a.dateStr) - new Date(b.dateStr));

    const attendanceRecords = await Attendance.find({
        date: { $gte: firstDay, $lte: lastDay }
    }).lean();

    // Map: employeeId -> list of records
    const attendanceMap = new Map();
    for (const record of attendanceRecords) {
        const empIdStr = record.employeeId.toString();
        if (!attendanceMap.has(empIdStr)) {
            attendanceMap.set(empIdStr, []);
        }
        attendanceMap.get(empIdStr).push(record);
    }

    let orgTotalWorkMinutes = 0;
    let orgTotalBreakMinutes = 0;
    let orgTotalOvertimeMinutes = 0;
    const allMonthlyLateArrivals = [];

    const employeeRows = employees.map(emp => {
        const empIdStr = emp._id.toString();
        const records = attendanceMap.get(empIdStr) || [];

        let empTotalWorkMins = 0;
        let empTotalBreakMins = 0;
        let empTotalOvertimeMins = 0;
        const empLateOccurrences = [];

        // Punctuality policy: Prashant & Sales team members are excluded from late tracking
        const isPrashant = (emp.email && (emp.email.toLowerCase().includes("prashant.kumar") || emp.email.toLowerCase().includes("prashant@"))) || 
                           (emp.fullName && emp.fullName.toLowerCase().includes("prashant"));
        const isSales = (emp.department || "").toLowerCase().includes("sales");

        // Scan all daily records for this employee for late arrivals
        records.forEach(rec => {
            if (rec.firstClockIn && !isPrashant && !isSales) {
                const istParts = new Intl.DateTimeFormat("en-US", {
                    timeZone: "Asia/Kolkata",
                    hour: "numeric",
                    minute: "numeric",
                    hour12: false
                }).formatToParts(new Date(rec.firstClockIn));
                const istHour = Number(istParts.find(p => p.type === "hour")?.value || 0);
                const istMin = Number(istParts.find(p => p.type === "minute")?.value || 0);
                const totalClockInMins = istHour * 60 + istMin;
                const tenAM = 10 * 60; // 600 mins

                if (totalClockInMins > tenAM) {
                    const lateDiff = totalClockInMins - tenAM;
                    const lateH = Math.floor(lateDiff / 60);
                    const lateM = lateDiff % 60;
                    const lateDisplay = lateH > 0 ? `${lateH}h ${lateM}m` : `${lateM}m`;
                    const clockInTimeStr = new Date(rec.firstClockIn).toLocaleTimeString("en-US", {
                        timeZone: "Asia/Kolkata",
                        hour: "numeric",
                        minute: "2-digit",
                        hour12: true
                    });
                    const recDate = new Date(rec.date);

                    const lateObj = {
                        employeeId: emp.employeeId,
                        fullName: emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
                        department: emp.department || "General",
                        dateStr: recDate.toISOString().split("T")[0],
                        dateFormatted: recDate.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" }),
                        clockInTime: clockInTimeStr,
                        lateMinutes: lateDiff,
                        lateDisplay
                    };
                    empLateOccurrences.push(lateObj);
                    allMonthlyLateArrivals.push(lateObj);
                }
            }
        });

        const weekBreakdown = weeks.map(w => {
            let weekWorkMins = 0;
            let weekBreakMins = 0;
            let weekOvertimeMins = 0;
            let weekDaysPresent = 0;

            records.forEach(rec => {
                const recDate = new Date(rec.date);
                if (recDate >= w.startDate && recDate <= w.endDate) {
                    const wMins = Number(rec.totalWorkMinutes) || 0;
                    const bMins = Number(rec.totalBreakMinutes) || 0;
                    const otMins = Math.max(0, wMins - 480);

                    weekWorkMins += wMins;
                    weekBreakMins += bMins;
                    weekOvertimeMins += otMins;
                    if (rec.status === "present" || rec.status === "half_day" || wMins > 0) {
                        weekDaysPresent++;
                    }
                }
            });

            empTotalWorkMins += weekWorkMins;
            empTotalBreakMins += weekBreakMins;
            empTotalOvertimeMins += weekOvertimeMins;

            return {
                weekNum: w.weekNum,
                label: w.label,
                shortLabel: w.shortLabel,
                workMinutes: weekWorkMins,
                workHours: formatMinutesToDecimalHours(weekWorkMins),
                workDisplay: formatMinutesToHoursMins(weekWorkMins),
                breakMinutes: weekBreakMins,
                breakHours: formatMinutesToDecimalHours(weekBreakMins),
                breakDisplay: formatMinutesToHoursMins(weekBreakMins),
                overtimeMinutes: weekOvertimeMins,
                overtimeHours: formatMinutesToDecimalHours(weekOvertimeMins),
                overtimeDisplay: formatMinutesToHoursMins(weekOvertimeMins),
                daysPresent: weekDaysPresent
            };
        });

        orgTotalWorkMinutes += empTotalWorkMins;
        orgTotalBreakMinutes += empTotalBreakMins;
        orgTotalOvertimeMinutes += empTotalOvertimeMins;

        const monthlyTargetMinutes = weeks.length * 2400; // Expected monthly hours
        const shortMinutes = Math.max(0, monthlyTargetMinutes - empTotalWorkMins);
        const compliancePct = Math.min(100, Math.round((empTotalWorkMins / monthlyTargetMinutes) * 100));

        return {
            _id: emp._id,
            employeeId: emp.employeeId,
            fullName: emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
            email: emp.email,
            department: emp.department,
            designation: emp.designation,
            profilePicture: emp.profilePicture,
            weeks: weekBreakdown,
            totalWorkMinutes: empTotalWorkMins,
            totalWorkHours: formatMinutesToDecimalHours(empTotalWorkMins),
            totalWorkDisplay: formatMinutesToHoursMins(empTotalWorkMins),
            totalBreakMinutes: empTotalBreakMins,
            totalBreakHours: formatMinutesToDecimalHours(empTotalBreakMins),
            totalBreakDisplay: formatMinutesToHoursMins(empTotalBreakMins),
            totalOvertimeMinutes: empTotalOvertimeMins,
            totalOvertimeHours: formatMinutesToDecimalHours(empTotalOvertimeMins),
            totalOvertimeDisplay: formatMinutesToHoursMins(empTotalOvertimeMins),
            lateCount: empLateOccurrences.length,
            lateOccurrences: empLateOccurrences,
            monthlyTargetMinutes,
            shortMinutes,
            shortDisplay: formatMinutesToHoursMins(shortMinutes),
            compliancePercentage: compliancePct,
            isShortOfMonthlyTarget: empTotalWorkMins < monthlyTargetMinutes
        };
    });

    allMonthlyLateArrivals.sort((a, b) => new Date(a.dateStr) - new Date(b.dateStr));

    const monthlyShortHoursEmployees = employeeRows
        .filter(e => e.isShortOfMonthlyTarget)
        .map(e => ({
            employeeId: e.employeeId,
            fullName: e.fullName,
            department: e.department || "General",
            designation: e.designation || "",
            totalWorkMinutes: e.totalWorkMinutes,
            totalWorkDisplay: e.totalWorkDisplay,
            shortMinutes: e.shortMinutes,
            shortDisplay: e.shortDisplay,
            compliancePercentage: e.compliancePercentage
        }))
        .sort((a, b) => a.totalWorkMinutes - b.totalWorkMinutes);

    const totalEmployeesCount = employees.length;
    const avgWorkHours = totalEmployeesCount > 0 
        ? formatMinutesToDecimalHours(orgTotalWorkMinutes / totalEmployeesCount) 
        : 0;

    const monthName = firstDay.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

    return {
        month: Number(month),
        year: Number(year),
        monthName,
        weeks,
        employees: employeeRows,
        lateArrivals: allMonthlyLateArrivals,
        shortHoursEmployees: monthlyShortHoursEmployees,
        shortLeaves: monthlyShortLeaves,
        summary: {
            totalEmployees: totalEmployeesCount,
            totalWorkHours: formatMinutesToDecimalHours(orgTotalWorkMinutes),
            totalWorkDisplay: formatMinutesToHoursMins(orgTotalWorkMinutes),
            totalBreakHours: formatMinutesToDecimalHours(orgTotalBreakMinutes),
            totalBreakDisplay: formatMinutesToHoursMins(orgTotalBreakMinutes),
            totalOvertimeHours: formatMinutesToDecimalHours(orgTotalOvertimeMinutes),
            totalOvertimeDisplay: formatMinutesToHoursMins(orgTotalOvertimeMinutes),
            avgWorkHours,
            lateArrivalsCount: allMonthlyLateArrivals.length,
            shortHoursCount: monthlyShortHoursEmployees.length,
            shortLeavesCount: monthlyShortLeaves.length
        }
    };
};

/**
 * Generate CSV content for Weekly Report
 */
export const generateWeeklyCsv = (report) => {
    const headers = [
        "Employee ID",
        "Full Name",
        "Department",
        "Designation",
        "Mon Work",
        "Tue Work",
        "Wed Work",
        "Thu Work",
        "Fri Work",
        "Total Work Hours",
        "Total Breaks",
        "Total Overtime",
        "Days Present",
        "Late Occurrences",
        "Short of 40h"
    ];

    const rows = report.employees.map(e => [
        `"${e.employeeId}"`,
        `"${e.fullName}"`,
        `"${e.department || ""}"`,
        `"${e.designation || ""}"`,
        `"${e.days.mon?.workDisplay || "0h"}"`,
        `"${e.days.tue?.workDisplay || "0h"}"`,
        `"${e.days.wed?.workDisplay || "0h"}"`,
        `"${e.days.thu?.workDisplay || "0h"}"`,
        `"${e.days.fri?.workDisplay || "0h"}"`,
        `"${e.totalWorkDisplay}"`,
        `"${e.totalBreakDisplay}"`,
        `"${e.totalOvertimeDisplay}"`,
        `"${e.daysPresent}"`,
        `"${e.lateCount || 0}"`,
        `"${e.isShortOf40Hours ? `-${e.shortDisplay}` : "Met 40h"}"`
    ]);

    const csvParts = [
        [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n")
    ];

    // Append Late Arrivals Section
    csvParts.push("\r\n\r\n\"--- 1. LATE ARRIVALS THIS WEEK (AFTER 10:00 AM IST) ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Date\",\"Clock-in Time\",\"Late By\"");
    if (report.lateArrivals && report.lateArrivals.length > 0) {
        report.lateArrivals.forEach(l => {
            csvParts.push(`"${l.employeeId}","${l.fullName}","${l.department}","${l.dateFormatted}","${l.clockInTime}","${l.lateDisplay}"`);
        });
    } else {
        csvParts.push("\"All active employees arrived on time this week.\"");
    }

    // Append Short of 40 Hours Section
    csvParts.push("\r\n\r\n\"--- 2. SHORT OF 40 HOURS REQUIREMENT (< 40H) ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Designation\",\"Total Logged\",\"Shortage\",\"% Achieved\"");
    if (report.shortHoursEmployees && report.shortHoursEmployees.length > 0) {
        report.shortHoursEmployees.forEach(s => {
            csvParts.push(`"${s.employeeId}","${s.fullName}","${s.department}","${s.designation}","${s.totalWorkDisplay}","-${s.shortDisplay}","${s.compliancePercentage}%"`);
        });
    } else {
        csvParts.push("\"100% of employees fulfilled the 40-hour requirement this week.\"");
    }

    // Append Short Leaves Section
    csvParts.push("\r\n\r\n\"--- 3. SHORT / PARTIAL LEAVES THIS WEEK ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Date\",\"Timing / Hours\",\"Reason\",\"Status\"");
    if (report.shortLeaves && report.shortLeaves.length > 0) {
        report.shortLeaves.forEach(sl => {
            csvParts.push(`"${sl.employeeId}","${sl.fullName}","${sl.department}","${sl.dateFormatted}","${sl.partialDisplay}","${(sl.reason || "").replace(/"/g, '""')}","${sl.status}"`);
        });
    } else {
        csvParts.push("\"No short or partial leaves recorded this week.\"");
    }

    return csvParts.join("\r\n");
};

/**
 * Generate CSV content for Monthly Report
 */
export const generateMonthlyCsv = (report) => {
    const weekHeaders = report.weeks.map(w => `"${w.label.replace(/"/g, '""')}"`);
    const headers = [
        "Employee ID",
        "Full Name",
        "Department",
        "Designation",
        ...weekHeaders,
        "Total Monthly Hours",
        "Total Breaks",
        "Total Overtime",
        "Late Occurrences",
        "Monthly Shortage"
    ];

    const rows = report.employees.map(e => {
        const weekCols = e.weeks.map(w => `"${w.workDisplay}"`);
        return [
            `"${e.employeeId}"`,
            `"${e.fullName}"`,
            `"${e.department || ""}"`,
            `"${e.designation || ""}"`,
            ...weekCols,
            `"${e.totalWorkDisplay}"`,
            `"${e.totalBreakDisplay}"`,
            `"${e.totalOvertimeDisplay}"`,
            `"${e.lateCount || 0}"`,
            `"${e.isShortOfMonthlyTarget ? `-${e.shortDisplay}` : "Met Target"}"`
        ];
    });

    const csvParts = [
        [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n")
    ];

    // Append Late Arrivals Section
    csvParts.push("\r\n\r\n\"--- 1. LATE ARRIVALS THIS MONTH (AFTER 10:00 AM IST) ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Date\",\"Clock-in Time\",\"Late By\"");
    if (report.lateArrivals && report.lateArrivals.length > 0) {
        report.lateArrivals.forEach(l => {
            csvParts.push(`"${l.employeeId}","${l.fullName}","${l.department}","${l.dateFormatted}","${l.clockInTime}","${l.lateDisplay}"`);
        });
    } else {
        csvParts.push("\"All active employees arrived on time this month.\"");
    }

    // Append Short Hours Section
    csvParts.push("\r\n\r\n\"--- 2. SHORT OF MONTHLY STANDARD HOURS ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Designation\",\"Total Logged\",\"Shortage\",\"% Achieved\"");
    if (report.shortHoursEmployees && report.shortHoursEmployees.length > 0) {
        report.shortHoursEmployees.forEach(s => {
            csvParts.push(`"${s.employeeId}","${s.fullName}","${s.department}","${s.designation}","${s.totalWorkDisplay}","-${s.shortDisplay}","${s.compliancePercentage}%"`);
        });
    } else {
        csvParts.push("\"100% of employees fulfilled the monthly hour requirements.\"");
    }

    // Append Short Leaves Section
    csvParts.push("\r\n\r\n\"--- 3. SHORT / PARTIAL LEAVES THIS MONTH ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Date\",\"Timing / Hours\",\"Reason\",\"Status\"");
    if (report.shortLeaves && report.shortLeaves.length > 0) {
        report.shortLeaves.forEach(sl => {
            csvParts.push(`"${sl.employeeId}","${sl.fullName}","${sl.department}","${sl.dateFormatted}","${sl.partialDisplay}","${(sl.reason || "").replace(/"/g, '""')}","${sl.status}"`);
        });
    } else {
        csvParts.push("\"No short or partial leaves recorded this month.\"");
    }

    return csvParts.join("\r\n");
};

/**
 * Controller: Get Weekly Report JSON
 */
export const getWeeklyReport = async (req, res) => {
    try {
        const { date, department } = req.query;
        const baseDate = date ? new Date(date) : new Date();
        const report = await computeWeeklyData(baseDate, department);

        return res.status(200).json({
            success: true,
            report
        });
    } catch (error) {
        console.error("Error generating weekly report:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to generate weekly report: " + error.message
        });
    }
};

/**
 * Controller: Get Monthly Report JSON
 */
export const getMonthlyReport = async (req, res) => {
    try {
        const now = new Date();
        const year = req.query.year || now.getFullYear();
        const month = req.query.month || (now.getMonth() + 1);
        const { department } = req.query;

        const report = await computeMonthlyData(year, month, department);

        return res.status(200).json({
            success: true,
            report
        });
    } catch (error) {
        console.error("Error generating monthly report:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to generate monthly report: " + error.message
        });
    }
};

/**
 * Controller: Download Weekly CSV directly
 */
export const exportWeeklyReportCsv = async (req, res) => {
    try {
        const { date, department } = req.query;
        const baseDate = date ? new Date(date) : new Date();
        const report = await computeWeeklyData(baseDate, department);
        const csvContent = generateWeeklyCsv(report);

        const filename = `Weekly_Attendance_Report_${report.weekRange.mondayStr}_to_${report.weekRange.fridayStr}.csv`;
        res.setHeader("Content-Type", "text/csv");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(csvContent);
    } catch (error) {
        console.error("Error exporting weekly CSV:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Controller: Download Monthly CSV directly
 */
export const exportMonthlyReportCsv = async (req, res) => {
    try {
        const now = new Date();
        const year = req.query.year || now.getFullYear();
        const month = req.query.month || (now.getMonth() + 1);
        const { department } = req.query;

        const report = await computeMonthlyData(year, month, department);
        const csvContent = generateMonthlyCsv(report);

        const filename = `Monthly_Attendance_Report_${report.monthName.replace(/\s+/g, '_')}.csv`;
        res.setHeader("Content-Type", "text/csv");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(csvContent);
    } catch (error) {
        console.error("Error exporting monthly CSV:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Helper to generate Weekly HTML Email (Clean Executive Summary with Excel Export Card)
 * Note: Raw full employee table is NOT embedded in the email per requirement; Excel spreadsheet is attached!
 */
export const generateWeeklyEmailHtml = (report, filename) => {
    const { weekRange, summary, lateArrivals = [], shortHoursEmployees = [], shortLeaves = [] } = report;
    const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");

    // Top overtime employees if any
    const topOvertime = report.employees
        .filter(e => e.totalOvertimeMinutes > 0)
        .sort((a, b) => b.totalOvertimeMinutes - a.totalOvertimeMinutes)
        .slice(0, 3);

    const overtimeSnippet = topOvertime.length > 0 ? `
        <div style="background-color: #fefce8; border: 1px solid #fef08a; border-radius: 12px; padding: 12px 14px; margin: 8px 14px 12px; box-sizing: border-box;">
            <div style="font-size: 10.5px; font-weight: 800; color: #854d0e; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px;">
                ⚡ Overtime Highlights (Daily &gt; 8 Hours)
            </div>
            ${topOvertime.map(e => `
                <div style="display: flex; justify-content: space-between; font-size: 11.5px; padding: 3px 0; color: #713f12; gap: 8px;">
                    <span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"><strong>${e.fullName}</strong> <span style="opacity: 0.8; font-size: 11px;">(${e.department})</span></span>
                    <span style="font-weight: 800; color: #b45309; white-space: nowrap; flex-shrink: 0;">${e.totalOvertimeDisplay}</span>
                </div>
            `).join("")}
        </div>
    ` : "";

    // 1. Who was late this week & time
    const lateArrivalsHtml = lateArrivals.length > 0 ? `
        <div style="background-color: #fff1f2; border: 1.5px solid #fecdd3; border-radius: 14px; padding: 14px 16px; margin: 10px 14px 14px; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #fecdd3; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #9f1239; text-transform: uppercase; letter-spacing: 0.5px;">
                    ⏰ 1. Late Arrivals This Week (${lateArrivals.length})
                </div>
                <span style="background-color: #ffe4e6; color: #9f1239; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    After 10:00 AM IST
                </span>
            </div>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                <thead>
                    <tr style="color: #881337; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fecdd3;">
                        <th align="left" style="padding: 4px 6px 6px 0; font-weight: 700;">Employee</th>
                        <th align="left" style="padding: 4px 6px 6px; font-weight: 700;">Day</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Clock In</th>
                        <th align="right" style="padding: 4px 0 6px 6px; font-weight: 700;">Late By</th>
                    </tr>
                </thead>
                <tbody>
                    ${lateArrivals.map((l, idx) => `
                        <tr style="border-bottom: ${idx === lateArrivals.length - 1 ? 'none' : '1px dashed #ffe4e6'}; color: #4c0519;">
                            <td style="padding: 6px 6px 6px 0; vertical-align: middle;">
                                <strong>${l.fullName}</strong>
                                <span style="font-size: 10px; color: #9f1239; display: block; opacity: 0.85;">${l.department} · ${l.employeeId}</span>
                            </td>
                            <td style="padding: 6px; vertical-align: middle; white-space: nowrap; font-size: 11px;">
                                ${l.dateFormatted}
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 700; color: #881337;">
                                ${l.clockInTime}
                            </td>
                            <td align="right" style="padding: 6px 0 6px 6px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #e11d48;">
                                ${l.lateDisplay}
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    ` : `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 10px 14px; margin: 10px 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #166534;">
            ✅ <strong>1. Late Arrivals:</strong> Zero late arrivals recorded this week — all team members arrived on time!
        </div>
    `;

    // 2. Who is short of 40 hours this week
    const shortHoursHtml = shortHoursEmployees.length > 0 ? `
        <div style="background-color: #fffbeb; border: 1.5px solid #fde68a; border-radius: 14px; padding: 14px 16px; margin: 0 14px 14px; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #fde68a; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.5px;">
                    ⏳ 2. Short of 40 Hours Requirement (${shortHoursEmployees.length})
                </div>
                <span style="background-color: #fef3c7; color: #92400e; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Standard Target: 40h
                </span>
            </div>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                <thead>
                    <tr style="color: #78350f; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fde68a;">
                        <th align="left" style="padding: 4px 6px 6px 0; font-weight: 700;">Employee</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Logged</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Shortage</th>
                        <th align="right" style="padding: 4px 0 6px 6px; font-weight: 700;">% Achieved</th>
                    </tr>
                </thead>
                <tbody>
                    ${shortHoursEmployees.map((s, idx) => `
                        <tr style="border-bottom: ${idx === shortHoursEmployees.length - 1 ? 'none' : '1px dashed #fef3c7'}; color: #451a03;">
                            <td style="padding: 6px 6px 6px 0; vertical-align: middle;">
                                <strong>${s.fullName}</strong>
                                <span style="font-size: 10px; color: #92400e; display: block; opacity: 0.85;">${s.department} · ${s.employeeId}</span>
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 700; color: #0f172a;">
                                ${s.totalWorkDisplay}
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #b45309;">
                                -${s.shortDisplay}
                            </td>
                            <td align="right" style="padding: 6px 0 6px 6px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: ${s.compliancePercentage < 75 ? '#dc2626' : '#d97706'};">
                                ${s.compliancePercentage}%
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    ` : `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #166534;">
            🎉 <strong>2. 40-Hour Compliance:</strong> 100% of active team members fulfilled or exceeded the 40-hour weekly standard!
        </div>
    `;

    // 3. Who were on short leave this week
    const shortLeavesHtml = shortLeaves.length > 0 ? `
        <div style="background-color: #f0f9ff; border: 1.5px solid #bae6fd; border-radius: 14px; padding: 14px 16px; margin: 0 14px 14px; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #bae6fd; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; letter-spacing: 0.5px;">
                    📋 3. Short / Partial Leaves This Week (${shortLeaves.length})
                </div>
                <span style="background-color: #e0f2fe; color: #0369a1; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Partial Day Leaves
                </span>
            </div>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                <thead>
                    <tr style="color: #075985; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #bae6fd;">
                        <th align="left" style="padding: 4px 6px 6px 0; font-weight: 700;">Employee</th>
                        <th align="left" style="padding: 4px 6px 6px; font-weight: 700;">Date</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Duration</th>
                        <th align="right" style="padding: 4px 0 6px 6px; font-weight: 700;">Reason</th>
                    </tr>
                </thead>
                <tbody>
                    ${shortLeaves.map((sl, idx) => `
                        <tr style="border-bottom: ${idx === shortLeaves.length - 1 ? 'none' : '1px dashed #e0f2fe'}; color: #082f49;">
                            <td style="padding: 6px 6px 6px 0; vertical-align: middle;">
                                <strong>${sl.fullName}</strong>
                                <span style="font-size: 10px; color: #0369a1; display: block; opacity: 0.85;">${sl.department} · ${sl.employeeId}</span>
                            </td>
                            <td style="padding: 6px; vertical-align: middle; white-space: nowrap; font-size: 11px;">
                                ${sl.dateFormatted}
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 700; color: #0284c7;">
                                ${sl.partialDisplay}
                            </td>
                            <td align="right" style="padding: 6px 0 6px 6px; vertical-align: middle; font-size: 11px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                ${sl.reason}
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    ` : `
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #64748b;">
            ℹ️ <strong>3. Short Leaves:</strong> No partial or short leaves recorded this week.
        </div>
    `;

    return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; width: 100%; margin: 0 auto; padding: 12px 6px; background-color: #f1f5f9; color: #1e293b; box-sizing: border-box; -webkit-text-size-adjust: 100%;">
        <div style="background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05); width: 100%; box-sizing: border-box;">
            <!-- Header -->
            <div style="background: linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%); padding: 20px 16px; color: #ffffff; box-sizing: border-box;">
                <div style="display: inline-block; background-color: rgba(255, 255, 255, 0.15); border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 20px; padding: 4px 10px; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
                    Weekly Executive Summary
                </div>
                <h1 style="margin: 0; font-size: 18px; line-height: 1.3; font-weight: 800; letter-spacing: -0.3px; color: #ffffff;">Weekly Work &amp; Attendance Report</h1>
                <p style="margin: 6px 0 0; font-size: 12px; opacity: 0.9; font-weight: 500; color: #ffffff;">
                    Period: <strong>${weekRange.formatted}</strong> (Monday – Friday)
                </p>
            </div>

            <!-- KPI Cards 2x2 Grid for Strict Mobile & Desktop Responsiveness -->
            <div style="padding: 12px 10px 6px; box-sizing: border-box; width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0;">
                    <tr>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Total Hours</div>
                                <div style="font-size: 17px; font-weight: 900; color: #0f172a; margin-top: 3px; word-break: break-word;">${summary.totalWorkDisplay}</div>
                            </div>
                        </td>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Avg / Employee</div>
                                <div style="font-size: 17px; font-weight: 900; color: #2563eb; margin-top: 3px; word-break: break-word;">${summary.avgWorkHours}h</div>
                            </div>
                        </td>
                    </tr>
                    <tr>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #92400e; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Overtime</div>
                                <div style="font-size: 17px; font-weight: 900; color: #b45309; margin-top: 3px; word-break: break-word;">${summary.totalOvertimeDisplay}</div>
                            </div>
                        </td>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Breaks</div>
                                <div style="font-size: 17px; font-weight: 900; color: #475569; margin-top: 3px; word-break: break-word;">${summary.totalBreakDisplay}</div>
                            </div>
                        </td>
                    </tr>
                </table>
            </div>

            ${overtimeSnippet}

            <!-- 1. Late Arrivals Section -->
            ${lateArrivalsHtml}

            <!-- 2. Short of 40 Hours Section -->
            ${shortHoursHtml}

            <!-- 3. Short Leaves Section -->
            ${shortLeavesHtml}

            <!-- Excel Export Card Banner (Requirement: Excel sheet export option on mail) -->
            <div style="padding: 6px 14px 18px; box-sizing: border-box;">
                <div style="background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 18px 14px; text-align: center; box-sizing: border-box;">
                    <div style="font-size: 24px; margin-bottom: 4px;">📊</div>
                    <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #065f46; line-height: 1.3;">
                        Complete Employee Attendance Excel Sheet Attached
                    </h3>
                    <p style="margin: 6px 0 14px; font-size: 12px; color: #047857; line-height: 1.4;">
                        The full employee attendance report (with daily hours, breaks, overtime, late arrival details &amp; short leaves) for <strong>${summary.totalEmployees} active team members</strong> has been compiled into the attached Excel spreadsheet (<strong>${filename}</strong>).
                    </p>

                    <div style="text-align: center;">
                        <a href="${frontendUrl}/reports" style="display: inline-block; background-color: #059669; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 10px; font-size: 12px; font-weight: 800; letter-spacing: 0.3px; box-shadow: 0 4px 6px rgba(5, 150, 105, 0.2); max-width: 100%; box-sizing: border-box;">
                            📥 View &amp; Export Excel in HRMS
                        </a>
                    </div>
                    <div style="font-size: 10.5px; color: #059669; margin-top: 8px; opacity: 0.9;">
                        Note: Management executives are excluded from this report per organization policy.
                    </div>
                </div>
            </div>

            <!-- Footer -->
            <div style="background-color: #f8fafc; padding: 14px 16px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 10.5px; color: #64748b; line-height: 1.4; box-sizing: border-box;">
                Idea-Fueled HRMS Attendance Intelligence Engine · Dispatched every Saturday at 10:00 AM.
            </div>
        </div>
    </div>
    `;
};

/**
 * Helper to generate Monthly HTML Email (Clean Executive Summary with Excel Export Card)
 */
export const generateMonthlyEmailHtml = (report, filename) => {
    const { monthName, summary, lateArrivals = [], shortHoursEmployees = [], shortLeaves = [] } = report;
    const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");

    // 1. Monthly Late Arrivals
    const lateArrivalsHtml = lateArrivals.length > 0 ? `
        <div style="background-color: #fff1f2; border: 1.5px solid #fecdd3; border-radius: 14px; padding: 14px 16px; margin: 10px 14px 14px; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #fecdd3; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #9f1239; text-transform: uppercase; letter-spacing: 0.5px;">
                    ⏰ 1. Late Arrivals This Month (${lateArrivals.length})
                </div>
                <span style="background-color: #ffe4e6; color: #9f1239; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    After 10:00 AM IST
                </span>
            </div>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                <thead>
                    <tr style="color: #881337; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fecdd3;">
                        <th align="left" style="padding: 4px 6px 6px 0; font-weight: 700;">Employee</th>
                        <th align="left" style="padding: 4px 6px 6px; font-weight: 700;">Date</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Clock In</th>
                        <th align="right" style="padding: 4px 0 6px 6px; font-weight: 700;">Late By</th>
                    </tr>
                </thead>
                <tbody>
                    ${lateArrivals.slice(0, 10).map((l, idx) => `
                        <tr style="border-bottom: ${idx === Math.min(lateArrivals.length, 10) - 1 ? 'none' : '1px dashed #ffe4e6'}; color: #4c0519;">
                            <td style="padding: 6px 6px 6px 0; vertical-align: middle;">
                                <strong>${l.fullName}</strong>
                                <span style="font-size: 10px; color: #9f1239; display: block; opacity: 0.85;">${l.department} · ${l.employeeId}</span>
                            </td>
                            <td style="padding: 6px; vertical-align: middle; white-space: nowrap; font-size: 11px;">
                                ${l.dateFormatted}
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 700; color: #881337;">
                                ${l.clockInTime}
                            </td>
                            <td align="right" style="padding: 6px 0 6px 6px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #e11d48;">
                                ${l.lateDisplay}
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
            ${lateArrivals.length > 10 ? `
                <div style="font-size: 10.5px; color: #9f1239; text-align: center; margin-top: 8px; font-weight: 700;">
                    + ${lateArrivals.length - 10} more entries in attached Excel spreadsheet
                </div>
            ` : ""}
        </div>
    ` : `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 10px 14px; margin: 10px 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #166534;">
            ✅ <strong>1. Late Arrivals:</strong> Zero late arrivals recorded this month!
        </div>
    `;

    // 2. Monthly Short Hours
    const shortHoursHtml = shortHoursEmployees.length > 0 ? `
        <div style="background-color: #fffbeb; border: 1.5px solid #fde68a; border-radius: 14px; padding: 14px 16px; margin: 0 14px 14px; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #fde68a; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.5px;">
                    ⏳ 2. Short of Monthly Target Hours (${shortHoursEmployees.length})
                </div>
                <span style="background-color: #fef3c7; color: #92400e; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Monthly Expectation
                </span>
            </div>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                <thead>
                    <tr style="color: #78350f; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fde68a;">
                        <th align="left" style="padding: 4px 6px 6px 0; font-weight: 700;">Employee</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Logged</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Shortage</th>
                        <th align="right" style="padding: 4px 0 6px 6px; font-weight: 700;">% Achieved</th>
                    </tr>
                </thead>
                <tbody>
                    ${shortHoursEmployees.slice(0, 10).map((s, idx) => `
                        <tr style="border-bottom: ${idx === Math.min(shortHoursEmployees.length, 10) - 1 ? 'none' : '1px dashed #fef3c7'}; color: #451a03;">
                            <td style="padding: 6px 6px 6px 0; vertical-align: middle;">
                                <strong>${s.fullName}</strong>
                                <span style="font-size: 10px; color: #92400e; display: block; opacity: 0.85;">${s.department} · ${s.employeeId}</span>
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 700; color: #0f172a;">
                                ${s.totalWorkDisplay}
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #b45309;">
                                -${s.shortDisplay}
                            </td>
                            <td align="right" style="padding: 6px 0 6px 6px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: ${s.compliancePercentage < 75 ? '#dc2626' : '#d97706'};">
                                ${s.compliancePercentage}%
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
            ${shortHoursEmployees.length > 10 ? `
                <div style="font-size: 10.5px; color: #92400e; text-align: center; margin-top: 8px; font-weight: 700;">
                    + ${shortHoursEmployees.length - 10} more entries in attached Excel spreadsheet
                </div>
            ` : ""}
        </div>
    ` : `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #166534;">
            🎉 <strong>2. Monthly Compliance:</strong> 100% of active team members met or exceeded their monthly work hours!
        </div>
    `;

    // 3. Monthly Short Leaves
    const shortLeavesHtml = shortLeaves.length > 0 ? `
        <div style="background-color: #f0f9ff; border: 1.5px solid #bae6fd; border-radius: 14px; padding: 14px 16px; margin: 0 14px 14px; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #bae6fd; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; letter-spacing: 0.5px;">
                    📋 3. Short / Partial Leaves This Month (${shortLeaves.length})
                </div>
                <span style="background-color: #e0f2fe; color: #0369a1; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Partial Day Requests
                </span>
            </div>
            <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                <thead>
                    <tr style="color: #075985; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #bae6fd;">
                        <th align="left" style="padding: 4px 6px 6px 0; font-weight: 700;">Employee</th>
                        <th align="left" style="padding: 4px 6px 6px; font-weight: 700;">Date</th>
                        <th align="center" style="padding: 4px 6px 6px; font-weight: 700;">Duration</th>
                        <th align="right" style="padding: 4px 0 6px 6px; font-weight: 700;">Reason</th>
                    </tr>
                </thead>
                <tbody>
                    ${shortLeaves.slice(0, 10).map((sl, idx) => `
                        <tr style="border-bottom: ${idx === Math.min(shortLeaves.length, 10) - 1 ? 'none' : '1px dashed #e0f2fe'}; color: #082f49;">
                            <td style="padding: 6px 6px 6px 0; vertical-align: middle;">
                                <strong>${sl.fullName}</strong>
                                <span style="font-size: 10px; color: #0369a1; display: block; opacity: 0.85;">${sl.department} · ${sl.employeeId}</span>
                            </td>
                            <td style="padding: 6px; vertical-align: middle; white-space: nowrap; font-size: 11px;">
                                ${sl.dateFormatted}
                            </td>
                            <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 700; color: #0284c7;">
                                ${sl.partialDisplay}
                            </td>
                            <td align="right" style="padding: 6px 0 6px 6px; vertical-align: middle; font-size: 11px; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                ${sl.reason}
                            </td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
            ${shortLeaves.length > 10 ? `
                <div style="font-size: 10.5px; color: #0369a1; text-align: center; margin-top: 8px; font-weight: 700;">
                    + ${shortLeaves.length - 10} more entries in attached Excel spreadsheet
                </div>
            ` : ""}
        </div>
    ` : `
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #64748b;">
            ℹ️ <strong>3. Short Leaves:</strong> No partial or short leaves recorded this month.
        </div>
    `;

    return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; width: 100%; margin: 0 auto; padding: 12px 6px; background-color: #f1f5f9; color: #1e293b; box-sizing: border-box; -webkit-text-size-adjust: 100%;">
        <div style="background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 15px rgba(0, 0, 0, 0.05); width: 100%; box-sizing: border-box;">
            <!-- Header -->
            <div style="background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%); padding: 20px 16px; color: #ffffff; box-sizing: border-box;">
                <div style="display: inline-block; background-color: rgba(255, 255, 255, 0.15); border: 1px solid rgba(255, 255, 255, 0.2); border-radius: 20px; padding: 4px 10px; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
                    Monthly Executive Summary
                </div>
                <h1 style="margin: 0; font-size: 18px; line-height: 1.3; font-weight: 800; letter-spacing: -0.3px; color: #ffffff;">Monthly Work &amp; Attendance Report</h1>
                <p style="margin: 6px 0 0; font-size: 12px; opacity: 0.9; font-weight: 500; color: #ffffff;">
                    Month: <strong>${monthName}</strong> (Week-by-Week Breakdown)
                </p>
            </div>

            <!-- KPI Cards 2x2 Grid for Strict Mobile & Desktop Responsiveness -->
            <div style="padding: 12px 10px 6px; box-sizing: border-box; width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0;">
                    <tr>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Total Hours</div>
                                <div style="font-size: 17px; font-weight: 900; color: #0f172a; margin-top: 3px; word-break: break-word;">${summary.totalWorkDisplay}</div>
                            </div>
                        </td>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Avg / Employee</div>
                                <div style="font-size: 17px; font-weight: 900; color: #2563eb; margin-top: 3px; word-break: break-word;">${summary.avgWorkHours}h</div>
                            </div>
                        </td>
                    </tr>
                    <tr>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #fef3c7; border: 1px solid #fde68a; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #92400e; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Overtime</div>
                                <div style="font-size: 17px; font-weight: 900; color: #b45309; margin-top: 3px; word-break: break-word;">${summary.totalOvertimeDisplay}</div>
                            </div>
                        </td>
                        <td width="50%" style="padding: 4px; vertical-align: top; box-sizing: border-box;">
                            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #64748b; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Breaks</div>
                                <div style="font-size: 17px; font-weight: 900; color: #475569; margin-top: 3px; word-break: break-word;">${summary.totalBreakDisplay}</div>
                            </div>
                        </td>
                    </tr>
                </table>
            </div>

            <!-- 1. Late Arrivals Section -->
            ${lateArrivalsHtml}

            <!-- 2. Short Hours Section -->
            ${shortHoursHtml}

            <!-- 3. Short Leaves Section -->
            ${shortLeavesHtml}

            <!-- Excel Export Card Banner -->
            <div style="padding: 6px 14px 18px; box-sizing: border-box;">
                <div style="background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 18px 14px; text-align: center; box-sizing: border-box;">
                    <div style="font-size: 24px; margin-bottom: 4px;">📊</div>
                    <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #065f46; line-height: 1.3;">
                        Complete Monthly Attendance Excel Sheet Attached
                    </h3>
                    <p style="margin: 6px 0 14px; font-size: 12px; color: #047857; line-height: 1.4;">
                        The full month week-by-week attendance report for <strong>${summary.totalEmployees} active team members</strong> has been compiled into the attached Excel spreadsheet (<strong>${filename}</strong>).
                    </p>

                    <div style="text-align: center;">
                        <a href="${frontendUrl}/reports" style="display: inline-block; background-color: #059669; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 10px; font-size: 12px; font-weight: 800; letter-spacing: 0.3px; box-shadow: 0 4px 6px rgba(5, 150, 105, 0.2); max-width: 100%; box-sizing: border-box;">
                            📥 View &amp; Export Excel in HRMS
                        </a>
                    </div>
                </div>
            </div>

            <!-- Footer -->
            <div style="background-color: #f8fafc; padding: 14px 16px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 10.5px; color: #64748b; line-height: 1.4; box-sizing: border-box;">
                Idea-Fueled HRMS Attendance Intelligence Engine · Dispatched on 1st of every month at 10:00 AM.
            </div>
        </div>
    </div>
    `;
};

/**
 * Dispatch Report Email to Global Admins (via SMTP and in-app Mailbox with CSV attachment)
 */
export const dispatchReportToGlobalAdmins = async ({ subject, htmlBody, snippet, reportType, csvContent, filename }) => {
    // Explicit recipients specified by organization: anirudh.joshi@ideafueled.com & rishabh.loomba@ideafueled.com
    const targetEmails = [
        "anirudh.joshi@ideafueled.com",
        "rishabh.loomba@ideafueled.com",
        "rishabhloomba860@gmail.com"
    ];

    const recipients = await User.find({
        email: { $in: targetEmails.map(e => new RegExp(`^${e}$`, "i")) }
    }).select("_id email fullName firstName lastName").lean();

    // Prepare list of emails for external SMTP dispatch
    const adminEmails = [];
    targetEmails.forEach(target => {
        const found = recipients.find(r => r.email && r.email.toLowerCase() === target.toLowerCase());
        const emailToAdd = found ? found.email : target;
        if (!adminEmails.includes(emailToAdd)) {
            adminEmails.push(emailToAdd);
        }
    });

    if (adminEmails.length === 0) {
        console.warn("No recipients found to send report email.");
        return { count: 0, recipients: [] };
    }

    // 1. External SMTP Email Dispatch with CSV attachment
    try {
        await dispatchExternalEmail({
            to: adminEmails,
            subject,
            body: htmlBody,
            attachments: [
                {
                    name: filename,
                    filename,
                    content: csvContent,
                    type: "text/csv"
                }
            ]
        });
    } catch (smtpErr) {
        console.error("External email dispatch error:", smtpErr.message);
    }

    // 2. Deliver into in-app Mailbox / Inbox for each recipient
    const dataUrl = `data:text/csv;charset=utf-8;base64,${Buffer.from(csvContent).toString("base64")}`;
    const fileSize = Buffer.byteLength(csvContent, "utf8");

    for (const recipient of recipients) {
        try {
            await Email.create({
                senderEmail: "system@ideafueled.com",
                senderName: "HRMS Attendance Engine",
                senderRole: "global_admin",
                subject,
                body: htmlBody,
                snippet: snippet || subject,
                recipients: [
                    {
                        user: recipient._id,
                        email: recipient.email,
                        name: recipient.fullName || `${recipient.firstName || ""} ${recipient.lastName || ""}`.trim() || "Recipient"
                    }
                ],
                userStates: [
                    {
                        user: recipient._id,
                        email: recipient.email,
                        folder: "inbox",
                        isRead: false
                    }
                ],
                labels: ["Reports", reportType === "monthly" ? "Monthly Report" : "Weekly Report"],
                attachments: [
                    {
                        name: filename,
                        url: dataUrl,
                        size: fileSize,
                        type: "text/csv"
                    }
                ]
            });
        } catch (dbErr) {
            console.error(`Failed to deliver report email into mailbox for ${recipient.email}:`, dbErr.message);
        }
    }

    return { count: adminEmails.length, recipients: adminEmails };
};

/**
 * Controller: Manually trigger Weekly Report Email
 */
export const sendWeeklyReportEmail = async (req, res) => {
    try {
        const { date, department } = req.body;
        const baseDate = date ? new Date(date) : new Date();
        const report = await computeWeeklyData(baseDate, department);

        const filename = `Weekly_Attendance_Report_${report.weekRange.mondayStr}_to_${report.weekRange.fridayStr}.csv`;
        const csvContent = generateWeeklyCsv(report);
        const subject = `Weekly Work & Attendance Report (${report.weekRange.formatted})`;
        const htmlBody = generateWeeklyEmailHtml(report, filename);
        const snippet = `Weekly report for ${report.weekRange.formatted}: Total Work ${report.summary.totalWorkDisplay}, Overtime ${report.summary.totalOvertimeDisplay}, ${report.summary.lateArrivalsCount || 0} Late, ${report.summary.shortHoursCount || 0} Short of 40h, ${report.summary.shortLeavesCount || 0} Short Leaves. Excel sheet attached.`;

        const result = await dispatchReportToGlobalAdmins({
            subject,
            htmlBody,
            snippet,
            reportType: "weekly",
            csvContent,
            filename
        });

        return res.status(200).json({
            success: true,
            message: `Weekly report successfully emailed with Excel attachment to ${result.count} Global Admin(s).`,
            recipients: result.recipients
        });
    } catch (error) {
        console.error("Error sending weekly report email:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to send weekly report email: " + error.message
        });
    }
};

/**
 * Controller: Manually trigger Monthly Report Email
 */
export const sendMonthlyReportEmail = async (req, res) => {
    try {
        const now = new Date();
        const year = req.body.year || now.getFullYear();
        const month = req.body.month || (now.getMonth() + 1);
        const { department } = req.body;

        const report = await computeMonthlyData(year, month, department);

        const filename = `Monthly_Attendance_Report_${report.monthName.replace(/\s+/g, '_')}.csv`;
        const csvContent = generateMonthlyCsv(report);
        const subject = `Monthly Work & Attendance Summary (${report.monthName})`;
        const htmlBody = generateMonthlyEmailHtml(report, filename);
        const snippet = `Monthly summary for ${report.monthName}: Total Work ${report.summary.totalWorkDisplay}, Overtime ${report.summary.totalOvertimeDisplay}, ${report.summary.lateArrivalsCount || 0} Late, ${report.summary.shortHoursCount || 0} Short of Target, ${report.summary.shortLeavesCount || 0} Short Leaves. Excel sheet attached.`;

        const result = await dispatchReportToGlobalAdmins({
            subject,
            htmlBody,
            snippet,
            reportType: "monthly",
            csvContent,
            filename
        });

        return res.status(200).json({
            success: true,
            message: `Monthly report successfully emailed with Excel attachment to ${result.count} Global Admin(s).`,
            recipients: result.recipients
        });
    } catch (error) {
        console.error("Error sending monthly report email:", error);
        return res.status(500).json({
            success: false,
            message: "Failed to send monthly report email: " + error.message
        });
    }
};
