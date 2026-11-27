import Attendance from "../../models/attendance/attendance.model.js";
import Leave from "../../models/leaves/leave.model.js";
import User from "../../models/users/user.model.js";
import Shift from "../../models/shifts/shift.model.js";
import Email from "../../models/emails/email.model.js";
import { emitToUser } from "../../socket/socket.js";
import { dispatchExternalEmail } from "../../services/email.service.js";
import mongoose from "mongoose";
import XLSX from "xlsx";

/**
 * Clock In
 */
export const clockIn = async (req, res) => {
    try {
        const { employeeId, workMode, wfhMessage, dailyWorkPlan, fromDate, toDate, notifyEmployees, source = "web" } = req.body;

        const istDateStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [y, m, d] = istDateStr.split("-").map(Number);
        const todayUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
        const istDayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - (5.5 * 3600 * 1000));
        const istDayEnd = new Date(istDayStart.getTime() + 24 * 3600 * 1000 - 1);

        let attendance = await Attendance.findOne({
            employeeId,
            $or: [
                { date: todayUtc },
                { date: { $gte: istDayStart, $lte: istDayEnd } }
            ]
        }).sort({ date: -1, updatedAt: -1 });

        // A clock-in is only the FIRST clock-in of the day if no clock-in has happened yet today
        const hasAlreadyClockedIn = Boolean(
            attendance && (
                attendance.firstClockIn ||
                (attendance.logs || []).some(l => l.action === "clock_in") ||
                (attendance.dailyWorkPlan && attendance.dailyWorkPlan.replace(/<[^>]*>/g, "").trim().length >= 20)
            )
        );

        const isFirstWebClockIn = !hasAlreadyClockedIn;

        // Enforce minimum 20 characters for Web Clock-in Daily Work Plan ONLY ON FIRST CLOCK-IN
        if (isFirstWebClockIn && workMode !== "Work From Home" && (source === "web" || !source)) {
            const plan = (dailyWorkPlan || "").trim();
            const textContent = plan.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
            if (!textContent || textContent.length < 20) {
                return res.status(400).json({
                    success: false,
                    message: "Daily work plan must be at least 20 characters long. Please write your tasks that have to do today.",
                });
            }
        }

        const currentTime = new Date();

        if (!attendance) {
            attendance = await Attendance.create({
                employeeId,
                date: todayUtc,
                status: "present",
                firstClockIn: currentTime,
                isWebClockedIn: source === "web",
                workMode: workMode || "Office",
                wfhMessage: workMode === "Work From Home" ? (wfhMessage || "") : "",
                dailyWorkPlan: dailyWorkPlan ? dailyWorkPlan.trim() : "",
                logs: [
                    {
                        action: "clock_in",
                        timestamp: currentTime,
                        source: source || "web"
                    },
                ],
            });
        } else {
            // Calculate break time if there was a previous clock_out
            const lastOut = attendance.lastClockOut || (attendance.logs.length > 0 && attendance.logs[attendance.logs.length - 1].action === "clock_out" ? attendance.logs[attendance.logs.length - 1].timestamp : null);
            if (lastOut) {
                const breakDiff = (currentTime - new Date(lastOut)) / (1000 * 60);
                // Sanity check: break must be positive and within a single shift (< 300 mins / 5 hours)
                if (breakDiff > 0 && breakDiff < 300) {
                    attendance.totalBreakMinutes = (attendance.totalBreakMinutes || 0) + Math.floor(breakDiff);
                }
            }

            if (!attendance.firstClockIn) {
                attendance.firstClockIn = currentTime;
            }

            attendance.logs.push({
                action: "clock_in",
                timestamp: currentTime,
                source: source || "web"
            });
            
            if (source === "web") {
                attendance.isWebClockedIn = true;
            }

            if (workMode) {
                attendance.workMode = workMode;
            }

            if (workMode === "Work From Home" && wfhMessage) {
                attendance.wfhMessage = wfhMessage;
            }

            if (dailyWorkPlan && dailyWorkPlan.trim()) {
                attendance.dailyWorkPlan = dailyWorkPlan.trim();
            }

            await attendance.save();
        }

        // If applying for Work From Home, dispatch notifications to Global Admins and Reporting Manager
        if (workMode === "Work From Home") {
            try {
                const applicant = await User.findById(employeeId).populate("department").populate("managerId");
                if (applicant) {
                    const applicantName = applicant.fullName || `${applicant.firstName || ''} ${applicant.lastName || ''}`.trim() || "Employee";
                    const applicantEmpId = applicant.employeeId || "—";
                    const applicantDept = applicant.department?.name || applicant.department || "General";
                    const applicantDesignation = applicant.designation || "Employee";
                    const applicantEmail = applicant.email;

                    const recipientUserIds = new Set();
                    if (Array.isArray(notifyEmployees)) {
                        notifyEmployees.forEach(id => { if (id) recipientUserIds.add(id.toString()); });
                    }
                    if (applicant?.managerId?._id) {
                        recipientUserIds.add(applicant.managerId._id.toString());
                    } else if (applicant?.managerId) {
                        recipientUserIds.add(applicant.managerId.toString());
                    }
                    const globalAdmins = await User.find({ role: { $in: ["global_admin", "admin"] } }).select("_id email fullName role");
                    globalAdmins.forEach(ga => recipientUserIds.add(ga._id.toString()));

                    recipientUserIds.delete(employeeId.toString());

                    const recipients = await User.find({ _id: { $in: Array.from(recipientUserIds) } });

                    const fromStr = fromDate || new Date().toISOString().split("T")[0];
                    const toStr = toDate || fromStr;
                    const datesDisplay = fromStr === toStr ? fromStr : `${fromStr} to ${toStr}`;
                    const noteText = wfhMessage || "Work From Home Request";

                    const subject = `Work From Home Request: ${applicantName} (${applicantEmpId})`;
                    const snippet = `${applicantName} has requested Work From Home for ${datesDisplay}.`;

                    const emailHtml = `
                        <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
                            <div style="background: linear-gradient(135deg, #2D79C7 0%, #1F5EA8 100%); padding: 24px; color: #ffffff;">
                                <h2 style="margin: 0; font-size: 20px; font-weight: 700;">Work From Home Request</h2>
                                <p style="margin: 6px 0 0 0; opacity: 0.85; font-size: 13px;">Employee has submitted a Work From Home notification/request.</p>
                            </div>
                            
                            <div style="padding: 24px;">
                                <p style="font-size: 14px; color: #374151; margin-top: 0;">
                                    Hello,
                                </p>
                                <p style="font-size: 14px; color: #374151;">
                                    <strong>${applicantName}</strong> has requested <strong>Work From Home</strong> for <strong>${datesDisplay}</strong>.
                                </p>

                                <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 20px 0;">
                                    <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748B; font-weight: 600; width: 140px;">Employee Name:</td>
                                            <td style="padding: 6px 0; color: #1E293B; font-weight: 700;">${applicantName}</td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Employee ID:</td>
                                            <td style="padding: 6px 0; color: #1E293B;">${applicantEmpId}</td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Department:</td>
                                            <td style="padding: 6px 0; color: #1E293B;">${applicantDept}</td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Designation:</td>
                                            <td style="padding: 6px 0; color: #1E293B;">${applicantDesignation}</td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Duration / Date:</td>
                                            <td style="padding: 6px 0; color: #2D79C7; font-weight: 700;">${datesDisplay}</td>
                                        </tr>
                                        <tr>
                                            <td style="padding: 6px 0; color: #64748B; font-weight: 600; vertical-align: top;">Work Plan / Note:</td>
                                            <td style="padding: 6px 0; color: #1E293B; white-space: pre-line;">${noteText}</td>
                                        </tr>
                                    </table>
                                </div>

                                <div style="text-align: center; margin-top: 20px;">
                                    <a href="${process.env.FRONTEND_URL || 'http://localhost:5173'}/me" style="background: #2D79C7; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 10px 20px; border-radius: 6px; display: inline-block;">
                                        View in Attendance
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

                        try {
                            const emailDoc = new Email({
                                sender: applicant._id,
                                senderEmail: applicantEmail,
                                senderName: applicantName,
                                senderAvatar: applicant.profilePicture || "",
                                senderRole: applicant.role,
                                to: [recEmail],
                                subject,
                                body: emailHtml,
                                snippet,
                                priority: "high",
                                labels: ["Attendance", "WFH", "Notification"],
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
                        } catch (internalMailErr) {
                            console.error("Error creating internal email doc for WFH:", internalMailErr);
                        }

                        try {
                            await dispatchExternalEmail({
                                to: recEmail,
                                subject,
                                body: emailHtml
                            });
                        } catch (externalMailErr) {
                            console.warn("External email delivery for WFH skipped/failed:", externalMailErr);
                        }
                    }
                }
            } catch (wfhErr) {
                console.error("Error dispatching WFH notification emails:", wfhErr);
            }
        }

        // If Daily Work Plan is submitted on clock in, dispatch email to Manager & Global Admins (only on first clock in)
        if (isFirstWebClockIn && dailyWorkPlan && String(dailyWorkPlan).trim().length > 0 && workMode !== "Work From Home") {
            try {
                let applicant = null;
                if (mongoose.Types.ObjectId.isValid(employeeId)) {
                    applicant = await User.findById(employeeId).populate("department").populate("managerId").populate("dottedManagerId");
                }
                if (!applicant) {
                    applicant = await User.findOne({ employeeId }).populate("department").populate("managerId").populate("dottedManagerId");
                }

                if (applicant) {
                    const applicantName = applicant.fullName || `${applicant.firstName || ''} ${applicant.lastName || ''}`.trim() || "Employee";
                    const applicantEmpId = applicant.employeeId || "—";
                    const applicantDept = applicant.department?.name || applicant.department || "General";
                    const applicantDesignation = applicant.designation || "Employee";
                    const applicantEmail = (applicant.email || "system@ideafueled.com").toLowerCase();

                    // Resolve manager
                    let managerUser = null;
                    if (applicant?.managerId) {
                        if (applicant.managerId._id) {
                            managerUser = applicant.managerId;
                        } else {
                            managerUser = await User.findById(applicant.managerId);
                        }
                    }

                    // Resolve dotted manager
                    let dottedManagerUser = null;
                    if (applicant?.dottedManagerId) {
                        if (applicant.dottedManagerId._id) {
                            dottedManagerUser = applicant.dottedManagerId;
                        } else {
                            dottedManagerUser = await User.findById(applicant.dottedManagerId);
                        }
                    }

                    // Global Admins
                    const globalAdmins = await User.find({
                        role: { $in: ["global_admin", "admin"] }
                    });

                    // Build recipient map by email
                    const recipientMap = new Map();

                    if (managerUser && managerUser.email) {
                        recipientMap.set(managerUser.email.toLowerCase(), managerUser);
                    }
                    if (dottedManagerUser && dottedManagerUser.email) {
                        recipientMap.set(dottedManagerUser.email.toLowerCase(), dottedManagerUser);
                    }
                    for (const ga of globalAdmins) {
                        if (ga.email) {
                            recipientMap.set(ga.email.toLowerCase(), ga);
                        }
                    }

                    // If notifyEmployees were passed in body
                    if (Array.isArray(notifyEmployees) && notifyEmployees.length > 0) {
                        const extraUsers = await User.find({
                            $or: [
                                { _id: { $in: notifyEmployees.filter(id => mongoose.Types.ObjectId.isValid(id)) } },
                                { employeeId: { $in: notifyEmployees } }
                            ]
                        });
                        for (const eu of extraUsers) {
                            if (eu.email) {
                                recipientMap.set(eu.email.toLowerCase(), eu);
                            }
                        }
                    }

                    const recipients = Array.from(recipientMap.values());
                    const toEmails = recipients.map(r => r.email.toLowerCase());

                    if (toEmails.length > 0) {
                        const timeStr = currentTime.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
                        const dateStr = currentTime.toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", year: "numeric" });

                        const managerNameStr = managerUser ? (managerUser.fullName || `${managerUser.firstName || ''} ${managerUser.lastName || ''}`.trim()) : "Direct";

                        const subject = `Clock-In: ${applicantName} (${applicantEmpId}) - Daily Work Plan`;
                        const snippet = `${applicantName} has clocked in today (${dateStr} at ${timeStr}) and submitted their daily work plan.`;

                        const emailHtml = `
                            <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden;">
                                <div style="background: linear-gradient(135deg, #2D79C7 0%, #1F5EA8 100%); padding: 24px; color: #ffffff;">
                                    <h2 style="margin: 0; font-size: 20px; font-weight: 700;">Daily Clock-In &amp; Work Plan</h2>
                                    <p style="margin: 6px 0 0 0; opacity: 0.85; font-size: 13px;">Employee has clocked in and submitted their daily work plan.</p>
                                </div>
                                
                                <div style="padding: 24px;">
                                    <p style="font-size: 14px; color: #374151; margin-top: 0;">
                                        Hello,
                                    </p>
                                    <p style="font-size: 14px; color: #374151;">
                                        <strong>${applicantName}</strong> has clocked in today at <strong>${timeStr}</strong> (${dateStr}).
                                    </p>

                                    <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 16px; margin: 20px 0;">
                                        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                                            <tr>
                                                <td style="padding: 6px 0; color: #64748B; font-weight: 600; width: 140px;">Employee Name:</td>
                                                <td style="padding: 6px 0; color: #1E293B; font-weight: 700;">${applicantName}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Employee ID:</td>
                                                <td style="padding: 6px 0; color: #1E293B;">${applicantEmpId}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Department:</td>
                                                <td style="padding: 6px 0; color: #1E293B;">${applicantDept}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Designation:</td>
                                                <td style="padding: 6px 0; color: #1E293B;">${applicantDesignation}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Reporting Manager:</td>
                                                <td style="padding: 6px 0; color: #1E293B;">${managerNameStr}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding: 6px 0; color: #64748B; font-weight: 600;">Clock-In Time:</td>
                                                <td style="padding: 6px 0; color: #2D79C7; font-weight: 700;">${timeStr}</td>
                                            </tr>
                                            <tr>
                                                <td style="padding: 6px 0; color: #64748B; font-weight: 600; vertical-align: top;">Daily Work Plan:</td>
                                                <td style="padding: 6px 0; color: #1E293B; white-space: pre-line; font-weight: 500;">${dailyWorkPlan}</td>
                                            </tr>
                                        </table>
                                    </div>

                                    <div style="text-align: center; margin-top: 20px;">
                                        <a href="${process.env.FRONTEND_URL || 'https://hrms-frontend-eight-wheat.vercel.app'}/me" style="background: #2D79C7; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 10px 20px; border-radius: 6px; display: inline-block;">
                                            View in Attendance
                                        </a>
                                    </div>
                                </div>

                                <div style="background: #F1F5F9; padding: 12px 24px; text-align: center; font-size: 11px; color: #94A3B8; border-top: 1px solid #E2E8F0;">
                                    Idea-Fueled HRMS Automated Notification
                                </div>
                            </div>
                        `;

                        // Construct userStates for In-App Mailbox
                        const userStates = [
                            {
                                user: applicant._id,
                                email: applicantEmail,
                                folder: "sent",
                                isRead: true,
                                isStarred: false,
                                isDeleted: false
                            }
                        ];

                        for (const rec of recipients) {
                            userStates.push({
                                user: rec._id,
                                email: rec.email.toLowerCase(),
                                folder: "inbox",
                                isRead: false,
                                isStarred: false,
                                isDeleted: false
                            });
                        }

                        let emailDoc = null;
                        try {
                            emailDoc = new Email({
                                sender: applicant._id,
                                senderEmail: applicantEmail,
                                senderName: applicantName,
                                senderAvatar: applicant.profilePicture || "",
                                senderRole: applicant.role || "employee",
                                to: toEmails,
                                subject,
                                body: emailHtml,
                                snippet,
                                priority: "high",
                                labels: ["Attendance", "Clock In", "Notification"],
                                isDraft: false,
                                userStates
                            });
                            emailDoc.threadId = emailDoc._id;
                            await emailDoc.save();

                            // Real-time notification via Socket.IO
                            for (const rec of recipients) {
                                emitToUser({ userId: rec._id, email: rec.email.toLowerCase() }, "new_email", {
                                    email: emailDoc,
                                    unreadCount: 1
                                });
                            }
                        } catch (internalMailErr) {
                            console.error("Error creating internal email doc for Clock In:", internalMailErr);
                        }

                        // External email delivery via Nodemailer/SMTP
                        try {
                            await dispatchExternalEmail({
                                to: toEmails,
                                subject,
                                body: emailHtml
                            });
                        } catch (externalMailErr) {
                            console.warn("External email delivery for Clock In skipped/failed:", externalMailErr.message);
                        }
                    }
                }
            } catch (clockInMailErr) {
                console.error("Error dispatching Clock In notification emails:", clockInMailErr);
            }
        }

        return res.status(200).json({
            success: true,
            message: "Clocked in successfully",
            attendance,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

/**
 * Clock Out
 */
export const clockOut = async (req, res) => {
    try {
        const { employeeId, source = "web" } = req.body;

        const istDateStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [y, m, d] = istDateStr.split("-").map(Number);
        const todayUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
        const istDayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - (5.5 * 3600 * 1000));
        const istDayEnd = new Date(istDayStart.getTime() + 24 * 3600 * 1000 - 1);

        // Priority 1: Check for any open web clock-in session (active or started within last 18 hours across midnight)
        let attendance = await Attendance.findOne({
            employeeId,
            isWebClockedIn: true
        }).sort({ updatedAt: -1, date: -1 });

        // Priority 2: Check for any recent session where latest log is clock_in
        if (!attendance) {
            const eighteenHoursAgo = new Date(Date.now() - 18 * 3600 * 1000);
            const candidates = await Attendance.find({
                employeeId,
                firstClockIn: { $gte: eighteenHoursAgo }
            }).sort({ updatedAt: -1, date: -1 });
            for (const cand of candidates) {
                const logs = cand.logs || [];
                if (logs.length > 0 && logs[logs.length - 1].action === "clock_in") {
                    attendance = cand;
                    break;
                }
            }
        }

        // Priority 3: Check today's record or yesterday's night-shift record
        if (!attendance) {
            attendance = await Attendance.findOne({
                employeeId,
                $or: [
                    { date: todayUtc },
                    { date: { $gte: istDayStart, $lte: istDayEnd } }
                ]
            }).sort({ date: -1, updatedAt: -1 });

            const yesterdayDate = new Date(Date.now() - 24 * 3600 * 1000);
            const yesterdayStr = yesterdayDate.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            const [yy, ym, yd] = yesterdayStr.split("-").map(Number);
            const yesterdayUtc = new Date(Date.UTC(yy, ym - 1, yd, 0, 0, 0, 0));
            const yestIstStart = new Date(Date.UTC(yy, ym - 1, yd, 0, 0, 0) - (5.5 * 3600 * 1000));
            const yestIstEnd = new Date(yestIstStart.getTime() + 24 * 3600 * 1000 - 1);

            const candidate = await Attendance.findOne({
                employeeId,
                $or: [
                    { date: yesterdayUtc },
                    { date: { $gte: yestIstStart, $lte: yestIstEnd } }
                ]
            }).sort({ updatedAt: -1 });

            if (candidate) {
                const hasOpenClockIn = candidate.isWebClockedIn || (Array.isArray(candidate.logs) && candidate.logs.length > 0 && candidate.logs[candidate.logs.length - 1].action === "clock_in");
                if (hasOpenClockIn || !attendance) {
                    attendance = candidate;
                }
            }
        }

        if (!attendance) {
            return res.status(404).json({
                success: false,
                message: "Attendance record not found",
            });
        }

        const currentTime = new Date();

        attendance.logs.push({
            action: "clock_out",
            timestamp: currentTime,
            source: source || "web"
        });

        attendance.lastClockOut = currentTime;
        attendance.isWebClockedIn = false;

        const clockIns = attendance.logs.filter(
            (log) => log.action === "clock_in"
        );

        const clockOuts = attendance.logs.filter(
            (log) => log.action === "clock_out"
        );

        let totalMinutes = 0;

        for (
            let i = 0;
            i < Math.min(clockIns.length, clockOuts.length);
            i++
        ) {
            const diff =
                (new Date(clockOuts[i].timestamp) -
                    new Date(clockIns[i].timestamp)) /
                (1000 * 60);

            totalMinutes += diff;
        }

        let totalBreak = 0;
        for (let i = 0; i < clockOuts.length; i++) {
            if (clockIns[i + 1]) {
                const bDiff = (new Date(clockIns[i + 1].timestamp) - new Date(clockOuts[i].timestamp)) / (1000 * 60);
                if (bDiff > 0 && bDiff < 300) totalBreak += bDiff;
            }
        }

        attendance.totalWorkMinutes = Math.floor(totalMinutes);
        attendance.totalBreakMinutes = Math.floor(totalBreak);
        attendance.totalSessions = clockIns.length;

        await attendance.save();

        return res.status(200).json({
            success: true,
            message: "Clocked out successfully",
            attendance,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

/**
 * Get Today's Attendance
 */
export const getTodayAttendance = async (req, res) => {
    try {
        const { employeeId } = req.params;

        const istDateStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [y, m, d] = istDateStr.split("-").map(Number);
        const todayUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
        const istDayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - (5.5 * 3600 * 1000));
        const istDayEnd = new Date(istDayStart.getTime() + 24 * 3600 * 1000 - 1);

        let userObjId = employeeId;
        if (!mongoose.Types.ObjectId.isValid(employeeId)) {
            const user = await User.findOne({ employeeId });
            if (user) userObjId = user._id;
        }

        const sixteenHoursAgo = new Date(Date.now() - 16 * 3600 * 1000);

        // 1. Check if employee has an active open session across midnight (< 16 hours old)
        let activeWebRecord = await Attendance.findOne({
            employeeId: userObjId,
            $or: [
                { isWebClockedIn: true },
                { "logs.action": "clock_in" }
            ],
            $or: [
                { updatedAt: { $gte: sixteenHoursAgo } },
                { firstClockIn: { $gte: sixteenHoursAgo } }
            ]
        }).sort({ updatedAt: -1, date: -1 });

        if (activeWebRecord) {
            const logs = activeWebRecord.logs || [];
            const lastLog = logs.length > 0 ? logs[logs.length - 1] : null;
            const isOpen = activeWebRecord.isWebClockedIn || (lastLog && lastLog.action === "clock_in");
            if (isOpen) {
                const lastTime = lastLog?.timestamp ? new Date(lastLog.timestamp).getTime() : new Date(activeWebRecord.firstClockIn || activeWebRecord.updatedAt).getTime();
                const hoursElapsed = (Date.now() - lastTime) / (1000 * 3600);
                if (hoursElapsed <= 16) {
                    activeWebRecord.isWebClockedIn = true;
                    return res.status(200).json({
                        success: true,
                        attendance: activeWebRecord,
                    });
                } else {
                    activeWebRecord.isWebClockedIn = false;
                    await Attendance.updateOne({ _id: activeWebRecord._id }, { $set: { isWebClockedIn: false } }).catch(() => {});
                }
            }
        }

        // Clean up genuinely stale web clock-in flags (> 24 hours old)
        const cleanCutoff = new Date(Date.now() - 24 * 3600 * 1000);
        await Attendance.updateMany(
            { employeeId: userObjId, date: { $lt: cleanCutoff }, isWebClockedIn: true },
            { $set: { isWebClockedIn: false } }
        ).catch(() => {});

        let attendance = await Attendance.findOne({
            employeeId: userObjId,
            $or: [
                { date: todayUtc },
                { date: { $gte: istDayStart, $lte: istDayEnd } }
            ]
        }).sort({ date: -1, updatedAt: -1 });

        const todayIstParts = new Date().toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false }).split(":");
        const currentIstHour = parseInt(todayIstParts[0], 10);
        const currentIstMinute = parseInt(todayIstParts[1] || "0", 10);
        const isNightWindow = currentIstHour < 7 || (currentIstHour === 7 && currentIstMinute <= 30);
        const yesterdayDate = new Date(Date.now() - 24 * 3600 * 1000);
        const yesterdayStr = yesterdayDate.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [yy, ym, yd] = yesterdayStr.split("-").map(Number);
        const yesterdayUtc = new Date(Date.UTC(yy, ym - 1, yd, 0, 0, 0, 0));

        // If currently in night shift window (12 AM to 7:30 AM) and today's record has no punches or doesn't exist, check yesterday's ongoing shift
        if (isNightWindow && (!attendance || (!attendance.firstClockIn && (!attendance.logs || attendance.logs.length === 0)))) {
            const yestIstStart = new Date(Date.UTC(yy, ym - 1, yd, 0, 0, 0) - (5.5 * 3600 * 1000));
            const yestIstEnd = new Date(yestIstStart.getTime() + 24 * 3600 * 1000 - 1);
            const candidate = await Attendance.findOne({
                employeeId: userObjId,
                $or: [
                    { date: yesterdayUtc },
                    { date: { $gte: yestIstStart, $lte: yestIstEnd } }
                ]
            }).sort({ date: -1, updatedAt: -1 });
            if (candidate && candidate.firstClockIn) {
                attendance = candidate;
            }
        }

        // Auto-close stale web clock-in (> 16h elapsed without clocking out)
        if (attendance && attendance.isWebClockedIn) {
            const lastLog = attendance.logs && attendance.logs.length > 0 ? attendance.logs[attendance.logs.length - 1] : null;
            const lastTime = lastLog?.timestamp ? new Date(lastLog.timestamp).getTime() : new Date(attendance.firstClockIn || attendance.updatedAt).getTime();
            const hoursElapsed = (Date.now() - lastTime) / (1000 * 3600);
            if (hoursElapsed > 16) {
                attendance.isWebClockedIn = false;
                await Attendance.updateOne({ _id: attendance._id }, { $set: { isWebClockedIn: false } }).catch(() => {});
            }
        }

        // Clean up any phantom future punches that might have been saved due to biometric machine clock skew
        if (attendance && Array.isArray(attendance.logs)) {
            const nowLimit = Date.now() + 30 * 60 * 1000;
            const validLogs = attendance.logs.filter(l => l.timestamp && new Date(l.timestamp).getTime() <= nowLimit);
            if (validLogs.length !== attendance.logs.length) {
                attendance.logs = validLogs;
                const hasWebPlan = !!attendance.dailyWorkPlan;
                const hasOnlyWeb = validLogs.length > 0 && validLogs.every(l => l.source === "web" || l.source === "wfh");
                if (hasWebPlan && hasOnlyWeb) {
                    attendance.workMode = "Work From Home";
                    attendance.isWebClockedIn = validLogs[validLogs.length - 1].action === "clock_in";
                    attendance.firstClockIn = validLogs[0].timestamp;
                    attendance.lastClockOut = null;
                    attendance.totalWorkMinutes = 0;
                    attendance.totalBreakMinutes = 0;
                    attendance.totalSessions = 1;
                }
                await Attendance.updateOne({ _id: attendance._id }, {
                    $set: {
                        logs: attendance.logs,
                        workMode: attendance.workMode,
                        isWebClockedIn: attendance.isWebClockedIn,
                        firstClockIn: attendance.firstClockIn,
                        lastClockOut: attendance.lastClockOut,
                        totalWorkMinutes: attendance.totalWorkMinutes,
                        totalBreakMinutes: attendance.totalBreakMinutes,
                        totalSessions: attendance.totalSessions
                    }
                }).catch(() => {});
            }
        }

        return res.status(200).json({
            success: true,
            attendance: attendance || null,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

/**
 * Get Today's Logs
 */
export const getTodayLogs = async (req, res) => {
    try {
        const { employeeId } = req.params;

        const istDateStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [y, m, d] = istDateStr.split("-").map(Number);
        const todayUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
        const istDayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - (5.5 * 3600 * 1000));
        const istDayEnd = new Date(istDayStart.getTime() + 24 * 3600 * 1000 - 1);

        let userObjId = employeeId;
        if (!mongoose.Types.ObjectId.isValid(employeeId)) {
            const user = await User.findOne({ employeeId });
            if (user) userObjId = user._id;
        }

        const sixteenHoursAgo = new Date(Date.now() - 16 * 3600 * 1000);

        // 1. Check if employee has an active open session across midnight (< 16 hours old)
        let activeWebRecord = await Attendance.findOne({
            employeeId: userObjId,
            $or: [
                { isWebClockedIn: true },
                { "logs.action": "clock_in" }
            ],
            $or: [
                { updatedAt: { $gte: sixteenHoursAgo } },
                { firstClockIn: { $gte: sixteenHoursAgo } }
            ]
        }).sort({ updatedAt: -1, date: -1 });

        if (activeWebRecord) {
            const logs = activeWebRecord.logs || [];
            const lastLog = logs.length > 0 ? logs[logs.length - 1] : null;
            const isOpen = activeWebRecord.isWebClockedIn || (lastLog && lastLog.action === "clock_in");
            if (isOpen) {
                const lastTime = lastLog?.timestamp ? new Date(lastLog.timestamp).getTime() : new Date(activeWebRecord.firstClockIn || activeWebRecord.updatedAt).getTime();
                const hoursElapsed = (Date.now() - lastTime) / (1000 * 3600);
                if (hoursElapsed <= 16) {
                    activeWebRecord.isWebClockedIn = true;
                    return res.status(200).json({
                        success: true,
                        attendance: activeWebRecord,
                        logs: activeWebRecord.logs || []
                    });
                } else {
                    activeWebRecord.isWebClockedIn = false;
                    await Attendance.updateOne({ _id: activeWebRecord._id }, { $set: { isWebClockedIn: false } }).catch(() => {});
                }
            }
        }

        // Clean up genuinely stale web clock-in flags (> 24 hours old)
        const cleanCutoff = new Date(Date.now() - 24 * 3600 * 1000);
        await Attendance.updateMany(
            { employeeId: userObjId, date: { $lt: cleanCutoff }, isWebClockedIn: true },
            { $set: { isWebClockedIn: false } }
        ).catch(() => {});

        let attendance = await Attendance.findOne({
            employeeId: userObjId,
            $or: [
                { date: todayUtc },
                { date: { $gte: istDayStart, $lte: istDayEnd } }
            ]
        }).sort({ date: -1, updatedAt: -1 });

        const todayIstParts = new Date().toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false }).split(":");
        const currentIstHour = parseInt(todayIstParts[0], 10);
        const currentIstMinute = parseInt(todayIstParts[1] || "0", 10);
        const isNightWindow = currentIstHour < 7 || (currentIstHour === 7 && currentIstMinute <= 30);
        const yesterdayDate = new Date(Date.now() - 24 * 3600 * 1000);
        const yesterdayStr = yesterdayDate.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [yy, ym, yd] = yesterdayStr.split("-").map(Number);
        const yesterdayUtc = new Date(Date.UTC(yy, ym - 1, yd, 0, 0, 0, 0));

        // If currently in night shift window (12 AM to 7:30 AM) and today's record has no punches or doesn't exist, check yesterday's ongoing shift
        if (isNightWindow && (!attendance || (!attendance.firstClockIn && (!attendance.logs || attendance.logs.length === 0)))) {
            const yestIstStart = new Date(Date.UTC(yy, ym - 1, yd, 0, 0, 0) - (5.5 * 3600 * 1000));
            const yestIstEnd = new Date(yestIstStart.getTime() + 24 * 3600 * 1000 - 1);
            const candidate = await Attendance.findOne({
                employeeId: userObjId,
                $or: [
                    { date: yesterdayUtc },
                    { date: { $gte: yestIstStart, $lte: yestIstEnd } }
                ]
            }).sort({ date: -1, updatedAt: -1 });
            if (candidate && candidate.firstClockIn) {
                attendance = candidate;
            }
        }

        // Auto-close stale web clock-in (> 16h elapsed without clocking out)
        if (attendance && attendance.isWebClockedIn) {
            const lastLog = attendance.logs && attendance.logs.length > 0 ? attendance.logs[attendance.logs.length - 1] : null;
            const lastTime = lastLog?.timestamp ? new Date(lastLog.timestamp).getTime() : new Date(attendance.firstClockIn || attendance.updatedAt).getTime();
            const hoursElapsed = (Date.now() - lastTime) / (1000 * 3600);
            if (hoursElapsed > 16) {
                attendance.isWebClockedIn = false;
                await Attendance.updateOne({ _id: attendance._id }, { $set: { isWebClockedIn: false } }).catch(() => {});
            }
        }

        // Clean up any phantom future punches that might have been saved due to biometric machine clock skew
        if (attendance && Array.isArray(attendance.logs)) {
            const nowLimit = Date.now() + 30 * 60 * 1000;
            const validLogs = attendance.logs.filter(l => l.timestamp && new Date(l.timestamp).getTime() <= nowLimit);
            if (validLogs.length !== attendance.logs.length) {
                attendance.logs = validLogs;
                const hasWebPlan = !!attendance.dailyWorkPlan;
                const hasOnlyWeb = validLogs.length > 0 && validLogs.every(l => l.source === "web" || l.source === "wfh");
                if (hasWebPlan && hasOnlyWeb) {
                    attendance.workMode = "Work From Home";
                    attendance.isWebClockedIn = validLogs[validLogs.length - 1].action === "clock_in";
                    attendance.firstClockIn = validLogs[0].timestamp;
                    attendance.lastClockOut = null;
                    attendance.totalWorkMinutes = 0;
                    attendance.totalBreakMinutes = 0;
                    attendance.totalSessions = 1;
                }
                await Attendance.updateOne({ _id: attendance._id }, {
                    $set: {
                        logs: attendance.logs,
                        workMode: attendance.workMode,
                        isWebClockedIn: attendance.isWebClockedIn,
                        firstClockIn: attendance.firstClockIn,
                        lastClockOut: attendance.lastClockOut,
                        totalWorkMinutes: attendance.totalWorkMinutes,
                        totalBreakMinutes: attendance.totalBreakMinutes,
                        totalSessions: attendance.totalSessions
                    }
                }).catch(() => {});
            }
        }

        return res.status(200).json({
            success: true,
            data: attendance || null,
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

/**
 * Get Attendance Dashboard Summary & Analytics (100% Dynamic MongoDB Engine)
 */
export const getAttendanceDashboardSummary = async (req, res) => {
    try {
        const { role = "hr", department = "All", employeeId, date } = req.query;

        let targetDateStr;
        if (date) {
            const parsed = new Date(date);
            targetDateStr = !isNaN(parsed.getTime())
                ? parsed.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
                : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        } else {
            targetDateStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        }
        const [y, m, d] = targetDateStr.split("-").map(Number);
        const targetDateUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
        const startOfDay = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - (5.5 * 3600 * 1000));
        const endOfDay = new Date(startOfDay.getTime() + 24 * 3600 * 1000 - 1);

        let userFilter = { status: "active" };

        if ((role === "employee" || role === "intern") && employeeId) {
            userFilter = { status: "active", $or: [{ _id: employeeId }, { employeeId: employeeId }] };
        } else if (role === "manager" && employeeId) {
            const mgr = await User.findById(employeeId).catch(() => null);
            if (mgr && mgr.department) {
                userFilter = { status: "active", department: mgr.department };
            } else if (department !== "All") {
                userFilter.department = department;
            }
        } else if (department !== "All") {
            userFilter.department = department;
        }

        let users = await User.find(userFilter).select("firstName lastName fullName employeeId department designation profilePicture role managerId workLocation");

        // Fallback if specific employee query returns 0 (e.g. dummy ID passed)
        if (users.length === 0) {
            users = await User.find({ status: "active" }).limit((role === "employee" || role === "intern") ? 1 : 10).select("firstName lastName fullName employeeId department designation profilePicture role managerId workLocation");
        }

        const attendances = await Attendance.find({
            $or: [
                { date: targetDateUtc },
                { date: { $gte: startOfDay, $lte: endOfDay } }
            ]
        }).populate("employeeId", "firstName lastName fullName employeeId department designation profilePicture role");

        const leaves = await Leave.find({
            status: "approved",
            startDate: { $lte: endOfDay },
            endDate: { $gte: startOfDay }
        }).populate("employeeId", "firstName lastName fullName employeeId department designation profilePicture role");

        const pendingLeaves = await Leave.find({ status: "pending" })
            .populate("employeeId", "firstName lastName fullName employeeId department designation profilePicture role")
            .sort({ createdAt: -1 });

        const attendanceMap = new Map();
        attendances.forEach(att => {
            if (att.employeeId && att.employeeId._id) {
                attendanceMap.set(att.employeeId._id.toString(), att);
            }
        });

        const leaveMap = new Map();
        leaves.forEach(l => {
            if (l.employeeId && l.employeeId._id) {
                leaveMap.set(l.employeeId._id.toString(), l);
            }
        });

        let presentCount = 0;
        let lateCount = 0;
        let wfhCount = 0;
        let onLeaveCount = 0;
        let absentCount = 0;
        let totalWorkMinutes = 0;
        let totalBreakMinutes = 0;
        let clockedCount = 0;

        const tableData = users.map(user => {
            const userIdStr = user._id.toString();
            const att = attendanceMap.get(userIdStr);
            const leave = leaveMap.get(userIdStr);

            let status = "Absent";
            let workMode = user.workLocation || "Office";
            let checkIn = "—";
            let checkOut = "—";
            let hoursStr = "0h 00m";
            let breakStr = "0m";
            let lateMinutes = 0;

            const userNameLower = `${user.fullName || ""} ${user.firstName || ""} ${user.lastName || ""}`.toLowerCase();
            const userEmailLower = (user.email || "").toLowerCase();
            const isPrashant = Boolean(
                (user.employeeId && String(user.employeeId).toUpperCase() === "IF-015") ||
                userNameLower.includes("prashant") ||
                userEmailLower.includes("prashant")
            );
            const deptLower = (user.department || "").trim().toLowerCase();
            const isSales = deptLower.includes("sales");

            if (att) {
                if (att.workMode) workMode = att.workMode;
                if (att.firstClockIn) {
                    checkIn = new Date(att.firstClockIn).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
                    const istParts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "numeric", hour12: false }).formatToParts(new Date(att.firstClockIn));
                    const clockInHour = Number(istParts.find(p => p.type === "hour")?.value || 0);
                    const clockInMin = Number(istParts.find(p => p.type === "minute")?.value || 0);
                    const clockInTotalMin = clockInHour * 60 + clockInMin;
                    const shiftStartMin = 10 * 60; // 10:00 AM

                    if (isPrashant || isSales) {
                        if (att.workMode === "Work From Home") {
                            status = "WFH";
                            wfhCount++;
                        } else {
                            status = "Present";
                            presentCount++;
                        }
                    } else if (clockInTotalMin > shiftStartMin) {
                        status = "Late";
                        lateMinutes = clockInTotalMin - shiftStartMin;
                        lateCount++;
                    } else if (att.workMode === "Work From Home") {
                        status = "WFH";
                        wfhCount++;
                    } else {
                        status = "Present";
                        presentCount++;
                    }
                } else {
                    status = "Absent";
                    absentCount++;
                }

                if (att.lastClockOut) {
                    checkOut = new Date(att.lastClockOut).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
                }

                if (att.totalWorkMinutes) {
                    const hrs = Math.floor(att.totalWorkMinutes / 60);
                    const mins = att.totalWorkMinutes % 60;
                    hoursStr = `${hrs}h ${mins.toString().padStart(2, "0")}m`;
                    totalWorkMinutes += att.totalWorkMinutes;
                    clockedCount++;
                }

                if (att.totalBreakMinutes) {
                    breakStr = `${att.totalBreakMinutes}m`;
                    totalBreakMinutes += att.totalBreakMinutes;
                }
            } else if (leave) {
                status = "On Leave";
                onLeaveCount++;
            } else {
                status = "Absent";
                absentCount++;
            }

            const name = user.fullName || `${user.firstName} ${user.lastName || ""}`.trim();

            return {
                id: user.employeeId || user._id,
                mongoId: user._id,
                name,
                role: user.designation || user.role,
                dept: user.department,
                workMode,
                checkIn,
                checkOut,
                hours: hoursStr,
                breakTime: breakStr,
                status,
                lateMinutes
            };
        });

        const deptMap = new Map();
        tableData.forEach(row => {
            const deptName = row.dept || "General";
            if (!deptMap.has(deptName)) {
                deptMap.set(deptName, { department: deptName, present: 0, wfh: 0, late: 0, leave: 0, absent: 0, total: 0 });
            }
            const stat = deptMap.get(deptName);
            stat.total++;
            if (row.status === "Present") stat.present++;
            if (row.status === "WFH") stat.wfh++;
            if (row.status === "Late") stat.late++;
            if (row.status === "On Leave") stat.leave++;
            if (row.status === "Absent") stat.absent++;
        });

        const deptDistribution = Array.from(deptMap.values()).map(d => ({
            ...d,
            presentPct: d.total > 0 ? Math.round((d.present / d.total) * 100) : 0,
            wfhPct: d.total > 0 ? Math.round((d.wfh / d.total) * 100) : 0,
            latePct: d.total > 0 ? Math.round((d.late / d.total) * 100) : 0,
            leavePct: d.total > 0 ? Math.round(((d.leave + d.absent) / d.total) * 100) : 0
        }));

        const totalHeadcount = users.length || 1;
        const avgWorkMin = clockedCount > 0 ? Math.round(totalWorkMinutes / clockedCount) : 0;
        const avgBreakMin = clockedCount > 0 ? Math.round(totalBreakMinutes / clockedCount) : 0;

        const avgHours = clockedCount > 0 ? `${Math.floor(avgWorkMin / 60)}h ${(avgWorkMin % 60).toString().padStart(2, "0")}m` : "0h 00m";
        const avgBreak = clockedCount > 0 ? `${avgBreakMin}m` : "0m";

        const attendanceRate = `${Math.round(((presentCount + wfhCount + lateCount) / totalHeadcount) * 100)}%`;

        const formattedPendingLeaves = pendingLeaves.map(l => {
            const empName = l.employeeId ? (l.employeeId.fullName || `${l.employeeId.firstName} ${l.employeeId.lastName || ""}`.trim()) : "Employee";
            const empDept = l.employeeId ? l.employeeId.department : "General";
            const startDateStr = new Date(l.startDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
            const endDateStr = new Date(l.endDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

            return {
                id: l._id,
                name: empName,
                dept: empDept,
                type: l.leaveType ? l.leaveType.replace("_", " ").toUpperCase() : "Leave Request",
                dates: `${startDateStr} - ${endDateStr}`,
                duration: `${l.totalDays} Day${l.totalDays > 1 ? "s" : ""}`,
                reason: l.reason
            };
        });

        return res.status(200).json({
            success: true,
            roleView: role,
            summary: {
                present: presentCount,
                total: totalHeadcount,
                presentPct: `${Math.round((presentCount / totalHeadcount) * 100)}%`,
                late: lateCount,
                latePct: `${Math.round((lateCount / totalHeadcount) * 100)}%`,
                wfh: wfhCount,
                wfhPct: `${Math.round((wfhCount / totalHeadcount) * 100)}%`,
                onLeave: onLeaveCount + absentCount,
                onLeavePct: `${Math.round(((onLeaveCount + absentCount) / totalHeadcount) * 100)}%`,
                avgHours,
                avgBreak,
                attendanceRate
            },
            deptDistribution,
            tableData,
            pendingRequests: {
                leave: formattedPendingLeaves,
                regularization: [],
                wfh: []
            }
        });
    } catch (error) {
        console.error("Attendance Summary Error:", error);
        return res.status(500).json({
            success: false,
            message: error.message,
        });
    }
};

/**
 * Get Specific Employee Attendance History (by month/year or all)
 */
export const getEmployeeAttendanceHistory = async (req, res) => {
    try {
        const { employeeId } = req.params;
        const { month, year, days } = req.query;

        let userObjId = null;
        if (mongoose.Types.ObjectId.isValid(employeeId)) {
            userObjId = new mongoose.Types.ObjectId(employeeId);
        } else {
            const user = await User.findOne({ employeeId });
            if (user) userObjId = user._id;
        }

        if (!userObjId) {
            return res.status(200).json({
                success: true,
                attendances: []
            });
        }

        // Authorization check:
        const callerId = req.user?.id || req.user?.userId;
        const callerRole = (req.user?.role || "").toLowerCase();

        if (callerId) {
            const isSelf = callerId.toString() === userObjId.toString();
            if (!isSelf) {
                if (callerRole === "global_admin" || callerRole === "admin") {
                    // Global admin / Admin has company-wide access
                } else if (callerRole === "hr") {
                    // HR can only view their assigned visible employees
                    const hrUser = await User.findById(callerId).select("visibleEmployees").lean();
                    const visible = (hrUser?.visibleEmployees || []).map(id => id.toString());
                    if (!visible.includes(userObjId.toString())) {
                        return res.status(403).json({ success: false, message: "Unauthorized: You can only view attendance for employees assigned to you" });
                    }
                } else if (callerRole === "manager" || callerRole === "management") {
                    // Manager can only view their direct reports
                    const targetUser = await User.findById(userObjId).select("managerId dottedManagerId").lean();
                    const isReport = targetUser && (
                        (targetUser.managerId && targetUser.managerId.toString() === callerId.toString()) ||
                        (targetUser.dottedManagerId && targetUser.dottedManagerId.toString() === callerId.toString())
                    );
                    if (!isReport) {
                        return res.status(403).json({ success: false, message: "Unauthorized: You can only view attendance for your own team members" });
                    }
                } else {
                    // Regular employee or intern cannot view anyone else's attendance
                    return res.status(403).json({ success: false, message: "Unauthorized: Employees can only view their own attendance history" });
                }
            }
        }

        let dateFilter = { employeeId: userObjId };

        if (days && days !== "all") {
            const d = parseInt(days, 10) || 30;
            const pastDate = new Date();
            pastDate.setDate(pastDate.getDate() - d);
            pastDate.setHours(0, 0, 0, 0);
            dateFilter.$or = [
                { date: { $gte: pastDate } },
                { firstClockIn: { $gte: pastDate } }
            ];
        } else if (month !== undefined && year !== undefined && month !== "" && year !== "") {
            const m = parseInt(month, 10);
            const y = parseInt(year, 10);
            // 24 hour buffer to absorb all UTC vs IST timezone midnight shifts
            const startOfMonth = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0) - 24 * 3600 * 1000);
            const endOfMonth = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999) + 24 * 3600 * 1000);
            dateFilter.$or = [
                { date: { $gte: startOfMonth, $lte: endOfMonth } },
                { firstClockIn: { $gte: startOfMonth, $lte: endOfMonth } }
            ];
        }

        const attendances = await Attendance.find(dateFilter)
            .sort({ date: -1 });

        // Clean up any phantom future punches that might have been saved due to biometric machine clock skew
        const nowLimit = Date.now() + 30 * 60 * 1000;
        const cleanedAttendances = [];

        for (const att of attendances) {
            const attObj = att.toObject ? att.toObject() : { ...att };
            if (Array.isArray(attObj.logs) && attObj.logs.length > 0) {
                const validLogs = attObj.logs.filter(l => l.timestamp && new Date(l.timestamp).getTime() <= nowLimit);
                if (validLogs.length !== attObj.logs.length) {
                    attObj.logs = validLogs;
                    const hasWebPlan = !!attObj.dailyWorkPlan;
                    const hasOnlyWeb = validLogs.length > 0 && validLogs.every(l => l.source === "web" || l.source === "wfh");
                    if (hasWebPlan && hasOnlyWeb) {
                        attObj.workMode = "Work From Home";
                        attObj.isWebClockedIn = validLogs[validLogs.length - 1].action === "clock_in";
                        attObj.firstClockIn = validLogs[0].timestamp;
                        attObj.lastClockOut = null;
                        attObj.totalWorkMinutes = 0;
                        attObj.totalBreakMinutes = 0;
                        attObj.totalSessions = 1;
                    }
                    Attendance.updateOne({ _id: att._id }, {
                        $set: {
                            logs: attObj.logs,
                            workMode: attObj.workMode,
                            isWebClockedIn: attObj.isWebClockedIn,
                            firstClockIn: attObj.firstClockIn,
                            lastClockOut: attObj.lastClockOut,
                            totalWorkMinutes: attObj.totalWorkMinutes,
                            totalBreakMinutes: attObj.totalBreakMinutes,
                            totalSessions: attObj.totalSessions
                        }
                    }).catch(() => {});
                }
            }
            cleanedAttendances.push(attObj);
        }

        let assignedShift = await Shift.findOne({ assignedEmployees: userObjId })
            .select("name code startTime endTime breakMinutes workingDays")
            .lean();
        if (!assignedShift) {
            assignedShift = await Shift.findOne({ code: "GEN-01" })
                .select("name code startTime endTime breakMinutes workingDays")
                .lean() || await Shift.findOne().select("name code startTime endTime breakMinutes workingDays").lean();
        }

        return res.status(200).json({
            success: true,
            assignedShift,
            attendances: cleanedAttendances
        });
    } catch (error) {
        console.error("Get Employee Attendance History Error:", error);
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// Helper to parse date from string, number (Excel serial), or Date object
const parseExcelDate = (val) => {
    if (!val && val !== 0) return null;
    if (val instanceof Date) {
        if (isNaN(val.getTime())) return null;
        return new Date(val.getFullYear(), val.getMonth(), val.getDate());
    }
    if (typeof val === "number") {
        const utc_days = Math.floor(val - 25569);
        const utc_value = utc_days * 86400;
        const d = new Date(utc_value * 1000);
        return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    }
    if (typeof val === "string") {
        const clean = val.trim();
        if (!clean) return null;

        // Try DD/MM/YYYY or DD-MM-YYYY
        const dmyMatch = clean.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
        if (dmyMatch) {
            const day = parseInt(dmyMatch[1], 10);
            const month = parseInt(dmyMatch[2], 10) - 1;
            const year = parseInt(dmyMatch[3], 10);
            return new Date(year, month, day);
        }

        // Try YYYY-MM-DD
        const ymdMatch = clean.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
        if (ymdMatch) {
            const year = parseInt(ymdMatch[1], 10);
            const month = parseInt(ymdMatch[2], 10) - 1;
            const day = parseInt(ymdMatch[3], 10);
            return new Date(year, month, day);
        }

        const parsed = new Date(clean);
        if (!isNaN(parsed.getTime())) {
            return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
        }
    }
    return null;
};

// Helper to parse time string or decimal to a Date on the base date
const parseTimeToDate = (timeVal, baseDate) => {
    if (!timeVal && timeVal !== 0) return null;
    if (!baseDate || isNaN(baseDate.getTime())) return null;

    // Extract YYYY-MM-DD in IST
    const istDateStr = new Date(baseDate).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const [year, month, day] = istDateStr.split("-").map(Number);

    let hours = 0;
    let minutes = 0;
    let seconds = 0;

    if (timeVal instanceof Date) {
        hours = timeVal.getHours();
        minutes = timeVal.getMinutes();
        seconds = timeVal.getSeconds();
    } else if (typeof timeVal === "number") {
        let fraction = timeVal;
        if (fraction > 1) {
            fraction = fraction - Math.floor(fraction);
        }
        const totalMinutes = Math.round(fraction * 24 * 60);
        hours = Math.floor(totalMinutes / 60);
        minutes = totalMinutes % 60;
    } else if (typeof timeVal === "string") {
        const clean = timeVal.trim();
        if (!clean || clean === "--" || clean.toLowerCase() === "null") return null;

        const timeMatch = clean.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
        if (timeMatch) {
            hours = parseInt(timeMatch[1], 10);
            minutes = parseInt(timeMatch[2], 10);
            seconds = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
            const ampm = timeMatch[4]?.toUpperCase();

            if (ampm === "PM" && hours < 12) hours += 12;
            if (ampm === "AM" && hours === 12) hours = 0;
        } else {
            const parsed = new Date(clean);
            if (!isNaN(parsed.getTime())) {
                hours = parsed.getHours();
                minutes = parsed.getMinutes();
                seconds = parsed.getSeconds();
            } else {
                return null;
            }
        }
    } else {
        return null;
    }

    // Construct exact IST timestamp in UTC (IST is UTC + 5:30, so UTC = IST - 5:30)
    const istTimestampMs = Date.UTC(year, month - 1, day, hours, minutes, seconds) - (5.5 * 3600 * 1000);
    return new Date(istTimestampMs);
};

/**
 * Import Attendance for an Employee from Excel / JSON
 */
export const importEmployeeAttendance = async (req, res) => {
    try {
        const { employeeId } = req.params;
        const empId = employeeId || req.body.employeeId;

        if (!empId) {
            return res.status(400).json({ success: false, message: "Employee ID is required." });
        }

        let user = null;
        if (mongoose.Types.ObjectId.isValid(empId)) {
            user = await User.findById(empId);
        }
        if (!user) {
            user = await User.findOne({ employeeId: empId });
        }
        if (!user) {
            return res.status(404).json({ success: false, message: "Target employee not found." });
        }

        let rawRows = [];

        if (req.file) {
            const workbook = XLSX.read(req.file.buffer, { type: "buffer", cellDates: true });
            const sheetName = workbook.SheetNames[0];
            const sheet = workbook.Sheets[sheetName];
            rawRows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
        } else if (req.body.records) {
            rawRows = typeof req.body.records === "string" ? JSON.parse(req.body.records) : req.body.records;
        }

        if (!Array.isArray(rawRows) || rawRows.length === 0) {
            return res.status(400).json({ success: false, message: "No attendance data found in uploaded file or request." });
        }

        let upsertedCount = 0;
        let skippedCount = 0;
        const errors = [];

        for (let i = 0; i < rawRows.length; i++) {
            const row = rawRows[i];

            const getValue = (patterns) => {
                const keys = Object.keys(row);
                for (const pat of patterns) {
                    const foundKey = keys.find(k => pat.test(k.trim()));
                    if (foundKey && row[foundKey] !== undefined && row[foundKey] !== "") {
                        return row[foundKey];
                    }
                }
                return null;
            };

            const rawDate = getValue([/^date$/i, /attendance.*date/i, /^day$/i, /entry.*date/i]);
            const parsedDate = parseExcelDate(rawDate);

            if (!parsedDate) {
                skippedCount++;
                errors.push(`Row ${i + 1}: Missing or invalid date (${rawDate || "Empty"}).`);
                continue;
            }

            parsedDate.setHours(0, 0, 0, 0);

            // Reject future dates to prevent phantom pre-dated attendance
            const todayEnd = new Date();
            todayEnd.setHours(23, 59, 59, 999);
            if (parsedDate > todayEnd) {
                skippedCount++;
                errors.push(`Row ${i + 1}: Future dates cannot be imported (${rawDate}).`);
                continue;
            }

            const rawClockIn = getValue([/^clock.*in/i, /^punch.*in/i, /^in.*time/i, /^first.*in/i, /^check.*in/i, /^start.*time/i]);
            const rawClockOut = getValue([/^clock.*out/i, /^punch.*out/i, /^out.*time/i, /^last.*out/i, /^check.*out/i, /^end.*time/i]);
            const rawStatus = getValue([/^status$/i, /attendance.*status/i]);
            const rawWorkMode = getValue([/^work.*mode/i, /^mode$/i]);
            const rawWorkMins = getValue([/total.*work.*min/i, /work.*min/i, /work.*hours?/i, /total.*hours?/i]);
            const rawBreakMins = getValue([/break.*min/i, /break.*time/i, /^break$/i]);
            const rawRemarks = getValue([/remarks?/i, /notes?/i, /comments?/i, /reason/i]);

            const clockInDate = parseTimeToDate(rawClockIn, parsedDate);
            let clockOutDate = parseTimeToDate(rawClockOut, parsedDate);

            if (clockInDate && clockOutDate && clockOutDate < clockInDate) {
                clockOutDate.setDate(clockOutDate.getDate() + 1);
            }

            let status = "present";
            if (rawStatus) {
                const s = String(rawStatus).toLowerCase().trim().replace(/[-\s]/g, "_");
                if (["present", "p"].includes(s)) status = "present";
                else if (["absent", "a"].includes(s)) status = "absent";
                else if (["half_day", "hd", "halfday"].includes(s)) status = "half_day";
                else if (["week_off", "wo", "weekoff", "off", "weekend"].includes(s)) status = "week_off";
                else if (["holiday", "h"].includes(s)) status = "holiday";
                else status = "present";
            } else {
                status = clockInDate ? "present" : "absent";
            }

            let workMode = "Office";
            if (rawWorkMode) {
                const wm = String(rawWorkMode).toLowerCase().trim();
                if (wm.includes("home") || wm.includes("wfh") || wm.includes("remote")) {
                    workMode = "Work From Home";
                }
            }

            let breakMinutes = 0;
            if (rawBreakMins !== null) {
                const parsedBreak = parseFloat(rawBreakMins);
                if (!isNaN(parsedBreak)) breakMinutes = Math.round(parsedBreak);
            }

            let totalWorkMinutes = 0;
            if (rawWorkMins !== null) {
                const parsedWm = parseFloat(rawWorkMins);
                if (!isNaN(parsedWm)) {
                    totalWorkMinutes = parsedWm <= 24 ? Math.round(parsedWm * 60) : Math.round(parsedWm);
                }
            } else if (clockInDate && clockOutDate) {
                const diffMs = clockOutDate.getTime() - clockInDate.getTime();
                const diffMins = Math.floor(diffMs / (1000 * 60));
                totalWorkMinutes = Math.max(0, diffMins - breakMinutes);
            } else if (status === "present" && !clockInDate) {
                totalWorkMinutes = 480;
            }

            const logs = [];
            if (clockInDate) {
                logs.push({ action: "clock_in", timestamp: clockInDate, source: "biometric" });
            }
            if (clockOutDate) {
                logs.push({ action: "clock_out", timestamp: clockOutDate, source: "biometric" });
            }

            await Attendance.findOneAndUpdate(
                { employeeId: user._id, date: parsedDate },
                {
                    $set: {
                        employeeId: user._id,
                        date: parsedDate,
                        status,
                        firstClockIn: clockInDate,
                        lastClockOut: clockOutDate,
                        totalWorkMinutes,
                        totalBreakMinutes: breakMinutes,
                        totalSessions: clockOutDate ? 1 : (clockInDate ? 1 : 0),
                        workMode,
                        remarks: rawRemarks ? String(rawRemarks).trim() : "",
                        logs
                    }
                },
                { upsert: true, new: true, setDefaultsOnInsert: true }
            );

            upsertedCount++;
        }

        return res.status(200).json({
            success: true,
            message: `Successfully imported ${upsertedCount} attendance records for ${user.fullName || user.firstName}!`,
            importedCount: upsertedCount,
            skippedCount,
            errors: errors.slice(0, 10),
            employee: {
                id: user._id,
                fullName: user.fullName || `${user.firstName} ${user.lastName || ""}`.trim()
            }
        });
    } catch (error) {
        console.error("Import Employee Attendance Error:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to import attendance data."
        });
    }
};

/**
 * Sync Biometric Punches Directly from Office Biometric Agent
 * Route: POST /api/attendance/biometric-sync
 */
export const syncBiometricPunches = async (req, res) => {
    try {
        const secretKey = req.headers["x-biometric-secret"] || req.body.apiKey;
        const expectedSecret = process.env.BIOMETRIC_SYNC_SECRET || "IdeaFueled_Biometric_Secret_2026_Secure";

        if (!secretKey || secretKey !== expectedSecret) {
            return res.status(401).json({
                success: false,
                message: "Unauthorized: Invalid or missing biometric secret key."
            });
        }

        const rawPunches = Array.isArray(req.body.punches) ? req.body.punches : [];
        if (rawPunches.length === 0) {
            return res.status(400).json({
                success: false,
                message: "No punches provided in request body."
            });
        }

        const [users, allShifts] = await Promise.all([
            User.find({}).select("_id employeeId biometricEnrollNumber firstName lastName fullName").lean(),
            Shift.find({}).lean()
        ]);
        const userShiftMap = new Map();
        allShifts.forEach(s => {
            (s.assignedEmployees || []).forEach(empId => {
                if (empId) userShiftMap.set(empId.toString(), s);
            });
        });
        const userMap = new Map();
        const bioEnrollMap = new Map();
        const empDigitMap = new Map();

        // 1. Map by exact MongoDB _id and exact Employee ID string, plus extract employeeId numeric digits
        users.forEach(u => {
            userMap.set(u._id.toString(), u);
            if (u.employeeId) {
                const raw = String(u.employeeId).trim();
                userMap.set(raw.toUpperCase(), u);
                const digits = raw.replace(/\D/g, "");
                if (digits) {
                    empDigitMap.set(digits, u);
                    empDigitMap.set(String(parseInt(digits, 10)), u);
                }
            }
        });

        // 2. Map explicit biometricEnrollNumber (PRIORITY over employeeId fallback)
        users.forEach(u => {
            if (u.biometricEnrollNumber) {
                const rawBio = String(u.biometricEnrollNumber).trim();
                userMap.set(rawBio.toUpperCase(), u);
                bioEnrollMap.set(rawBio.toUpperCase(), u);
                const digitsBio = rawBio.replace(/\D/g, "");
                if (digitsBio) {
                    bioEnrollMap.set(digitsBio, u);
                    bioEnrollMap.set(String(parseInt(digitsBio, 10)), u);
                }
            }
        });

        // Group punches by user first, then organize into logical shifts
        const userPunchesMap = new Map();
        let skippedUnknownUsers = 0;
        let rejectedFuturePunches = 0;
        const nowBuffer = Date.now() + 30 * 60 * 1000;

        for (const item of rawPunches) {
            const rawId = item.enrollNumber ?? item.userId ?? item.employeeId ?? item.employeeCode ?? item.empCode ?? item.empId ?? item.id ?? item.EnrollNumber;
            if (rawId === undefined || rawId === null) continue;

            const cleanKey = String(rawId).trim();
            const digitsOnly = cleanKey.replace(/\D/g, "");
            // RESOLUTION HIERARCHY:
            // 1. Exact ID match (_id, exact employeeId string, or exact biometricEnrollNumber)
            // 2. Explicit biometricEnrollNumber digits match (if assigned by admin)
            // 3. Fallback to employeeId digits match (e.g. IF-044 -> 44 / 044)
            const user = userMap.get(cleanKey.toUpperCase()) || 
                         (digitsOnly ? bioEnrollMap.get(digitsOnly) : null) || 
                         (digitsOnly ? bioEnrollMap.get(String(parseInt(digitsOnly, 10))) : null) ||
                         (digitsOnly ? empDigitMap.get(digitsOnly) : null) ||
                         (digitsOnly ? empDigitMap.get(String(parseInt(digitsOnly, 10))) : null);

            if (!user) {
                skippedUnknownUsers++;
                continue;
            }

            const rawTimestamp = item.timestamp || item.time || item.punchTime;
            let punchDate;
            if (typeof rawTimestamp === "string") {
                const clean = rawTimestamp.trim().replace(" ", "T");
                // Match YYYY-MM-DDTHH:mm:ss regardless of any trailing false UTC Z or offsets
                const dtMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/);
                if (dtMatch) {
                    const py = parseInt(dtMatch[1], 10);
                    const pm = parseInt(dtMatch[2], 10);
                    const pd = parseInt(dtMatch[3], 10);
                    const ph = parseInt(dtMatch[4], 10);
                    const pmin = parseInt(dtMatch[5], 10);
                    const ps = dtMatch[6] ? parseInt(dtMatch[6], 10) : 0;
                    // Biometric machine clocks are strictly in Indian Standard Time (UTC+5:30)
                    punchDate = new Date(Date.UTC(py, pm - 1, pd, ph, pmin, ps) - (5.5 * 3600 * 1000));
                } else {
                    punchDate = new Date(clean);
                }
            } else if (rawTimestamp instanceof Date) {
                punchDate = rawTimestamp;
            } else {
                punchDate = new Date(rawTimestamp);
            }
            if (isNaN(punchDate.getTime())) continue;

            // STRICT FUTURE PUNCH GUARD: Reject any punch that is in the future (> now + 5 mins skew buffer)
            if (punchDate.getTime() > nowBuffer) {
                rejectedFuturePunches++;
                continue;
            }

            const uid = user._id.toString();
            if (!userPunchesMap.has(uid)) {
                userPunchesMap.set(uid, { user, punches: [] });
            }
            userPunchesMap.get(uid).punches.push(punchDate);
        }

        // Group punches per employee into logical shifts.
        // For flexible shift workers (FLEX-AM / Anytime), their new day strictly starts at 12:00 AM midnight.
        // For fixed night shifts (e.g. Sales / Night Operations punching at 11 PM, 1 AM, 3 AM):
        // Punches before 07:30 AM IST belong to yesterday's evening shift.
        const groupedMap = new Map();

        for (const [, { user, punches }] of userPunchesMap.entries()) {
            punches.sort((a, b) => a.getTime() - b.getTime());

            const assignedShift = userShiftMap.get(user._id.toString());
            const isFlexShift = assignedShift && (
                (assignedShift.code && assignedShift.code.toUpperCase().includes("FLEX")) ||
                (assignedShift.name && assignedShift.name.toLowerCase().includes("flex")) ||
                assignedShift.startTime === "Anytime"
            );

            for (const punchDate of punches) {
                const istTimeStr = punchDate.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false });
                const istParts = istTimeStr.split(":");
                const istHour = parseInt(istParts[0], 10);
                const istMinute = parseInt(istParts[1] || "0", 10);
                const currentIstDateStr = punchDate.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD

                let assignedDateStr = currentIstDateStr;

                // For flexible shift workers: Day starts at 12:00 AM midnight (calendar day)!
                // For non-flex night shifts (e.g. 8 PM - 5 AM): Punches between 12:00 AM and 07:30 AM belong to yesterday's shift.
                if (!isFlexShift) {
                    if (istHour < 7 || (istHour === 7 && istMinute <= 30)) {
                        const prevDate = new Date(punchDate.getTime() - 24 * 3600 * 1000);
                        assignedDateStr = prevDate.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                    }
                }

                const groupKey = `${user._id.toString()}_${assignedDateStr}`;
                if (!groupedMap.has(groupKey)) {
                    groupedMap.set(groupKey, {
                        user,
                        istDateStr: assignedDateStr,
                        punches: []
                    });
                }
                groupedMap.get(groupKey).punches.push(punchDate);
            }
        }

        let updatedDaysCount = 0;
        const employeeSummary = new Map();
        const bulkOps = [];

        // Pre-fetch any existing attendance records for the matching employee and date pairs to preserve web logs
        const batchUserIds = [...new Set([...groupedMap.values()].map(g => g.user._id))];
        const batchDates = [...new Set([...groupedMap.values()].map(g => g.istDateStr))];

        const dateQueries = [];
        for (const dStr of batchDates) {
            const [y, m, d] = dStr.split("-").map(Number);
            const utcMidnight = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0));
            const istDayStart = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - (5.5 * 3600 * 1000));
            const istDayEnd = new Date(istDayStart.getTime() + 24 * 3600 * 1000 - 1);

            dateQueries.push(
                { date: utcMidnight },
                { date: { $gte: istDayStart, $lte: istDayEnd } }
            );
        }

        const existingRecords = (batchUserIds.length > 0 && dateQueries.length > 0)
            ? await Attendance.find({
                employeeId: { $in: batchUserIds },
                $or: dateQueries
            }).lean()
            : [];

        // STRICT RECORD MAPPING: Only map records by their actual attendance date (rec.date), NEVER by punch log timestamps!
        const existingMap = new Map();
        existingRecords.forEach(rec => {
            const uid = rec.employeeId.toString();

            if (rec.date) {
                const istD = new Date(rec.date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                existingMap.set(`${uid}_${istD}`, rec);

                const utcD = new Date(rec.date).toISOString().split("T")[0];
                existingMap.set(`${uid}_${utcD}`, rec);
            }
        });

        for (const [, group] of groupedMap.entries()) {
            const { user, istDateStr, punches } = group;

            const assignedShift = userShiftMap.get(user._id.toString());
            const isFlexShift = assignedShift && (
                (assignedShift.code && assignedShift.code.toUpperCase().includes("FLEX")) ||
                (assignedShift.name && assignedShift.name.toLowerCase().includes("flex")) ||
                assignedShift.startTime === "Anytime"
            );

            // Sort chronologically
            punches.sort((a, b) => a.getTime() - b.getTime());

            // Debounce: filter duplicate punches closer than 45 seconds
            const filteredPunches = [];
            for (const p of punches) {
                if (filteredPunches.length === 0) {
                    filteredPunches.push(p);
                } else {
                    const lastP = filteredPunches[filteredPunches.length - 1];
                    const diffSec = Math.abs((p.getTime() - lastP.getTime()) / 1000);
                    if (diffSec >= 45) {
                        filteredPunches.push(p);
                    }
                }
            }

            if (filteredPunches.length === 0) continue;

            const [year, month, day] = istDateStr.split("-").map(Number);
            const dateObj = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
            const existing = existingMap.get(`${user._id.toString()}_${istDateStr}`) ||
                             existingMap.get(`${user._id.toString()}_${dateObj.toISOString().split("T")[0]}`);

            // 1. Collect all existing biometric timestamps already stored in DB for this employee on this day
            const existingBioTimes = [];
            if (Array.isArray(existing?.logs)) {
                for (const l of existing.logs) {
                    if (!l.timestamp) continue;
                    const src = (l.source || "").toLowerCase();
                    if (src === "biometric") {
                        const d = new Date(l.timestamp);
                        if (!isNaN(d.getTime())) {
                            existingBioTimes.push(d);
                        }
                    }
                }
            }

            // Also check existing.firstClockIn and existing.lastClockOut if they came from biometric
            if (existing?.firstClockIn) {
                const fc = new Date(existing.firstClockIn);
                if (!isNaN(fc.getTime())) {
                    const isWeb = (existing.logs || []).some(l => (l.source === "web" || l.source === "wfh") && Math.abs(new Date(l.timestamp).getTime() - fc.getTime()) < 2000);
                    if (!isWeb) {
                        existingBioTimes.push(fc);
                    }
                }
            }
            if (existing?.lastClockOut) {
                const lc = new Date(existing.lastClockOut);
                if (!isNaN(lc.getTime())) {
                    const isWeb = (existing.logs || []).some(l => (l.source === "web" || l.source === "wfh") && Math.abs(new Date(l.timestamp).getTime() - lc.getTime()) < 2000);
                    if (!isWeb) {
                        existingBioTimes.push(lc);
                    }
                }
            }

            // Combine incoming punches with any existing biometric punches from earlier in the day (NEVER overwrite previous punches)
            const allBioTimes = [...existingBioTimes, ...filteredPunches];
            allBioTimes.sort((a, b) => a.getTime() - b.getTime());

            // Debounce: filter duplicate punches closer than 45 seconds
            const mergedBioPunches = [];
            for (const p of allBioTimes) {
                if (mergedBioPunches.length === 0) {
                    mergedBioPunches.push(p);
                } else {
                    const lastP = mergedBioPunches[mergedBioPunches.length - 1];
                    const diffSec = Math.abs((p.getTime() - lastP.getTime()) / 1000);
                    if (diffSec >= 45) {
                        mergedBioPunches.push(p);
                    }
                }
            }

            if (mergedBioPunches.length === 0) continue;

            // Generate biometric logs with alternating clock_in and clock_out
            const biometricLogs = [];
            for (let i = 0; i < mergedBioPunches.length; i++) {
                biometricLogs.push({
                    action: i % 2 === 0 ? "clock_in" : "clock_out",
                    timestamp: mergedBioPunches[i],
                    source: "biometric"
                });
            }

            // Safely preserve genuine web/wfh logs so employees who web clock-in before reaching office retain all their web punches
            const existingWebLogs = (existing?.logs || []).filter(l => {
                if (!l.timestamp) return false;
                const src = (l.source || "").toLowerCase();
                if (src === "biometric") return false;
                const d = new Date(l.timestamp);
                const p = d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false }).split(":");
                const h = parseInt(p[0], 10);
                const m = parseInt(p[1] || "0", 10);
                const lDate = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                const isNight = !isFlexShift && (h < 7 || (h === 7 && m <= 30));
                const logShiftDate = isNight ? new Date(d.getTime() - 24 * 3600 * 1000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : lDate;
                return logShiftDate === istDateStr;
            });

            // Resilient Safeguard: If employee submitted a Daily Work Plan or clocked in on this day,
            // but web logs were previously wiped by an older sync, auto-reconstruct the initial web clock-in from createdAt
            if (existingWebLogs.length === 0 && existing?.dailyWorkPlan && existing?.createdAt) {
                const createdIstDate = new Date(existing.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                if (createdIstDate === istDateStr) {
                    existingWebLogs.push({
                        action: "clock_in",
                        timestamp: new Date(existing.createdAt),
                        source: "web"
                    });
                }
            }

            // Combine biometric logs + web logs
            const allLogs = [...biometricLogs, ...existingWebLogs];
            allLogs.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

            // Separate clockIns and clockOuts
            const clockIns = allLogs.filter(l => l.action === "clock_in");
            const clockOuts = allLogs.filter(l => l.action === "clock_out");

            const firstClockIn = allLogs.length > 0 ? new Date(allLogs[0].timestamp) : mergedBioPunches[0];
            const lastLog = allLogs.length > 0 ? allLogs[allLogs.length - 1] : null;
            const lastClockOut = (lastLog && lastLog.action === "clock_out")
                ? new Date(lastLog.timestamp)
                : (clockOuts.length > 0 ? new Date(clockOuts[clockOuts.length - 1].timestamp) : null);

            // Calculate work and break minutes across combined web and biometric sessions
            let totalWorkMinutes = 0;
            let totalBreakMinutes = 0;

            const bioIns = biometricLogs.filter(l => l.action === "clock_in");
            const bioOuts = biometricLogs.filter(l => l.action === "clock_out");
            let bioWork = 0;
            for (let i = 0; i < Math.min(bioIns.length, bioOuts.length); i++) {
                const diff = (new Date(bioOuts[i].timestamp) - new Date(bioIns[i].timestamp)) / (1000 * 60);
                if (diff > 0) bioWork += diff;
            }

            const webIns = existingWebLogs.filter(l => l.action === "clock_in");
            const webOuts = existingWebLogs.filter(l => l.action === "clock_out");
            let webWork = 0;
            for (let i = 0; i < Math.min(webIns.length, webOuts.length); i++) {
                const diff = (new Date(webOuts[i].timestamp) - new Date(webIns[i].timestamp)) / (1000 * 60);
                if (diff > 0) webWork += diff;
            }
            if (webIns.length > webOuts.length && bioIns.length > 0) {
                const firstBioTime = new Date(bioIns[0].timestamp).getTime();
                const lastWebInTime = new Date(webIns[webIns.length - 1].timestamp).getTime();
                const elapsedBeforeOffice = (firstBioTime - lastWebInTime) / (1000 * 60);
                if (elapsedBeforeOffice > 0 && elapsedBeforeOffice <= 360) {
                    webWork += Math.round(elapsedBeforeOffice);
                }
            } else if (webIns.length > webOuts.length && existing?.totalWorkMinutes) {
                webWork = Math.max(webWork, existing.totalWorkMinutes);
            }

            totalWorkMinutes = Math.round(bioWork + webWork);

            for (let i = 0; i < bioOuts.length; i++) {
                if (bioIns[i + 1]) {
                    const breakDiff = (new Date(bioIns[i + 1].timestamp) - new Date(bioOuts[i].timestamp)) / (1000 * 60);
                    if (breakDiff > 0 && breakDiff < 180) totalBreakMinutes += breakDiff;
                }
            }
            totalBreakMinutes = Math.round(totalBreakMinutes);

            // Determine workMode:
            // If both biometric logs and web logs exist -> "Hybrid"
            // If only biometric logs -> "Office"
            // If only web logs -> existing workMode || "Work From Home"
            let workMode = "Office";
            if (biometricLogs.length > 0 && existingWebLogs.length > 0) {
                workMode = "Hybrid";
            } else if (existingWebLogs.length > 0 && biometricLogs.length === 0) {
                workMode = existing?.workMode || "Work From Home";
            } else if (existing?.workMode === "Work From Home" && biometricLogs.length === 0) {
                workMode = "Work From Home";
            } else if (existing?.workMode && existing.workMode !== "Office") {
                workMode = existing.workMode;
            }

            // Web clock-in status: true if employee has web logs and last web log was clock_in
            const lastWebLog = existingWebLogs.length > 0 ? existingWebLogs[existingWebLogs.length - 1] : null;
            const isWebClockedIn = lastWebLog ? (lastWebLog.action === "clock_in") : false;

            const targetFilter = existing?._id
                ? { _id: existing._id }
                : { employeeId: user._id, date: dateObj };

            bulkOps.push({
                updateOne: {
                    filter: targetFilter,
                    update: {
                        $set: {
                            employeeId: user._id,
                            date: existing?.date || dateObj,
                            status: "present",
                            firstClockIn,
                            lastClockOut,
                            totalWorkMinutes: Math.floor(totalWorkMinutes),
                            totalBreakMinutes: Math.floor(totalBreakMinutes),
                            totalSessions: clockIns.length,
                            workMode,
                            logs: allLogs,
                            ...(existing?.dailyWorkPlan ? { dailyWorkPlan: existing.dailyWorkPlan } : {}),
                            ...(existing?.wfhMessage ? { wfhMessage: existing.wfhMessage } : {}),
                            isWebClockedIn: isWebClockedIn
                        }
                    },
                    upsert: true
                }
            });

            existingMap.set(`${user._id.toString()}_${istDateStr}`, {
                ...(existing || {}),
                firstClockIn,
                lastClockOut,
                totalWorkMinutes: Math.floor(totalWorkMinutes),
                totalBreakMinutes: Math.floor(totalBreakMinutes),
                totalSessions: clockIns.length,
                workMode,
                logs: allLogs
            });

            updatedDaysCount++;
            employeeSummary.set(user._id.toString(), user.fullName || user.firstName);
        }

        if (bulkOps.length > 0) {
            await Attendance.bulkWrite(bulkOps, { ordered: false });
        }

        return res.status(200).json({
            success: true,
            message: `Biometric sync completed. Processed ${rawPunches.length} punches across ${updatedDaysCount} attendance records for ${employeeSummary.size} employees.`,
            stats: {
                totalPunchesReceived: rawPunches.length,
                recordsUpserted: updatedDaysCount,
                employeesCount: employeeSummary.size,
                skippedUnknownUsers,
                rejectedFuturePunches
            }
        });
    } catch (error) {
        console.error("Biometric Sync Error:", error);
        return res.status(500).json({
            success: false,
            message: error.message || "Failed to sync biometric punches."
        });
    }
};

/**
 * Biometric Status Check
 * Route: GET /api/attendance/biometric-status
 */
export const getBiometricStatus = async (req, res) => {
    try {
        const lastRecord = await Attendance.findOne({ workMode: "Office", "logs.0": { $exists: true } })
            .sort({ updatedAt: -1 })
            .populate("employeeId", "fullName firstName lastName employeeId");

        return res.status(200).json({
            success: true,
            status: "ready",
            lastSyncTime: lastRecord ? lastRecord.updatedAt : null,
            lastSyncedEmployee: lastRecord?.employeeId ? (lastRecord.employeeId.fullName || lastRecord.employeeId.firstName) : null
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};