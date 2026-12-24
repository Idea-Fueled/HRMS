import Attendance from "../../models/attendance/attendance.model.js";
import User from "../../models/users/user.model.js";
import Leave from "../../models/leaves/leave.model.js";
import Email from "../../models/emails/email.model.js";
import { dispatchExternalEmail } from "../../services/email.service.js";
import * as XLSX from "xlsx";
import { preloadEmployeeShiftMap, parseTimeToMinutes, normalizeAndHealAttendanceRecord } from "../../utils/shiftHelper.js";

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
 * Human readable leave types
 */
export const formatLeaveType = (type = "") => {
    switch ((type || "").toLowerCase()) {
        case "casual_leave": return "Casual Leave";
        case "sick_leave": return "Sick Leave";
        case "earned_leave": return "Earned Leave";
        case "unpaid_leave": return "Unpaid Leave";
        case "partial_leave": return "Short / Partial Leave";
        case "comp_off":
        case "comp_off_leave": return "Comp Off";
        default: return type.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());
    }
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

    // Query attendance records and employee shifts for this Mon-Fri window
    const [rawAttendanceRecords, weeklyLeavesDocs, { userShiftMap, defaultShift }] = await Promise.all([
        Attendance.find({
            date: { $gte: monday, $lte: friday }
        }).lean(),
        Leave.find({
            status: { $in: ["approved", "manager_approved"] },
            leaveType: { $ne: "wfh" },
            startDate: { $lte: friday },
            endDate: { $gte: monday }
        }).populate("employeeId", "employeeId fullName firstName lastName department designation role email").lean(),
        preloadEmployeeShiftMap()
    ]);

    const attendanceRecords = rawAttendanceRecords.map(rec => {
        const shift = userShiftMap.get(rec.employeeId?.toString()) || defaultShift;
        return normalizeAndHealAttendanceRecord(rec, shift).record;
    });

    const weeklyLeaves = weeklyLeavesDocs
        .filter(l => l.employeeId && !isManagementUser(l.employeeId))
        .map(l => {
            const emp = l.employeeId;
            const sDate = new Date(l.startDate);
            const eDate = new Date(l.endDate);
            const sFormatted = sDate.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });
            const eFormatted = eDate.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });

            let dateDisplay = sFormatted === eFormatted ? sFormatted : `${sFormatted} - ${eFormatted}`;
            if (l.leaveType === "partial_leave") {
                const partTime = l.partialMinutes ? formatMinutesToHoursMins(l.partialMinutes) : (l.partialTiming || "Partial Day");
                dateDisplay += ` (${partTime})`;
            } else {
                dateDisplay += ` (${l.totalDays || 1} day${(l.totalDays || 1) > 1 ? "s" : ""})`;
            }

            return {
                _id: l._id,
                employeeId: emp.employeeId || "N/A",
                fullName: emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || "Employee",
                department: emp.department || "General",
                leaveType: formatLeaveType(l.leaveType),
                rawLeaveType: l.leaveType,
                dateDisplay,
                startDate: sDate,
                endDate: eDate,
                totalDays: l.totalDays || 1,
                reason: l.reason || "Leave",
                status: l.status === "manager_approved" ? "Manager Approved" : "Approved"
            };
        })
        .sort((a, b) => new Date(a.startDate) - new Date(b.startDate));

    // Backwards compatibility for partial leaves
    const shortLeaves = weeklyLeaves.filter(l => l.rawLeaveType === "partial_leave");

    // Build quick lookup for employee leaves by date: key = `${empIdStr}_${day.dateStr}`
    const empDateLeaveMap = new Map();
    for (const l of weeklyLeavesDocs) {
        if (!l.employeeId) continue;
        const empId = (l.employeeId._id || l.employeeId).toString();
        const s = new Date(l.startDate);
        const e = new Date(l.endDate);

        days.forEach(day => {
            const dStart = new Date(day.date);
            dStart.setHours(0, 0, 0, 0);
            const dEnd = new Date(day.date);
            dEnd.setHours(23, 59, 59, 999);

            if (s <= dEnd && e >= dStart) {
                const key = `${empId}_${day.dateStr}`;
                if (!empDateLeaveMap.has(key)) {
                    empDateLeaveMap.set(key, []);
                }
                empDateLeaveMap.get(key).push(l);
            }
        });
    }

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

            // Check if employee has partial leave or any approved leave on this day
            const dayLeaves = empDateLeaveMap.get(`${empIdStr}_${day.dateStr}`) || [];
            const hasPartialLeave = dayLeaves.some(l => l.leaveType === "partial_leave");
            const hasAnyLeave = dayLeaves.length > 0;

            // Check if employee arrived late (strictly after 10:00 AM IST = 600 minutes)
            // Policy: Employees with approved partial leave (or full day leave) on this day are NOT marked as late!
            // They are properly reported in the Leaves table instead.
            let isLate = false;
            let lateDiff = 0;
            let lateDisplay = "";
            let clockInTimeStr = "";

            if (att && att.firstClockIn && !isPrashant && !isSales && !hasPartialLeave && !hasAnyLeave) {
                const istParts = new Intl.DateTimeFormat("en-US", {
                    timeZone: "Asia/Kolkata",
                    hour: "numeric",
                    minute: "numeric",
                    hour12: false
                }).formatToParts(new Date(att.firstClockIn));
                const istHour = Number(istParts.find(p => p.type === "hour")?.value || 0);
                const istMin = Number(istParts.find(p => p.type === "minute")?.value || 0);
                const totalClockInMins = istHour * 60 + istMin;

                const assignedShift = userShiftMap.get(emp._id.toString()) || defaultShift;
                const shiftStartMins = parseTimeToMinutes(assignedShift?.startTime);

                // For General / Day shift (07:00 AM - 12:00 PM) or unassigned: late cutoff is 10:00 AM (600 mins)
                // For other shifts (e.g. Night shift 07:00 PM, Evening shift 05:00 PM, Early morning 03:00 AM):
                // late cutoff is shift start + 90 mins (or e.g. 08:30 PM for Night shift)
                let lateCutoff = 10 * 60; // 600 mins default
                let shiftStartRef = 510;
                if (shiftStartMins !== null && (shiftStartMins < 420 || shiftStartMins > 720)) {
                    shiftStartRef = shiftStartMins;
                    lateCutoff = (shiftStartMins + 90) % 1440;
                }

                let isEmpLate = false;
                if (lateCutoff > shiftStartRef) {
                    if (totalClockInMins > lateCutoff) {
                        isEmpLate = true;
                        lateDiff = totalClockInMins - lateCutoff;
                    }
                } else {
                    if (totalClockInMins > lateCutoff && totalClockInMins < shiftStartRef) {
                        isEmpLate = true;
                        lateDiff = totalClockInMins >= lateCutoff ? (totalClockInMins - lateCutoff) : (totalClockInMins + 1440 - lateCutoff);
                    }
                }

                if (isEmpLate) {
                    isLate = true;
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
                clockInTime: clockInTimeStr,
                hasPartialLeave,
                hasLeave: hasAnyLeave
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

    // 1. Late Arrivals Mon-Fri Grid Table Data (Employees who were late at least once)
    const lateGridEmployees = employeeRows
        .filter(e => (e.lateCount || 0) > 0)
        .map(e => {
            const monLate = e.days.mon?.isLate ? e.days.mon.lateDisplay : "-";
            const tueLate = e.days.tue?.isLate ? e.days.tue.lateDisplay : "-";
            const wedLate = e.days.wed?.isLate ? e.days.wed.lateDisplay : "-";
            const thuLate = e.days.thu?.isLate ? e.days.thu.lateDisplay : "-";
            const friLate = e.days.fri?.isLate ? e.days.fri.lateDisplay : "-";

            let totalLateMins = 0;
            days.forEach(d => {
                if (e.days[d.key]?.isLate) {
                    totalLateMins += (e.days[d.key].lateMinutes || 0);
                }
            });

            return {
                employeeId: e.employeeId,
                fullName: e.fullName,
                department: e.department || "General",
                designation: e.designation || "",
                mon: monLate,
                tue: tueLate,
                wed: wedLate,
                thu: thuLate,
                fri: friLate,
                lateDaysCount: e.lateCount,
                totalLateMinutes: totalLateMins,
                totalLateDisplay: formatMinutesToHoursMins(totalLateMins)
            };
        })
        .sort((a, b) => b.totalLateMinutes - a.totalLateMinutes);

    // 2. Employees short of 40 hours, ordered lowest work hours first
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

    // 3. Excess Break (> 1 Hour = 60 Mins) Grid Table Data
    const excessBreakEmployees = employeeRows
        .filter(e => {
            return days.some(d => (e.days[d.key]?.breakMinutes || 0) > 60);
        })
        .map(e => {
            const monBreak = (e.days.mon?.breakMinutes || 0) > 60 ? e.days.mon.breakDisplay : "-";
            const tueBreak = (e.days.tue?.breakMinutes || 0) > 60 ? e.days.tue.breakDisplay : "-";
            const wedBreak = (e.days.wed?.breakMinutes || 0) > 60 ? e.days.wed.breakDisplay : "-";
            const thuBreak = (e.days.thu?.breakMinutes || 0) > 60 ? e.days.thu.breakDisplay : "-";
            const friBreak = (e.days.fri?.breakMinutes || 0) > 60 ? e.days.fri.breakDisplay : "-";

            return {
                employeeId: e.employeeId,
                fullName: e.fullName,
                department: e.department || "General",
                designation: e.designation || "",
                mon: monBreak,
                tue: tueBreak,
                wed: wedBreak,
                thu: thuBreak,
                fri: friBreak,
                totalBreakMinutes: e.totalBreakMinutes,
                totalBreakDisplay: e.totalBreakDisplay
            };
        })
        .sort((a, b) => b.totalBreakMinutes - a.totalBreakMinutes);

    // 4. Top 5 Overtime Contributors Grid Table Data
    const topOvertimeEmployees = employeeRows
        .filter(e => (e.totalOvertimeMinutes || 0) > 0)
        .sort((a, b) => b.totalOvertimeMinutes - a.totalOvertimeMinutes)
        .slice(0, 5)
        .map((e, idx) => {
            const monOT = (e.days.mon?.overtimeMinutes || 0) > 0 ? e.days.mon.overtimeDisplay : "-";
            const tueOT = (e.days.tue?.overtimeMinutes || 0) > 0 ? e.days.tue.overtimeDisplay : "-";
            const wedOT = (e.days.wed?.overtimeMinutes || 0) > 0 ? e.days.wed.overtimeDisplay : "-";
            const thuOT = (e.days.thu?.overtimeMinutes || 0) > 0 ? e.days.thu.overtimeDisplay : "-";
            const friOT = (e.days.fri?.overtimeMinutes || 0) > 0 ? e.days.fri.overtimeDisplay : "-";

            return {
                rank: idx + 1,
                employeeId: e.employeeId,
                fullName: e.fullName,
                department: e.department || "General",
                designation: e.designation || "",
                mon: monOT,
                tue: tueOT,
                wed: wedOT,
                thu: thuOT,
                fri: friOT,
                totalOvertimeMinutes: e.totalOvertimeMinutes,
                totalOvertimeDisplay: e.totalOvertimeDisplay
            };
        });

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
        lateGridEmployees,
        shortHoursEmployees,
        excessBreakEmployees,
        topOvertimeEmployees,
        weeklyLeaves,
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
            lateArrivalsCount: lateGridEmployees.length,
            shortHoursCount: shortHoursEmployees.length,
            excessBreakCount: excessBreakEmployees.length,
            topOvertimeCount: topOvertimeEmployees.length,
            leavesCount: weeklyLeaves.length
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

    // Query all approved leaves for the month for late arrivals exclusion (excluding WFH)
    const monthlyLeavesDocs = await Leave.find({
        status: { $in: ["approved", "manager_approved"] },
        leaveType: { $ne: "wfh" },
        startDate: { $lte: lastDay },
        endDate: { $gte: firstDay }
    }).lean();

    const monthlyEmpLeavesMap = new Map();
    for (const l of monthlyLeavesDocs) {
        if (!l.employeeId) continue;
        const empId = l.employeeId.toString();
        const s = new Date(l.startDate);
        const e = new Date(l.endDate);

        let cur = new Date(s);
        while (cur <= e) {
            const curDateStr = cur.toISOString().split("T")[0];
            const key = `${empId}_${curDateStr}`;
            if (!monthlyEmpLeavesMap.has(key)) {
                monthlyEmpLeavesMap.set(key, []);
            }
            monthlyEmpLeavesMap.get(key).push(l);
            cur.setDate(cur.getDate() + 1);
        }
    }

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

    const [rawAttendanceRecords, { userShiftMap, defaultShift }] = await Promise.all([
        Attendance.find({
            date: { $gte: firstDay, $lte: lastDay }
        }).lean(),
        preloadEmployeeShiftMap()
    ]);

    const attendanceRecords = rawAttendanceRecords.map(rec => {
        const shift = userShiftMap.get(rec.employeeId?.toString()) || defaultShift;
        return normalizeAndHealAttendanceRecord(rec, shift).record;
    });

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
            const recDate = new Date(rec.date);
            const recDateStr = recDate.toISOString().split("T")[0];
            const dayLeaves = monthlyEmpLeavesMap.get(`${empIdStr}_${recDateStr}`) || [];
            const hasPartialLeave = dayLeaves.some(l => l.leaveType === "partial_leave");
            const hasAnyLeave = dayLeaves.length > 0;

            if (rec.firstClockIn && !isPrashant && !isSales && !hasPartialLeave && !hasAnyLeave) {
                const istParts = new Intl.DateTimeFormat("en-US", {
                    timeZone: "Asia/Kolkata",
                    hour: "numeric",
                    minute: "numeric",
                    hour12: false
                }).formatToParts(new Date(rec.firstClockIn));
                const istHour = Number(istParts.find(p => p.type === "hour")?.value || 0);
                const istMin = Number(istParts.find(p => p.type === "minute")?.value || 0);
                const totalClockInMins = istHour * 60 + istMin;

                const assignedShift = userShiftMap.get(emp._id.toString()) || defaultShift;
                const shiftStartMins = parseTimeToMinutes(assignedShift?.startTime);

                let lateCutoff = 10 * 60; // 600 mins default
                let shiftStartRef = 510;
                if (shiftStartMins !== null && (shiftStartMins < 420 || shiftStartMins > 720)) {
                    shiftStartRef = shiftStartMins;
                    lateCutoff = (shiftStartMins + 90) % 1440;
                }

                let isEmpLate = false;
                let lateDiff = 0;
                if (lateCutoff > shiftStartRef) {
                    if (totalClockInMins > lateCutoff) {
                        isEmpLate = true;
                        lateDiff = totalClockInMins - lateCutoff;
                    }
                } else {
                    if (totalClockInMins > lateCutoff && totalClockInMins < shiftStartRef) {
                        isEmpLate = true;
                        lateDiff = totalClockInMins >= lateCutoff ? (totalClockInMins - lateCutoff) : (totalClockInMins + 1440 - lateCutoff);
                    }
                }

                if (isEmpLate) {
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
 * Generate Multi-Tab XLSX Buffer for Weekly Report
 * Tab 1: Weekly Attendance
 * Tab 2: Late Arrivals (Mon-Fri Grid)
 * Tab 3: Short of 40 Hours
 * Tab 4: Excess Break (>1h)
 * Tab 5: Top Overtime (Mon-Fri Grid)
 * Tab 6: Leaves This Week
 */
export const generateWeeklyXlsx = (report) => {
    const wb = XLSX.utils.book_new();

    // Tab 1: Weekly Attendance
    const mainHeaders = [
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
    const mainRows = (report.employees || []).map(e => [
        e.employeeId || "",
        e.fullName || "",
        e.department || "",
        e.designation || "",
        e.days?.mon?.workDisplay || "0h",
        e.days?.tue?.workDisplay || "0h",
        e.days?.wed?.workDisplay || "0h",
        e.days?.thu?.workDisplay || "0h",
        e.days?.fri?.workDisplay || "0h",
        e.totalWorkDisplay || "0h",
        e.totalBreakDisplay || "0h",
        e.totalOvertimeDisplay || "0h",
        e.daysPresent || 0,
        e.lateCount || 0,
        e.isShortOf40Hours ? `-${e.shortDisplay}` : "Met 40h"
    ]);
    const wsMain = XLSX.utils.aoa_to_sheet([mainHeaders, ...mainRows]);
    XLSX.utils.book_append_sheet(wb, wsMain, "Weekly Attendance");

    // Tab 2: Late Arrivals (Mon-Fri Grid)
    const lateHeaders = [
        "Employee ID",
        "Full Name",
        "Department",
        "Designation",
        "Mon Late",
        "Tue Late",
        "Wed Late",
        "Thu Late",
        "Fri Late",
        "Late Days",
        "Total Late Duration"
    ];
    const lateRows = (report.lateGridEmployees || []).map(l => [
        l.employeeId || "",
        l.fullName || "",
        l.department || "",
        l.designation || "",
        l.mon || "-",
        l.tue || "-",
        l.wed || "-",
        l.thu || "-",
        l.fri || "-",
        l.lateDaysCount || 0,
        l.totalLateDisplay || "-"
    ]);
    const wsLate = XLSX.utils.aoa_to_sheet([lateHeaders, ...lateRows]);
    XLSX.utils.book_append_sheet(wb, wsLate, "Late Arrivals");

    // Tab 3: Short of 40 Hours
    const shortHeaders = [
        "Employee ID",
        "Full Name",
        "Department",
        "Designation",
        "Total Logged",
        "Shortage",
        "% Achieved",
        "Days Present"
    ];
    const shortRows = (report.shortHoursEmployees || []).map(s => [
        s.employeeId || "",
        s.fullName || "",
        s.department || "",
        s.designation || "",
        s.totalWorkDisplay || "0h",
        `-${s.shortDisplay}`,
        `${s.compliancePercentage}%`,
        s.daysPresent || 0
    ]);
    const wsShort = XLSX.utils.aoa_to_sheet([shortHeaders, ...shortRows]);
    XLSX.utils.book_append_sheet(wb, wsShort, "Short of 40 Hours");

    // Tab 4: Excess Break (>1h)
    const breakHeaders = [
        "Employee ID",
        "Full Name",
        "Department",
        "Designation",
        "Mon Break (>1h)",
        "Tue Break (>1h)",
        "Wed Break (>1h)",
        "Thu Break (>1h)",
        "Fri Break (>1h)",
        "Total Weekly Break"
    ];
    const breakRows = (report.excessBreakEmployees || []).map(b => [
        b.employeeId || "",
        b.fullName || "",
        b.department || "",
        b.designation || "",
        b.mon || "-",
        b.tue || "-",
        b.wed || "-",
        b.thu || "-",
        b.fri || "-",
        b.totalBreakDisplay || "0h"
    ]);
    const wsBreak = XLSX.utils.aoa_to_sheet([breakHeaders, ...breakRows]);
    XLSX.utils.book_append_sheet(wb, wsBreak, "Excess Break (>1h)");

    // Tab 5: Top Overtime (Top 5 Contributors)
    const otHeaders = [
        "Rank",
        "Employee ID",
        "Full Name",
        "Department",
        "Designation",
        "Mon OT",
        "Tue OT",
        "Wed OT",
        "Thu OT",
        "Fri OT",
        "Total Overtime"
    ];
    const otRows = (report.topOvertimeEmployees || []).map(o => [
        o.rank,
        o.employeeId || "",
        o.fullName || "",
        o.department || "",
        o.designation || "",
        o.mon || "-",
        o.tue || "-",
        o.wed || "-",
        o.thu || "-",
        o.fri || "-",
        o.totalOvertimeDisplay || "0h"
    ]);
    const wsOt = XLSX.utils.aoa_to_sheet([otHeaders, ...otRows]);
    XLSX.utils.book_append_sheet(wb, wsOt, "Top Overtime");

    // Tab 6: Leaves This Week
    const leaveHeaders = [
        "Employee ID",
        "Full Name",
        "Department",
        "Leave Type",
        "Dates / Duration",
        "Reason",
        "Status"
    ];
    const leaveRows = (report.weeklyLeaves || []).map(lv => [
        lv.employeeId || "",
        lv.fullName || "",
        lv.department || "",
        lv.leaveType || "",
        lv.dateDisplay || "",
        lv.reason || "",
        lv.status || ""
    ]);
    const wsLeave = XLSX.utils.aoa_to_sheet([leaveHeaders, ...leaveRows]);
    XLSX.utils.book_append_sheet(wb, wsLeave, "Leaves This Week");

    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
};

/**
 * Generate Multi-Tab XLSX Buffer for Monthly Report
 */
export const generateMonthlyXlsx = (report) => {
    const wb = XLSX.utils.book_new();

    const weekHeaders = (report.weeks || []).map(w => w.label);
    const mainHeaders = [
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

    const mainRows = (report.employees || []).map(e => {
        const weekCols = (e.weeks || []).map(w => w.workDisplay || "0h");
        return [
            e.employeeId || "",
            e.fullName || "",
            e.department || "",
            e.designation || "",
            ...weekCols,
            e.totalWorkDisplay || "0h",
            e.totalBreakDisplay || "0h",
            e.totalOvertimeDisplay || "0h",
            e.lateCount || 0,
            e.isShortOfMonthlyTarget ? `-${e.shortDisplay}` : "Met Target"
        ];
    });
    const wsMain = XLSX.utils.aoa_to_sheet([mainHeaders, ...mainRows]);
    XLSX.utils.book_append_sheet(wb, wsMain, "Monthly Attendance");

    // Tab 2: Monthly Late Arrivals
    const lateHeaders = ["Employee ID", "Full Name", "Department", "Date", "Clock-in Time", "Late By"];
    const lateRows = (report.lateArrivals || []).map(l => [
        l.employeeId || "",
        l.fullName || "",
        l.department || "",
        l.dateFormatted || l.dateStr || "",
        l.clockInTime || "",
        l.lateDisplay || ""
    ]);
    const wsLate = XLSX.utils.aoa_to_sheet([lateHeaders, ...lateRows]);
    XLSX.utils.book_append_sheet(wb, wsLate, "Late Arrivals");

    // Tab 3: Monthly Short Hours
    const shortHeaders = ["Employee ID", "Full Name", "Department", "Designation", "Total Logged", "Shortage", "% Achieved"];
    const shortRows = (report.shortHoursEmployees || []).map(s => [
        s.employeeId || "",
        s.fullName || "",
        s.department || "",
        s.designation || "",
        s.totalWorkDisplay || "0h",
        `-${s.shortDisplay}`,
        `${s.compliancePercentage}%`
    ]);
    const wsShort = XLSX.utils.aoa_to_sheet([shortHeaders, ...shortRows]);
    XLSX.utils.book_append_sheet(wb, wsShort, "Short of Target");

    // Tab 4: Monthly Short Leaves
    const leaveHeaders = ["Employee ID", "Full Name", "Department", "Date", "Duration / Timing", "Reason", "Status"];
    const leaveRows = (report.shortLeaves || []).map(sl => [
        sl.employeeId || "",
        sl.fullName || "",
        sl.department || "",
        sl.dateFormatted || sl.dateStr || "",
        sl.partialDisplay || "",
        sl.reason || "",
        sl.status || ""
    ]);
    const wsLeave = XLSX.utils.aoa_to_sheet([leaveHeaders, ...leaveRows]);
    XLSX.utils.book_append_sheet(wb, wsLeave, "Monthly Leaves");

    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
};

/**
 * Generate CSV content for Weekly Report (Fallback support)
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

    const rows = (report.employees || []).map(e => [
        `"${e.employeeId || ""}"`,
        `"${e.fullName || ""}"`,
        `"${e.department || ""}"`,
        `"${e.designation || ""}"`,
        `"${e.days?.mon?.workDisplay || "0h"}"`,
        `"${e.days?.tue?.workDisplay || "0h"}"`,
        `"${e.days?.wed?.workDisplay || "0h"}"`,
        `"${e.days?.thu?.workDisplay || "0h"}"`,
        `"${e.days?.fri?.workDisplay || "0h"}"`,
        `"${e.totalWorkDisplay || "0h"}"`,
        `"${e.totalBreakDisplay || "0h"}"`,
        `"${e.totalOvertimeDisplay || "0h"}"`,
        `"${e.daysPresent || 0}"`,
        `"${e.lateCount || 0}"`,
        `"${e.isShortOf40Hours ? `-${e.shortDisplay}` : "Met 40h"}"`
    ]);

    const csvParts = [
        [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n")
    ];

    // 1. Late Arrivals Grid Section
    csvParts.push("\r\n\r\n\"--- 1. LATE ARRIVALS THIS WEEK (MON-FRI GRID) ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Mon\",\"Tue\",\"Wed\",\"Thu\",\"Fri\",\"Late Days\",\"Total Late\"");
    if (report.lateGridEmployees && report.lateGridEmployees.length > 0) {
        report.lateGridEmployees.forEach(l => {
            csvParts.push(`"${l.employeeId}","${l.fullName}","${l.department}","${l.mon}","${l.tue}","${l.wed}","${l.thu}","${l.fri}","${l.lateDaysCount}","${l.totalLateDisplay}"`);
        });
    } else {
        csvParts.push("\"All active employees arrived on time this week.\"");
    }

    // 2. Short of 40 Hours Section
    csvParts.push("\r\n\r\n\"--- 2. SHORT OF 40 HOURS REQUIREMENT (< 40H) ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Designation\",\"Total Logged\",\"Shortage\",\"% Achieved\"");
    if (report.shortHoursEmployees && report.shortHoursEmployees.length > 0) {
        report.shortHoursEmployees.forEach(s => {
            csvParts.push(`"${s.employeeId}","${s.fullName}","${s.department}","${s.designation}","${s.totalWorkDisplay}","-${s.shortDisplay}","${s.compliancePercentage}%"`);
        });
    } else {
        csvParts.push("\"100% of employees fulfilled the 40-hour requirement this week.\"");
    }

    // 3. Excess Break (> 1h) Section
    csvParts.push("\r\n\r\n\"--- 3. BREAKS EXCEEDING 1 HOUR (> 60 MINS) ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Mon Break\",\"Tue Break\",\"Wed Break\",\"Thu Break\",\"Fri Break\",\"Total Break\"");
    if (report.excessBreakEmployees && report.excessBreakEmployees.length > 0) {
        report.excessBreakEmployees.forEach(b => {
            csvParts.push(`"${b.employeeId}","${b.fullName}","${b.department}","${b.mon}","${b.tue}","${b.wed}","${b.thu}","${b.fri}","${b.totalBreakDisplay}"`);
        });
    } else {
        csvParts.push("\"No employees took break exceeding 1 hour this week.\"");
    }

    // 4. Top Overtime Section
    csvParts.push("\r\n\r\n\"--- 4. TOP 5 OVERTIME CONTRIBUTORS ---\"");
    csvParts.push("\"Rank\",\"Employee ID\",\"Full Name\",\"Department\",\"Mon OT\",\"Tue OT\",\"Wed OT\",\"Thu OT\",\"Fri OT\",\"Total Overtime\"");
    if (report.topOvertimeEmployees && report.topOvertimeEmployees.length > 0) {
        report.topOvertimeEmployees.forEach(o => {
            csvParts.push(`"${o.rank}","${o.employeeId}","${o.fullName}","${o.department}","${o.mon}","${o.tue}","${o.wed}","${o.thu}","${o.fri}","${o.totalOvertimeDisplay}"`);
        });
    } else {
        csvParts.push("\"No overtime logged this week.\"");
    }

    // 5. Leaves This Week Section
    csvParts.push("\r\n\r\n\"--- 5. LEAVES & SHORT LEAVES THIS WEEK ---\"");
    csvParts.push("\"Employee ID\",\"Full Name\",\"Department\",\"Leave Type\",\"Dates / Duration\",\"Reason\",\"Status\"");
    if (report.weeklyLeaves && report.weeklyLeaves.length > 0) {
        report.weeklyLeaves.forEach(lv => {
            csvParts.push(`"${lv.employeeId}","${lv.fullName}","${lv.department}","${lv.leaveType}","${lv.dateDisplay}","${(lv.reason || "").replace(/"/g, '""')}","${lv.status}"`);
        });
    } else {
        csvParts.push("\"No leaves recorded this week.\"");
    }

    return csvParts.join("\r\n");
};

/**
 * Generate CSV content for Monthly Report
 */
export const generateMonthlyCsv = (report) => {
    const weekHeaders = (report.weeks || []).map(w => `"${w.label.replace(/"/g, '""')}"`);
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

    const rows = (report.employees || []).map(e => {
        const weekCols = (e.weeks || []).map(w => `"${w.workDisplay}"`);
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
 * Controller: Download Weekly XLSX / CSV directly
 */
export const exportWeeklyReportCsv = async (req, res) => {
    try {
        const { date, department, format } = req.query;
        const baseDate = date ? new Date(date) : new Date();
        const report = await computeWeeklyData(baseDate, department);

        if (format === "csv") {
            const csvContent = generateWeeklyCsv(report);
            const filename = `Weekly_Attendance_Report_${report.weekRange.mondayStr}_to_${report.weekRange.fridayStr}.csv`;
            res.setHeader("Content-Type", "text/csv");
            res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
            return res.status(200).send(csvContent);
        }

        const xlsxBuffer = generateWeeklyXlsx(report);
        const filename = `Weekly_Attendance_Report_${report.weekRange.mondayStr}_to_${report.weekRange.fridayStr}.xlsx`;
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(xlsxBuffer);
    } catch (error) {
        console.error("Error exporting weekly report:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Controller: Download Monthly XLSX / CSV directly
 */
export const exportMonthlyReportCsv = async (req, res) => {
    try {
        const now = new Date();
        const year = req.query.year || now.getFullYear();
        const month = req.query.month || (now.getMonth() + 1);
        const { department, format } = req.query;

        const report = await computeMonthlyData(year, month, department);

        if (format === "csv") {
            const csvContent = generateMonthlyCsv(report);
            const filename = `Monthly_Attendance_Report_${report.monthName.replace(/\s+/g, '_')}.csv`;
            res.setHeader("Content-Type", "text/csv");
            res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
            return res.status(200).send(csvContent);
        }

        const xlsxBuffer = generateMonthlyXlsx(report);
        const filename = `Monthly_Attendance_Report_${report.monthName.replace(/\s+/g, '_')}.xlsx`;
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        return res.status(200).send(xlsxBuffer);
    } catch (error) {
        console.error("Error exporting monthly report:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Helper to generate Weekly HTML Email (Clean Executive Summary with 5 Enhanced Tables)
 */
export const generateWeeklyEmailHtml = (report, filename) => {
    const {
        weekRange,
        summary,
        lateGridEmployees = [],
        shortHoursEmployees = [],
        excessBreakEmployees = [],
        topOvertimeEmployees = [],
        weeklyLeaves = []
    } = report;
    const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/+$/, "");

    // 1. Late Arrivals This Week (Mon-Fri Daily Grid)
    const lateGridHtml = lateGridEmployees.length > 0 ? `
        <div style="background-color: #ffffff; border: 1.5px solid #fecdd3; border-radius: 14px; padding: 14px 16px; margin: 12px 14px; box-sizing: border-box; box-shadow: 0 2px 6px rgba(225, 29, 72, 0.04);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #ffe4e6; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #9f1239; text-transform: uppercase; letter-spacing: 0.5px;">
                    ⏰ 1. Late Arrivals This Week (${lateGridEmployees.length})
                </div>
                <span style="background-color: #ffe4e6; color: #9f1239; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    After 10:00 AM IST
                </span>
            </div>
            <div style="width: 100%; overflow-x: auto;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr style="color: #881337; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fecdd3; background-color: #fff1f2;">
                            <th align="left" style="padding: 6px 8px; font-weight: 700;">Employee</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Mon</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Tue</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Wed</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Thu</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Fri</th>
                            <th align="right" style="padding: 6px 8px; font-weight: 700;">Total Late</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${lateGridEmployees.map((l, idx) => `
                            <tr style="border-bottom: ${idx === lateGridEmployees.length - 1 ? 'none' : '1px dashed #ffe4e6'}; color: #4c0519;">
                                <td style="padding: 6px 8px; vertical-align: middle;">
                                    <strong>${l.fullName}</strong>
                                    <span style="font-size: 9.5px; color: #9f1239; display: block; opacity: 0.85;">${l.department} · ${l.employeeId}</span>
                                </td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${l.mon !== '-' ? 'font-weight: 800; color: #e11d48; background-color: #fff1f2; border-radius: 4px;' : 'color: #94a3b8;'}">${l.mon}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${l.tue !== '-' ? 'font-weight: 800; color: #e11d48; background-color: #fff1f2; border-radius: 4px;' : 'color: #94a3b8;'}">${l.tue}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${l.wed !== '-' ? 'font-weight: 800; color: #e11d48; background-color: #fff1f2; border-radius: 4px;' : 'color: #94a3b8;'}">${l.wed}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${l.thu !== '-' ? 'font-weight: 800; color: #e11d48; background-color: #fff1f2; border-radius: 4px;' : 'color: #94a3b8;'}">${l.thu}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${l.fri !== '-' ? 'font-weight: 800; color: #e11d48; background-color: #fff1f2; border-radius: 4px;' : 'color: #94a3b8;'}">${l.fri}</td>
                                <td align="right" style="padding: 6px 8px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #be123c;">
                                    ${l.totalLateDisplay}
                                    <span style="font-size: 9.5px; opacity: 0.8; display: block; font-weight: 500;">(${l.lateDaysCount}d)</span>
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    ` : `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 10px 14px; margin: 10px 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #166534;">
            ✅ <strong>1. Late Arrivals:</strong> Zero late arrivals recorded this week — all team members arrived on time!
        </div>
    `;

    // 2. Short of 40 Hours Requirement
    const shortHoursHtml = shortHoursEmployees.length > 0 ? `
        <div style="background-color: #ffffff; border: 1.5px solid #fde68a; border-radius: 14px; padding: 14px 16px; margin: 0 14px 12px; box-sizing: border-box; box-shadow: 0 2px 6px rgba(217, 119, 6, 0.04);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #fef3c7; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.5px;">
                    ⏳ 2. Short of 40 Hours Requirement (${shortHoursEmployees.length})
                </div>
                <span style="background-color: #fef3c7; color: #92400e; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Target: 40h
                </span>
            </div>
            <div style="width: 100%; overflow-x: auto;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr style="color: #78350f; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fde68a; background-color: #fffbeb;">
                            <th align="left" style="padding: 6px 8px; font-weight: 700;">Employee</th>
                            <th align="center" style="padding: 6px 6px; font-weight: 700;">Logged</th>
                            <th align="center" style="padding: 6px 6px; font-weight: 700;">Shortage</th>
                            <th align="right" style="padding: 6px 8px; font-weight: 700;">% Achieved</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${shortHoursEmployees.map((s, idx) => `
                            <tr style="border-bottom: ${idx === shortHoursEmployees.length - 1 ? 'none' : '1px dashed #fef3c7'}; color: #451a03;">
                                <td style="padding: 6px 8px; vertical-align: middle;">
                                    <strong>${s.fullName}</strong>
                                    <span style="font-size: 9.5px; color: #92400e; display: block; opacity: 0.85;">${s.department} · ${s.employeeId}</span>
                                </td>
                                <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 700; color: #0f172a;">
                                    ${s.totalWorkDisplay}
                                </td>
                                <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #b45309;">
                                    -${s.shortDisplay}
                                </td>
                                <td align="right" style="padding: 6px 8px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: ${s.compliancePercentage < 75 ? '#dc2626' : '#d97706'};">
                                    ${s.compliancePercentage}%
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    ` : `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #166534;">
            🎉 <strong>2. 40-Hour Compliance:</strong> 100% of active team members fulfilled or exceeded the 40-hour weekly standard!
        </div>
    `;

    // 3. Excess Break (> 1 Hour = 60 Mins) Daily Grid Table
    const excessBreakHtml = excessBreakEmployees.length > 0 ? `
        <div style="background-color: #ffffff; border: 1.5px solid #fed7aa; border-radius: 14px; padding: 14px 16px; margin: 0 14px 12px; box-sizing: border-box; box-shadow: 0 2px 6px rgba(234, 88, 12, 0.04);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #ffedd5; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #c2410c; text-transform: uppercase; letter-spacing: 0.5px;">
                    ☕ 3. Breaks Exceeding 1 Hour (${excessBreakEmployees.length})
                </div>
                <span style="background-color: #ffedd5; color: #c2410c; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Daily &gt; 60 Mins
                </span>
            </div>
            <div style="width: 100%; overflow-x: auto;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr style="color: #9a3412; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fed7aa; background-color: #fff7ed;">
                            <th align="left" style="padding: 6px 8px; font-weight: 700;">Employee</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Mon</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Tue</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Wed</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Thu</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Fri</th>
                            <th align="right" style="padding: 6px 8px; font-weight: 700;">Total Break</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${excessBreakEmployees.map((b, idx) => `
                            <tr style="border-bottom: ${idx === excessBreakEmployees.length - 1 ? 'none' : '1px dashed #ffedd5'}; color: #7c2d12;">
                                <td style="padding: 6px 8px; vertical-align: middle;">
                                    <strong>${b.fullName}</strong>
                                    <span style="font-size: 9.5px; color: #c2410c; display: block; opacity: 0.85;">${b.department} · ${b.employeeId}</span>
                                </td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${b.mon !== '-' ? 'font-weight: 800; color: #ea580c; background-color: #fff7ed; border-radius: 4px;' : 'color: #94a3b8;'}">${b.mon}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${b.tue !== '-' ? 'font-weight: 800; color: #ea580c; background-color: #fff7ed; border-radius: 4px;' : 'color: #94a3b8;'}">${b.tue}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${b.wed !== '-' ? 'font-weight: 800; color: #ea580c; background-color: #fff7ed; border-radius: 4px;' : 'color: #94a3b8;'}">${b.wed}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${b.thu !== '-' ? 'font-weight: 800; color: #ea580c; background-color: #fff7ed; border-radius: 4px;' : 'color: #94a3b8;'}">${b.thu}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${b.fri !== '-' ? 'font-weight: 800; color: #ea580c; background-color: #fff7ed; border-radius: 4px;' : 'color: #94a3b8;'}">${b.fri}</td>
                                <td align="right" style="padding: 6px 8px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #9a3412;">
                                    ${b.totalBreakDisplay}
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    ` : `
        <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #166534;">
            ✅ <strong>3. Break Policy:</strong> Zero employees exceeded 1 hour break on any day this week!
        </div>
    `;

    // 4. Top 5 Overtime Contributors Daily Grid Table
    const topOvertimeHtml = topOvertimeEmployees.length > 0 ? `
        <div style="background-color: #ffffff; border: 1.5px solid #fef08a; border-radius: 14px; padding: 14px 16px; margin: 0 14px 12px; box-sizing: border-box; box-shadow: 0 2px 6px rgba(202, 138, 4, 0.04);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #fef9c3; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #854d0e; text-transform: uppercase; letter-spacing: 0.5px;">
                    ⚡ 4. Top 5 Overtime Contributors (${topOvertimeEmployees.length})
                </div>
                <span style="background-color: #fef9c3; color: #854d0e; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Daily Work &gt; 8 Hours
                </span>
            </div>
            <div style="width: 100%; overflow-x: auto;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr style="color: #713f12; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #fef08a; background-color: #fefce8;">
                            <th align="center" style="padding: 6px 4px; font-weight: 700; width: 24px;">#</th>
                            <th align="left" style="padding: 6px 8px; font-weight: 700;">Employee</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Mon</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Tue</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Wed</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Thu</th>
                            <th align="center" style="padding: 6px 4px; font-weight: 700;">Fri</th>
                            <th align="right" style="padding: 6px 8px; font-weight: 700;">Total OT</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${topOvertimeEmployees.map((o, idx) => `
                            <tr style="border-bottom: ${idx === topOvertimeEmployees.length - 1 ? 'none' : '1px dashed #fef9c3'}; color: #713f12;">
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; font-weight: 800; color: #ca8a04;">
                                    ${o.rank}
                                </td>
                                <td style="padding: 6px 8px; vertical-align: middle;">
                                    <strong>${o.fullName}</strong>
                                    <span style="font-size: 9.5px; color: #854d0e; display: block; opacity: 0.85;">${o.department} · ${o.employeeId}</span>
                                </td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${o.mon !== '-' ? 'font-weight: 800; color: #b45309; background-color: #fefce8; border-radius: 4px;' : 'color: #94a3b8;'}">${o.mon}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${o.tue !== '-' ? 'font-weight: 800; color: #b45309; background-color: #fefce8; border-radius: 4px;' : 'color: #94a3b8;'}">${o.tue}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${o.wed !== '-' ? 'font-weight: 800; color: #b45309; background-color: #fefce8; border-radius: 4px;' : 'color: #94a3b8;'}">${o.wed}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${o.thu !== '-' ? 'font-weight: 800; color: #b45309; background-color: #fefce8; border-radius: 4px;' : 'color: #94a3b8;'}">${o.thu}</td>
                                <td align="center" style="padding: 6px 4px; vertical-align: middle; white-space: nowrap; ${o.fri !== '-' ? 'font-weight: 800; color: #b45309; background-color: #fefce8; border-radius: 4px;' : 'color: #94a3b8;'}">${o.fri}</td>
                                <td align="right" style="padding: 6px 8px; vertical-align: middle; white-space: nowrap; font-weight: 800; color: #a16207;">
                                    ${o.totalOvertimeDisplay}
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    ` : `
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #64748b;">
            ℹ️ <strong>4. Overtime:</strong> No overtime hours logged this week.
        </div>
    `;

    // 5. Leaves & Short Leaves This Week
    const leavesHtml = weeklyLeaves.length > 0 ? `
        <div style="background-color: #ffffff; border: 1.5px solid #bae6fd; border-radius: 14px; padding: 14px 16px; margin: 0 14px 14px; box-sizing: border-box; box-shadow: 0 2px 6px rgba(2, 132, 199, 0.04);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid #e0f2fe; padding-bottom: 6px;">
                <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; letter-spacing: 0.5px;">
                    📋 5. Leaves &amp; Short Leaves This Week (${weeklyLeaves.length})
                </div>
                <span style="background-color: #e0f2fe; color: #0369a1; font-size: 10px; font-weight: 800; padding: 2px 8px; border-radius: 12px;">
                    Approved / Active
                </span>
            </div>
            <div style="width: 100%; overflow-x: auto;">
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr style="color: #075985; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; border-bottom: 1px solid #bae6fd; background-color: #f0f9ff;">
                            <th align="left" style="padding: 6px 8px; font-weight: 700;">Employee</th>
                            <th align="left" style="padding: 6px 6px; font-weight: 700;">Leave Type</th>
                            <th align="center" style="padding: 6px 6px; font-weight: 700;">Dates / Duration</th>
                            <th align="left" style="padding: 6px 8px; font-weight: 700;">Reason</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${weeklyLeaves.map((lv, idx) => `
                            <tr style="border-bottom: ${idx === weeklyLeaves.length - 1 ? 'none' : '1px dashed #e0f2fe'}; color: #082f49;">
                                <td style="padding: 6px 8px; vertical-align: middle;">
                                    <strong>${lv.fullName}</strong>
                                    <span style="font-size: 9.5px; color: #0369a1; display: block; opacity: 0.85;">${lv.department} · ${lv.employeeId}</span>
                                </td>
                                <td style="padding: 6px; vertical-align: middle; white-space: nowrap;">
                                    <span style="background-color: #e0f2fe; color: #0284c7; padding: 2px 6px; border-radius: 6px; font-size: 10.5px; font-weight: 700;">
                                        ${lv.leaveType}
                                    </span>
                                </td>
                                <td align="center" style="padding: 6px; vertical-align: middle; white-space: nowrap; font-size: 11px; font-weight: 600; color: #0369a1;">
                                    ${lv.dateDisplay}
                                </td>
                                <td align="left" style="padding: 6px 8px; vertical-align: middle; font-size: 11px; max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #475569;">
                                    ${lv.reason}
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    ` : `
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 14px; margin: 0 14px 12px; box-sizing: border-box; font-size: 11.5px; color: #64748b;">
            ℹ️ <strong>5. Leaves:</strong> No leaves or short leaves recorded this week.
        </div>
    `;

    return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 650px; width: 100%; margin: 0 auto; padding: 12px 6px; background-color: #f1f5f9; color: #1e293b; box-sizing: border-box; -webkit-text-size-adjust: 100%;">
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

            <!-- KPI Cards 2x2 Grid -->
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
                            <div style="background-color: #fefce8; border: 1px solid #fef08a; border-radius: 12px; padding: 12px 8px; text-align: center; box-sizing: border-box;">
                                <div style="font-size: 9.5px; color: #854d0e; font-weight: 800; text-transform: uppercase; letter-spacing: 0.3px;">Overtime</div>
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

            <!-- 1. Late Arrivals (Mon-Fri Grid) -->
            ${lateGridHtml}

            <!-- 2. Short of 40 Hours Requirement -->
            ${shortHoursHtml}

            <!-- 3. Breaks Exceeding 1 Hour (Mon-Fri Grid) -->
            ${excessBreakHtml}

            <!-- 4. Top 5 Overtime Contributors (Mon-Fri Grid) -->
            ${topOvertimeHtml}

            <!-- 5. Leaves This Week -->
            ${leavesHtml}

            <!-- Multi-Tab Excel Workbook Banner -->
            <div style="padding: 6px 14px 18px; box-sizing: border-box;">
                <div style="background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 18px 14px; text-align: center; box-sizing: border-box;">
                    <div style="font-size: 24px; margin-bottom: 4px;">📊</div>
                    <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #065f46; line-height: 1.3;">
                        Complete Multi-Tab Attendance Excel Workbook Attached
                    </h3>
                    <p style="margin: 6px 0 14px; font-size: 12px; color: #047857; line-height: 1.4;">
                        The full employee attendance report for <strong>${summary.totalEmployees} active team members</strong> has been compiled into separate sheets (<strong>Weekly Attendance, Late Arrivals, Short of 40 Hours, Excess Break &gt;1h, Top Overtime, and Leaves This Week</strong>) in the attached workbook (<strong>${filename}</strong>).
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

            <!-- KPI Cards 2x2 Grid -->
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
 * Dispatch Report Email to Global Admins (via SMTP and in-app Mailbox with XLSX attachment)
 */
export const dispatchReportToGlobalAdmins = async ({ subject, htmlBody, snippet, reportType, xlsxBuffer, csvContent, filename }) => {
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

    // Determine attachment type, buffer, dataUrl
    const isXlsx = Boolean(xlsxBuffer);
    const finalFilename = isXlsx 
        ? (filename.endsWith(".xlsx") ? filename : filename.replace(/\.csv$/, ".xlsx"))
        : filename;
    const mimeType = isXlsx 
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "text/csv";
    const attachmentContent = isXlsx ? xlsxBuffer : csvContent;
    const dataUrl = isXlsx
        ? `data:${mimeType};base64,${Buffer.from(xlsxBuffer).toString("base64")}`
        : `data:text/csv;charset=utf-8;base64,${Buffer.from(csvContent).toString("base64")}`;
    const fileSize = isXlsx ? xlsxBuffer.length : Buffer.byteLength(csvContent, "utf8");

    // 1. External SMTP Email Dispatch
    try {
        await dispatchExternalEmail({
            to: adminEmails,
            subject,
            body: htmlBody,
            attachments: [
                {
                    name: finalFilename,
                    filename: finalFilename,
                    content: attachmentContent,
                    type: mimeType
                }
            ]
        });
    } catch (smtpErr) {
        console.error("External email dispatch error:", smtpErr.message);
    }

    // 2. Deliver into in-app Mailbox / Inbox for each recipient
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
                        name: finalFilename,
                        url: dataUrl,
                        size: fileSize,
                        type: mimeType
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

        const filename = `Weekly_Attendance_Report_${report.weekRange.mondayStr}_to_${report.weekRange.fridayStr}.xlsx`;
        const xlsxBuffer = generateWeeklyXlsx(report);
        const subject = `Weekly Work & Attendance Report (${report.weekRange.formatted})`;
        const htmlBody = generateWeeklyEmailHtml(report, filename);
        const snippet = `Weekly report for ${report.weekRange.formatted}: Total Work ${report.summary.totalWorkDisplay}, Overtime ${report.summary.totalOvertimeDisplay}, ${report.summary.lateArrivalsCount || 0} Late, ${report.summary.shortHoursCount || 0} Short of 40h, ${report.summary.excessBreakCount || 0} Excess Breaks, ${report.summary.leavesCount || 0} Leaves. Multi-tab Excel attached.`;

        const result = await dispatchReportToGlobalAdmins({
            subject,
            htmlBody,
            snippet,
            reportType: "weekly",
            xlsxBuffer,
            filename
        });

        return res.status(200).json({
            success: true,
            message: `Weekly report successfully emailed with multi-tab Excel attachment to ${result.count} Global Admin(s).`,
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

        const filename = `Monthly_Attendance_Report_${report.monthName.replace(/\s+/g, '_')}.xlsx`;
        const xlsxBuffer = generateMonthlyXlsx(report);
        const subject = `Monthly Work & Attendance Summary (${report.monthName})`;
        const htmlBody = generateMonthlyEmailHtml(report, filename);
        const snippet = `Monthly summary for ${report.monthName}: Total Work ${report.summary.totalWorkDisplay}, Overtime ${report.summary.totalOvertimeDisplay}, ${report.summary.lateArrivalsCount || 0} Late, ${report.summary.shortHoursCount || 0} Short of Target, ${report.summary.shortLeavesCount || 0} Short Leaves. Multi-tab Excel attached.`;

        const result = await dispatchReportToGlobalAdmins({
            subject,
            htmlBody,
            snippet,
            reportType: "monthly",
            xlsxBuffer,
            filename
        });

        return res.status(200).json({
            success: true,
            message: `Monthly report successfully emailed with multi-tab Excel attachment to ${result.count} Global Admin(s).`,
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
