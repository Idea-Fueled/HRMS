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

/**
 * Chronological state-machine calculation of work and break minutes from a list of logs.
 * Prevents negative durations or 0-minute bugs when there is an orphan leading clock_out
 * or consecutive clock_in entries.
 */
export const calculateChronologicalMinutes = (logs = []) => {
    const sorted = [...logs]
        .filter(l => l && l.timestamp && !isNaN(new Date(l.timestamp).getTime()))
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    let workMinutes = 0;
    let breakMinutes = 0;
    let currentIn = null;
    let lastOut = null;

    for (const l of sorted) {
        const ts = new Date(l.timestamp).getTime();
        if (l.action === "clock_in") {
            if (currentIn === null) {
                if (lastOut !== null) {
                    const brk = (ts - lastOut) / 60000;
                    if (brk > 0 && brk < 300) {
                        breakMinutes += brk;
                    }
                }
                currentIn = ts;
            }
            // If already clocked in, keep the earlier clock_in timestamp
        } else if (l.action === "clock_out") {
            if (currentIn !== null) {
                const dur = (ts - currentIn) / 60000;
                if (dur > 0 && dur < 1200) {
                    workMinutes += dur;
                }
                lastOut = ts;
                currentIn = null;
            }
            // Orphan clock_out without a preceding clock_in is safely ignored
        }
    }

    return {
        workMinutes: Math.round(workMinutes),
        breakMinutes: Math.round(breakMinutes)
    };
};

/**
 * Smart biometric punch pairing that handles missed single-door scans (odd punch counts
 * or mid-day parity inversions where breaks and work sessions get swapped).
 *
 * @param {Date[]} punches - Chronologically sorted, debounced biometric punch Date objects
 * @param {boolean} isCompletedDay - True if the shift day is in the past or last punch was > 90m ago
 * @returns {{ logs: Array, workMinutes: number, breakMinutes: number }}
 */
export const calculateSmartBiometricSessions = (punches = [], isCompletedDay = false) => {
    if (!Array.isArray(punches) || punches.length === 0) {
        return { logs: [], workMinutes: 0, breakMinutes: 0 };
    }

    const sorted = [...punches]
        .map(p => (p instanceof Date ? p : new Date(p)))
        .filter(d => !isNaN(d.getTime()))
        .sort((a, b) => a.getTime() - b.getTime());

    const n = sorted.length;
    if (n === 1) {
        return {
            logs: [{ action: "clock_in", timestamp: sorted[0], source: "biometric" }],
            workMinutes: 0,
            breakMinutes: 0
        };
    }

    const intervals = [];
    for (let k = 0; k < n - 1; k++) {
        intervals.push((sorted[k + 1].getTime() - sorted[k].getTime()) / 60000);
    }

    // Naive alternating classification: even k = WORK (true), odd k = BREAK (false)
    const naiveIsWork = intervals.map((_, k) => k % 2 === 0);
    let naiveWork = 0;
    let naiveBreak = 0;
    for (let k = 0; k < intervals.length; k++) {
        if (naiveIsWork[k]) naiveWork += intervals[k];
        else naiveBreak += intervals[k];
    }

    let chosenIsWork = naiveIsWork;

    // Helper: evaluate a boolean array (true=WORK, false=BREAK)
    const evalMask = (mask) => {
        let w = 0;
        let b = 0;
        let maxSingleBreak = 0;
        for (let k = 0; k < intervals.length; k++) {
            if (mask[k]) w += intervals[k];
            else {
                b += intervals[k];
                if (intervals[k] > maxSingleBreak) maxSingleBreak = intervals[k];
            }
        }
        return { w, b, maxSingleBreak };
    };

    // Case A: Odd number of punches on a completed shift day (missed 1 door scan)
    // A single missed scan flips parity from some index m onwards, so both first and last intervals are WORK.
    if (n % 2 === 1 && n >= 3 && isCompletedDay) {
        let bestMask = null;
        let bestBreak = Infinity;

        for (let m = 1; m <= intervals.length - 1; m++) {
            const mask = intervals.map((_, k) => (k < m ? k % 2 === 0 : k % 2 === 1));
            const { b } = evalMask(mask);
            if (b < bestBreak) {
                bestBreak = b;
                bestMask = mask;
            }
        }

        if (bestMask) {
            chosenIsWork = bestMask;
        }
    }
    // Case B: Even number of punches, but abnormal breaks (> 120 mins) caused by 2 missed/extra scans
    else if (n % 2 === 0 && n >= 6 && naiveBreak > 120) {
        let bestMask = naiveIsWork;
        let bestWork = naiveWork;

        // Try flipping parity from index m1 to m2 (inclusive of m1, exclusive of m2)
        for (let m1 = 1; m1 < intervals.length; m1++) {
            for (let m2 = m1 + 1; m2 <= intervals.length; m2++) {
                const mask = intervals.map((_, k) => {
                    const base = k % 2 === 0;
                    return (k >= m1 && k < m2) ? !base : base;
                });
                const { w, b } = evalMask(mask);
                // Only accept if it significantly recovers lost work (>= 60m) and keeps breaks realistic
                if (w >= bestWork + 60 && b <= 120) {
                    bestWork = w;
                    bestMask = mask;
                }
            }
        }
        chosenIsWork = bestMask;
    }

    // Build clean paired clock_in / clock_out logs from chosenIsWork.
    // Consecutive WORK intervals merge seamlessly into one continuous session (removing the duplicate/missed middle punch).
    const logs = [];
    let workMinutes = 0;
    let breakMinutes = 0;

    let sessionStart = null;
    for (let k = 0; k < intervals.length; k++) {
        if (chosenIsWork[k]) {
            if (sessionStart === null) {
                sessionStart = sorted[k];
            }
            workMinutes += intervals[k];
            // If next interval is NOT work (or this is the last interval), close the session here
            if (k === intervals.length - 1 || !chosenIsWork[k + 1]) {
                logs.push({ action: "clock_in", timestamp: sessionStart, source: "biometric" });
                logs.push({ action: "clock_out", timestamp: sorted[k + 1], source: "biometric" });
                sessionStart = null;
            }
        } else {
            if (intervals[k] > 0 && intervals[k] < 180) {
                breakMinutes += intervals[k];
            }
        }
    }

    // If ongoing day with odd punches (not yet completed), preserve the final open clock_in
    if (n % 2 === 1 && !isCompletedDay) {
        const lastTs = sorted[n - 1];
        const alreadyIncluded = logs.some(l => l.timestamp.getTime() === lastTs.getTime());
        if (!alreadyIncluded) {
            logs.push({ action: "clock_in", timestamp: lastTs, source: "biometric" });
        }
    }

    return {
        logs,
        workMinutes: Math.round(workMinutes),
        breakMinutes: Math.round(breakMinutes)
    };
};

/**
 * Self-healing attendance record normalizer for all read/API/report endpoints.
 * Guarantees accurate logs, effective work, and break minutes even if an external/legacy
 * biometric sync overwrote a record with an orphan web clock_out or un-repaired odd/flipped biometric punches.
 *
 * @param {Object} attObj - Plain attendance object (from .lean() or .toObject())
 * @param {Object|null} assignedShift - Employee's assigned shift object
 * @returns {{ record: Object, wasHealed: boolean }}
 */
export const normalizeAndHealAttendanceRecord = (attObj, assignedShift = null) => {
    if (!attObj || !Array.isArray(attObj.logs) || attObj.logs.length === 0) {
        return { record: attObj, wasHealed: false };
    }

    const recDateStr = attObj.date
        ? new Date(attObj.date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
        : null;
    if (!recDateStr) return { record: attObj, wasHealed: false };

    const todayIstStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

    let bioLogs = [];
    let webLogs = [];

    for (const l of attObj.logs) {
        if (!l || !l.timestamp) continue;
        const d = new Date(l.timestamp);
        if (isNaN(d.getTime())) continue;
        const src = (l.source || "").toLowerCase();
        if (src === "biometric") {
            bioLogs.push({ action: l.action, timestamp: d, source: "biometric" });
        } else {
            webLogs.push({ action: l.action, timestamp: d, source: l.source || "web" });
        }
    }

    bioLogs.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    webLogs.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    let wasHealed = false;

    // 1. Reconstruct missing initial web clock_in from createdAt if employee submitted a Daily Work Plan
    // and either has no web clock_in OR their very first web log is an orphan clock_out (e.g. Ishant 04:14 AM wiped)
    const hasWebClockIn = webLogs.some(l => l.action === "clock_in");
    const firstWebIsOrphanOut = webLogs.length > 0 && webLogs[0].action === "clock_out";
    if ((!hasWebClockIn || firstWebIsOrphanOut) && attObj.dailyWorkPlan && attObj.createdAt) {
        const createdDate = new Date(attObj.createdAt);
        if (!isNaN(createdDate.getTime())) {
            const { shiftDateStr: createdShiftDate } = getShiftDateForPunch(createdDate, assignedShift);
            const firstWebTs = webLogs.length > 0 ? webLogs[0].timestamp.getTime() : Infinity;
            if (createdShiftDate === recDateStr && createdDate.getTime() < firstWebTs) {
                webLogs.unshift({
                    action: "clock_in",
                    timestamp: createdDate,
                    source: "web"
                });
                wasHealed = true;
            }
        }
    }

    // 2. Smart biometric parity healing if odd punches on a completed day OR abnormally high break (> 120m)
    let bioWork = null;
    let bioBreak = null;
    if (bioLogs.length >= 3) {
        const lastBioTs = bioLogs[bioLogs.length - 1].timestamp.getTime();
        const isCompletedDay = (recDateStr < todayIstStr) || ((Date.now() - lastBioTs) > 90 * 60 * 1000);
        const needsSmartBio = (bioLogs.length % 2 === 1 && isCompletedDay) || ((attObj.totalBreakMinutes || 0) > 120);

        if (needsSmartBio) {
            const debouncedBio = [];
            for (const l of bioLogs) {
                if (debouncedBio.length === 0 || Math.abs((l.timestamp.getTime() - debouncedBio[debouncedBio.length - 1].getTime()) / 1000) >= 45) {
                    debouncedBio.push(l.timestamp);
                }
            }
            const smart = calculateSmartBiometricSessions(debouncedBio, isCompletedDay);
            if (
                smart.logs.length !== bioLogs.length ||
                Math.abs(smart.workMinutes - (attObj.totalWorkMinutes || 0)) >= 5 ||
                Math.abs(smart.breakMinutes - (attObj.totalBreakMinutes || 0)) >= 5
            ) {
                bioLogs = smart.logs;
                bioWork = smart.workMinutes;
                bioBreak = smart.breakMinutes;
                wasHealed = true;
            }
        }
    }

    if (!wasHealed) {
        return { record: attObj, wasHealed: false };
    }

    // Recompute combined metrics cleanly
    const bioMetrics = (bioWork !== null)
        ? { workMinutes: bioWork, breakMinutes: bioBreak }
        : calculateChronologicalMinutes(bioLogs);
    const webMetrics = calculateChronologicalMinutes(webLogs);

    const allLogs = [...bioLogs, ...webLogs].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
    const clockIns = allLogs.filter(l => l.action === "clock_in");
    const clockOuts = allLogs.filter(l => l.action === "clock_out");

    const totalWorkMinutes = Math.max(0, Math.round(bioMetrics.workMinutes + webMetrics.workMinutes));
    const totalBreakMinutes = Math.max(0, Math.round(bioLogs.length > 0 ? bioMetrics.breakMinutes : webMetrics.breakMinutes));
    const firstClockIn = allLogs.length > 0 ? allLogs[0].timestamp : attObj.firstClockIn;
    const lastLog = allLogs.length > 0 ? allLogs[allLogs.length - 1] : null;
    const lastClockOut = (lastLog && lastLog.action === "clock_out")
        ? lastLog.timestamp
        : (clockOuts.length > 0 ? clockOuts[clockOuts.length - 1].timestamp : attObj.lastClockOut);

    const healed = {
        ...attObj,
        logs: allLogs,
        firstClockIn,
        lastClockOut,
        totalWorkMinutes,
        totalBreakMinutes,
        totalSessions: clockIns.length
    };

    return { record: healed, wasHealed: true };
};
