import Shift from "../models/shifts/shift.model.js";

/**
 * Parses time string like "08:30 AM", "7:00 PM", "19:00", "Anytime" into minutes from midnight (0 - 1439).
 */
export const parseTimeToMinutes = (timeStr) => {
    if (!timeStr || typeof timeStr !== "string") return null;
    const clean = timeStr.trim().toUpperCase();
    if (clean === "ANYTIME" || clean === "FLEX") return 0;
    const match = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!match) return null;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const meridiem = match[3];
    if (meridiem) {
        if (meridiem === "PM" && hours < 12) hours += 12;
        if (meridiem === "AM" && hours === 12) hours = 0;
    }
    return (hours * 60 + minutes) % 1440;
};

/**
 * Calculates the cycle start minute for a given shift.
 * A 24-hour shift cycle runs from cycleStartMinutes (on Day X) until cycleStartMinutes - 1 (on Day X+1).
 *
 * Rules:
 * - Flex / Anytime: cycle starts at 00:00 midnight (0 mins).
 * - Morning / Day shift (07:00 AM to 12:00 PM, e.g. General Shift 08:30 AM):
 *   Cycle starts at 06:00 AM (360 mins). This allows early arrivals after 06:00 AM to count for today,
 *   while any late-night overtime past midnight up to 05:59 AM stays on yesterday.
 * - Afternoon / Evening / Night shift (12:01 PM to 11:59 PM, e.g. Night Shift 07:00 PM, Evening Shift 05:00 PM):
 *   Cycle starts 90 minutes before shift start (e.g. 07:00 PM -> 05:30 PM = 1050 mins; 05:00 PM -> 03:30 PM = 930 mins).
 *   Punches in that 24h window (from 05:30 PM Monday to 05:29 PM Tuesday) belong to Monday!
 * - Early Morning shift (01:00 AM to 06:59 AM, e.g. Early Morning Shift 03:00 AM):
 *   Cycle starts 60 minutes before shift start (e.g. 03:00 AM -> 02:00 AM = 120 mins).
 */
export const getShiftCycleStartMinutes = (shift) => {
    const isFlex = shift && (
        (shift.code && shift.code.toUpperCase().includes("FLEX")) ||
        (shift.name && shift.name.toLowerCase().includes("flex")) ||
        shift.startTime === "Anytime"
    );
    if (isFlex) return 0;

    let startMins = parseTimeToMinutes(shift?.startTime);
    if (startMins === null) startMins = 510; // Default General Shift: 08:30 AM

    if (startMins >= 420 && startMins <= 720) {
        // Morning / Day shift (07:00 AM to 12:00 PM)
        return 360; // 06:00 AM
    } else if (startMins > 720) {
        // Afternoon / Evening / Night shift (12:01 PM to 11:59 PM)
        return Math.max(0, startMins - 90);
    } else if (startMins > 0) {
        // Early morning shift (01:00 AM to 06:59 AM)
        return Math.max(0, startMins - 60);
    }
    return 0;
};

/**
 * Determine the logical shift date for a given punch or action timestamp.
 *
 * @param {Date|string|number} punchDate - Date/timestamp of the punch or clock-in/out
 * @param {Object} shift - Assigned shift object (or null/undefined)
 * @returns {{ shiftDateStr: string, shiftDateUtc: Date, istDayStart: Date, istDayEnd: Date, cycleStartMinutes: number }}
 */
export const getShiftDateForPunch = (punchDate, shift) => {
    const d = punchDate instanceof Date ? punchDate : new Date(punchDate);
    if (isNaN(d.getTime())) {
        const now = new Date();
        return getShiftDateForPunch(now, shift);
    }

    const istDateStr = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // "YYYY-MM-DD"
    const istTimeStr = d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false }); // "HH:MM:SS"
    const [h, m] = istTimeStr.split(":").map(Number);
    const punchMinutes = (h || 0) * 60 + (m || 0);

    const cycleStartMinutes = getShiftCycleStartMinutes(shift);

    let assignedDateStr = istDateStr;
    if (cycleStartMinutes > 0 && punchMinutes < cycleStartMinutes) {
        // Punch belongs to previous calendar day's shift cycle
        const [y, mon, day] = istDateStr.split("-").map(Number);
        const prev = new Date(Date.UTC(y, mon - 1, day, 12, 0, 0) - 24 * 3600 * 1000);
        assignedDateStr = prev.toISOString().split("T")[0];
    }

    const [ay, am, ad] = assignedDateStr.split("-").map(Number);
    const shiftDateUtc = new Date(Date.UTC(ay, am - 1, ad, 0, 0, 0, 0));
    const istDayStart = new Date(Date.UTC(ay, am - 1, ad, 0, 0, 0) - (5.5 * 3600 * 1000));
    const istDayEnd = new Date(istDayStart.getTime() + 24 * 3600 * 1000 - 1);

    return {
        shiftDateStr: assignedDateStr,
        shiftDateUtc,
        istDayStart,
        istDayEnd,
        cycleStartMinutes
    };
};

/**
 * Helper to fetch assigned shift for an employee ID.
 * Falls back to General Shift if unassigned.
 */
export const getEmployeeShift = async (employeeId) => {
    try {
        if (!employeeId) return null;
        const shift = await Shift.findOne({ assignedEmployees: employeeId }).lean();
        if (shift) return shift;
        // Fallback: look for General Shift (code "GS" or name "General Shift")
        const defaultShift = await Shift.findOne({
            $or: [
                { code: "GS" },
                { name: /General/i }
            ]
        }).lean();
        return defaultShift || null;
    } catch {
        return null;
    }
};

/**
 * Preload all shifts into a Map keyed by employee ObjectId string.
 */
export const preloadEmployeeShiftMap = async () => {
    try {
        const allShifts = await Shift.find({}).lean();
        const userShiftMap = new Map();
        let defaultShift = null;

        allShifts.forEach(s => {
            if (!defaultShift && (s.code === "GS" || /general/i.test(s.name))) {
                defaultShift = s;
            }
            (s.assignedEmployees || []).forEach(empId => {
                if (empId) userShiftMap.set(empId.toString(), s);
            });
        });

        return { userShiftMap, allShifts, defaultShift };
    } catch (err) {
        console.error("Error preloading employee shifts:", err);
        return { userShiftMap: new Map(), allShifts: [], defaultShift: null };
    }
};
