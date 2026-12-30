import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import {
    Clock,
    Calendar,
    User,
    Users,
    Hourglass,
    LogIn,
    Home,
    FileText,
    ShieldAlert,
    Umbrella,
    Award,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Info,
    Plus,
    Search,
    MoreVertical,
    Trophy,
    MessageSquare,
    Heart,
    Send,
    BookOpen,
    Camera,
    Trash2,
    CheckCircle2,
    Check,
    AlertCircle,
    ArrowUpRight,
    BarChart3,
    Sparkles,
    Paperclip,
    Eye,
    XCircle,
    X,
    Bold,
    Italic,
    Underline,
    List,
    ListOrdered,
    RemoveFormatting
} from "lucide-react";
import { toast } from "sonner";
import { getLeaveSummary, getLeaveHistory, getAllHolidays, applyLeave, cancelLeave, clockIn, clockOut, getTodayAttendanceLogs, requestCompOffCredit } from "../../services/dashboard.service";
import { getEmployeeAttendanceHistory } from "../../services/attendance.service";
import { uploadProfilePicture, updateProfilePicture } from "../../services/auth.service";
import { getAllEmployees } from "../../services/employee.service";
import { useAuth } from "../../context/AuthContext";
import { Avatar } from "../../components/SharedComponents";
import { isManagementUser } from "../../utils/roleUtils";
import ConfirmDialog from "../../components/ConfirmDialog";
import { usePersistentTab } from "../../hooks/usePersistentTab";

/* ──────────────────────────────────────────�/* ─────────────────────────────────────────────
   ATTENDANCE TAB COMPONENTS (ENTERPRISE THEME BLUE UI)
───────────────────────────────────────────── */

const AnalogClock = () => {
    const [time, setTime] = useState(new Date());

    useEffect(() => {
        let animationFrameId;
        const updateClock = () => {
            setTime(new Date());
            animationFrameId = requestAnimationFrame(updateClock);
        };
        animationFrameId = requestAnimationFrame(updateClock);
        return () => cancelAnimationFrame(animationFrameId);
    }, []);

    const seconds = time.getSeconds() + time.getMilliseconds() / 1000;
    const minutes = time.getMinutes() + seconds / 60;
    const hours = (time.getHours() % 12) + minutes / 60;

    const secondDeg = seconds * 6;
    const minuteDeg = minutes * 6;
    const hourDeg = hours * 30;

    const monthStr = time.toLocaleDateString("en-US", { month: "short" }).toUpperCase();
    const dayNum = time.getDate();

    return (
        <div className="relative w-36 h-36 sm:w-48 sm:h-48 rounded-full bg-gradient-to-br from-white via-slate-50 to-slate-100 border-[5px] sm:border-[6px] border-slate-200/90 shadow-[0_16px_38px_rgba(15,23,42,0.14),0_6px_16px_rgba(45,121,199,0.12),inset_0_3px_6px_rgba(255,255,255,1),inset_0_-4px_8px_rgba(0,0,0,0.08)] flex items-center justify-center shrink-0 select-none transform transition-all hover:scale-105 duration-300">
            {/* Outer Subtle Glass Inner Ring */}
            <div className="absolute inset-1.5 rounded-full border border-slate-200/70 shadow-[inset_0_2px_4px_rgba(0,0,0,0.04)] bg-white/50 pointer-events-none" />

            {/* Minute Track Ticks (60 Ticks) */}
            {[...Array(60)].map((_, i) => {
                if (i % 5 === 0) return null; // Hour ticks rendered separately
                return (
                    <div
                        key={i}
                        className="absolute w-full h-full flex justify-center pt-2"
                        style={{ transform: `rotate(${i * 6}deg)` }}
                    >
                        <div className="w-[1px] h-1.5 bg-slate-300/80" />
                    </div>
                );
            })}

            {/* 3D Hour Markers (12 Hours) */}
            {[...Array(12)].map((_, i) => {
                const isMajor = i % 3 === 0;
                return (
                    <div
                        key={i}
                        className="absolute w-full h-full flex justify-center pt-2"
                        style={{ transform: `rotate(${i * 30}deg)` }}
                    >
                        <div
                            className={`rounded-full transition-all ${
                                isMajor
                                    ? "w-1.5 h-4 bg-gradient-to-b from-[#2D79C7] to-[#1F5EA8] shadow-xs border border-white/60"
                                    : "w-1 h-2.5 bg-slate-400/80"
                            }`}
                        />
                    </div>
                );
            })}

            {/* Brand Logo at 12 o'clock position */}
            <div className="absolute top-[26%] text-center pointer-events-none">
                <span className="text-[9.5px] font-black text-[#2D79C7] tracking-widest uppercase font-mono drop-shadow-xs">
                    IDEA FUELED
                </span>
            </div>

            {/* Live Date Window at 6 o'clock position */}
            <div className="absolute bottom-[24%] text-center pointer-events-none">
                <span className="inline-block px-2 py-0.5 rounded bg-slate-100 border border-slate-200/90 text-[9.5px] font-extrabold text-slate-700 font-mono shadow-2xs">
                    {monthStr} {dayNum}
                </span>
            </div>

            {/* 3D Hour Hand */}
            <div
                className="absolute w-full h-full flex justify-center items-center pointer-events-none z-10"
                style={{ transform: `rotate(${hourDeg}deg)` }}
            >
                <div className="w-2 h-12 bg-gradient-to-r from-[#1F5EA8] via-[#2D79C7] to-[#144277] rounded-full origin-bottom -translate-y-6 shadow-[0_4px_12px_rgba(15,23,42,0.3)] border border-white/40" />
            </div>

            {/* 3D Minute Hand */}
            <div
                className="absolute w-full h-full flex justify-center items-center pointer-events-none z-10"
                style={{ transform: `rotate(${minuteDeg}deg)` }}
            >
                <div className="w-1.5 h-16 bg-gradient-to-r from-[#144277] via-[#2D79C7] to-[#1F5EA8] rounded-full origin-bottom -translate-y-8 shadow-[0_4px_12px_rgba(15,23,42,0.3)] border border-white/40" />
            </div>

            {/* 3D Second Hand with Counterweight Tail */}
            <div
                className="absolute w-full h-full flex justify-center items-center pointer-events-none z-20"
                style={{ transform: `rotate(${secondDeg}deg)` }}
            >
                <div className="relative flex flex-col items-center origin-bottom -translate-y-7">
                    <div className="w-0.5 h-18 bg-rose-500 shadow-[0_2px_8px_rgba(244,63,94,0.5)]" />
                    {/* Counterweight Tail */}
                    <div className="w-1.5 h-4 bg-rose-600 rounded-full -mt-1 shadow-xs" />
                </div>
            </div>

            {/* 3D Metallic Watch Crown / Center Pin */}
            <div className="w-4 h-4 bg-gradient-to-br from-white via-slate-100 to-[#2D79C7] border-2 border-white rounded-full z-30 shadow-lg flex items-center justify-center">
                <div className="w-1.5 h-1.5 rounded-full bg-[#144277] shadow-inner" />
            </div>
        </div>
    );
};

const calculatePunctualityStatus = (clockInTime, dept = "", userObj = null, shiftObj = null) => {
    if (!clockInTime) return { status: "off", label: "", tag: "", isLate: false };
    const dateObj = new Date(clockInTime);
    
    // Parse in IST
    const istParts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "numeric", hour12: false }).formatToParts(dateObj);
    const hours = Number(istParts.find(p => p.type === "hour")?.value || 0);
    const minutes = Number(istParts.find(p => p.type === "minute")?.value || 0);
    const totalMinutes = hours * 60 + minutes;

    const formattedTime = dateObj.toLocaleTimeString("en-US", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    });

    let currentTargetUser = userObj;
    if (!currentTargetUser) {
        try {
            currentTargetUser = JSON.parse(sessionStorage.getItem("user") || localStorage.getItem("user") || "null");
        } catch (_) {}
    }

    const userName = `${currentTargetUser?.firstName || ""} ${currentTargetUser?.lastName || ""} ${currentTargetUser?.fullName || ""} ${currentTargetUser?.name || ""}`.toLowerCase();
    const userEmail = (currentTargetUser?.email || "").toLowerCase();
    const isPrashant = userName.includes("prashant") || userEmail.includes("prashant") || String(currentTargetUser?.employeeId || currentTargetUser?.id || "").toUpperCase() === "IF-015";

    const isSales = (dept || currentTargetUser?.department || "").toString().trim().toLowerCase().includes("sales");
    if (isPrashant || isSales) {
        return {
            status: "on_time",
            label: "On Time",
            tag: "On Time",
            timeStr: formattedTime,
            isLate: false
        };
    }

    // Determine shift late cutoff
    const effectiveShift = shiftObj || currentTargetUser?.shift;
    let lateCutoff = 10 * 60; // default 10:00 AM (600 mins)
    let shiftStartRef = 510;
    if (effectiveShift?.startTime && typeof effectiveShift.startTime === "string") {
        const match = effectiveShift.startTime.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
        if (match) {
            let sh = parseInt(match[1], 10);
            const sm = parseInt(match[2], 10);
            if (match[3]?.toUpperCase() === "PM" && sh < 12) sh += 12;
            if (match[3]?.toUpperCase() === "AM" && sh === 12) sh = 0;
            const sMins = sh * 60 + sm;
            if (sMins < 420 || sMins > 720) {
                shiftStartRef = sMins;
                lateCutoff = (sMins + 90) % 1440;
            }
        }
    }

    let isLate = false;
    let lateMinsTotal = 0;
    if (lateCutoff > shiftStartRef) {
        if (totalMinutes > lateCutoff) {
            isLate = true;
            lateMinsTotal = totalMinutes - lateCutoff;
        }
    } else {
        if (totalMinutes > lateCutoff && totalMinutes < shiftStartRef) {
            isLate = true;
            lateMinsTotal = totalMinutes >= lateCutoff ? (totalMinutes - lateCutoff) : (totalMinutes + 1440 - lateCutoff);
        }
    }

    if (!isLate) {
        return {
            status: "on_time",
            label: "On Time",
            tag: "On Time",
            timeStr: formattedTime,
            isLate: false
        };
    } else {
        const lateHrs = Math.floor(lateMinsTotal / 60);
        const lateMins = lateMinsTotal % 60;

        let lateStr = "";
        if (lateHrs > 0 && lateMins > 0) {
            lateStr = `${lateHrs}h ${lateMins}m`;
        } else if (lateHrs > 0) {
            lateStr = `${lateHrs}h`;
        } else {
            lateStr = `${lateMins}m`;
        }

        return {
            status: "late",
            label: `Late by ${lateStr}`,
            tag: `Late by ${lateStr}`,
            lateDurationStr: lateStr,
            timeStr: formattedTime,
            isLate: true,
            lateMinutes: lateMinsTotal
        };
    }
};

const WebClockInModal = ({ isOpen, onClose, onSubmit }) => {
    const editorRef = useRef(null);
    const [htmlContent, setHtmlContent] = useState("");
    const [plainText, setPlainText] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const handleInput = () => {
        if (!editorRef.current) return;
        const html = editorRef.current.innerHTML;
        const text = (editorRef.current.innerText || editorRef.current.textContent || "").trim();
        setHtmlContent(html);
        setPlainText(text);
    };

    // Rich paste handler: preserves bold, italic, bullet lists and structure from ChatGPT, Notion, Word
    const handlePaste = (e) => {
        e.preventDefault();
        const clipboardHtml = e.clipboardData.getData("text/html");
        const clipboardText = e.clipboardData.getData("text/plain");

        if (clipboardHtml) {
            try {
                const parser = new DOMParser();
                const doc = parser.parseFromString(clipboardHtml, "text/html");

                // Remove dangerous or clutter tags
                doc.querySelectorAll("script, style, meta, link, iframe, object, embed").forEach(el => el.remove());

                // Strip inline color/background styles that clash with UI while keeping structural tags
                doc.querySelectorAll("*").forEach(el => {
                    el.removeAttribute("style");
                    el.removeAttribute("class");
                    el.removeAttribute("id");
                });

                const cleanHtml = doc.body.innerHTML;
                document.execCommand("insertHTML", false, cleanHtml);
            } catch (err) {
                document.execCommand("insertText", false, clipboardText);
            }
        } else if (clipboardText) {
            const lines = clipboardText.split(/\r?\n/);
            const formatted = lines.map(line => line.trim() ? `<div>${line}</div>` : `<div><br></div>`).join("");
            document.execCommand("insertHTML", false, formatted);
        }

        handleInput();
    };

    const executeCommand = (command, value = null) => {
        if (!editorRef.current) return;
        editorRef.current.focus();
        document.execCommand(command, false, value);
        handleInput();
    };

    if (!isOpen) return null;

    const trimmedLength = plainText.length;

    const handleSubmit = async (e) => {
        e.preventDefault();
        const text = plainText.trim();
        if (!text) {
            toast.error("Please enter your daily work plan before clocking in.");
            return;
        }
        if (text.length < 20) {
            toast.error("Daily work plan must be at least 20 characters long. Please write your tasks that have to do today.");
            return;
        }
        setSubmitting(true);
        try {
            const finalContent = htmlContent.trim() || text;
            await onSubmit(finalContent);
            if (editorRef.current) editorRef.current.innerHTML = "";
            setHtmlContent("");
            setPlainText("");
            onClose();
        } catch (err) {
            console.error(err);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none animate-fadeIn">
            <div className="bg-white border border-slate-200 rounded-[14px] shadow-2xl w-full max-w-lg overflow-hidden text-left transform transition-all duration-200">
                
                {/* Header */}
                <div className="px-6 py-4.5 border-b border-slate-150 flex items-center justify-between bg-white">
                    <div>
                        <h3 className="text-base font-bold text-slate-800 tracking-tight">Clock &quot;In&quot; Request</h3>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-medium">
                            An automated email with your plan will be sent to your Reporting Manager and Global Admins.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-all cursor-pointer"
                    >
                        <X className="w-5 h-5 stroke-[2.2]" />
                    </button>
                </div>

                {/* Body Form */}
                <form onSubmit={handleSubmit} className="p-6 space-y-4">
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 block">
                            Daily Work Plan / Comments <span className="text-rose-500">*</span>
                        </label>

                        {/* Rich Text Editor Container */}
                        <div className="border border-slate-200 rounded-[12px] overflow-hidden focus-within:border-[#2D79C7] focus-within:ring-1 focus-within:ring-[#2D79C7] transition-all bg-white shadow-2xs">
                            {/* Toolbar */}
                            <div className="flex items-center gap-1 p-1.5 bg-slate-50/90 border-b border-slate-200 select-none">
                                <button
                                    type="button"
                                    onMouseDown={(e) => { e.preventDefault(); executeCommand("bold"); }}
                                    title="Bold (Ctrl+B)"
                                    className="p-1.5 hover:bg-white text-slate-700 hover:text-[#2D79C7] rounded-md transition-colors cursor-pointer border border-transparent hover:border-slate-200"
                                >
                                    <Bold className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onMouseDown={(e) => { e.preventDefault(); executeCommand("italic"); }}
                                    title="Italic (Ctrl+I)"
                                    className="p-1.5 hover:bg-white text-slate-700 hover:text-[#2D79C7] rounded-md transition-colors cursor-pointer border border-transparent hover:border-slate-200"
                                >
                                    <Italic className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onMouseDown={(e) => { e.preventDefault(); executeCommand("underline"); }}
                                    title="Underline (Ctrl+U)"
                                    className="p-1.5 hover:bg-white text-slate-700 hover:text-[#2D79C7] rounded-md transition-colors cursor-pointer border border-transparent hover:border-slate-200"
                                >
                                    <Underline className="w-3.5 h-3.5" />
                                </button>

                                <span className="h-4 w-px bg-slate-200 mx-1" />

                                <button
                                    type="button"
                                    onMouseDown={(e) => { e.preventDefault(); executeCommand("insertUnorderedList"); }}
                                    title="Bullet Points"
                                    className="p-1.5 hover:bg-white text-slate-700 hover:text-[#2D79C7] rounded-md transition-colors cursor-pointer border border-transparent hover:border-slate-200"
                                >
                                    <List className="w-3.5 h-3.5" />
                                </button>
                                <button
                                    type="button"
                                    onMouseDown={(e) => { e.preventDefault(); executeCommand("insertOrderedList"); }}
                                    title="Numbered List"
                                    className="p-1.5 hover:bg-white text-slate-700 hover:text-[#2D79C7] rounded-md transition-colors cursor-pointer border border-transparent hover:border-slate-200"
                                >
                                    <ListOrdered className="w-3.5 h-3.5" />
                                </button>

                                <span className="h-4 w-px bg-slate-200 mx-1" />

                                <button
                                    type="button"
                                    onMouseDown={(e) => { e.preventDefault(); executeCommand("removeFormat"); }}
                                    title="Clear Formatting"
                                    className="p-1.5 hover:bg-white text-slate-400 hover:text-rose-600 rounded-md transition-colors cursor-pointer border border-transparent hover:border-slate-200 ml-auto"
                                >
                                    <RemoveFormatting className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            {/* Editable Canvas */}
                            <div className="relative">
                                <div
                                    ref={editorRef}
                                    contentEditable
                                    onInput={handleInput}
                                    onPaste={handlePaste}
                                    className="w-full min-h-[140px] max-h-[260px] overflow-y-auto p-3.5 text-xs text-slate-800 focus:outline-none leading-relaxed select-text [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_b]:font-bold [&_strong]:font-bold [&_p]:mb-1 [&_div]:min-h-[1em]"
                                    style={{ wordBreak: "break-word" }}
                                />

                                {/* Placeholder when empty */}
                                {!plainText && (
                                    <div
                                        onClick={() => editorRef.current?.focus()}
                                        className="absolute top-3.5 left-3.5 text-slate-400 text-xs pointer-events-none select-none font-medium leading-relaxed pr-6"
                                    >
                                        What tasks or projects will you work on today? (Paste directly from ChatGPT or write in bullet points...)
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Counter & Validation status */}
                        <div className="flex items-center justify-between text-[11px] font-mono pt-0.5">
                            <span className={trimmedLength >= 20 ? "text-emerald-600 font-bold" : "text-amber-600 font-bold"}>
                                {trimmedLength >= 20 ? "✓ Min 20 characters met" : `${trimmedLength}/20 min chars required`}
                            </span>
                            <span className="font-bold text-slate-400">
                                {trimmedLength} chars
                            </span>
                        </div>
                    </div>

                    {/* Highlighted Note */}
                    <div className="flex items-start gap-2.5 p-3 bg-amber-50/90 border border-amber-200/90 rounded-[10px] text-amber-900 shadow-2xs">
                        <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div className="text-xs font-semibold leading-relaxed">
                            <span className="font-extrabold text-amber-800 uppercase tracking-wide text-[10.5px] mr-1.5">Note:</span>
                            Please write your tasks that have to do today. (Min 20 characters you have to write for your daily task plan)
                        </div>
                    </div>

                    {/* Footer buttons */}
                    <div className="flex items-center justify-end gap-3 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-5 py-2.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-all cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="px-6 py-2.5 rounded-lg text-xs font-bold text-white bg-[#2D79C7] hover:bg-[#1F5EA8] shadow-sm transition-all cursor-pointer disabled:opacity-50"
                        >
                            {submitting ? "Submitting..." : "Clock In & Send Plan"}
                        </button>
                    </div>
                </form>

            </div>
        </div>
    );
};

const NotifyEmployeeSelector = ({ selectedEmployees, setSelectedEmployees }) => {
    const [allEmployees, setAllEmployees] = useState([]);
    const [searchQuery, setSearchQuery] = useState("");
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef(null);

    useEffect(() => {
        const fetchEmps = async () => {
            try {
                const res = await getAllEmployees({ all: "true" });
                if (res.data?.success && res.data.employees) {
                    setAllEmployees(res.data.employees);
                } else if (res.data?.employees) {
                    setAllEmployees(res.data.employees);
                } else if (Array.isArray(res.data)) {
                    setAllEmployees(res.data);
                }
            } catch (err) {
                console.error("Error fetching employees for notify selector:", err);
            }
        };
        fetchEmps();
    }, []);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const filtered = allEmployees.filter((emp) => {
        const isSelected = selectedEmployees.some((s) => (s._id || s.id) === (emp._id || emp.id));
        if (isSelected) return false;

        const name = `${emp.firstName || ""} ${emp.lastName || ""} ${emp.name || ""}`.toLowerCase();
        const empId = (emp.employeeId || "").toLowerCase();
        const q = searchQuery.toLowerCase().trim();

        if (!q) return true;
        return name.includes(q) || empId.includes(q);
    });

    const handleSelect = (emp) => {
        setSelectedEmployees([...selectedEmployees, emp]);
        setSearchQuery("");
        setIsOpen(false);
    };

    const handleRemove = (empIdToRemove) => {
        setSelectedEmployees(selectedEmployees.filter((e) => (e._id || e.id) !== empIdToRemove));
    };

    return (
        <div className="space-y-1.5 text-left relative" ref={containerRef}>
            <div className="flex items-center justify-between">
                <label className="text-slate-700 text-xs font-bold block">
                    Notify Colleagues
                </label>
                <span className="text-[10px] text-slate-400 font-medium">
                    (Manager &amp; Global Admins auto-notified)
                </span>
            </div>

            {/* Selected Employee Pills */}
            {selectedEmployees.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                    {selectedEmployees.map((emp) => {
                        const empId = emp._id || emp.id;
                        const empName = emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || emp.name || "Employee";
                        return (
                            <span
                                key={empId}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-[#2D79C7] border border-blue-200 shadow-2xs animate-fadeIn"
                            >
                                <Avatar src={emp.profilePicture} name={empName} size="w-4 h-4 text-[9px]" />
                                <span>{empName}</span>
                                <button
                                    type="button"
                                    onClick={() => handleRemove(empId)}
                                    className="hover:bg-blue-100 p-0.5 rounded-full text-[#2D79C7] transition-all cursor-pointer"
                                >
                                    <X className="w-3 h-3" />
                                </button>
                            </span>
                        );
                    })}
                </div>
            )}

            {/* Input Field */}
            <div className="relative">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                    type="text"
                    value={searchQuery}
                    onFocus={() => setIsOpen(true)}
                    onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setIsOpen(true);
                    }}
                    placeholder="Search employee"
                    className="w-full bg-white border border-slate-200 text-slate-800 text-xs font-medium pl-9 pr-3.5 py-2.5 rounded-lg focus:outline-none focus:border-[#2D79C7] focus:ring-1 focus:ring-[#2D79C7] transition-all shadow-2xs"
                />

                {/* Dropdown Overlay */}
                {isOpen && (
                    <div className="absolute left-0 right-0 bottom-full mb-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl z-50 max-h-48 overflow-y-auto divide-y divide-slate-100">
                        {filtered.length === 0 ? (
                            <div className="p-3 text-center text-xs font-semibold text-slate-400">
                                {searchQuery ? "No matching employees found" : "All employees selected"}
                            </div>
                        ) : (
                            filtered.map((emp) => {
                                const empId = emp._id || emp.id;
                                const empName = emp.fullName || `${emp.firstName || ""} ${emp.lastName || ""}`.trim() || emp.name || "Employee";
                                const empCode = emp.employeeId ? `(${emp.employeeId})` : "";
                                const designation = emp.designation || emp.role || "Team Member";

                                return (
                                    <button
                                        key={empId}
                                        type="button"
                                        onClick={() => handleSelect(emp)}
                                        className="w-full px-3.5 py-2 flex items-center justify-between hover:bg-blue-50/70 transition-colors text-left cursor-pointer group"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <Avatar src={emp.profilePicture} name={empName} size="w-7 h-7" textSize="text-xs" />
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-slate-800 group-hover:text-[#2D79C7] truncate">
                                                    {empName} <span className="text-[10.5px] font-mono text-slate-400 font-normal">{empCode}</span>
                                                </p>
                                                <p className="text-[10px] font-semibold text-slate-400 truncate">
                                                    {designation}
                                                </p>
                                            </div>
                                        </div>
                                        <Plus className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#2D79C7] shrink-0" />
                                    </button>
                                );
                            })
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

const WfhRequestModal = ({ isOpen, onClose, onSubmitSuccess }) => {
    const { user } = useAuth();
    const [fromDate, setFromDate] = useState("");
    const [toDate, setToDate] = useState("");
    const [note, setNote] = useState("");
    const [selectedEmployees, setSelectedEmployees] = useState([]);
    const [submitting, setSubmitting] = useState(false);

    // Calculate duration days
    const calculateDays = () => {
        if (!fromDate || !toDate) return 0;
        const start = new Date(fromDate);
        const end = new Date(toDate);
        const diff = end.getTime() - start.getTime();
        if (diff < 0) return 0;
        return Math.ceil(diff / (1000 * 60 * 60 * 24)) + 1;
    };

    const daysCount = calculateDays();

    if (!isOpen) return null;

    const userRole = (user?.role || user?.userRole || "").toLowerCase();
    const userEmail = (user?.email || "").toLowerCase();
    const isGlobalAdmin = userRole === "global_admin" || userRole === "admin" || userRole === "management" ||
        ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com", "prashant@ideafueled.com", "puneet@ideafueled.com"].includes(userEmail);
    const minWfhDate = isGlobalAdmin ? undefined : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!fromDate || !toDate) {
            toast.error("Please select valid From and To dates.");
            return;
        }
        if (daysCount <= 0) {
            toast.error("To date must be after or equal to From date.");
            return;
        }
        if (!isGlobalAdmin && minWfhDate && fromDate < minWfhDate) {
            toast.error("You cannot apply for Work From Home on a past date. Only Global Admins can apply for past dates.");
            return;
        }

        setSubmitting(true);
        try {
            const employeeId = user?._id || user?.id;
            const res = await applyLeave({
                employeeId,
                leaveType: "wfh",
                startDate: fromDate,
                endDate: toDate,
                totalDays: daysCount,
                reason: (note || "").trim() || "Work From Home Request",
                notifyEmployees: selectedEmployees.map(e => e._id || e.id).filter(Boolean)
            });
            if (res.data?.success) {
                toast.success(res.data?.message || "Work From Home request submitted for approval!");
                if (typeof onSubmitSuccess === "function") onSubmitSuccess(res.data.leave);
                onClose();
                setFromDate("");
                setToDate("");
                setNote("");
                setSelectedEmployees([]);
            } else {
                toast.error(res.data?.message || "Failed to submit WFH request.");
            }
        } catch (err) {
            console.error("WFH request error:", err);
            toast.error(err.response?.data?.message || "Failed to submit Work From Home request.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex justify-end z-50 select-none animate-fadeIn">
            <div className="bg-white border-l border-slate-200 shadow-2xl w-full max-w-md h-full flex flex-col justify-between transform transition-all duration-300">
                
                {/* Header */}
                <div>
                    <div className="px-6 py-5 border-b border-slate-150 flex items-center justify-between bg-white">
                        <h3 className="text-base font-bold text-slate-800 tracking-tight">Request work from home</h3>
                        <button
                            type="button"
                            onClick={onClose}
                            className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-all cursor-pointer"
                        >
                            <X className="w-5 h-5 stroke-[2.2]" />
                        </button>
                    </div>

                    {/* Content Form */}
                    <form id="wfh-form" onSubmit={handleSubmit} className="p-6 space-y-6 text-left overflow-y-auto">

                        {/* Approval Notice Banner */}
                        <div className="flex items-start gap-2.5 p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl text-indigo-800 text-[11.5px] font-semibold">
                            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                            <span>Work From Home requests require Manager &amp; Global Admin approval. WFH will be assigned once approved.</span>
                        </div>
                        
                        {/* Dates Box */}
                        <div className="border border-slate-200 rounded-xl p-4 bg-white shadow-2xs">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex-1 min-w-0">
                                    <label className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider block mb-1">From</label>
                                    <input
                                        type="date"
                                        value={fromDate}
                                        min={minWfhDate}
                                        onChange={(e) => setFromDate(e.target.value)}
                                        className="w-full text-[11px] font-bold text-slate-800 bg-slate-50 border border-slate-200 px-2 py-1.5 rounded-lg outline-none cursor-pointer"
                                    />
                                </div>

                                <div className="shrink-0 px-2 py-1 bg-slate-100 border border-slate-200 rounded-lg text-[10.5px] font-extrabold text-slate-600 self-end mb-0.5">
                                    {daysCount} {daysCount === 1 ? "day" : "days"}
                                </div>

                                <div className="flex-1 min-w-0 text-right">
                                    <label className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider block mb-1">To</label>
                                    <input
                                        type="date"
                                        value={toDate}
                                        min={fromDate || minWfhDate}
                                        onChange={(e) => setToDate(e.target.value)}
                                        className="w-full text-[11px] font-bold text-slate-800 bg-slate-50 border border-slate-200 px-2 py-1.5 rounded-lg outline-none cursor-pointer"
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Note */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-700 block">Note</label>
                            <textarea
                                rows={3}
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder="Type here"
                                className="w-full bg-white border border-slate-200 text-slate-800 text-xs font-medium p-3 rounded-lg focus:outline-none focus:border-[#2D79C7] focus:ring-1 focus:ring-[#2D79C7] transition-all resize-none shadow-2xs"
                            />
                        </div>

                        {/* Notify Multi-Employee Selector */}
                        <NotifyEmployeeSelector
                            selectedEmployees={selectedEmployees}
                            setSelectedEmployees={setSelectedEmployees}
                        />
                    </form>
                </div>

                {/* Footer Fixed Bar */}
                <div className="p-6 border-t border-slate-150 flex items-center justify-end gap-3 bg-white">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-5 py-2.5 rounded-lg text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-all cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        form="wfh-form"
                        disabled={submitting}
                        className="px-6 py-2.5 rounded-lg text-xs font-bold text-white bg-[#2D79C7] hover:bg-[#1F5EA8] shadow-sm transition-all cursor-pointer disabled:opacity-50"
                    >
                        {submitting ? "Requesting..." : "Request"}
                    </button>
                </div>

            </div>
        </div>
    );
};

const LiveClockCard = ({ onOpenPartialLeave, todayAttendance, onOpenClockInModal, onDirectClockIn, onClockOut, onOpenWfhModal }) => {
    const { user } = useAuth();
    const userName = user?.firstName || user?.name || "Prashant";
    
    // Determine if employee has active daily work plan / remote context
    const hasDailyWorkPlan = !!(todayAttendance?.dailyWorkPlan);
    const webLogs = (todayAttendance?.logs || []).filter(l => l.source === "web" || l.source === "wfh");
    
    // STRICT RULE: Web clock-in requires the employee to have actually initiated a web session (dailyWorkPlan or active web log)
    const isClockedIn = !!(
        todayAttendance?.isWebClockedIn ||
        (webLogs.length > 0 && webLogs[webLogs.length - 1].action === "clock_in")
    );

    // Has employee already completed a web clock-in session today?
    const hasWebClockedInToday = (webLogs || []).some(l => l.action === "clock_in");

    const punctuality = calculatePunctualityStatus(todayAttendance?.firstClockIn, user?.department, user, todayAttendance?.assignedShift || user?.shift);

    const getTimeGreeting = () => {
        const hour = new Date().getHours();
        if (hour >= 5 && hour < 12) return "Good Morning";
        if (hour >= 12 && hour < 17) return "Good Afternoon";
        return "Good Evening";
    };

    const handleClockToggle = () => {
        if (isClockedIn) {
            onClockOut();
        } else {
            if (hasWebClockedInToday) {
                // Already did first web clock-in today (submitted plan): 1-click direct clock in! Modal must NOT open.
                if (onDirectClockIn) onDirectClockIn();
                else onOpenClockInModal();
            } else {
                // First web clock in of the day: open modal to enter daily plan
                onOpenClockInModal();
            }
        }
    };

    return (
        <div className="premium-3d-card p-4 sm:p-7 select-none">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6">
                
                {/* Left Side: Analog Clock + User & Shift Info */}
                <div className="flex flex-col sm:flex-row items-center sm:items-start text-center sm:text-left gap-4 sm:gap-6">
                    <AnalogClock />
                    
                    <div className="space-y-2 sm:space-y-3">
                        <div>
                            <h2 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
                                {getTimeGreeting()}, {userName}
                            </h2>
                            <p className="text-xs font-semibold text-slate-500 mt-1">
                                Shift <span className="text-[#2D79C7] font-mono font-bold ml-1">10:00 AM – 07:00 PM</span>
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                            <span className="text-xs font-medium text-slate-500">Status</span>
                            {isClockedIn ? (
                                <div className="flex items-center gap-2">
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                        <span>Clocked In</span>
                                    </span>
                                    {punctuality.label && (
                                        <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border ${
                                            punctuality.isLate 
                                                ? "bg-amber-50 text-amber-800 border-amber-200" 
                                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                        }`}>
                                            {punctuality.label}
                                        </span>
                                    )}
                                </div>
                            ) : (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                    <span className="w-2 h-2 rounded-full bg-slate-400" />
                                    <span>Clocked Out</span>
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right Side: Action Buttons with Theme Blue */}
                <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2.5 sm:gap-3 w-full sm:w-auto">
                    <button
                        type="button"
                        onClick={handleClockToggle}
                        className={`flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-md shadow-blue-500/20 active:scale-95 ${
                            isClockedIn
                                ? "bg-[#2D79C7] hover:bg-[#1F5EA8] text-white"
                                : "bg-emerald-600 hover:bg-emerald-700 text-white"
                        }`}
                    >
                        <Clock className="w-4 h-4" />
                        <span>{isClockedIn ? "Clock Out" : "Clock In"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={onOpenWfhModal}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl text-xs font-bold bg-white hover:bg-blue-50/60 border border-slate-200 hover:border-[#2D79C7]/40 text-slate-700 hover:text-[#2D79C7] transition-all cursor-pointer active:scale-95 shadow-2xs whitespace-nowrap"
                    >
                        <Home className="w-4 h-4 text-[#2D79C7]" />
                        <span>Work From Home</span>
                    </button>

                    <button
                        type="button"
                        onClick={onOpenPartialLeave}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl text-xs font-bold bg-white hover:bg-blue-50/60 border border-slate-200 hover:border-[#2D79C7]/40 text-slate-700 hover:text-[#2D79C7] transition-all cursor-pointer active:scale-95 shadow-2xs whitespace-nowrap"
                    >
                        <FileText className="w-4 h-4 text-[#2D79C7]" />
                        <span>Partial Day</span>
                    </button>
                </div>

            </div>
        </div>
    );
};

const AttendanceKPIStats = ({ employeeId, todayAttendance }) => {
    const { user } = useAuth();
    const empId = employeeId || user?._id || user?.id || user?.employeeId;

    const [monthlyAttendances, setMonthlyAttendances] = useState([]);
    const [holidays, setHolidays] = useState([]);
    const [loading, setLoading] = useState(false);

    const now = new Date();
    const currentMonth = now.getMonth(); // 0-indexed (9 = Oct)
    const currentYear = now.getFullYear();
    const currentDay = now.getDate();

    const monthNames = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    ];
    const currentMonthName = monthNames[currentMonth];

    useEffect(() => {
        const fetchMonthData = async () => {
            if (!empId) return;
            setLoading(true);
            try {
                const [attRes, holRes] = await Promise.allSettled([
                    getEmployeeAttendanceHistory(empId, { month: currentMonth, year: currentYear }),
                    getAllHolidays()
                ]);

                if (attRes.status === "fulfilled" && attRes.value?.data?.success && Array.isArray(attRes.value.data.attendances)) {
                    setMonthlyAttendances(attRes.value.data.attendances);
                } else {
                    setMonthlyAttendances([]);
                }

                if (holRes.status === "fulfilled" && holRes.value?.data?.success && Array.isArray(holRes.value.data.holidays)) {
                    setHolidays(holRes.value.data.holidays);
                } else {
                    setHolidays([]);
                }
            } catch (err) {
                console.error("Failed to load monthly KPI stats:", err);
            } finally {
                setLoading(false);
            }
        };

        fetchMonthData();
    }, [empId, currentMonth, currentYear]);

    // Calculate dynamic stats
    const stats = useMemo(() => {
        // Map holidays by YYYY-MM-DD
        const holidaySet = new Set();
        (holidays || []).forEach(h => {
            if (h && h.date) {
                const d = new Date(h.date);
                const k = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                holidaySet.add(k);
                const raw = String(h.date).split("T")[0];
                if (raw) holidaySet.add(raw);
            }
        });

        // Calculate total working days in the entire month (excluding weekends and holidays)
        const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
        let totalWorkingDaysInMonth = 0;
        let workingDaysUpToToday = 0;

        for (let day = 1; day <= daysInMonth; day++) {
            const dateObj = new Date(currentYear, currentMonth, day);
            const dayOfWeek = dateObj.getDay();
            const dateKey = dateObj.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
            const isHoliday = holidaySet.has(dateKey);

            if (!isWeekend && !isHoliday) {
                totalWorkingDaysInMonth++;
                if (day <= currentDay) {
                    workingDaysUpToToday++;
                }
            }
        }

        // Merge todayAttendance if exists into map
        const dateRecordMap = new Map();
        (monthlyAttendances || []).forEach(att => {
            if (att.date || att.firstClockIn) {
                const d = new Date(att.date || att.firstClockIn);
                const k = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                dateRecordMap.set(k, att);
            }
        });

        if (todayAttendance && (todayAttendance.date || todayAttendance.firstClockIn)) {
            const d = new Date(todayAttendance.date || todayAttendance.firstClockIn);
            const k = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            dateRecordMap.set(k, todayAttendance);
        }

        let presentDaysCount = 0;
        let wfhDaysCount = 0;
        let totalWorkMinutesSum = 0;
        let totalBreakMinutesSum = 0;
        let daysWithWorkCount = 0;
        let onTimeCount = 0;
        let totalCheckedArrivals = 0;

        dateRecordMap.forEach((record) => {
            const hasClockIn = !!record.firstClockIn || (Array.isArray(record.logs) && record.logs.some(l => l.action === "clock_in"));
            const isWFH = record.workMode === "Work From Home";
            const isPresent = hasClockIn || isWFH || record.status === "present" || record.status === "half_day";

            if (isPresent) {
                presentDaysCount++;
                if (isWFH) wfhDaysCount++;
            }

            // Calculate work and break minutes
            let work = record.totalWorkMinutes || 0;
            let brk = record.totalBreakMinutes || 0;

            if (!work && Array.isArray(record.logs) && record.logs.length > 0) {
                const ins = record.logs.filter(l => l.action === "clock_in");
                const outs = record.logs.filter(l => l.action === "clock_out");
                let sumWork = 0;
                for (let i = 0; i < Math.min(ins.length, outs.length); i++) {
                    const diff = (new Date(outs[i].timestamp) - new Date(ins[i].timestamp)) / 60000;
                    if (diff > 0) sumWork += diff;
                }
                if (sumWork > 0) work = Math.floor(sumWork);

                let sumBreak = 0;
                for (let i = 0; i < outs.length; i++) {
                    if (ins[i + 1]) {
                        const bDiff = (new Date(ins[i + 1].timestamp) - new Date(outs[i].timestamp)) / 60000;
                        if (bDiff > 0) brk += bDiff;
                    }
                }
                if (sumBreak > 0) brk = Math.floor(sumBreak);
            }

            if (!work && record.firstClockIn && record.lastClockOut) {
                const span = (new Date(record.lastClockOut) - new Date(record.firstClockIn)) / 60000;
                if (span > 0) work = Math.floor(span);
            }

            if (work > 0 || hasClockIn) {
                daysWithWorkCount++;
                totalWorkMinutesSum += work;
                totalBreakMinutesSum += brk;
            }

            // Check punctuality for on-time arrival rate
            if (record.firstClockIn) {
                totalCheckedArrivals++;
                const p = calculatePunctualityStatus(record.firstClockIn, user?.department, user);
                if (!p.isLate) {
                    onTimeCount++;
                }
            }
        });

        // 1. Average Hours / Day
        const avgWorkMin = daysWithWorkCount > 0 ? Math.round(totalWorkMinutesSum / daysWithWorkCount) : 0;
        const avgH = Math.floor(avgWorkMin / 60);
        const avgM = avgWorkMin % 60;
        const avgHoursStr = daysWithWorkCount > 0 ? `${avgH}h ${avgM.toString().padStart(2, "0")}m` : "0h 00m";
        let hoursBadge = "Punctual";
        if (avgWorkMin >= 8 * 60) hoursBadge = "Punctual";
        else if (avgWorkMin >= 7 * 60) hoursBadge = "Standard";
        else if (avgWorkMin > 0) hoursBadge = "Below Target";
        else hoursBadge = "—";

        // 2. On-Time Arrival Rate
        let onTimeRate = 100;
        if (totalCheckedArrivals > 0) {
            onTimeRate = Math.round((onTimeCount / totalCheckedArrivals) * 100);
        } else {
            onTimeRate = 100;
        }

        // 3. Average Break Time
        const avgBreakMin = daysWithWorkCount > 0 ? Math.round(totalBreakMinutesSum / daysWithWorkCount) : 0;
        const brkH = Math.floor(avgBreakMin / 60);
        const brkM = avgBreakMin % 60;
        const avgBreakStr = brkH > 0 ? `${brkH}h ${brkM}m` : `${brkM}m`;
        let breakBadge = "Normal";
        if (avgBreakMin <= 45) breakBadge = "Optimal";
        else if (avgBreakMin <= 60) breakBadge = "Normal";
        else if (avgBreakMin > 60) breakBadge = "High";
        else breakBadge = "Normal";

        // 4. Present Days in Current Month
        const totalWorkTarget = totalWorkingDaysInMonth || 22;
        const presentDaysStr = `${presentDaysCount} / ${totalWorkTarget}`;
        const wfhBadge = wfhDaysCount > 0 ? `${wfhDaysCount} WFH` : `${presentDaysCount} Days`;

        return {
            avgHoursStr,
            hoursBadge,
            onTimeRate: `${onTimeRate}%`,
            avgBreakStr,
            breakBadge,
            presentDaysStr,
            wfhBadge
        };
    }, [monthlyAttendances, holidays, todayAttendance, currentMonth, currentYear, currentDay, user]);

    const kpis = [
        {
            title: "Average Hours / Day",
            value: stats.avgHoursStr,
            badge: stats.hoursBadge
        },
        {
            title: "On-Time Arrival Rate",
            value: stats.onTimeRate,
            badge: stats.onTimeRate
        },
        {
            title: "Average Break Time",
            value: stats.avgBreakStr,
            badge: stats.breakBadge
        },
        {
            title: `Present Days (${currentMonthName})`,
            value: stats.presentDaysStr,
            badge: stats.wfhBadge
        }
    ];

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 select-none">
            {kpis.map((kpi, idx) => (
                <div
                    key={idx}
                    className="premium-3d-card-mini p-5"
                >
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{kpi.title}</span>
                        {kpi.badge && (
                            <span className="text-[10px] font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                                {kpi.badge}
                            </span>
                        )}
                    </div>
                    <div className="text-2xl font-bold text-slate-900 tracking-tight font-mono">
                        {loading && !monthlyAttendances.length ? "..." : kpi.value}
                    </div>
                </div>
            ))}
        </div>
    );
};


/* ─────────────────────────────────────────────
   LEAVE TAB — PENDING LEAVE REQUESTS
───────────────────────────────────────────── */
const PendingLeaveRequestsCard = ({
    pendingRequests = [],
    loading = false,
    onRequestLeave,
    selectedLeavePeriod = "Apr 2026 - Mar 2027",
    onSelectLeavePeriod,
    onRequestCompOffCredit
}) => {
    const [periodDropdownOpen, setPeriodDropdownOpen] = useState(false);
    const leavePeriods = [
        "Apr 2026 - Mar 2027",
        "Apr 2025 - Mar 2026",
        "Apr 2024 - Mar 2025",
        "Apr 2023 - Mar 2024"
    ];

    const formatLeaveType = (type) => {
        switch (type) {
            case "wfh": return "Work From Home";
            case "casual_leave": return "Casual Leave";
            case "sick_leave": return "Sick Leave";
            case "earned_leave": return "Earned Leave";
            case "unpaid_leave": return "Unpaid Leave";
            case "partial_leave": return "Partial Leave";
            case "comp_off":
            case "comp_off_leave": return "Compensatory Off";
            default: return type ? type.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : "--";
        }
    };

    const formatLeaveDates = (startStr, endStr) => {
        if (!startStr || !endStr) return "--";
        const start = new Date(startStr);
        const end = new Date(endStr);
        const options = { day: "numeric", month: "short", year: "numeric" };
        const startFormatted = start.toLocaleDateString("en-US", options);
        const endFormatted = end.toLocaleDateString("en-US", options);
        if (startFormatted === endFormatted) {
            return startFormatted;
        }
        return `${startFormatted} - ${endFormatted}`;
    };

    const calculateDays = (startStr, endStr, totalDays, leaveType) => {
        if (leaveType === "partial_leave" || Number(totalDays) === 0.25) return "2 Hours";
        if (totalDays) return `${totalDays} Day${totalDays !== 1 ? 's' : ''}`;
        if (!startStr || !endStr) return "--";
        const start = new Date(startStr);
        const end = new Date(endStr);
        const diffTime = Math.abs(end - start);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
        return `${diffDays} Day${diffDays !== 1 ? 's' : ''}`;
    };

    return (
        <div className="premium-3d-card p-6 flex flex-col md:flex-row gap-6">
            {/* Left Side (80% on desktop) */}
            <div className="flex-1 md:w-[78%] flex flex-col justify-start">
                <h3 className="text-[#1E1E1E] text-[14px] font-extrabold mb-4 shrink-0 text-left">Pending Leave Requests</h3>
                
                {loading ? (
                    <div className="flex items-center justify-center py-8 flex-1">
                        <span className="text-gray-400 text-[11px] font-bold">Loading pending requests...</span>
                    </div>
                ) : pendingRequests.length === 0 ? (
                    /* Empty State Panel */
                    <div className="flex flex-col items-center justify-center py-4 text-center flex-1">
                        <div className="w-11 h-11 rounded-full bg-[#ECFDF5] border border-emerald-100 flex items-center justify-center mb-2.5">
                            <span className="text-lg">🎉</span>
                        </div>
                        <h4 className="text-[#1E1E1E] text-[13px] font-bold">Hurray! No pending leave requests</h4>
                        <p className="text-gray-500 text-[11px] font-medium mt-1">Request leave on the right!</p>
                    </div>
                ) : (
                    /* Pending Requests List */
                    <div className="flex-1 overflow-y-auto max-h-[220px] pr-1 space-y-3 scrollbar-thin">
                        {pendingRequests.map((req, idx) => (
                            <div key={req._id || idx} className="flex items-center justify-between p-3 border border-gray-150 rounded-[8px] bg-[#F8FAFC]/50 hover:bg-[#F8FAFC] transition-all duration-200">
                                <div className="flex items-center gap-3">
                                    <div className="w-9 h-9 rounded-full bg-[#EBF3FC] text-[#2D79C7] flex items-center justify-center shrink-0">
                                        <Calendar className="w-4.5 h-4.5" />
                                    </div>
                                    <div className="text-left">
                                        <div className="flex items-center gap-2">
                                            <span className="text-[#1E1E1E] text-[12px] font-extrabold">
                                                {formatLeaveType(req.leaveType)}
                                            </span>
                                            <span className="text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-100 px-1.5 py-0.5 rounded-[4px]">
                                                {calculateDays(req.startDate, req.endDate, req.totalDays, req.leaveType)}
                                            </span>
                                        </div>
                                        <p className="text-gray-500 text-[11px] font-bold mt-0.5 font-mono">
                                            {formatLeaveDates(req.startDate, req.endDate)}
                                        </p>
                                    </div>
                                </div>
                                <div className="text-right max-w-[250px] md:max-w-[400px]">
                                    <span className="text-gray-400 text-[9px] font-bold uppercase tracking-wider block">Reason</span>
                                    <span className="text-gray-600 text-[11.5px] font-semibold truncate block mt-0.5" title={req.reason}>
                                        {req.reason}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Divider Line (Desktop only) */}
            <div className="hidden md:block w-[1px] bg-gray-200/80 my-1" />

            {/* Right Side (20% on desktop) */}
            <div className="md:w-[22%] shrink-0 flex flex-col justify-start gap-4 pt-1">
                {/* Leave Period Dropdown */}
                <div className="space-y-1.5 relative">
                    <span className="text-gray-500 text-[9px] font-bold uppercase tracking-wider block">Leave Period</span>
                    <button
                        type="button"
                        onClick={() => setPeriodDropdownOpen(prev => !prev)}
                        className="w-full text-[11px] text-gray-700 hover:text-gray-900 flex items-center justify-between font-bold bg-[#F8FAFC] hover:bg-slate-100 border border-gray-200 rounded px-2.5 py-1.5 text-left cursor-pointer transition-colors"
                    >
                        <span>{selectedLeavePeriod}</span>
                        <ChevronDown className={`w-3.5 h-3.5 text-gray-400 shrink-0 ml-1 transition-transform ${periodDropdownOpen ? "rotate-180" : ""}`} />
                    </button>

                    {periodDropdownOpen && (
                        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-xl z-30 py-1 overflow-hidden">
                            {leavePeriods.map(period => (
                                <button
                                    key={period}
                                    type="button"
                                    onClick={() => {
                                        if (onSelectLeavePeriod) onSelectLeavePeriod(period);
                                        setPeriodDropdownOpen(false);
                                    }}
                                    className={`w-full px-2.5 py-1.5 text-[11px] text-left flex items-center justify-between font-medium hover:bg-[#F0F7FF] hover:text-[#2D79C7] transition-colors cursor-pointer ${
                                        selectedLeavePeriod === period ? "text-[#2D79C7] font-bold bg-[#F0F7FF]" : "text-gray-700"
                                    }`}
                                >
                                    <span>{period}</span>
                                    {selectedLeavePeriod === period && <Check className="w-3.5 h-3.5 text-[#2D79C7]" />}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* Primary CTA */}
                <div className="space-y-3">
                    <button
                        type="button"
                        onClick={() => onRequestLeave("casual_leave")}
                        className="w-full bg-[#2D79C7] hover:bg-[#1F5EA8] text-white text-[12px] font-bold py-2 px-3 rounded-[8px] transition-colors duration-200 text-center shadow-sm cursor-pointer"
                    >
                        Request Leave
                    </button>
                    
                    <div className="pl-1">
                        <button
                            type="button"
                            onClick={onRequestCompOffCredit}
                            className="flex items-center gap-1.5 text-[11px] font-bold text-[#2D79C7] hover:text-[#1F5EA8] transition-colors text-left cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5 text-[#2D79C7]" />
                            <span>Request Credit for Compensatory Off</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ─────────────────────────────────────────────
   LEAVE TAB — MY LEAVE STATS GRAPH CARDS
───────────────────────────────────────────── */
const WeeklyPatternCard = ({ leaves = [] }) => {
    const dayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const dayIndexMap = [6, 0, 1, 2, 3, 4, 5]; // 0=Sun -> index 6
    const counts = [0, 0, 0, 0, 0, 0, 0];

    leaves.forEach(l => {
        if (l.status?.toLowerCase() === "approved" || l.status?.toLowerCase() === "pending" || l.status?.toLowerCase() === "manager_approved") {
            const date = new Date(l.startDate || l.createdAt);
            if (!isNaN(date.getTime())) {
                const dayIdx = dayIndexMap[date.getDay()];
                counts[dayIdx] += (Number(l.totalDays) || 1);
            }
        }
    });

    const data = dayLabels.map((label, idx) => ({
        label,
        val: counts[idx]
    }));
    const maxVal = Math.max(5, ...data.map(d => d.val));

    return (
        <div className="premium-3d-card p-4.5 flex flex-col justify-between h-[280px]">
            <h4 className="text-[#1E1E1E] text-[13px] font-bold mb-3 shrink-0">Weekly Pattern</h4>
            
            {/* Bar Chart Container */}
            <div className="flex-1 flex flex-col justify-end">
                <div className="flex items-end justify-between h-36 px-1">
                    {data.map((item, idx) => {
                        const barHeight = `${(item.val / maxVal) * 100}%`;
                        return (
                            <div key={idx} className="flex flex-col items-center flex-1 group">
                                {/* Value Label */}
                                <span className={`text-[9px] font-bold text-gray-500 mb-1.5 transition-opacity ${item.val > 0 ? "opacity-100" : "opacity-0"}`}>
                                    {item.val}
                                </span>
                                {/* Bar */}
                                <div
                                    className="w-4 bg-[#F8FAFC] border border-gray-100 rounded-t-md h-24 flex items-end cursor-pointer group-hover:border-gray-200 transition-colors"
                                    title={`${item.label}: ${item.val} leave${item.val !== 1 ? 's' : ''}`}
                                >
                                    {item.val > 0 && (
                                        <div
                                            className="w-full bg-[#2D79C7] hover:bg-[#1F5EA8] rounded-t-md transition-all duration-300"
                                            style={{ height: barHeight }}
                                        />
                                    )}
                                </div>
                                {/* Day label */}
                                <span className="text-[10px] text-gray-400 font-bold mt-2">{item.label}</span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

const ConsumedLeaveTypesCard = ({ leaves = [], leaveSummary }) => {
    const [hoverText, setHoverText] = useState(null);

    const balance = leaveSummary?.leaveBalance || {};
    let casualUsed = Number(balance.casual?.used) || 0;
    let earnedUsed = Number(balance.earned?.used) || 0;
    let sickUsed = Number(balance.sick?.used) || 0;

    // If balance used counts are 0, check approved leaves in filtered history
    if (casualUsed === 0 && earnedUsed === 0 && sickUsed === 0 && Array.isArray(leaves) && leaves.length > 0) {
        leaves.forEach(l => {
            if (l.status?.toLowerCase() === "approved") {
                const days = Number(l.totalDays) || 1;
                const type = (l.leaveType || "").toLowerCase();
                if (type.includes("casual")) casualUsed += days;
                else if (type.includes("earned")) earnedUsed += days;
                else if (type.includes("sick")) sickUsed += days;
            }
        });
    }

    const totalUsed = casualUsed + earnedUsed + sickUsed;

    const casualPct = totalUsed > 0 ? (casualUsed / totalUsed) * 100 : 0;
    const earnedPct = totalUsed > 0 ? (earnedUsed / totalUsed) * 100 : 0;
    const sickPct = totalUsed > 0 ? (sickUsed / totalUsed) * 100 : 0;

    const radius = 30;
    const strokeWidth = 9;
    const circumference = 2 * Math.PI * radius; // ~188.495

    const casualDash = (casualPct / 100) * circumference;
    const earnedDash = (earnedPct / 100) * circumference;
    const sickDash = (sickPct / 100) * circumference;

    const defaultTooltip = totalUsed > 0
        ? `Casual: ${casualPct.toFixed(0)}% | Earned: ${earnedPct.toFixed(0)}% | Sick: ${sickPct.toFixed(0)}%`
        : "No consumed leaves in this period";

    return (
        <div className="premium-3d-card p-4.5 flex flex-col justify-between h-[280px]">
            <h4 className="text-[#1E1E1E] text-[13px] font-bold mb-3 shrink-0">Consumed Leave Types</h4>
            
            <div className="flex-1 flex items-center justify-between gap-4 py-2">
                {/* Left: Donut Chart SVG with hover triggers */}
                <div
                    className="relative w-28 h-28 flex items-center justify-center shrink-0 group cursor-pointer"
                    onMouseEnter={() => setHoverText(defaultTooltip)}
                    onMouseLeave={() => setHoverText(null)}
                >
                    {/* Tooltip Overlay */}
                    {hoverText && (
                        <div className="absolute bg-[#374151] text-white text-[9.5px] font-extrabold px-2.5 py-1.5 rounded-[4px] shadow-lg pointer-events-none select-none z-10 border border-gray-600 text-center leading-tight whitespace-nowrap">
                            {hoverText}
                        </div>
                    )}
                    
                    <svg className="w-full h-full transform -rotate-90" viewBox="0 0 80 80">
                        {/* Neutral Background Ring */}
                        <circle
                            cx="40"
                            cy="40"
                            r={radius}
                            fill="none"
                            stroke="#F1F5F9"
                            strokeWidth={strokeWidth}
                        />

                        {totalUsed > 0 && (
                            <>
                                {/* Casual Leave Segment */}
                                <circle
                                    cx="40"
                                    cy="40"
                                    r={radius}
                                    fill="none"
                                    stroke="#38BDF8"
                                    strokeWidth={strokeWidth}
                                    strokeDasharray={`${casualDash} ${circumference}`}
                                    strokeDashoffset="0"
                                    className="hover:stroke-[#0EA5E9] transition-colors"
                                    onMouseEnter={(e) => {
                                        e.stopPropagation();
                                        setHoverText(`Casual: ${casualPct.toFixed(0)}% (${casualUsed} days)`);
                                    }}
                                    onMouseLeave={() => setHoverText(defaultTooltip)}
                                />
                                {/* Earned Leave Segment */}
                                <circle
                                    cx="40"
                                    cy="40"
                                    r={radius}
                                    fill="none"
                                    stroke="#10B981"
                                    strokeWidth={strokeWidth}
                                    strokeDasharray={`${earnedDash} ${circumference}`}
                                    strokeDashoffset={-casualDash}
                                    className="hover:stroke-[#059669] transition-colors"
                                    onMouseEnter={(e) => {
                                        e.stopPropagation();
                                        setHoverText(`Earned: ${earnedPct.toFixed(0)}% (${earnedUsed} days)`);
                                    }}
                                    onMouseLeave={() => setHoverText(defaultTooltip)}
                                />
                                {/* Sick Leave Segment */}
                                <circle
                                    cx="40"
                                    cy="40"
                                    r={radius}
                                    fill="none"
                                    stroke="#F59E0B"
                                    strokeWidth={strokeWidth}
                                    strokeDasharray={`${sickDash} ${circumference}`}
                                    strokeDashoffset={-(casualDash + earnedDash)}
                                    className="hover:stroke-[#D97706] transition-colors"
                                    onMouseEnter={(e) => {
                                        e.stopPropagation();
                                        setHoverText(`Sick: ${sickPct.toFixed(0)}% (${sickUsed} days)`);
                                    }}
                                    onMouseLeave={() => setHoverText(defaultTooltip)}
                                />
                            </>
                        )}
                    </svg>
                    
                    {/* Inner Label */}
                    <div className="absolute flex flex-col items-center justify-center text-center pointer-events-none select-none">
                        <span className="text-[#1E1E1E] text-[10px] font-extrabold leading-none">
                            {totalUsed > 0 ? "Leave" : "0"}
                        </span>
                        <span className="text-gray-400 text-[8px] font-bold mt-0.5 uppercase tracking-wider">
                            {totalUsed > 0 ? "Types" : "Days"}
                        </span>
                    </div>
                </div>

                {/* Right: Legend */}
                <div className="space-y-2 flex-1 pl-2">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
                        <div className="w-2.5 h-2.5 rounded-full bg-[#38BDF8] shrink-0" />
                        <div className="flex-1 flex justify-between">
                            <span>Casual</span>
                            <span className="text-gray-800 font-extrabold font-mono">{casualPct.toFixed(0)}%</span>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
                        <div className="w-2.5 h-2.5 rounded-full bg-[#10B981] shrink-0" />
                        <div className="flex-1 flex justify-between">
                            <span>Earned</span>
                            <span className="text-gray-800 font-extrabold font-mono">{earnedPct.toFixed(0)}%</span>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-gray-600">
                        <div className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] shrink-0" />
                        <div className="flex-1 flex justify-between">
                            <span>Sick</span>
                            <span className="text-gray-800 font-extrabold font-mono">{sickPct.toFixed(0)}%</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

const MonthlyStatsCard = ({ leaves = [] }) => {
    const monthLabels = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
    const monthIndices = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2];
    const counts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

    leaves.forEach(l => {
        if (l.status?.toLowerCase() === "approved" || l.status?.toLowerCase() === "pending") {
            const date = new Date(l.startDate || l.createdAt);
            if (!isNaN(date.getTime())) {
                const m = date.getMonth();
                const pos = monthIndices.indexOf(m);
                if (pos !== -1) {
                    counts[pos] += (Number(l.totalDays) || 1);
                }
            }
        }
    });

    const data = monthLabels.map((label, idx) => ({
        label,
        val: counts[idx]
    }));
    const maxVal = Math.max(5, ...data.map(d => d.val));

    return (
        <div className="premium-3d-card p-4.5 flex flex-col justify-between h-[280px]">
            <h4 className="text-[#1E1E1E] text-[13px] font-bold mb-3 shrink-0">Monthly Stats</h4>
            
            {/* Bar Chart Container */}
            <div className="flex-1 flex flex-col justify-end">
                <div className="flex items-end justify-between h-36 px-0.5 gap-0.5">
                    {data.map((item, idx) => {
                        const barHeight = `${(item.val / maxVal) * 100}%`;
                        return (
                            <div key={idx} className="flex flex-col items-center flex-1 group">
                                {/* Value Label */}
                                <span className={`text-[8px] font-bold text-gray-500 mb-1.5 transition-opacity ${item.val > 0 ? "opacity-100" : "opacity-0"}`}>
                                    {item.val}
                                </span>
                                {/* Bar */}
                                <div
                                    className="w-full bg-[#F8FAFC] border border-gray-100 rounded-t h-24 flex items-end cursor-pointer group-hover:border-gray-200 transition-colors"
                                    title={`${item.label}: ${item.val} leave${item.val !== 1 ? 's' : ''}`}
                                >
                                    {item.val > 0 && (
                                        <div
                                            className="w-full bg-[#2D79C7] hover:bg-[#1F5EA8] rounded-t transition-all duration-300"
                                            style={{ height: barHeight }}
                                        />
                                    )}
                                </div>
                                {/* Day label */}
                                <span className="text-[8px] text-gray-400 font-bold mt-2 truncate max-w-full text-center leading-none select-none">{item.label}</span>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
};

/* ─────────────────────────────────────────────
   LEAVE TAB — LEAVE BALANCES CARDS
───────────────────────────────────────────── */
const LeaveBalanceCard = ({
    label,
    available,
    consumed,
    accrued,
    carryOver,
    annualQuota,
    totalQuotaNum,
    color,
    noData = false,
    isInfinity = false
}) => {
    const [hoverText, setHoverText] = useState(null);

    const radius = 66;
    const strokeWidth = 14;
    const circumference = 2 * Math.PI * radius; // ~414.69
    const quotaDenominator = totalQuotaNum !== undefined && totalQuotaNum > 0 ? totalQuotaNum : (typeof annualQuota === 'number' && annualQuota > 0 ? annualQuota : 1);
    const availNum = typeof available === 'number' ? available : parseFloat(available) || 0;
    const consumedNum = typeof consumed === 'number' ? consumed : parseFloat(consumed) || 0;

    const effectiveTotal = isInfinity ? 1 : Math.max(quotaDenominator, availNum + consumedNum, 0.1);
    const availDash = isInfinity ? circumference : Math.max(0, Math.min(circumference, (availNum / effectiveTotal) * circumference));
    const consumedDash = isInfinity ? 0 : Math.max(0, Math.min(circumference - availDash, (consumedNum / effectiveTotal) * circumference));

    const availableLabel = isInfinity ? "∞ Days" : `${available} Day${available !== 1 ? 's' : ''}`;
    const consumedLabel = `${consumed} Day${consumed !== 1 ? 's' : ''}`;

    return (
        <div className="premium-3d-card p-4.5 flex flex-col justify-between min-h-[350px] h-full">
            <div>
                {/* Title */}
                <div className="flex justify-between items-center mb-3">
                    <h4 className="text-[#1E1E1E] text-[13px] font-extrabold text-left">{label}</h4>
                </div>

                {/* Circular Progress Visualization */}
                <div className="flex justify-center items-center py-4 relative group cursor-pointer">
                    {noData ? (
                        <div className="w-40 h-40 flex items-center justify-center text-gray-400 text-[11px] font-bold">
                            No data to display.
                        </div>
                    ) : (
                        <>
                            {/* Hover Tooltip overlay */}
                            {hoverText && (
                                <div className="absolute bg-[#374151] text-white text-[10px] font-extrabold px-2.5 py-1.5 rounded-[4px] shadow-lg pointer-events-none select-none z-10 border border-gray-600 text-center whitespace-nowrap">
                                    {hoverText}
                                </div>
                            )}

                            <div className="relative w-40 h-40 flex items-center justify-center shrink-0">
                                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 160 160">
                                    {/* Neutral Background Ring */}
                                    <circle
                                        cx="80"
                                        cy="80"
                                        r={radius}
                                        className="stroke-gray-100 fill-none"
                                        strokeWidth={strokeWidth}
                                    />
                                    {/* Consumed Segment */}
                                    {consumedDash > 0 && !isInfinity && (
                                        <circle
                                            cx="80"
                                            cy="80"
                                            r={radius}
                                            fill="none"
                                            stroke="#F59E0B"
                                            strokeWidth={strokeWidth}
                                            strokeDasharray={`${consumedDash} ${circumference}`}
                                            strokeDashoffset={-availDash}
                                            className="transition-all duration-700 ease-out cursor-pointer hover:stroke-amber-600"
                                            onMouseEnter={() => setHoverText(`Consumed: ${consumedLabel} (${((consumedNum / effectiveTotal) * 100).toFixed(0)}%)`)}
                                            onMouseLeave={() => setHoverText(null)}
                                        />
                                    )}
                                    {/* Available Segment */}
                                    <circle
                                        cx="80"
                                        cy="80"
                                        r={radius}
                                        fill="none"
                                        stroke={color}
                                        strokeWidth={strokeWidth}
                                        strokeDasharray={`${availDash} ${circumference}`}
                                        strokeDashoffset="0"
                                        strokeLinecap="round"
                                        className="transition-all duration-700 ease-out cursor-pointer hover:opacity-85"
                                        onMouseEnter={() => setHoverText(`Available: ${availableLabel} (${((availNum / effectiveTotal) * 100).toFixed(0)}%)`)}
                                        onMouseLeave={() => setHoverText(null)}
                                    />
                                </svg>
                                <div className="absolute flex flex-col items-center justify-center text-center pointer-events-none select-none">
                                    <span className="text-[#1E1E1E] text-[16px] font-black leading-none">
                                        {isInfinity ? "∞ Days" : `${available} Day${available !== 1 ? "s" : ""}`}
                                    </span>
                                    <span className="text-gray-400 text-[8px] font-bold mt-1 uppercase tracking-wider">
                                        Available
                                    </span>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Statistics Bottom Section */}
            <div className="mt-4 pt-3 border-t border-gray-100 grid grid-cols-2 gap-y-3 gap-x-2 text-[9px] font-extrabold text-left uppercase text-gray-400">
                {/* Available */}
                <div>
                    <span className="block mb-0.5">Available</span>
                    <span className="block text-gray-800 text-[11px] font-extrabold normal-case font-mono">
                        {isInfinity ? "∞" : `${available} day${available !== 1 ? 's' : ''}`}
                    </span>
                </div>
                
                {/* Consumed */}
                <div>
                    <span className="block mb-0.5">Consumed</span>
                    <span className="block text-gray-800 text-[11px] font-extrabold normal-case font-mono">
                        {consumed} day{consumed !== 1 ? 's' : ''}
                    </span>
                </div>
                
                {/* Accrued / Carryover */}
                {accrued !== undefined && (
                    <div>
                        <span className="block mb-0.5">Accrued So Far</span>
                        <span className="block text-gray-800 text-[11px] font-extrabold normal-case font-mono">
                            {accrued} day{accrued !== 1 ? 's' : ''}
                        </span>
                    </div>
                )}
                {carryOver !== undefined && (
                    <div>
                        <span className="block mb-0.5">Carryover</span>
                        <span className="block text-gray-800 text-[11px] font-extrabold normal-case font-mono">
                            {carryOver} day{carryOver !== 1 ? 's' : ''}
                        </span>
                    </div>
                )}
                {annualQuota !== undefined && accrued === undefined && (
                    <div>
                        <span className="block mb-0.5">Annual Quota</span>
                        <span className="block text-gray-800 text-[11px] font-extrabold normal-case font-mono">
                            {isInfinity ? "∞" : `${annualQuota} day${annualQuota !== 1 ? 's' : ''}`}
                        </span>
                    </div>
                )}

                {/* Third Row: Annual Quota if Accrued is defined */}
                {accrued !== undefined && annualQuota !== undefined && (
                    <div className="col-span-2 border-t border-gray-50 pt-1.5 mt-0.5">
                        <div className="flex justify-between items-center text-[9px]">
                            <span>Annual Quota</span>
                            <span className="text-gray-800 text-[11px] font-extrabold normal-case font-mono">
                                {annualQuota} day{annualQuota !== 1 ? 's' : ''}
                            </span>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

/* ─────────────────────────────────────────────
   LEAVE TAB — LEAVE HISTORY TABLE & FILTERS
───────────────────────────────────────────── */
const LeaveHistorySection = ({
    leaveHistory,
    loadingHistory,
    selectedType,
    setSelectedType,
    selectedStatus,
    setSelectedStatus,
    searchQuery,
    setSearchQuery,
    onRefresh
}) => {
    const [currentPage, setCurrentPage] = useState(1);
    const [menuOpenId, setMenuOpenId] = useState(null);
    const [viewDetailsRow, setViewDetailsRow] = useState(null);
    const [cancelConfirmRow, setCancelConfirmRow] = useState(null);
    const [cancelling, setCancelling] = useState(false);
    const itemsPerPage = 5;

    // Close menu when clicking outside
    useEffect(() => {
        const handleOutsideClick = (e) => {
            if (!e.target.closest(".leave-action-menu-container")) {
                setMenuOpenId(null);
            }
        };
        document.addEventListener("mousedown", handleOutsideClick);
        return () => document.removeEventListener("mousedown", handleOutsideClick);
    }, []);

    const handleConfirmCancel = async () => {
        if (!cancelConfirmRow?._id) return;
        try {
            setCancelling(true);
            const res = await cancelLeave(cancelConfirmRow._id);
            if (res.data?.success) {
                toast.success("Leave request cancelled successfully.");
                setCancelConfirmRow(null);
                setMenuOpenId(null);
                onRefresh?.();
            } else {
                toast.error(res.data?.message || "Failed to cancel leave request.");
            }
        } catch (err) {
            console.error("Cancel leave error:", err);
            toast.error(err.response?.data?.message || err.message || "Failed to cancel leave request.");
        } finally {
            setCancelling(false);
        }
    };

    const formatLeaveType = (type) => {
        switch (type) {
            case "wfh": return "Work From Home";
            case "casual_leave": return "Casual Leave";
            case "sick_leave": return "Sick Leave";
            case "earned_leave": return "Earned Leave";
            case "unpaid_leave": return "Unpaid Leave";
            case "partial_leave": return "Partial Leave";
            case "comp_off":
            case "comp_off_leave": return "Compensatory Off";
            default: return type ? type.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : "--";
        }
    };

    const formatLeaveDates = (startStr, endStr) => {
        if (!startStr || !endStr) return "--";
        const start = new Date(startStr);
        const end = new Date(endStr);
        const options = { day: "numeric", month: "short", year: "numeric" };
        const startFormatted = start.toLocaleDateString("en-US", options);
        const endFormatted = end.toLocaleDateString("en-US", options);
        if (startFormatted === endFormatted) {
            return startFormatted;
        }
        return `${startFormatted} - ${endFormatted}`;
    };

    const formatActionTakenOn = (row) => {
        if (row.status === "pending") return "--";
        const date = new Date(row.updatedAt);
        return date.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
    };

    const getStatusBadge = (status) => {
        switch (status?.toLowerCase()) {
            case "approved":
                return (
                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-100 text-[10px] font-bold px-2 py-0.5 rounded-[4px] inline-block">
                        Approved
                    </span>
                );
            case "manager_approved":
            case "manager approved":
                return (
                    <span className="bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-[4px] inline-block">
                        Pending (Admin Review)
                    </span>
                );
            case "pending":
                return (
                    <span className="bg-amber-50 text-amber-700 border border-amber-100 text-[10px] font-bold px-2 py-0.5 rounded-[4px] inline-block">
                        Pending
                    </span>
                );
            case "rejected":
                return (
                    <span className="bg-rose-50 text-rose-700 border border-rose-100 text-[10px] font-bold px-2 py-0.5 rounded-[4px] inline-block">
                        Rejected
                    </span>
                );
            case "cancelled":
                return (
                    <span className="bg-gray-50 text-gray-500 border border-gray-150 text-[10px] font-bold px-2 py-0.5 rounded-[4px] inline-block">
                        Cancelled (Refunded)
                    </span>
                );
            default:
                return (
                    <span className="bg-gray-50 text-gray-700 border border-gray-100 text-[10px] font-bold px-2 py-0.5 rounded-[4px] inline-block">
                        {status}
                    </span>
                );
        }
    };

    // Filter logic
    const filteredHistory = leaveHistory.filter(row => {
        const typeMatches = selectedType === "All Leave Types" || formatLeaveType(row.leaveType) === selectedType;
        const statusMatches = selectedStatus === "All Statuses" ||
            (selectedStatus === "Pending" && (row.status?.toLowerCase() === "pending" || row.status?.toLowerCase() === "manager_approved" || row.status?.toLowerCase() === "manager approved")) ||
            (selectedStatus === "Rejected" && (row.status?.toLowerCase() === "rejected" || row.status?.toLowerCase() === "cancelled")) ||
            row.status?.toLowerCase() === selectedStatus?.toLowerCase();
        
        const dateStr = formatLeaveDates(row.startDate, row.endDate).toLowerCase();
        const noteStr = (row.reason || "").toLowerCase();
        const searchMatches = searchQuery === "" ||
            noteStr.includes(searchQuery.toLowerCase()) ||
            dateStr.includes(searchQuery.toLowerCase());
            
        return typeMatches && statusMatches && searchMatches;
    });

    const totalPages = Math.ceil(filteredHistory.length / itemsPerPage) || 1;
    const paginatedHistory = filteredHistory.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

    // Sync page range
    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [filteredHistory.length, totalPages, currentPage]);

    const { user: authUser } = useAuth();
    const user = authUser || JSON.parse(sessionStorage.getItem("user") || localStorage.getItem("user") || "null");
    const userRole = (user?.role || user?.userRole || "").toLowerCase();
    const userEmail = (user?.email || "").toLowerCase();
    const isGlobalAdmin = userRole === "global_admin" || userRole === "admin" || userRole === "management" ||
        ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com", "prashant@ideafueled.com", "puneet@ideafueled.com"].includes(userEmail);
    const requesterName = user?.fullName || "";

    return (
        <div className="space-y-3 mt-8">
            <h3 className="text-[#1E1E1E] text-[14px] font-extrabold text-left pl-1">Leave History</h3>
            
            <div className="premium-3d-card p-4.5 flex flex-col justify-between">
                
                {/* Filters Row */}
                <div className="flex flex-col md:flex-row gap-3 items-center justify-between pb-4 border-b border-gray-100">
                    <div className="flex flex-wrap gap-2.5 items-center w-full md:w-auto">
                        {/* Leave Type Dropdown */}
                        <div className="relative">
                            <select
                                value={selectedType}
                                onChange={(e) => {
                                    setSelectedType(e.target.value);
                                    setCurrentPage(1);
                                }}
                                className="appearance-none bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-bold py-1.5 pl-3 pr-8 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer"
                            >
                                <option>All Leave Types</option>
                                <option>Work From Home</option>
                                <option>Casual Leave</option>
                                <option>Earned Leave</option>
                                <option>Sick Leave</option>
                                <option>Compensatory Off</option>
                                <option>Partial Leave</option>
                                <option>Unpaid Leave</option>
                            </select>
                            <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-2.5 pointer-events-none" />
                        </div>

                        {/* Status Dropdown */}
                        <div className="relative">
                            <select
                                value={selectedStatus}
                                onChange={(e) => {
                                    setSelectedStatus(e.target.value);
                                    setCurrentPage(1);
                                }}
                                className="appearance-none bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-bold py-1.5 pl-3 pr-8 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer"
                            >
                                <option>All Statuses</option>
                                <option>Approved</option>
                                <option>Pending</option>
                                <option>Rejected</option>
                                <option>Cancelled</option>
                            </select>
                            <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-2.5 pointer-events-none" />
                        </div>
                    </div>

                    {/* Search Input */}
                    <div className="relative w-full md:w-72">
                        <span className="absolute left-2.5 top-2">
                            <Search className="w-4 h-4 text-gray-400" />
                        </span>
                        <input
                            type="text"
                            placeholder="Search leave note or dates..."
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setCurrentPage(1);
                            }}
                            className="w-full bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-medium py-1.5 pl-8 pr-3 rounded-[8px] focus:outline-none focus:border-[#2D79C7]"
                        />
                    </div>
                </div>

                {/* Table Container with horizontal overflow */}
                <div className="overflow-x-auto w-full mt-3">
                    <table className="w-full border-collapse text-left min-w-[900px] whitespace-nowrap">
                        <thead>
                            <tr className="border-b border-gray-200 bg-[#F8FAFC] text-gray-500 text-[10px] uppercase font-extrabold tracking-wider sticky top-0 z-10 select-none">
                                <th className="py-3 px-4 font-extrabold">Leave Dates</th>
                                <th className="py-3 px-4 font-extrabold">Leave Type</th>
                                <th className="py-3 px-4 font-extrabold">Status</th>
                                <th className="py-3 px-4 font-extrabold">Requested By</th>
                                <th className="py-3 px-4 font-extrabold">Action Taken On</th>
                                <th className="py-3 px-4 font-extrabold">Leave Note</th>
                                <th className="py-3 px-4 font-extrabold">Reject/Cancellation Reason</th>
                                <th className="py-3 px-4 text-center">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100 text-[11.5px] font-semibold text-gray-700">
                            {loadingHistory ? (
                                <tr>
                                    <td colSpan="8" className="py-8 text-center text-gray-400 font-bold select-none">
                                        Loading leave history records...
                                    </td>
                                </tr>
                            ) : paginatedHistory.length === 0 ? (
                                <tr>
                                    <td colSpan="8" className="py-8 text-center text-gray-400 font-bold select-none">
                                        No leave history records found.
                                    </td>
                                </tr>
                            ) : (
                                paginatedHistory.map((row, idx) => (
                                    <tr key={row._id || idx} className="hover:bg-[#F8FAFC]/60 transition-colors">
                                        <td className="py-3.5 px-4 font-mono font-bold text-gray-800">
                                            {formatLeaveDates(row.startDate, row.endDate)}
                                        </td>
                                        <td className="py-3.5 px-4">{formatLeaveType(row.leaveType)}</td>
                                        <td className="py-3.5 px-4">{getStatusBadge(row.status)}</td>
                                        <td className="py-3.5 px-4 text-gray-600 font-medium">{requesterName}</td>
                                        <td className="py-3.5 px-4 font-mono font-bold text-gray-600">
                                            {formatActionTakenOn(row)}
                                        </td>
                                        <td className="py-3.5 px-4 max-w-[160px] truncate text-gray-600 font-medium" title={row.reason}>
                                            {row.reason}
                                        </td>
                                        <td className="py-3.5 px-4 max-w-[200px] truncate text-rose-600 font-medium italic" title={row.remarks}>
                                            {row.remarks || "--"}
                                        </td>
                                        <td className="py-3.5 px-4 text-center">
                                            <div className="relative inline-block text-left leave-action-menu-container">
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setMenuOpenId(prev => prev === row._id ? null : row._id);
                                                    }}
                                                    className={`p-1.5 rounded-[8px] transition-colors cursor-pointer ${
                                                        menuOpenId === row._id
                                                            ? "bg-blue-50 text-[#2D79C7]"
                                                            : "text-gray-400 hover:text-gray-600 hover:bg-gray-100/70"
                                                    }`}
                                                    title="Actions"
                                                >
                                                    <MoreVertical className="w-4 h-4" />
                                                </button>

                                                {/* Dropdown Menu */}
                                                {menuOpenId === row._id && (
                                                    <div className="absolute right-0 top-full mt-1 w-44 bg-white rounded-[12px] shadow-xl border border-gray-150 py-1.5 z-40 text-left">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setViewDetailsRow(row);
                                                                setMenuOpenId(null);
                                                            }}
                                                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[12px] font-semibold text-gray-700 hover:bg-gray-50 hover:text-[#2D79C7] transition-colors cursor-pointer"
                                                        >
                                                            <Eye className="w-3.5 h-3.5 text-gray-500" />
                                                            <span>View Details</span>
                                                        </button>

                                                        {(row.status?.toLowerCase() === "pending" || row.status?.toLowerCase() === "manager_approved" || row.status?.toLowerCase() === "manager approved") && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setCancelConfirmRow(row);
                                                                    setMenuOpenId(null);
                                                                }}
                                                                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[12px] font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                                            >
                                                                <XCircle className="w-3.5 h-3.5 text-rose-500" />
                                                                <span>Cancel Request</span>
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination Section */}
                <div className="flex items-center justify-between pt-4 mt-4 border-t border-gray-100 text-[11.5px] font-bold text-gray-500 select-none">
                    <div>
                        Showing <span className="text-gray-800">
                            {filteredHistory.length > 0 ? (currentPage - 1) * itemsPerPage + 1 : 0}-
                            {Math.min(currentPage * itemsPerPage, filteredHistory.length)}
                        </span> of <span className="text-gray-800">{filteredHistory.length}</span>
                    </div>
                    <div className="flex gap-1.5 items-center">
                        <button
                            type="button"
                            disabled={currentPage === 1}
                            onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                            className="px-2.5 py-1 border border-gray-200 rounded-[6px] bg-[#F8FAFC] hover:bg-white text-gray-600 hover:text-gray-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                            Previous
                        </button>
                        
                        {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
                            <button
                                key={page}
                                type="button"
                                onClick={() => setCurrentPage(page)}
                                className={`w-6 h-6 border rounded-[6px] flex items-center justify-center font-extrabold cursor-pointer ${
                                    currentPage === page
                                        ? "bg-[#2D79C7] border-transparent text-white"
                                        : "bg-[#F8FAFC] border-gray-200 text-gray-600 hover:bg-white hover:text-gray-700"
                                }`}
                            >
                                {page}
                            </button>
                        ))}
                        
                        <button
                            type="button"
                            disabled={currentPage === totalPages}
                            onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                            className="px-2.5 py-1 border border-gray-200 rounded-[6px] bg-[#F8FAFC] hover:bg-white text-gray-600 hover:text-gray-800 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                        >
                            Next
                        </button>
                    </div>
                </div>

            </div>

            {/* View Details Modal */}
            {viewDetailsRow && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-gray-100 overflow-hidden text-left animate-in zoom-in-95 duration-200">
                        {/* Header */}
                        <div className="flex items-center justify-between px-6 py-4.5 border-b border-gray-100 bg-gradient-to-r from-gray-50/50 to-white">
                            <div>
                                <h3 className="text-base font-bold text-[#1E1E1E]">Leave Request Details</h3>
                                <p className="text-xs text-gray-500 mt-0.5">Application summary and current review status</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setViewDetailsRow(null)}
                                className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-700 transition-colors cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Content */}
                        <div className="p-6 space-y-4 text-xs">
                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <span className="text-gray-400 font-bold block uppercase text-[10px] tracking-wider mb-1">Leave Type</span>
                                    <span className="font-bold text-gray-800 text-[13px]">{formatLeaveType(viewDetailsRow.leaveType)}</span>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <span className="text-gray-400 font-bold block uppercase text-[10px] tracking-wider mb-1">Status</span>
                                    <div className="mt-0.5">{getStatusBadge(viewDetailsRow.status)}</div>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <span className="text-gray-400 font-bold block uppercase text-[10px] tracking-wider mb-1">Leave Period</span>
                                    <span className="font-mono font-bold text-gray-800 text-[12px]">{formatLeaveDates(viewDetailsRow.startDate, viewDetailsRow.endDate)}</span>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <span className="text-gray-400 font-bold block uppercase text-[10px] tracking-wider mb-1">Duration</span>
                                    <span className="font-bold text-gray-800 text-[13px]">{viewDetailsRow.leaveType === "partial_leave" || Number(viewDetailsRow.totalDays) === 0.25 ? "2 Hours" : `${viewDetailsRow.totalDays || 1} Day(s)`}</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <span className="text-gray-400 font-bold block uppercase text-[10px] tracking-wider mb-1">Requested By</span>
                                    <span className="font-bold text-gray-800 text-[12px]">{requesterName}</span>
                                </div>
                                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                                    <span className="text-gray-400 font-bold block uppercase text-[10px] tracking-wider mb-1">Action Date</span>
                                    <span className="font-mono font-bold text-gray-800 text-[12px]">{formatActionTakenOn(viewDetailsRow)}</span>
                                </div>
                            </div>

                            <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100">
                                <span className="text-gray-400 font-bold block uppercase text-[10px] tracking-wider mb-1">Reason / Note</span>
                                <p className="text-gray-700 font-medium leading-relaxed">{viewDetailsRow.reason || "No reason provided."}</p>
                            </div>

                            {viewDetailsRow.remarks && (
                                <div className="p-3.5 bg-rose-50/70 rounded-xl border border-rose-100">
                                    <span className="text-rose-500 font-bold block uppercase text-[10px] tracking-wider mb-1">Review Remarks</span>
                                    <p className="text-rose-700 font-medium italic">{viewDetailsRow.remarks}</p>
                                </div>
                            )}
                        </div>

                        {/* Footer */}
                        <div className="px-6 py-4 bg-gray-50/60 border-t border-gray-100 flex justify-end">
                            <button
                                type="button"
                                onClick={() => setViewDetailsRow(null)}
                                className="px-5 py-2 bg-white border border-gray-200 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-100 transition-colors shadow-sm cursor-pointer"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Cancel Request Confirmation Modal */}
            {cancelConfirmRow && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-gray-100 p-6 text-left animate-in zoom-in-95 duration-200">
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                                <AlertCircle className="w-5 h-5" />
                            </div>
                            <div>
                                <h3 className="text-base font-bold text-[#1E1E1E]">Cancel Leave Request</h3>
                                <p className="text-xs text-gray-500 mt-0.5">Are you sure you want to cancel this leave application?</p>
                            </div>
                        </div>

                        <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-100 text-xs space-y-1 mb-5">
                            <div className="text-gray-700 font-medium">
                                <span className="font-bold text-gray-800">Leave Type:</span> {formatLeaveType(cancelConfirmRow.leaveType)}
                            </div>
                            <div className="text-gray-700 font-medium">
                                <span className="font-bold text-gray-800">Dates:</span> {formatLeaveDates(cancelConfirmRow.startDate, cancelConfirmRow.endDate)} ({cancelConfirmRow.leaveType === "partial_leave" || Number(cancelConfirmRow.totalDays) === 0.25 ? "2 Hours" : `${cancelConfirmRow.totalDays || 1} Day(s)`})
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                disabled={cancelling}
                                onClick={() => setCancelConfirmRow(null)}
                                className="px-4 py-2 bg-white border border-gray-200 text-gray-700 rounded-xl text-xs font-bold hover:bg-gray-100 transition-colors cursor-pointer"
                            >
                                Never Mind
                            </button>
                            <button
                                type="button"
                                disabled={cancelling}
                                onClick={handleConfirmCancel}
                                className="px-4.5 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold hover:bg-rose-700 transition-all shadow-md shadow-rose-200 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                            >
                                {cancelling ? "Cancelling..." : "Yes, Cancel Leave"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

/* ─────────────────────────────────────────────
   LEAVE TAB CONTAINER (INTEGRATED)
───────────────────────────────────────────── */
const LeaveTab = ({
    leaveSummary,
    leaveHistory = [],
    loadingSummary,
    loadingHistory,
    onRequestLeave,
    onRequestCompOffCredit,
    onRefresh
}) => {
    const [selectedLeavePeriod, setSelectedLeavePeriod] = useState("Apr 2026 - Mar 2027");

    // Filter leaves according to selected leave period
    const filteredPeriodLeaves = useMemo(() => {
        if (!selectedLeavePeriod) return leaveHistory;
        const match = selectedLeavePeriod.match(/(\d{4})\s*-\s*Mar\s*(\d{4})/i);
        if (!match) return leaveHistory;
        const startYear = parseInt(match[1], 10);
        const endYear = parseInt(match[2], 10);
        const startPeriod = new Date(startYear, 3, 1, 0, 0, 0); // 1st April
        const endPeriod = new Date(endYear, 2, 31, 23, 59, 59, 999); // 31st March

        return leaveHistory.filter(l => {
            const leaveDate = new Date(l.startDate || l.createdAt);
            return leaveDate >= startPeriod && leaveDate <= endPeriod;
        });
    }, [leaveHistory, selectedLeavePeriod]);

    // Dynamically calculate Consumed Unpaid Leaves from the filtered live leave list
    const unpaidConsumed = filteredPeriodLeaves
        .filter(l => l.leaveType === "unpaid_leave" && l.status?.toLowerCase() === "approved")
        .reduce((sum, l) => sum + (l.totalDays || 0), 0);

    const balance = leaveSummary?.leaveBalance || {
        sick: { total: 6, accrued: 6, annualQuota: 6, used: 0, pending: 0 },
        casual: { total: 6, accrued: 6, annualQuota: 6, used: 0, pending: 0 },
        earned: { total: 12, accrued: 12, annualQuota: 12, used: 0, pending: 0 }
    };

    // Casual Leave
    const casualTotal = balance.casual?.total ?? 6;
    const casualAccrued = balance.casual?.accrued ?? casualTotal;
    const casualAnnualQuota = balance.casual?.annualQuota ?? 6;
    const casualUsed = balance.casual?.used ?? 0;
    const casualPending = balance.casual?.pending ?? 0;
    const casualAvailable = balance.casual?.available !== undefined ? balance.casual.available : casualTotal;

    // Sick Leave
    const sickTotal = balance.sick?.total ?? 6;
    const sickAccrued = balance.sick?.accrued ?? sickTotal;
    const sickAnnualQuota = balance.sick?.annualQuota ?? 6;
    const sickUsed = balance.sick?.used ?? 0;
    const sickPending = balance.sick?.pending ?? 0;
    const sickAvailable = balance.sick?.available !== undefined ? balance.sick.available : sickTotal;

    // Earned Leave
    const earnedTotal = balance.earned?.total ?? 12;
    const earnedAccrued = balance.earned?.accrued ?? earnedTotal;
    const earnedAnnualQuota = balance.earned?.annualQuota ?? 12;
    const earnedUsed = balance.earned?.used ?? 0;
    const earnedPending = balance.earned?.pending ?? 0;
    const earnedAvailable = balance.earned?.available !== undefined ? balance.earned.available : earnedTotal;

    // Comp Offs (Managed by Global Admin)
    const compOffTotal = balance.compOff?.total ?? 0;
    const compOffUsed = balance.compOff?.used ?? 0;
    const compOffPending = balance.compOff?.pending ?? 0;
    const compOffAvailable = balance.compOff?.available !== undefined ? balance.compOff.available : compOffTotal;

    // Setup active type and status filters in history
    const [selectedType, setSelectedType] = useState("All Leave Types");
    const [selectedStatus, setSelectedStatus] = useState("All Statuses");
    const [searchQuery, setSearchQuery] = useState("");

    return (
        <div className="space-y-8 text-left select-none">
            {/* Top: Pending Leave Requests */}
            <PendingLeaveRequestsCard
                pendingRequests={filteredPeriodLeaves.filter(l => ["pending", "manager_approved"].includes(l.status?.toLowerCase()))}
                loading={loadingHistory}
                onRequestLeave={onRequestLeave}
                selectedLeavePeriod={selectedLeavePeriod}
                onSelectLeavePeriod={setSelectedLeavePeriod}
                onRequestCompOffCredit={onRequestCompOffCredit}
            />

            {/* Middle: My Leave Stats Section */}
            <div className="space-y-3">
                <h3 className="text-[#1E1E1E] text-[14px] font-extrabold text-left pl-1">My Leave Stats</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    <WeeklyPatternCard leaves={filteredPeriodLeaves} />
                    <ConsumedLeaveTypesCard leaves={filteredPeriodLeaves} leaveSummary={leaveSummary} />
                    <MonthlyStatsCard leaves={filteredPeriodLeaves} />
                </div>
            </div>

            {/* Bottom: Leave Balances Section */}
            <div className="space-y-3">
                <h3 className="text-[#1E1E1E] text-[14px] font-extrabold text-left pl-1">Leave Balances</h3>
                
                {loadingSummary ? (
                    <div className="text-center py-10 font-bold text-gray-400">
                        Loading leave balances...
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-stretch">
                        <LeaveBalanceCard
                            label="Casual Leave"
                            available={casualAvailable}
                            consumed={casualUsed}
                            accrued={casualAccrued}
                            annualQuota={casualAnnualQuota}
                            totalQuotaNum={casualAnnualQuota}
                            color="#38BDF8"
                        />
                        <LeaveBalanceCard
                            label="Earned Leave"
                            available={earnedAvailable}
                            consumed={earnedUsed}
                            accrued={earnedAccrued}
                            annualQuota={earnedAnnualQuota}
                            totalQuotaNum={earnedAnnualQuota}
                            color="#10B981"
                        />
                        <LeaveBalanceCard
                            label="Sick Leave"
                            available={sickAvailable}
                            consumed={sickUsed}
                            accrued={sickAccrued}
                            annualQuota={sickAnnualQuota}
                            totalQuotaNum={sickAnnualQuota}
                            color="#F59E0B"
                        />
                        <LeaveBalanceCard
                            label="Comp Offs"
                            available={compOffAvailable}
                            consumed={compOffUsed}
                            accrued={compOffTotal}
                            annualQuota={compOffTotal}
                            totalQuotaNum={compOffTotal}
                            color="#8B5CF6"
                        />
                        <LeaveBalanceCard
                            label="Unpaid Leave"
                            available="∞"
                            consumed={unpaidConsumed}
                            annualQuota="∞"
                            isInfinity={true}
                            color="#E11D48"
                        />
                    </div>
                )}
            </div>

            {/* Leave History Table Section */}
            <LeaveHistorySection
                leaveHistory={filteredPeriodLeaves}
                loadingHistory={loadingHistory}
                selectedType={selectedType}
                setSelectedType={setSelectedType}
                selectedStatus={selectedStatus}
                setSelectedStatus={setSelectedStatus}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onRefresh={onRefresh}
            />
        </div>
    );
};

/* ─────────────────────────────────────────────
   APPLY LEAVE MODAL COMPONENT
───────────────────────────────────────────── */
const ApplyLeaveModal = ({ isOpen, onClose, onSubmitSuccess, initialLeaveType = "casual_leave", leaveSummary, leaveHistory = [], preselectedEmployee }) => {
    const [leaveType, setLeaveType] = useState("casual_leave");
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [isHalfDay, setIsHalfDay] = useState(false);
    const [halfDaySession, setHalfDaySession] = useState("");

    useEffect(() => {
        if (isOpen && initialLeaveType) {
            const clean = typeof initialLeaveType === "string" ? initialLeaveType : "casual_leave";
            setLeaveType(clean);
            setHalfDaySession("");
        }
    }, [isOpen, initialLeaveType]);
    
    // Partial leave state
    const [partialCategory, setPartialCategory] = useState("leaving_early"); // "leaving_early" | "late_arrival" | "between_intervals"
    const [reason, setReason] = useState("");
    const [duration, setDuration] = useState(0);
    const [selectedEmployees, setSelectedEmployees] = useState([]);
    const [submitting, setSubmitting] = useState(false);

    const isPartial = leaveType === "partial_leave";

    const { user: authUser } = useAuth();
    const user = authUser || JSON.parse(sessionStorage.getItem("user") || localStorage.getItem("user") || "null");
    const userRole = (user?.role || user?.userRole || "").toLowerCase();
    const userEmail = (user?.email || "").toLowerCase();
    const isGlobalAdmin = userRole === "global_admin" || userRole === "admin" || userRole === "management" ||
        ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com", "prashant@ideafueled.com", "puneet@ideafueled.com"].includes(userEmail);
    const isProbationOrIntern = () => {
        if (!user) return false;
        const role = (user.role || "").toLowerCase();
        const empType = (user.employementType || "").toLowerCase();
        const designation = (user.designation || "").toLowerCase();
        if (role === "intern" || empType === "intern" || designation.includes("intern")) {
            return true;
        }
        if (user.joiningDate) {
            const join = new Date(user.joiningDate);
            let probationDays = (user.probationPeriod !== undefined && user.probationPeriod !== null) ? Number(user.probationPeriod) : 180;
            if (probationDays <= 12) probationDays = probationDays * 30;
            const diffDays = (new Date() - join) / (1000 * 60 * 60 * 24);
            if (diffDays < probationDays) return true;
        }
        return false;
    };

    const getMinStartDate = () => {
        if (isGlobalAdmin) return undefined;
        const todayIstStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        const [ty, tm, td] = todayIstStr.split("-").map(Number);
        const d = new Date(Date.UTC(ty, tm - 1, td));
        if (leaveType === "earned_leave") {
            d.setUTCDate(d.getUTCDate() + 10);
        } else if (leaveType === "casual_leave") {
            d.setUTCDate(d.getUTCDate() + 1);
        }
        // Sick Leave, Partial Leave, Comp Off, Unpaid Leave -> min is today (same day allowed, past blocked for non-admins)
        const year = d.getUTCFullYear();
        const month = String(d.getUTCMonth() + 1).padStart(2, "0");
        const day = String(d.getUTCDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
    };

    const handleLeaveTypeChange = (val) => {
        if (val === "earned_leave" && !isGlobalAdmin && isProbationOrIntern()) {
            toast.error("You are not eligible for earned leaves while on probation or internship.");
            return;
        }
        if (val === "earned_leave" && !isGlobalAdmin && startDate) {
            const todayIstStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            const [ty, tm, td] = todayIstStr.split("-").map(Number);
            const [sy, sm, sd] = String(startDate).split("T")[0].split("-").map(Number);
            const advanceDays = Math.round((Date.UTC(sy, sm - 1, sd) - Date.UTC(ty, tm - 1, td)) / (1000 * 60 * 60 * 24));
            if (advanceDays < 10) {
                setStartDate("");
                setEndDate("");
            }
        }
        setLeaveType(val);
    };

    useEffect(() => {
        if (startDate) {
            if (isPartial) {
                setEndDate(startDate);
                setDuration(0.25);
            } else if (isHalfDay) {
                setEndDate(startDate);
                setDuration(0.5);
            } else if (endDate) {
                const start = new Date(startDate);
                const end = new Date(endDate);
                const diffTime = end.getTime() - start.getTime();
                if (diffTime >= 0) {
                    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1;
                    setDuration(diffDays);
                } else {
                    setDuration(0);
                }
            } else {
                setDuration(0);
            }
        } else {
            setDuration(0);
        }
    }, [startDate, endDate, isHalfDay, isPartial]);

    if (!isOpen) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (leaveType === "earned_leave" && !isGlobalAdmin && isProbationOrIntern()) {
            toast.error("You are not eligible for earned leaves while on probation or internship.");
            return;
        }

        if (!isPartial && isHalfDay && !["first_half", "second_half"].includes(halfDaySession)) {
            toast.error("Please select First Half or Second Half for a Half Day leave.");
            return;
        }

        if (startDate && !isGlobalAdmin) {
            const todayIstStr = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            const startStr = String(startDate).split("T")[0];
            const [ty, tm, td] = todayIstStr.split("-").map(Number);
            const [sy, sm, sd] = startStr.split("-").map(Number);
            const todayUtcMid = Date.UTC(ty, tm - 1, td);
            const startUtcMid = Date.UTC(sy, sm - 1, sd);
            const advanceDays = Math.round((startUtcMid - todayUtcMid) / (1000 * 60 * 60 * 24));

            if (advanceDays < 0) {
                toast.error("You cannot apply for leave on a past date. Only Global Admins can apply leaves for past dates.");
                return;
            }
            if (leaveType === "earned_leave" && advanceDays < 10) {
                toast.error("Earned Leave must be applied at least 10 days in advance.");
                return;
            }
            if (leaveType === "casual_leave" && advanceDays < 1) {
                toast.error("Casual Leave must be applied at least 1 day in advance.");
                return;
            }
        }

        let leaveKey = "";
        if (leaveType === "casual_leave") leaveKey = "casual";
        else if (leaveType === "sick_leave") leaveKey = "sick";
        else if (leaveType === "earned_leave") leaveKey = "earned";
        else if (leaveType === "comp_off") leaveKey = "compOff";

        if (leaveKey) {
            const rawAvail = leaveSummary?.leaveBalance?.[leaveKey]?.available ?? leaveSummary?.leaveBalance?.[leaveKey]?.total ?? 0;
            const avail = Number(rawAvail);
            const reqDays = Number(duration);
            if (!Number.isFinite(avail) || avail + 1e-9 < reqDays) {
                const label = leaveType.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
                toast.error(`Insufficient ${label} balance. You only have ${Number.isFinite(avail) ? avail : 0} day(s) available.`);
                return;
            }
        }

        if (isPartial && (leaveSummary?.leaveBalance?.partial?.used > 0)) {
            toast.error("You have already consumed your monthly quota.");
            return;
        }

        const activeEndDate = (isHalfDay || isPartial) ? startDate : endDate;
        if (!startDate || (!isHalfDay && !isPartial && !activeEndDate) || duration <= 0) {
            toast.error("Please fill in valid date(s).");
            return;
        }

        // Check overlapping leave from leaveHistory (Normal employees only; Global Admins can apply multiple leaves on the same day)
        if (!isGlobalAdmin && leaveHistory && leaveHistory.length > 0 && startDate) {
            const startParts = String(startDate).split("T")[0].split("-").map(Number);
            const reqStart = new Date(startParts[0], startParts[1] - 1, startParts[2], 0, 0, 0, 0);

            const endParts = String(activeEndDate || startDate).split("T")[0].split("-").map(Number);
            const reqEnd = new Date(endParts[0], endParts[1] - 1, endParts[2], 23, 59, 59, 999);

            const existingOverlap = leaveHistory.find(l => {
                const st = (l.status || "").toLowerCase();
                if (st === "rejected" || st === "cancelled") return false;
                const lStart = new Date(l.startDate);
                const lEnd = new Date(l.endDate || l.startDate);
                return lStart <= reqEnd && lEnd >= reqStart;
            });

            if (existingOverlap) {
                const exType = existingOverlap.leaveType === "wfh"
                    ? "Work From Home"
                    : (existingOverlap.leaveType || "").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
                toast.error(`A ${exType} application already exists on this date. Multiple requests on the same day are not allowed.`);
                return;
            }
        }

        if (!reason.trim()) {
            toast.error("Reason for leave is required.");
            return;
        }

        setSubmitting(true);
        try {
            const employeeId = preselectedEmployee?._id || user?._id || user?.id;

            let partialTimingText = "";
            if (isPartial) {
                const catLabel = partialCategory === "leaving_early" ? "Leaving Early" : partialCategory === "late_arrival" ? "Late Arrival" : "Between intervals";
                partialTimingText = `${catLabel} (2 Hours)`;
            }

            const cleanType = typeof leaveType === "string" ? leaveType : "casual_leave";
            const cleanNotify = (selectedEmployees || []).map(emp => {
                if (typeof emp === "object" && emp !== null) {
                    return emp._id || emp.id || "";
                }
                return typeof emp === "string" ? emp : "";
            }).filter(Boolean);

            const res = await applyLeave({
                employeeId,
                leaveType: cleanType,
                startDate,
                endDate: activeEndDate,
                totalDays: isPartial ? 0.25 : duration,
                partialMinutes: isPartial ? 120 : 0,
                partialTiming: partialTimingText,
                halfDaySession: (!isPartial && isHalfDay) ? halfDaySession : "",
                reason: reason.trim(),
                notifyEmployees: cleanNotify
            });

            if (res.data?.success) {
                toast.success(res.data?.message || "Leave requested successfully!");
                if (typeof onSubmitSuccess === "function") {
                    onSubmitSuccess();
                }
                if (typeof onClose === "function") {
                    onClose();
                }
                // Reset inputs
                setStartDate("");
                setEndDate("");
                setIsHalfDay(false);
                setHalfDaySession("");
                setPartialCategory("leaving_early");
                setReason("");
                setSelectedEmployees([]);
            } else {
                toast.error(res.data?.message || "Failed to apply for leave.");
            }
        } catch (err) {
            console.error(err);
            toast.error(err.response?.data?.message || "Failed to submit leave request.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none">
            <div className="bg-white border border-[#E5E7EB] rounded-[16px] shadow-xl w-full max-w-md overflow-hidden transform scale-100 transition-all duration-300">
                {/* Modal Header */}
                <div className="bg-white px-6 py-4.5 border-b border-gray-100 flex items-center justify-between">
                    <h3 className="text-[#1E1E1E] text-[15px] font-extrabold">
                        {preselectedEmployee
                            ? `Apply Leave for ${preselectedEmployee.fullName || preselectedEmployee.firstName || "Employee"}`
                            : (isPartial ? "Apply for Partial Leave" : "Apply for Leave")}
                    </h3>
                    <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 font-extrabold text-[16px] cursor-pointer">
                        ✕
                    </button>
                </div>

                {/* Modal Form */}
                <form onSubmit={handleSubmit} className="p-6 space-y-4 text-left">
                    {/* Leave Type */}
                    <div className="space-y-1.5">
                        <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">Leave Type</label>
                        <div className="relative">
                            <select
                                value={leaveType}
                                disabled={initialLeaveType === "partial_leave" || isPartial}
                                onChange={(e) => handleLeaveTypeChange(e.target.value)}
                                className="w-full appearance-none bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12.5px] font-bold py-2 pl-3 pr-8 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                            >
                                <option value="casual_leave">Casual Leave</option>
                                <option value="sick_leave">Sick Leave</option>
                                <option value="earned_leave">Earned Leave</option>
                                <option value="comp_off">Compensatory Off</option>
                                <option value="partial_leave">Partial Leave</option>
                                <option value="unpaid_leave">Unpaid Leave</option>
                            </select>
                            <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-2.5 pointer-events-none" />
                        </div>
                    </div>

                    {/* Comp Off Info Badge when selected */}
                    {leaveType === "comp_off" && (
                        <div className="flex items-center justify-between p-2.5 bg-purple-50/70 border border-purple-150 rounded-[10px]">
                            <div>
                                <span className="text-xs font-extrabold text-purple-900 block">Available Compensatory Off</span>
                                <span className="text-[10px] font-medium text-purple-600">Balance credited by Global Admins</span>
                            </div>
                            <span className="text-[12px] font-mono font-extrabold text-purple-700 bg-purple-100 px-2.5 py-0.5 rounded-full">
                                {leaveSummary?.leaveBalance?.compOff?.available ?? 0} Day(s)
                            </span>
                        </div>
                    )}

                    {/* Available Balance Info Badge for Casual / Sick / Earned */}
                    {["casual_leave", "sick_leave", "earned_leave"].includes(leaveType) && (
                        <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-[10px]">
                            <span className="text-xs font-bold text-slate-700">
                                Available {leaveType.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())} Balance
                            </span>
                            <span className="text-[12px] font-mono font-extrabold text-[#2D79C7] bg-blue-50 border border-blue-100 px-2.5 py-0.5 rounded-full">
                                {Number(
                                    leaveSummary?.leaveBalance?.[
                                        leaveType === "casual_leave" ? "casual" : leaveType === "sick_leave" ? "sick" : "earned"
                                    ]?.available ?? 0
                                )} Day(s)
                            </span>
                        </div>
                    )}

                    {/* Earned Leave Info Badge when selected */}
                    {leaveType === "earned_leave" && (
                        <div className="flex items-center gap-2 p-2.5 bg-blue-50/80 border border-blue-200 rounded-[10px] text-[#1F5EA8] text-xs font-semibold">
                            <Info className="w-4 h-4 text-[#2D79C7] shrink-0" />
                            <span>Earned leave must be applied at least 10 days in advance.</span>
                        </div>
                    )}

                    {/* Partial Leave Section */}
                    {isPartial ? (
                        <div className="space-y-3 pt-1">
                            <div className="space-y-1.5">
                                <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">Partial Type</label>
                                <div className="relative">
                                    <select
                                        value={partialCategory}
                                        onChange={(e) => setPartialCategory(e.target.value)}
                                        className="w-full appearance-none bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12.5px] font-bold py-2 pl-3 pr-8 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer"
                                    >
                                        <option value="leaving_early">Leaving Early</option>
                                        <option value="late_arrival">Late Arrival</option>
                                        <option value="between_intervals">Between intervals</option>
                                    </select>
                                    <ChevronDown className="w-4 h-4 text-gray-400 absolute right-3 top-2.5 pointer-events-none" />
                                </div>
                            </div>

                            {/* Single Date Input */}
                            <div className="space-y-1.5">
                                <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">Date</label>
                                <input
                                    type="date"
                                    value={startDate}
                                    min={getMinStartDate()}
                                    onChange={(e) => setStartDate(e.target.value)}
                                    className="w-full bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-medium py-2 px-3 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer"
                                />
                            </div>

                            {/* Duration: 2 Hours (Fixed) */}
                            <div className="space-y-1.5">
                                <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">Duration</label>
                                <input
                                    type="text"
                                    disabled
                                    readOnly
                                    value="2 Hours (Fixed)"
                                    className="w-full bg-[#F3F4F6] border border-gray-200 text-gray-700 text-[12px] font-extrabold py-2 px-3 rounded-[8px] outline-none cursor-not-allowed"
                                />
                            </div>

                            <p className="text-[11px] font-medium text-gray-500">
                                Quota: 1 partial off allowed per calendar month.
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Half Day Option Toggle */}
                            <div className="space-y-2.5">
                                <div className="flex items-center justify-between p-2.5 bg-blue-50/50 border border-blue-100 rounded-[10px]">
                                    <div>
                                        <span className="text-xs font-extrabold text-slate-800 block">Apply as Half Day (0.5 Days)</span>
                                        <span className="text-[10px] font-medium text-slate-500">Applies 0.5 days leave for single date</span>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={isHalfDay}
                                        onChange={(e) => {
                                            const checked = e.target.checked;
                                            setIsHalfDay(checked);
                                            if (!checked) setHalfDaySession("");
                                        }}
                                        className="w-4 h-4 rounded border-gray-300 text-[#2D79C7] focus:ring-0 accent-[#2D79C7] cursor-pointer"
                                    />
                                </div>

                                {isHalfDay && (
                                    <div className="space-y-1.5">
                                        <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">
                                            Half Day Session <span className="text-rose-500">*</span>
                                        </label>
                                        <select
                                            value={halfDaySession}
                                            onChange={(e) => setHalfDaySession(e.target.value)}
                                            required
                                            className="w-full bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-semibold py-2 px-3 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer"
                                        >
                                            <option value="">Select Half (Required)</option>
                                            <option value="first_half">First Half</option>
                                            <option value="second_half">Second Half</option>
                                        </select>
                                    </div>
                                )}
                            </div>

                            {/* Date Inputs Grid */}
                            <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">Start Date</label>
                                    <input
                                        type="date"
                                        value={startDate}
                                        min={getMinStartDate()}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="w-full bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-medium py-2 px-3 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer"
                                    />
                                </div>
                                <div className="space-y-1.5">
                                    <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">End Date</label>
                                    <input
                                        type="date"
                                        value={isHalfDay ? startDate : endDate}
                                        disabled={isHalfDay}
                                        min={startDate || getMinStartDate()}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="w-full bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-medium py-2 px-3 rounded-[8px] focus:outline-none focus:border-[#2D79C7] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                    />
                                </div>
                            </div>

                            {/* Duration Display */}
                            <div className="space-y-1.5">
                                <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">Duration (Days)</label>
                                <input
                                    type="text"
                                    readOnly
                                    value={isPartial ? "2 Hours" : duration > 0 ? `${duration} Day${duration !== 1 ? 's' : ''}` : "Select valid dates"}
                                    className="w-full bg-[#F3F4F6] border border-gray-200 text-gray-700 text-[12px] font-extrabold py-2 px-3 rounded-[8px] outline-none"
                                />
                            </div>
                        </>
                    )}

                    {/* Reason */}
                    <div className="space-y-1.5">
                        <label className="text-gray-500 text-[10px] font-bold uppercase tracking-wider block">
                            Reason for Leave <span className="text-red-500">*</span>
                        </label>
                        <textarea
                            rows="3"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="Please provide details..."
                            className="w-full bg-[#F8FAFC] border border-gray-200 text-gray-700 text-[12px] font-medium py-2 px-3 rounded-[8px] focus:outline-none focus:border-[#2D79C7] resize-none"
                        />
                    </div>

                    {/* Notify Multi-Employee Selector */}
                    <NotifyEmployeeSelector
                        selectedEmployees={selectedEmployees}
                        setSelectedEmployees={setSelectedEmployees}
                    />

                    {/* Action Buttons */}
                    <div className="flex gap-3 justify-end pt-3">
                        <button
                            type="button"
                            onClick={onClose}
                            className="bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-[12px] font-bold py-2 px-4 rounded-[8px] transition-colors cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="bg-[#2D79C7] hover:bg-[#1F5EA8] text-white text-[12px] font-bold py-2 px-5 rounded-[8px] transition-colors shadow-sm cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                        >
                            {submitting ? "Submitting..." : "Submit Request"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

/* ─────────────────────────────────────────────
   DUAL-MONTH DATE RANGE PICKER COMPONENT
───────────────────────────────────────────── */
const DualMonthRangePicker = ({
    startDate,
    endDate,
    onSelectRange,
    isOpen,
    onClose
}) => {
    // Left month view (0-indexed: 9 = October, default to current month/year or 2026)
    const [viewMonth, setViewMonth] = useState(() => {
        return new Date().getMonth();
    });
    const [viewYear, setViewYear] = useState(() => {
        return new Date().getFullYear();
    });
    const [hoverDate, setHoverDate] = useState("");
    const pickerRef = useRef(null);

    const monthNames = [
        "October", "November", "December", "January", "February", "March",
        "April", "May", "June", "July", "August", "September"
    ];
    const fullMonthNames = [
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December"
    ];

    const leftMonth = viewMonth;
    const leftYear = viewYear;
    const rightMonth = (viewMonth + 1) % 12;
    const rightYear = viewMonth === 11 ? viewYear + 1 : viewYear;

    const handlePrevMonth = (e) => {
        e.stopPropagation();
        if (viewMonth === 0) {
            setViewMonth(11);
            setViewYear(prev => prev - 1);
        } else {
            setViewMonth(prev => prev - 1);
        }
    };

    const handleNextMonth = (e) => {
        e.stopPropagation();
        if (viewMonth === 11) {
            setViewMonth(0);
            setViewYear(prev => prev + 1);
        } else {
            setViewMonth(prev => prev + 1);
        }
    };

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (pickerRef.current && !pickerRef.current.contains(e.target)) {
                onClose();
            }
        };
        if (isOpen) {
            document.addEventListener("mousedown", handleClickOutside);
        }
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const getMonthCells = (year, month) => {
        const firstDayIndex = new Date(year, month, 1).getDay(); // 0 = Sun
        const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
        const daysInPrevMonth = new Date(year, month, 0).getDate();

        const cells = [];

        // Prev month padding days
        for (let i = firstDayIndex - 1; i >= 0; i--) {
            const d = daysInPrevMonth - i;
            const pMonth = month === 0 ? 11 : month - 1;
            const pYear = month === 0 ? year - 1 : year;
            const dateStr = `${pYear}-${String(pMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ day: d, isCurrentMonth: false, dateStr });
        }

        // Current month days
        for (let d = 1; d <= daysInCurrentMonth; d++) {
            const dateStr = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ day: d, isCurrentMonth: true, dateStr });
        }

        // Next month padding days to complete exactly 42 cells (6 rows x 7 cols)
        const remaining = 42 - cells.length;
        for (let d = 1; d <= remaining; d++) {
            const nMonth = month === 11 ? 0 : month + 1;
            const nYear = month === 11 ? year + 1 : year;
            const dateStr = `${nYear}-${String(nMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ day: d, isCurrentMonth: false, dateStr });
        }

        return cells;
    };

    const handleDateClick = (dateStr) => {
        if (!startDate || (startDate && endDate)) {
            // First click: start new range
            onSelectRange(dateStr, "");
            setHoverDate("");
        } else if (startDate && !endDate) {
            // Second click:
            if (dateStr < startDate) {
                // Clicked earlier date, swap
                onSelectRange(dateStr, startDate);
            } else {
                onSelectRange(startDate, dateStr);
            }
            setHoverDate("");
            onClose(); // Auto close on range completion
        }
    };

    const renderMonthGrid = (year, month) => {
        const cells = getMonthCells(year, month);
        return (
            <div className="flex-1 p-3">
                {/* Weekday headers */}
                <div className="grid grid-cols-7 text-center text-[12px] font-medium text-gray-700 py-1 mb-1">
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(w => (
                        <span key={w} className="py-1">{w}</span>
                    ))}
                </div>

                {/* Days grid (6x7 = 42 cells) */}
                <div className="grid grid-cols-7 gap-y-1">
                    {cells.map((cell, idx) => {
                        const isStart = cell.dateStr === startDate;
                        const isEnd = cell.dateStr === (endDate || (!hoverDate ? startDate : ""));
                        const effectiveEnd = endDate || (startDate && hoverDate && hoverDate >= startDate ? hoverDate : "");
                        const inRange = Boolean(
                            startDate && effectiveEnd &&
                            cell.dateStr > startDate && cell.dateStr < effectiveEnd
                        );

                        return (
                            <div
                                key={idx}
                                className={`h-8 flex items-center justify-center relative ${
                                    inRange ? "bg-[#EDE9FE]" : ""
                                } ${
                                    isStart && effectiveEnd && effectiveEnd !== startDate ? "bg-gradient-to-r from-transparent to-[#EDE9FE]" : ""
                                } ${
                                    isEnd && startDate && startDate !== effectiveEnd ? "bg-gradient-to-l from-transparent to-[#EDE9FE]" : ""
                                }`}
                                onMouseEnter={() => {
                                    if (startDate && !endDate) {
                                        setHoverDate(cell.dateStr);
                                    }
                                }}
                            >
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleDateClick(cell.dateStr);
                                    }}
                                    className={`w-7 h-7 flex items-center justify-center text-[12px] transition-all cursor-pointer ${
                                        isStart || (isEnd && (endDate || !startDate))
                                            ? "bg-[#5548B8] text-white font-bold rounded-full shadow-xs"
                                            : cell.isCurrentMonth
                                            ? inRange
                                                ? "text-[#5548B8] font-bold"
                                                : "text-gray-700 hover:bg-purple-100 hover:text-[#5548B8] rounded-full"
                                            : "text-gray-300 select-none cursor-default"
                                    }`}
                                >
                                    {cell.day}
                                </button>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    };

    return (
        <div
            ref={pickerRef}
            className="absolute top-full left-0 mt-1 z-50 bg-white border border-gray-200 rounded-[6px] shadow-2xl overflow-hidden w-[510px] select-none"
        >
            {/* Top Purple Header */}
            <div className="bg-[#5548B8] text-white flex items-center justify-between text-[13.5px] font-semibold divide-x divide-white/20">
                {/* Left Month Header */}
                <div className="flex-1 px-4 py-2.5 flex items-center justify-between">
                    <button
                        type="button"
                        onClick={handlePrevMonth}
                        className="hover:bg-white/10 rounded p-1 transition-colors cursor-pointer"
                    >
                        <ChevronLeft className="w-4 h-4 text-white" />
                    </button>
                    <div className="flex items-center gap-2">
                        <span>{fullMonthNames[leftMonth]}</span>
                        <span>{leftYear}</span>
                    </div>
                    <div className="w-4" />
                </div>

                {/* Right Month Header */}
                <div className="flex-1 px-4 py-2.5 flex items-center justify-between">
                    <div className="w-4" />
                    <div className="flex items-center gap-2">
                        <span>{fullMonthNames[rightMonth]}</span>
                        <span>{rightYear}</span>
                    </div>
                    <button
                        type="button"
                        onClick={handleNextMonth}
                        className="hover:bg-white/10 rounded p-1 transition-colors cursor-pointer"
                    >
                        <ChevronRight className="w-4 h-4 text-white" />
                    </button>
                </div>
            </div>

            {/* Side-by-Side Dual Calendars */}
            <div className="flex divide-x divide-gray-150 bg-white">
                {renderMonthGrid(leftYear, leftMonth)}
                {renderMonthGrid(rightYear, rightMonth)}
            </div>
        </div>
    );
};

/* ─────────────────────────────────────────────
   REQUEST CREDIT FOR COMPENSATORY OFF MODAL
───────────────────────────────────────────── */
const RequestCompOffCreditModal = ({ isOpen, onClose, onSubmitSuccess }) => {
    const [startDate, setStartDate] = useState("");
    const [endDate, setEndDate] = useState("");
    const [isCalendarOpen, setIsCalendarOpen] = useState(false);
    const [dateError, setDateError] = useState(false);
    const [isHalfDay, setIsHalfDay] = useState(false);
    const [note, setNote] = useState("");
    const [files, setFiles] = useState([]);
    const [submitting, setSubmitting] = useState(false);
    const fileInputRef = useRef(null);

    useEffect(() => {
        if (!isOpen) {
            setStartDate("");
            setEndDate("");
            setIsCalendarOpen(false);
            setDateError(false);
            setIsHalfDay(false);
            setNote("");
            setFiles([]);
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const formatDateDisplay = (dateStr) => {
        if (!dateStr) return "";
        const [y, m, d] = dateStr.split("-");
        const dateObj = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
        return dateObj.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
    };

    const dateDisplayValue = startDate && endDate
        ? startDate === endDate
            ? formatDateDisplay(startDate)
            : `${formatDateDisplay(startDate)} - ${formatDateDisplay(endDate)}`
        : startDate
        ? formatDateDisplay(startDate)
        : "";

    const handleFileChange = (e) => {
        if (e.target.files && e.target.files.length > 0) {
            const newFiles = Array.from(e.target.files).map(f => ({
                name: f.name,
                size: f.size
            }));
            setFiles(prev => [...prev, ...newFiles]);
        }
    };

    const handleRemoveFile = (idx) => {
        setFiles(prev => prev.filter((_, i) => i !== idx));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!startDate) {
            setDateError(true);
            return;
        }

        // Build array of all dates in the selected range
        const allDates = [];
        const curr = new Date(startDate);
        const end = new Date(endDate || startDate);
        while (curr <= end) {
            const y = curr.getFullYear();
            const m = String(curr.getMonth() + 1).padStart(2, "0");
            const d = String(curr.getDate()).padStart(2, "0");
            allDates.push(`${y}-${m}-${d}`);
            curr.setDate(curr.getDate() + 1);
        }

        const { user: authUser } = useAuth();
    const user = authUser || JSON.parse(sessionStorage.getItem("user") || localStorage.getItem("user") || "null");
    const userRole = (user?.role || user?.userRole || "").toLowerCase();
    const userEmail = (user?.email || "").toLowerCase();
    const isGlobalAdmin = userRole === "global_admin" || userRole === "admin" || userRole === "management" ||
        ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com", "prashant@ideafueled.com", "puneet@ideafueled.com"].includes(userEmail);
        const employeeId = user?._id || user?.id;
        if (!employeeId) {
            toast.error("Session expired. Please sign in again.");
            return;
        }

        setSubmitting(true);
        try {
            const res = await requestCompOffCredit({
                employeeId,
                workedDates: allDates,
                isHalfDay,
                note: note.trim() || (isHalfDay ? "Half Day Compensatory Off Request" : "Compensatory Off Credit Request"),
                attachments: files
            });

            if (res.data?.success) {
                toast.success(res.data?.message || "Compensatory off credit request sent to Global Admins!");
                if (onSubmitSuccess) onSubmitSuccess();
                onClose();
            } else {
                toast.error(res.data?.message || "Failed to submit credit request.");
            }
        } catch (err) {
            console.error("Comp Off Request Error:", err);
            toast.error(err.response?.data?.message || "Failed to submit credit request.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
            <div className="bg-white border border-gray-200 rounded-[6px] shadow-2xl w-full max-w-[560px] relative transition-all duration-200">
                {/* Modal Header */}
                <div className="px-6 py-4.5 border-b border-gray-200 flex items-center justify-between">
                    <h3 className="text-[#1E293B] text-[16px] font-semibold tracking-tight">
                        Request Credit for Compensatory Off
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="text-gray-400 hover:text-gray-600 transition-colors p-1 cursor-pointer"
                    >
                        <X className="w-5 h-5 text-gray-400" />
                    </button>
                </div>

                {/* Modal Form */}
                <form onSubmit={handleSubmit} className="p-6 text-left">
                    {/* Description Paragraph */}
                    <p className="text-[13px] text-gray-600 leading-normal mb-5">
                        Choose the date on which you have worked for to avail Compensatory Off. You can choose to apply for half day Compensatory off too.
                    </p>

                    {/* Compensatory off dates */}
                    <div className="space-y-1.5 mb-4 relative">
                        <label className="text-[13px] text-gray-700 font-normal block">
                            Compensatory off dates
                        </label>
                        <div
                            onClick={() => setIsCalendarOpen(prev => !prev)}
                            className={`w-full bg-white border ${
                                dateError ? "border-red-400" : isCalendarOpen ? "border-[#5548B8] ring-1 ring-[#5548B8]/20" : "border-gray-300"
                            } text-gray-700 text-[13px] py-2 px-3 rounded-[4px] flex items-center justify-between cursor-pointer select-none transition-all`}
                        >
                            <span className={dateDisplayValue ? "text-gray-800 font-medium" : "text-gray-400"}>
                                {dateDisplayValue || ""}
                            </span>
                            <Calendar className="w-4 h-4 text-gray-400 shrink-0 pointer-events-none" />
                        </div>
                        {dateError && (
                            <p className="text-[12px] text-red-500 mt-1">
                                Compoff request dates are required
                            </p>
                        )}

                        {/* Dual Month Calendar Range Picker */}
                        <DualMonthRangePicker
                            isOpen={isCalendarOpen}
                            startDate={startDate}
                            endDate={endDate}
                            onSelectRange={(start, end) => {
                                setStartDate(start);
                                setEndDate(end);
                                if (start) setDateError(false);
                            }}
                            onClose={() => setIsCalendarOpen(false)}
                        />
                    </div>

                    {/* Request Half Day Checkbox */}
                    <div className="flex items-center gap-2 mb-4">
                        <input
                            type="checkbox"
                            id="requestHalfDay"
                            checked={isHalfDay}
                            onChange={(e) => setIsHalfDay(e.target.checked)}
                            className="w-4 h-4 rounded border-gray-300 text-[#5548B8] accent-[#5548B8] cursor-pointer"
                        />
                        <label
                            htmlFor="requestHalfDay"
                            className="text-[13px] text-gray-700 font-normal select-none cursor-pointer"
                        >
                            Request Half Day
                        </label>
                    </div>

                    {/* Note Textarea */}
                    <div className="space-y-1.5 mb-4">
                        <label className="text-[13px] text-gray-700 font-normal block">
                            Note
                        </label>
                        <textarea
                            rows="4"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            className="w-full bg-white border border-gray-300 rounded-[4px] p-2.5 text-[13px] text-gray-800 focus:outline-none focus:border-[#5548B8] resize-y min-h-[90px]"
                        />
                    </div>

                    {/* Upload Files Row */}
                    <div className="mb-6">
                        <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileChange}
                            multiple
                            className="hidden"
                        />
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#5548B8] hover:text-[#43369B] transition-colors cursor-pointer"
                            >
                                <Paperclip className="w-4 h-4 text-[#5548B8] -rotate-45" />
                                <span>Upload Files</span>
                            </button>
                            <div className="group relative flex items-center">
                                <Info className="w-3.5 h-3.5 text-gray-400 hover:text-gray-600 cursor-pointer" />
                                <div className="hidden group-hover:block absolute left-5 -top-2 bg-slate-800 text-white text-[11px] rounded px-2 py-1 whitespace-nowrap shadow z-20">
                                    Upload proof or deliverables (optional)
                                </div>
                            </div>
                        </div>

                        {/* Selected file pills */}
                        {files.length > 0 && (
                            <div className="flex flex-wrap gap-2 mt-2">
                                {files.map((f, idx) => (
                                    <span
                                        key={idx}
                                        className="inline-flex items-center gap-1.5 text-[11.5px] bg-slate-100 text-slate-700 px-2 py-1 rounded border border-slate-200"
                                    >
                                        <span className="truncate max-w-[180px]">{f.name}</span>
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveFile(idx)}
                                            className="text-gray-400 hover:text-red-500 cursor-pointer"
                                        >
                                            <X className="w-3 h-3" />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Modal Footer Buttons */}
                    <div className="border-t border-gray-200 pt-4 flex items-center justify-end gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            className="bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-[13px] font-medium py-1.5 px-5 rounded-[4px] transition-colors cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting}
                            className="bg-[#5548B8] hover:bg-[#483C9F] text-white text-[13px] font-medium py-1.5 px-5 rounded-[4px] transition-colors shadow-xs cursor-pointer disabled:opacity-60"
                        >
                            {submitting ? "Confirming..." : "Confirm"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

/* ─────────────────────────────────────────────
   PERFORMANCE TAB COMPONENTS
───────────────────────────────────────────── */
const PerformanceEmptyState = ({ heading, subtext, icon: Icon, actionText, onAction }) => {
    return (
        <div className="flex flex-col items-center justify-center py-16 text-center select-none">
            <div className="w-16 h-16 rounded-full bg-slate-50 border border-gray-100 flex items-center justify-center mb-4 shadow-sm">
                <Icon className="w-7 h-7 text-[#2D79C7]" />
            </div>
            <h4 className="text-[#1E1E1E] text-[14.5px] font-bold">{heading}</h4>
            <p className="text-gray-500 text-[12px] font-medium mt-1.5 max-w-sm leading-relaxed">{subtext}</p>
            {actionText && (
                <button
                    type="button"
                    onClick={onAction}
                    className="mt-4 bg-[#5B63B7] hover:bg-[#484E9D] text-white text-[12px] font-bold py-2 px-5 rounded-[8px] transition-all duration-200 cursor-pointer shadow-sm"
                >
                    {actionText}
                </button>
            )}
        </div>
    );
};

const PerformanceContentCard = ({ activeSubTab }) => {
    const subTabContent = {
        "Praises Received": {
            title: "Praises Received",
            description: "This section contains the praises received by me.",
            heading: "No praises received",
            subtext: "Keep giving your best, keep working hard.",
            icon: Trophy
        },
        "Feedback Received": {
            title: "Feedback Received",
            description: "This section contains the constructive feedback received by me.",
            heading: "No feedback received",
            subtext: "Request feedback from everyone",
            icon: MessageSquare,
            actionText: "Request feedback",
            onAction: () => toast.info("Feedback request feature is coming soon!")
        },
        "Praises Given": {
            title: "Praises Given",
            description: "This section contains the praises given by me to other team members.",
            heading: "No praises given yet",
            subtext: "Appreciating colleagues builds a strong team. Share your appreciation today!",
            icon: Heart
        },
        "Feedback Given": {
            title: "Feedback Given",
            description: "This section contains the feedback given by me to other team members.",
            heading: "No feedback given",
            subtext: "Providing clear, helpful feedback helps peers succeed.",
            icon: Send
        }
    };

    const currentContent = subTabContent[activeSubTab];

    return (
        <div className="premium-3d-card p-6 min-h-[360px] flex flex-col justify-start">
            {/* Header */}
            <div className="border-b border-gray-100 pb-4 text-left">
                <h3 className="text-[#1E1E1E] text-[15px] font-extrabold">{currentContent.title}</h3>
                <p className="text-gray-500 text-[11.5px] font-semibold mt-1">{currentContent.description}</p>
            </div>
            
            {/* Empty State */}
            <div className="flex-1 flex items-center justify-center">
                <PerformanceEmptyState
                    heading={currentContent.heading}
                    subtext={currentContent.subtext}
                    icon={currentContent.icon}
                    actionText={currentContent.actionText}
                    onAction={currentContent.onAction}
                />
            </div>
        </div>
    );
};

const PerformanceTab = () => {
    const subTabs = [
        "Praises Received",
        "Feedback Received",
        "Praises Given",
        "Feedback Given"
    ];

    const [activeSubTab, setActiveSubTab] = useState("Praises Received");

    return (
        <div className="space-y-6 text-left select-none">
            {/* Performance sub-navigation tabs */}
            <div className="premium-3d-card-mini p-2">
                <nav className="flex flex-wrap gap-2">
                    {subTabs.map((tab) => {
                        const isActive = activeSubTab === tab;
                        return (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setActiveSubTab(tab)}
                                className={`px-4 py-2 text-[12.5px] font-bold rounded-[8px] transition-all cursor-pointer ${
                                    isActive
                                        ? "bg-[#2D79C7] text-white shadow-sm"
                                        : "bg-transparent text-gray-500 hover:text-gray-800 hover:bg-gray-50"
                                }`}
                            >
                                {tab}
                            </button>
                        );
                    })}
                </nav>
            </div>

            {/* Performance Content Card */}
            <PerformanceContentCard activeSubTab={activeSubTab} />
        </div>
    );
};

const parseShiftTimeToMinutes = (timeStr) => {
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

const getShiftCycleStartMinutes = (shift) => {
    const isFlex = Boolean(
        shift && (
            (shift.code && shift.code.toUpperCase().includes("FLEX")) ||
            (shift.name && shift.name.toLowerCase().includes("flex")) ||
            shift.startTime === "Anytime"
        )
    );
    if (isFlex) return 0;

    let startMins = parseShiftTimeToMinutes(shift?.startTime);
    if (startMins === null) startMins = 510; // Default General Shift: 08:30 AM

    if (startMins >= 420 && startMins <= 720) {
        // Morning / Day shift (07:00 AM to 12:00 PM) -> Cycle starts at 06:00 AM
        return 360;
    } else if (startMins > 720) {
        // Afternoon / Evening / Night shift (12:01 PM to 11:59 PM) -> Cycle starts 90m before
        return Math.max(0, startMins - 90);
    } else if (startMins > 0) {
        // Early morning shift (01:00 AM to 06:59 AM) -> Cycle starts 60m before
        return Math.max(0, startMins - 60);
    }
    return 0;
};

const getPunchShiftDateStr = (timestamp, isFlex = false, shift = null) => {
    if (!timestamp) return null;
    const d = new Date(timestamp);
    if (isNaN(d.getTime())) return null;
    const istDateStr = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    // For flexible shifts: New day starts strictly at 12:00 AM midnight (no rollover to yesterday)
    if (isFlex) {
        return istDateStr;
    }
    const istTimeStr = d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false });
    const parts = istTimeStr.split(":");
    const istHour = parseInt(parts[0], 10);
    const istMinute = parseInt(parts[1] || "0", 10);
    const punchMinutes = (istHour || 0) * 60 + (istMinute || 0);

    const cycleStartMinutes = getShiftCycleStartMinutes(shift);
    // Any punch before the shift's cycle start minutes belongs to the previous day's shift cycle
    if (cycleStartMinutes > 0 && punchMinutes < cycleStartMinutes) {
        const prev = new Date(d.getTime() - 24 * 3600 * 1000);
        return prev.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    }
    return istDateStr;
};

const LogAuditModal = ({ isOpen, onClose, row, todayAttendance, historyList = [], assignedShift = null }) => {
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e) => {
            if (e.key === "Escape") onClose();
        };
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.body.style.overflow = prevOverflow;
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const activeShift = assignedShift || row?.assignedShift || todayAttendance?.assignedShift;
    const isFlexShift = Boolean(
        activeShift && (
            (activeShift.code && activeShift.code.toUpperCase().includes("FLEX")) ||
            (activeShift.name && activeShift.name.toLowerCase().includes("flex")) ||
            activeShift.startTime === "Anytime" ||
            activeShift.endTime === "Anytime"
        )
    );

    // Build log pairs from row's logs or todayAttendance logs (only if row is today)
    const isTodayRow = !!row?.isToday;
    let rawLogs = (row?.logs && row.logs.length > 0)
        ? [...row.logs]
        : (isTodayRow && Array.isArray(todayAttendance?.logs) ? [...todayAttendance.logs] : []);

    const targetDateStr = row?.rawDate
        ? new Date(row.rawDate).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
        : null;

    // Resilient fallback: If employee punched after 12:00 AM (up to 07:30 AM), check if next day's record has those punches
    if (targetDateStr && Array.isArray(historyList) && historyList.length > 0) {
        const [ty, tm, td] = targetDateStr.split("-").map(Number);
        const nextDateObj = new Date(Date.UTC(ty, tm - 1, td + 1, 0, 0, 0, 0));
        const nextDateStr = nextDateObj.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

        const nextRecord = historyList.find(r => {
            const rd = r.date || r.firstClockIn;
            if (!rd) return false;
            return new Date(rd).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === nextDateStr;
        });

        if (nextRecord && Array.isArray(nextRecord.logs)) {
            nextRecord.logs.forEach(nl => {
                if (!nl.timestamp) return;
                const istTime = new Date(nl.timestamp).toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour12: false });
                const [nh, nm] = istTime.split(":").map(Number);
                const nextPunchMins = ((nh || 0) % 24) * 60 + (nm || 0);
                // Strictly only pull overnight early-morning punches (12:00 AM - 07:30 AM IST), never next day's midday/afternoon punches
                if (nextPunchMins < 450 && getPunchShiftDateStr(nl.timestamp, isFlexShift, activeShift) === targetDateStr) {
                    const exists = rawLogs.some(rl => Math.abs(new Date(rl.timestamp).getTime() - new Date(nl.timestamp).getTime()) < 2000);
                    if (!exists) {
                        rawLogs.push(nl);
                    }
                }
            });
        }
    }

    const buildPairs = (logsList, defaultIn = "10:00 AM", activeLabel = "Active", isPastDay = false) => {
        const pairs = [];
        if (logsList.length > 0) {
            const sorted = [...logsList].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
            let currentIn = null;
            for (let i = 0; i < sorted.length; i++) {
                const l = sorted[i];
                const timeStr = new Date(l.timestamp).toLocaleTimeString("en-US", {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    hour12: true
                });

                if (l.action === "clock_in") {
                    currentIn = timeStr;
                } else if (l.action === "clock_out") {
                    // Fallback to row.firstClockIn if clock_in wasn't directly paired
                    const fallbackIn = row?.firstClockIn
                        ? new Date(row.firstClockIn).toLocaleTimeString("en-US", {
                            timeZone: "Asia/Kolkata",
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                            hour12: true
                        })
                        : null;
                    pairs.push({
                        in: currentIn || fallbackIn || timeStr,
                        out: timeStr,
                        isWorking: false
                    });
                    currentIn = null;
                }
            }
            if (currentIn) {
                pairs.push({
                    in: currentIn,
                    out: isPastDay ? "Missed Out" : activeLabel,
                    isWorking: !isPastDay
                });
            }
        }
        return pairs;
    };

    const biometricLogs = [];
    const webLogs = [];

    const workPlanText = row?.dailyWorkPlan || (isTodayRow ? todayAttendance?.dailyWorkPlan : "") || row?.wfhMessage || (isTodayRow ? todayAttendance?.wfhMessage : "") || "";
    const nowLimit = Date.now() + 30 * 60 * 1000;
    rawLogs.forEach(l => {
        if (!l.timestamp) return;
        if (new Date(l.timestamp).getTime() > nowLimit) return;
        
        // Never discard logs that are already stored in the current attendance record
        const isFromCurrentRow = (row?.logs || []).some(rl => rl === l || (rl.timestamp && new Date(rl.timestamp).getTime() === new Date(l.timestamp).getTime()));
        if (!isFromCurrentRow && targetDateStr) {
            const shiftDateStr = getPunchShiftDateStr(l.timestamp, isFlexShift, activeShift);
            if (shiftDateStr !== targetDateStr) return;
        }

        const src = (l.source || "").toLowerCase();
        // Separate web clock-in sessions and office biometric sessions
        if (src === "web" || src === "wfh") {
            webLogs.push(l);
        } else {
            biometricLogs.push(l);
        }
    });

    const todayIstStrForAudit = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const isPastDay = Boolean(targetDateStr && targetDateStr < todayIstStrForAudit);
    const biometricPairs = buildPairs(biometricLogs, row?.timeStr || "10:00 AM", "Active / In Office", isPastDay);
    const webPairs = buildPairs(webLogs, "—", "Active / Working Remotely", isPastDay);

    const shiftDisplay = (() => {
        const s = assignedShift || row?.assignedShift || todayAttendance?.assignedShift;
        if (s) {
            const name = s.name ? `${s.name} ` : "";
            const isFlex = (s.startTime === "Anytime" || (s.code && s.code.includes("FLEX")) || (s.name && s.name.toLowerCase().includes("flex")));
            const time = isFlex ? "(Anytime)" : ((s.startTime && s.endTime && s.startTime !== "Anytime") ? `(${s.startTime} – ${s.endTime})` : (s.timing || "(Anytime)"));
            if (name || time) return `${name}${time}`.trim();
        }
        return "General Day Shift (09:30 AM – 06:30 PM)";
    })();

    const modalContent = (
        <div 
            className="fixed inset-0 z-[999999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 select-none animate-fadeIn"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div 
                className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden transform transition-all animate-scaleUp max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Modal Header */}
                <div className="bg-slate-50/90 border-b border-slate-200 px-6 py-4 flex items-center justify-between shrink-0">
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900">
                                Movement &amp; Punch Audit
                            </h3>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#EBF3FC] text-[#2D79C7] border border-blue-200">
                                {row?.date || "Today"}
                            </span>
                            {row?.workMode && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-600 border border-slate-200">
                                    {row.workMode}
                                </span>
                            )}
                        </div>
                        <p className="text-xs font-semibold text-slate-500 mt-0.5">
                            Shift: <span className="text-[#2D79C7] font-mono font-bold">{shiftDisplay}</span>
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 rounded-full bg-white hover:bg-slate-100 border border-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Modal Body */}
                <div className="p-6 space-y-5 overflow-y-auto flex-1">
                    {/* Metrics Summary Strip */}
                    <div className="grid grid-cols-3 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200 text-center">
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Effective Work</span>
                            <span className="text-xs font-extrabold font-mono text-teal-700">{row?.effectiveHours || "--"}</span>
                        </div>
                        <div className="border-x border-slate-200">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Break Taken</span>
                            <span className="text-xs font-extrabold font-mono text-amber-700">{row?.breakTaken || "0m"}</span>
                        </div>
                        <div>
                            <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">Gross Hours</span>
                            <span className="text-xs font-extrabold font-mono text-slate-800">{row?.grossHours || "--"}</span>
                        </div>
                    </div>

                    {/* Section 1: Office Biometric Punch History */}
                    {biometricPairs.length > 0 && (
                        <div>
                            <div className="flex items-center justify-between mb-2.5">
                                <div className="flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                        Office Biometric Punch History
                                    </span>
                                </div>
                                <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                    {biometricPairs.length} Session{biometricPairs.length > 1 ? "s" : ""}
                                </span>
                            </div>

                            <div className="space-y-2 font-mono text-xs max-h-56 overflow-y-auto pr-1">
                                {biometricPairs.map((pair, idx) => (
                                    <div key={idx} className="flex items-center justify-between text-slate-800 bg-slate-50/80 hover:bg-slate-50 px-4 py-2.5 rounded-xl border border-slate-200 transition-colors">
                                        <div className="flex items-center gap-2.5">
                                            <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-extrabold text-xs shrink-0">
                                                ↙
                                            </span>
                                            <div>
                                                <span className="text-[9.5px] text-slate-400 block font-sans uppercase font-bold">Clock In</span>
                                                <span className="font-bold text-slate-800">{pair.in}</span>
                                            </div>
                                        </div>
                                        
                                        <div className="flex items-center gap-2.5 text-right">
                                            <div>
                                                <span className="text-[9.5px] text-slate-400 block font-sans uppercase font-bold">Clock Out</span>
                                                <span className={`font-bold ${pair.isWorking ? "text-emerald-600 font-sans text-[11px]" : "text-slate-800"}`}>
                                                    {pair.out}
                                                </span>
                                            </div>
                                            <span className={`w-6 h-6 rounded-full flex items-center justify-center font-extrabold text-xs shrink-0 ${
                                                pair.isWorking ? "bg-emerald-100 text-emerald-600 animate-pulse" : "bg-slate-200 text-slate-600"
                                            }`}>
                                                ↗
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Section 2: Web Clock-In / Remote Sessions */}
                    {webPairs.length > 0 && (
                        <div className={biometricPairs.length > 0 ? "pt-3 border-t border-slate-200" : ""}>
                            <div className="flex items-center justify-between mb-2.5">
                                <div className="flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-[#2D79C7]" />
                                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                        Web Clock-In / Remote Sessions
                                    </span>
                                </div>
                                <span className="text-[11px] font-semibold text-[#2D79C7] bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                                    {webPairs.length} Session{webPairs.length > 1 ? "s" : ""}
                                </span>
                            </div>

                            <div className="space-y-2 font-mono text-xs max-h-56 overflow-y-auto pr-1">
                                {webPairs.map((pair, idx) => (
                                    <div key={idx} className="text-slate-800 bg-blue-50/40 hover:bg-blue-50/60 p-3 rounded-xl border border-blue-100 transition-colors">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2.5">
                                                <span className="w-6 h-6 rounded-full bg-blue-100 text-[#2D79C7] flex items-center justify-center font-extrabold text-xs shrink-0">
                                                    ↙
                                                </span>
                                                <div>
                                                    <span className="text-[9.5px] text-slate-400 block font-sans uppercase font-bold">Web Clock In</span>
                                                    <span className="font-bold text-slate-800">{pair.in}</span>
                                                </div>
                                            </div>
                                            
                                            <div className="flex items-center gap-2.5 text-right">
                                                <div>
                                                    <span className="text-[9.5px] text-slate-400 block font-sans uppercase font-bold">Web Clock Out</span>
                                                    <span className={`font-bold ${pair.isWorking ? "text-[#2D79C7] font-sans text-[11px]" : "text-slate-800"}`}>
                                                        {pair.out}
                                                    </span>
                                                </div>
                                                <span className={`w-6 h-6 rounded-full flex items-center justify-center font-extrabold text-xs shrink-0 ${
                                                    pair.isWorking ? "bg-blue-100 text-[#2D79C7] animate-pulse" : "bg-slate-200 text-slate-600"
                                                }`}>
                                                    ↗
                                                </span>
                                            </div>
                                        </div>

                                        {/* Optional Work Plan or Note */}
                                        {workPlanText && idx === 0 && (() => {
                                            const cleanText = workPlanText.replace(/<!--[\s\S]*?-->/g, "").trim();
                                            const hasHtml = /<[a-z][\s\S]*>/i.test(cleanText);

                                            return (
                                                <div className="mt-2.5 pt-2 border-t border-blue-100/80 text-[11px] font-sans text-slate-600">
                                                    <span className="font-bold text-[#2D79C7] block text-[10px] uppercase tracking-wide mb-1">
                                                        Work Plan / Message
                                                    </span>
                                                    {hasHtml ? (
                                                        <div
                                                            className="text-slate-700 text-xs leading-relaxed [&_ol]:list-decimal [&_ol]:ml-5 [&_ol]:my-1 [&_ul]:list-disc [&_ul]:ml-5 [&_ul]:my-1 [&_li]:my-0.5 [&_p]:my-0.5 [&_b]:font-semibold [&_strong]:font-semibold"
                                                            dangerouslySetInnerHTML={{ __html: cleanText }}
                                                        />
                                                    ) : (
                                                        <p className="text-slate-700 text-xs leading-relaxed whitespace-pre-wrap">
                                                            {cleanText}
                                                        </p>
                                                    )}
                                                </div>
                                            );
                                        })()}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Standalone Work Plan / Message if present without webPairs */}
                    {workPlanText && webPairs.length === 0 && (() => {
                        const cleanText = workPlanText.replace(/<!--[\s\S]*?-->/g, "").trim();
                        if (!cleanText) return null;
                        const hasHtml = /<[a-z][\s\S]*>/i.test(cleanText);
                        return (
                            <div className="p-3.5 rounded-xl bg-blue-50/40 border border-blue-200/70 shadow-2xs">
                                <span className="font-bold text-[#2D79C7] block text-[10px] uppercase tracking-wide mb-1.5">
                                    Work Plan / Message
                                </span>
                                {hasHtml ? (
                                    <div
                                        className="text-slate-700 text-xs leading-relaxed [&_ol]:list-decimal [&_ol]:ml-5 [&_ol]:my-1 [&_ul]:list-disc [&_ul]:ml-5 [&_ul]:my-1 [&_li]:my-0.5 [&_p]:my-0.5 [&_b]:font-semibold [&_strong]:font-semibold"
                                        dangerouslySetInnerHTML={{ __html: cleanText }}
                                    />
                                ) : (
                                    <p className="text-slate-700 text-xs leading-relaxed whitespace-pre-wrap">
                                        {cleanText}
                                    </p>
                                )}
                            </div>
                        );
                    })()}

                    {/* Fallback if no logs recorded */}
                    {biometricPairs.length === 0 && webPairs.length === 0 && (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500 font-medium">
                            No punch or web clock-in logs recorded for this day.
                        </div>
                    )}
                </div>

                {/* Modal Footer */}
                <div className="bg-slate-50/60 border-t border-slate-100 px-6 py-3 text-right shrink-0">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-xs font-bold bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl transition-all cursor-pointer shadow-2xs"
                    >
                        Close
                    </button>
                </div>
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
};

/* ─────────────────────────────────────────────
   ATTENDANCE LOGS AND REQUESTS COMPONENT
───────────────────────────────────────────── */
const AttendanceLogsAndRequestsHub = ({ todayAttendance }) => {
    const { user } = useAuth();
    const [subTab, setSubTab] = usePersistentTab("subtab_me_attendance", "Log");
    const [is24Hour, setIs24Hour] = useState(false);
    const [activePeriod, setActivePeriod] = useState("30");
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedAuditRow, setSelectedAuditRow] = useState(null);
    const [historyList, setHistoryList] = useState([]);
    const [holidaysList, setHolidaysList] = useState([]);
    const [leavesList, setLeavesList] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [fetchedShift, setFetchedShift] = useState(null);

    // Dynamically generate the timeframe tabs (30 DAYS plus calendar months)
    const periods = useMemo(() => {
        const list = [
            { key: "30", label: "30 DAYS" }
        ];
        const now = new Date();
        const monthNames = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
        for (let i = 0; i < 6; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            list.push({
                key: `${d.getFullYear()}-${d.getMonth()}`,
                label: `${monthNames[d.getMonth()]} ${d.getFullYear()}`,
                month: d.getMonth(),
                year: d.getFullYear()
            });
        }
        return list;
    }, []);

    // Fetch historical attendance, holidays, and leaves from backend
    useEffect(() => {
        const fetchHistory = async () => {
            const empId = user?._id || user?.id || user?.employeeId;
            if (!empId) return;

            setLoadingHistory(true);
            try {
                let params = {};
                if (activePeriod === "all") {
                    params = { days: "all" };
                } else if (activePeriod === "30") {
                    params = { days: 30 };
                } else {
                    const found = periods.find(p => p.key === activePeriod);
                    if (found && found.month !== undefined) {
                        params = { month: found.month, year: found.year };
                    }
                }

                const [attRes, holRes, leaveRes] = await Promise.allSettled([
                    getEmployeeAttendanceHistory(empId, params),
                    getAllHolidays(),
                    getLeaveHistory(empId)
                ]);

                if (attRes.status === "fulfilled" && attRes.value?.data?.success && Array.isArray(attRes.value.data.attendances)) {
                    setHistoryList(attRes.value.data.attendances);
                    if (attRes.value.data.assignedShift) {
                        setFetchedShift(attRes.value.data.assignedShift);
                    }
                } else {
                    setHistoryList([]);
                }

                if (holRes.status === "fulfilled" && holRes.value?.data?.success && Array.isArray(holRes.value.data.holidays)) {
                    setHolidaysList(holRes.value.data.holidays);
                } else {
                    setHolidaysList([]);
                }

                if (leaveRes.status === "fulfilled" && leaveRes.value?.data?.success && Array.isArray(leaveRes.value.data.leaves)) {
                    setLeavesList(leaveRes.value.data.leaves);
                } else {
                    setLeavesList([]);
                }
            } catch (err) {
                console.error("Failed to load attendance history:", err);
                setHistoryList([]);
            } finally {
                setLoadingHistory(false);
            }
        };

        fetchHistory();
    }, [activePeriod, user, periods]);

    // Build unified logsData combining today and past days with full calendar coverage
    const logsData = useMemo(() => {
        const list = [];
        const dateMap = new Map();
        const holidayMap = new Map();
        const leaveMap = new Map();

        // Index holidays by IST date key YYYY-MM-DD
        (holidaysList || []).forEach(h => {
            if (h && h.date) {
                const d = new Date(h.date);
                const k = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                holidayMap.set(k, h);
                const rawIso = String(h.date).split("T")[0];
                if (rawIso && !holidayMap.has(rawIso)) {
                    holidayMap.set(rawIso, h);
                }
            }
        });

        // Index leaves by IST date key YYYY-MM-DD (exclude rejected, cancelled, and WFH requests)
        (leavesList || []).forEach(l => {
            const st = String(l?.status || "").toLowerCase();
            if (!l || l.leaveType === "wfh" || st === "rejected" || st === "cancelled" || !l.startDate) return;
            const s = new Date(l.startDate);
            const e = new Date(l.endDate || l.startDate);
            let curr = new Date(s);
            let safety = 0;
            while (curr <= e && safety < 60) {
                const k = curr.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                leaveMap.set(k, l);
                const rawIso = curr.toISOString().split("T")[0];
                if (!leaveMap.has(rawIso)) leaveMap.set(rawIso, l);
                curr.setDate(curr.getDate() + 1);
                safety++;
            }
        });

        const formatMinutes = (totalMins) => {
            const hrs = Math.floor((totalMins || 0) / 60);
            const mins = (totalMins || 0) % 60;
            return hrs > 0 ? `${hrs}h ${mins.toString().padStart(2, "0")}m` : `${mins}m`;
        };

        const computeMinutes = (record) => {
            let work = record.totalWorkMinutes || 0;
            let brk = record.totalBreakMinutes || 0;

            const recShift = record.assignedShift || fetchedShift;
            const isFlex = Boolean(
                recShift && (
                    (recShift.code && recShift.code.toUpperCase().includes("FLEX")) ||
                    (recShift.name && recShift.name.toLowerCase().includes("flex")) ||
                    recShift.startTime === "Anytime"
                )
            );
            const targetDateStr = record.date
                ? new Date(record.date).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
                : null;

            const nowLimit = Date.now() + 5 * 60 * 1000;
            const validLogs = (Array.isArray(record.logs) ? record.logs : []).filter(l => {
                if (!l.timestamp) return false;
                if (new Date(l.timestamp).getTime() > nowLimit) return false;
                if (!targetDateStr) return true;
                const shiftDateStr = getPunchShiftDateStr(l.timestamp, isFlex, recShift);
                return shiftDateStr === targetDateStr;
            });

            const hasFuturePunches = (Array.isArray(record.logs) ? record.logs : []).some(l => l.timestamp && new Date(l.timestamp).getTime() > nowLimit);

            // If break is abnormally large (> 180 mins) or if work is missing or contaminated with future punches, recompute chronologically
            if ((hasFuturePunches || brk > 180 || !work) && validLogs.length > 0) {
                const sortedValid = [...validLogs].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
                let sumWork = 0;
                let sumBreak = 0;
                let curIn = null;
                let lastOut = null;
                for (const l of sortedValid) {
                    const ts = new Date(l.timestamp).getTime();
                    if (l.action === "clock_in") {
                        if (curIn === null) {
                            if (lastOut !== null) {
                                const bDiff = (ts - lastOut) / 60000;
                                if (bDiff > 0 && bDiff < 180) sumBreak += bDiff;
                            }
                            curIn = ts;
                        }
                    } else if (l.action === "clock_out") {
                        if (curIn !== null) {
                            const diff = (ts - curIn) / 60000;
                            if (diff > 0 && diff < 1200) sumWork += diff;
                            lastOut = ts;
                            curIn = null;
                        }
                    }
                }
                if (sumWork > 0) work = Math.floor(sumWork);
                brk = Math.floor(sumBreak);
            }

            if (!work && record.firstClockIn && record.lastClockOut) {
                const span = (new Date(record.lastClockOut) - new Date(record.firstClockIn)) / 60000;
                if (span > 0 && span < 960) work = Math.floor(span);
            }

            if (record.firstClockIn && record.lastClockOut) {
                const totalSpan = Math.round((new Date(record.lastClockOut) - new Date(record.firstClockIn)) / 60000);
                if (totalSpan > 0 && totalSpan < 960 && brk > totalSpan) {
                    brk = Math.max(0, totalSpan - work);
                }
            }

            if (brk > 120) brk = 60; // Cap any runaway edge-case breaks to reasonable limit

            return { work, brk };
        };

        // Index records by IST date key YYYY-MM-DD
        if (todayAttendance && (todayAttendance.firstClockIn || todayAttendance.date)) {
            const d = new Date(todayAttendance.date || todayAttendance.firstClockIn);
            const key = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            dateMap.set(key, { record: todayAttendance, isToday: true });
        }

        for (const r of historyList) {
            const d = new Date(r.date || r.firstClockIn);
            const key = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            if (!dateMap.has(key)) {
                dateMap.set(key, { record: r, isToday: false });
            }
        }

        // Determine which dates to generate
        const todayObj = new Date();
        const todayKey = todayObj.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

        const processDay = (dateObj, isToday = false) => {
            const istDateKey = dateObj.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
            const dayOfWeek = dateObj.getDay(); // 0 is Sunday, 6 is Saturday
            const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

            const formattedDate = dateObj.toLocaleDateString("en-US", {
                timeZone: "Asia/Kolkata",
                weekday: "short",
                day: "2-digit",
                month: "short"
            });

            const entry = dateMap.get(istDateKey);
            const record = entry?.record;
            const holiday = holidayMap.get(istDateKey);
            const leave = leaveMap.get(istDateKey);

            const hasPunches = record && (
                !!record.firstClockIn || 
                (Array.isArray(record.logs) && record.logs.length > 0)
            );

            const isPartialLeave = leave && (
                leave.leaveType === "partial_leave" ||
                leave.partialMinutes > 0
            );
            const isHalfDayLeave = !!leave && !isPartialLeave && Number(leave.totalDays) === 0.5;

            // Partial Day badge ONLY when the employee has actually applied for a Partial Leave
            const isPartialDay = !!isPartialLeave;
            const isFullDayLeave = !!leave && !isPartialDay && !isHalfDayLeave;
            const isHoliday = !!holiday;

            let effectiveHours = "—";
            let breakTaken = "—";
            let grossHours = "—";
            let punctuality = { tag: "", isLate: false, timeStr: "" };

            if (record) {
                const { work, brk } = computeMinutes(record);
                if (hasPunches) {
                    effectiveHours = formatMinutes(work);
                    breakTaken = formatMinutes(brk);
                    grossHours = formatMinutes(work + brk);
                    punctuality = calculatePunctualityStatus(record.firstClockIn, user?.department, user);
                }
            }

            // 1. Partial Day
            if (isPartialDay) {
                return {
                    date: formattedDate,
                    rawDate: dateObj,
                    isToday: isToday || entry?.isToday,
                    isWeekend,
                    dayType: "partial_day",
                    badgeType: "partial",
                    rowStyle: "bg-white hover:bg-slate-50/80",
                    statusText: punctuality.tag || (record?.firstClockIn ? "Present" : "Partial Day"),
                    arrival: punctuality.tag || (record?.firstClockIn ? "Present" : "Partial Day"),
                    isLate: punctuality.isLate,
                    effectiveHours: effectiveHours === "—" ? "0m" : effectiveHours,
                    breakTaken: breakTaken === "—" ? "0m" : breakTaken,
                    grossHours: grossHours === "—" ? "0m" : grossHours,
                    logs: record?.logs || [],
                    hasLogs: hasPunches,
                    workMode: record?.workMode || "Office",
                    dailyWorkPlan: record?.dailyWorkPlan || "",
                    wfhMessage: record?.wfhMessage || ""
                };
            }

            // 1b. Half Day Leave (First Half / Second Half)
            if (isHalfDayLeave) {
                const halfLabel = leave.halfDaySession === "second_half"
                    ? "Second Half Leave"
                    : leave.halfDaySession === "first_half"
                        ? "First Half Leave"
                        : "Half Day Leave";
                const leaveTypeName = leave.leaveType
                    ? leave.leaveType.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())
                    : "Leave";
                const combinedLabel = `${halfLabel} • ${leaveTypeName}`;
                return {
                    date: formattedDate,
                    rawDate: dateObj,
                    isToday: isToday || entry?.isToday,
                    isWeekend,
                    dayType: "half_day_leave",
                    badgeType: "half_day_leave",
                    halfLeaveBadge: halfLabel,
                    halfLeaveType: leaveTypeName,
                    rowStyle: "bg-[#FFFBEB]/60 hover:bg-[#FEF3C7]/70 border-b border-[#FDE68A]/70",
                    statusText: combinedLabel,
                    arrival: punctuality.tag || combinedLabel,
                    isLate: punctuality.isLate,
                    effectiveHours: hasPunches ? effectiveHours : "—",
                    breakTaken: hasPunches ? breakTaken : "—",
                    grossHours: hasPunches ? grossHours : "—",
                    logs: record?.logs || [],
                    hasLogs: hasPunches,
                    workMode: record?.workMode || "Office",
                    dailyWorkPlan: record?.dailyWorkPlan || "",
                    wfhMessage: record?.wfhMessage || ""
                };
            }

            // 2. Holiday (from Holidays collection)
            if (isHoliday) {
                return {
                    date: formattedDate,
                    rawDate: dateObj,
                    isToday: isToday || entry?.isToday,
                    isWeekend,
                    dayType: "holiday",
                    badgeType: "holiday",
                    holidayTitle: holiday.title || "Holiday",
                    rowStyle: "bg-[#F4F8EE]/90 hover:bg-[#ECF3E3] border-b border-[#E3EDD5]",
                    statusText: "Holiday",
                    arrival: "Holiday",
                    isLate: false,
                    effectiveHours: hasPunches ? effectiveHours : "—",
                    breakTaken: hasPunches ? breakTaken : "—",
                    grossHours: hasPunches ? grossHours : "—",
                    logs: record?.logs || [],
                    hasLogs: hasPunches,
                    workMode: record?.workMode || "Office",
                    dailyWorkPlan: record?.dailyWorkPlan || "",
                    wfhMessage: record?.wfhMessage || ""
                };
            }

            // 3. Weekly Off (Saturday & Sunday)
            if (isWeekend) {
                return {
                    date: formattedDate,
                    rawDate: dateObj,
                    isToday: isToday || entry?.isToday,
                    isWeekend: true,
                    dayType: "week_off",
                    badgeType: "week_off",
                    rowStyle: "bg-[#F8F6F0]/90 hover:bg-[#F2EFE8] border-b border-[#EDE8DE]",
                    statusText: "Full day Weekly-off",
                    arrival: "Full day Weekly-off",
                    isLate: false,
                    effectiveHours: hasPunches ? effectiveHours : "—",
                    breakTaken: hasPunches ? breakTaken : "—",
                    grossHours: hasPunches ? grossHours : "—",
                    logs: record?.logs || [],
                    hasLogs: hasPunches,
                    workMode: record?.workMode || "Office",
                    dailyWorkPlan: record?.dailyWorkPlan || "",
                    wfhMessage: record?.wfhMessage || ""
                };
            }

            // 4. Full Day Leave
            if (isFullDayLeave) {
                const leaveName = leave.leaveType ? leave.leaveType.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : "Leave";
                return {
                    date: formattedDate,
                    rawDate: dateObj,
                    isToday: isToday || entry?.isToday,
                    isWeekend: false,
                    dayType: "leave",
                    badgeType: "leave",
                    leaveTitle: leaveName,
                    rowStyle: "bg-[#FFFBEB]/90 hover:bg-[#FEF3C7] border-b border-[#FDE68A]",
                    statusText: "Leave",
                    arrival: "Leave",
                    isLate: false,
                    effectiveHours: hasPunches ? effectiveHours : "—",
                    breakTaken: hasPunches ? breakTaken : "—",
                    grossHours: hasPunches ? grossHours : "—",
                    logs: record?.logs || [],
                    hasLogs: hasPunches,
                    workMode: record?.workMode || "Office",
                    dailyWorkPlan: record?.dailyWorkPlan || "",
                    wfhMessage: record?.wfhMessage || ""
                };
            }

            // 5. Workday with Punch
            if (hasPunches) {
                return {
                    date: formattedDate,
                    rawDate: dateObj,
                    isToday: isToday || entry?.isToday,
                    isWeekend: false,
                    dayType: "present",
                    badgeType: "",
                    rowStyle: "bg-white hover:bg-slate-50/80",
                    statusText: record.workMode === "Work From Home" ? "WFH" : (record.workMode === "Hybrid" ? "Hybrid" : (punctuality.tag || "Present")),
                    isWfh: record.workMode === "Work From Home",
                    arrival: punctuality.tag || "Present",
                    isLate: punctuality.isLate,
                    effectiveHours,
                    breakTaken,
                    grossHours,
                    logs: record?.logs || [],
                    hasLogs: true,
                    workMode: record?.workMode || "Office",
                    dailyWorkPlan: record?.dailyWorkPlan || "",
                    wfhMessage: record?.wfhMessage || ""
                };
            }

            // 6. Today without punch
            if (isToday) {
                return {
                    date: formattedDate,
                    rawDate: dateObj,
                    isToday: true,
                    isWeekend: false,
                    dayType: "not_clocked",
                    badgeType: "",
                    rowStyle: "bg-white hover:bg-slate-50/80",
                    statusText: "Not Clocked In",
                    arrival: "Not Clocked In",
                    isLate: false,
                    effectiveHours: "0m",
                    breakTaken: "0m",
                    grossHours: "0m",
                    logs: [],
                    hasLogs: false
                };
            }

            // 7. Past weekday without punch = Absent
            return {
                date: formattedDate,
                rawDate: dateObj,
                isToday: false,
                isWeekend: false,
                dayType: "absent",
                badgeType: "",
                rowStyle: "bg-white hover:bg-slate-50/80",
                statusText: "Absent",
                arrival: "Absent",
                isLate: false,
                effectiveHours: "0m",
                breakTaken: "0m",
                grossHours: "0m",
                logs: [],
                hasLogs: false
            };
        };

        if (activePeriod === "all") {
            const sortedDates = Array.from(dateMap.keys()).sort().reverse();
            for (const k of sortedDates) {
                const item = dateMap.get(k);
                const d = new Date(item.record.date || item.record.firstClockIn);
                list.push(processDay(d, item.isToday));
            }
        } else if (activePeriod === "30") {
            for (let i = 0; i < 30; i++) {
                const d = new Date();
                d.setDate(d.getDate() - i);
                const k = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                list.push(processDay(d, k === todayKey));
            }
        } else {
            const found = periods.find(p => p.key === activePeriod);
            if (found && found.month !== undefined) {
                const { month, year } = found;
                const daysInMonth = new Date(year, month + 1, 0).getDate();
                const isCurrentMonth = todayObj.getFullYear() === year && todayObj.getMonth() === month;
                const maxDay = isCurrentMonth ? todayObj.getDate() : daysInMonth;

                for (let day = maxDay; day >= 1; day--) {
                    const d = new Date(year, month, day);
                    const k = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                    list.push(processDay(d, k === todayKey));
                }
            } else {
                for (let i = 0; i < 30; i++) {
                    const d = new Date();
                    d.setDate(d.getDate() - i);
                    const k = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
                    list.push(processDay(d, k === todayKey));
                }
            }
        }

        return list;
    }, [todayAttendance, historyList, holidaysList, leavesList, activePeriod, periods]);

    const filteredLogs = logsData.filter(log => 
        log.date.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (log.arrival || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        (log.statusText || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        (log.badgeType || "").toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
        <div className="premium-3d-card select-none">
            {/* Log Audit Fixed Backdrop Modal */}
            <LogAuditModal
                isOpen={!!selectedAuditRow}
                onClose={() => setSelectedAuditRow(null)}
                row={selectedAuditRow}
                todayAttendance={todayAttendance}
                historyList={historyList}
                assignedShift={user?.assignedShift || fetchedShift || todayAttendance?.assignedShift}
            />

            {/* Header Tabs Navigation */}
            <div className="border-b border-slate-200/80 px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50/50">
                <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
                    {[
                        { key: "Log", label: "Attendance Log", icon: FileText },
                        { key: "Calendar", label: "Calendar View", icon: Calendar },
                        { key: "Requests", label: "Attendance Requests", icon: ShieldAlert }
                    ].map((tab) => {
                        const Icon = tab.icon;
                        const isActive = subTab === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setSubTab(tab.key)}
                                className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                                    isActive
                                        ? "bg-white text-[#2D79C7] shadow-2xs"
                                        : "text-slate-500 hover:text-slate-800"
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                <span>{tab.label}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Right controls: 24 Hour format toggle & Search */}
                <div className="flex items-center gap-4">
                    <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            placeholder="Filter log..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="pl-8 pr-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#2D79C7] w-36 sm:w-44"
                        />
                    </div>

                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                        <span>24 HOUR FORMAT</span>
                        <button
                            type="button"
                            onClick={() => setIs24Hour(!is24Hour)}
                            className={`w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                                is24Hour ? "bg-[#2D79C7]" : "bg-slate-300"
                            }`}
                        >
                            <div className={`w-4 h-4 rounded-full bg-white transition-transform ${is24Hour ? "translate-x-4" : "translate-x-0"}`} />
                        </button>
                    </div>
                </div>
            </div>

            {/* Period Filters */}
            <div className="px-6 py-2.5 border-b border-slate-100 flex items-center justify-between overflow-x-auto gap-2 bg-white">
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider shrink-0">Timeframe:</span>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
                    {periods.map((p) => {
                        const isActive = activePeriod === p.key;
                        return (
                            <button
                                key={p.key}
                                type="button"
                                onClick={() => setActivePeriod(p.key)}
                                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer shrink-0 ${
                                    isActive
                                        ? "bg-[#2D79C7] text-white shadow-xs"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                }`}
                            >
                                {p.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Attendance Log Table */}
            {subTab === "Log" && (
                <div className="overflow-x-auto">
                    {loadingHistory ? (
                        <div className="py-16 text-center text-slate-400 font-semibold select-none flex flex-col items-center justify-center gap-2">
                            <div className="w-6 h-6 border-2 border-[#2D79C7] border-t-transparent rounded-full animate-spin" />
                            <span className="text-xs text-slate-500">Loading attendance records...</span>
                        </div>
                    ) : (
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                                    <th className="py-3 px-6">Date</th>
                                    <th className="py-3 px-6">Status / Arrival</th>
                                    <th className="py-3 px-6">Effective Hours</th>
                                    <th className="py-3 px-6">Break Taken</th>
                                    <th className="py-3 px-6">Gross Hours</th>
                                    <th className="py-3 px-6 text-center">Movement Logs</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                                {filteredLogs.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="py-12 text-center text-slate-400 font-semibold select-none">
                                            <div className="flex flex-col items-center justify-center gap-2">
                                                <Clock className="w-8 h-8 text-slate-300 stroke-[1.5]" />
                                                <span className="text-xs font-semibold text-slate-500">No time entries logged for this period.</span>
                                                <span className="text-[11px] font-medium text-slate-400">Punches from biometric machine will appear here automatically.</span>
                                            </div>
                                        </td>
                                    </tr>
                                ) : (
                                    filteredLogs.map((row, idx) => {
                                        return (
                                            <tr key={idx} className={`${row.rowStyle} transition-colors`}>
                                                {/* Date */}
                                                <td className="py-3.5 px-6 font-bold text-slate-800">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span>{row.date}</span>

                                                        {/* Today badge */}
                                                        {row.isToday && (
                                                            <span className="text-[9.5px] font-extrabold uppercase bg-blue-100 text-[#2D79C7] px-1.5 py-0.5 rounded font-sans">
                                                                Today
                                                            </span>
                                                        )}

                                                        {/* W-OFF Badge (Weekly-off) */}
                                                        {row.badgeType === "week_off" && (
                                                            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-[4px] text-[10px] font-black uppercase tracking-wider bg-[#C4B396] text-white select-none shadow-2xs font-sans">
                                                                W-OFF
                                                            </span>
                                                        )}

                                                        {/* HLDY Badge (Holiday) */}
                                                        {row.badgeType === "holiday" && (
                                                            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-[4px] text-[10px] font-black uppercase tracking-wider bg-[#94AE64] text-white select-none shadow-2xs font-sans">
                                                                HLDY
                                                            </span>
                                                        )}

                                                        {/* LEAVE Badge */}
                                                        {row.badgeType === "leave" && (
                                                            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-[4px] text-[10px] font-black uppercase tracking-wider bg-amber-500 text-white select-none shadow-2xs font-sans">
                                                                LEAVE
                                                            </span>
                                                        )}

                                                        {/* Partial Day Badge */}
                                                        {row.badgeType === "partial" && (
                                                            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-[4px] text-[10px] font-extrabold tracking-wide bg-amber-100 text-amber-800 border border-amber-300 select-none shadow-2xs font-sans">
                                                                Partial Day
                                                            </span>
                                                        )}

                                                        {/* Half Day Leave Badge */}
                                                        {row.badgeType === "half_day_leave" && (
                                                            <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-[4px] text-[10px] font-extrabold tracking-wide bg-amber-100 text-amber-800 border border-amber-300 select-none shadow-2xs font-sans">
                                                                {row.halfLeaveBadge || "Half Day Leave"}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                
                                                {/* Status & Arrival */}
                                                <td className="py-3.5 px-6">
                                                    {row.dayType === "week_off" ? (
                                                        <span className="text-xs font-semibold text-[#5A5245]">
                                                            Full day Weekly-off
                                                        </span>
                                                    ) : row.dayType === "holiday" ? (
                                                        <span className="text-xs font-semibold text-[#325E28]">
                                                            Holiday
                                                        </span>
                                                    ) : row.dayType === "leave" ? (
                                                        <span className="text-xs font-semibold text-amber-800">
                                                            Leave
                                                        </span>
                                                    ) : row.dayType === "half_day_leave" ? (
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                                                <span>{row.statusText}</span>
                                                            </span>
                                                            {row.hasLogs && row.arrival && row.arrival !== row.statusText && (
                                                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                                                                    row.isLate
                                                                        ? "bg-amber-50 text-amber-700 border-amber-200"
                                                                        : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                }`}>
                                                                    {row.arrival}
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : row.isWfh ? (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                            <Home className="w-3 h-3" />
                                                            <span>WFH</span>
                                                        </span>
                                                    ) : row.dayType === "absent" ? (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                                            <span>Absent</span>
                                                        </span>
                                                    ) : row.dayType === "not_clocked" ? (
                                                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                                            <span>Not Clocked In</span>
                                                        </span>
                                                    ) : (
                                                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${
                                                            row.isLate
                                                                ? "bg-amber-50 text-amber-800 border-amber-200"
                                                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                        }`}>
                                                            <CheckCircle2 className={`w-3 h-3 ${row.isLate ? "text-amber-600" : "text-emerald-600"}`} />
                                                            <span>{row.arrival}</span>
                                                        </span>
                                                    )}
                                                </td>

                                                {/* Effective Hours */}
                                                <td className="py-3.5 px-6 font-mono font-bold text-slate-800">
                                                    {row.effectiveHours === "—" ? (
                                                        <span className="text-slate-400 font-normal">—</span>
                                                    ) : (
                                                        <div className="flex items-center gap-1.5">
                                                            <div className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                                                            <span>{row.effectiveHours}</span>
                                                        </div>
                                                    )}
                                                </td>

                                                {/* Break Taken */}
                                                <td className="py-3.5 px-6 font-mono font-semibold">
                                                    {row.breakTaken === "—" ? (
                                                        <span className="text-slate-400 font-normal">—</span>
                                                    ) : (
                                                        <span className="text-amber-700">{row.breakTaken}</span>
                                                    )}
                                                </td>

                                                {/* Gross Hours */}
                                                <td className="py-3.5 px-6 font-mono font-bold text-slate-800">
                                                    {row.grossHours === "—" ? (
                                                        <span className="text-slate-400 font-normal">—</span>
                                                    ) : (
                                                        <span>{row.grossHours}</span>
                                                    )}
                                                </td>

                                                {/* Log Audit Trigger */}
                                                <td className="py-3.5 px-6 text-center">
                                                    {row.hasLogs ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedAuditRow(row)}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-[#EBF3FC] text-slate-600 hover:text-[#2D79C7] border border-slate-200 hover:border-blue-200 transition-all cursor-pointer font-sans font-bold text-[11px]"
                                                            title="View Detailed Punch Audit"
                                                        >
                                                            <span>🔍</span>
                                                            <span>View Logs</span>
                                                        </button>
                                                    ) : (
                                                        <span className="text-slate-300 font-mono">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    )}
                </div>
            )}

            {subTab === "Calendar" && (
                <div className="p-12 text-center text-slate-400 font-semibold text-xs">
                    Calendar View - Monthly visual matrix with shift highlights.
                </div>
            )}

            {subTab === "Requests" && (
                <div className="p-12 text-center text-slate-400 font-semibold text-xs">
                    No pending attendance regularization requests.
                </div>
            )}
        </div>
    );
};

/* ─────────────────────────────────────────────
   PROFILE TAB COMPONENT
───────────────────────────────────────────── */
const ProfileTab = ({ user, refreshUser }) => {
    const fileInputRef = useRef(null);
    const [uploading, setUploading] = useState(false);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

    const handleFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // Size validation (5 MB)
        if (file.size > 5 * 1024 * 1024) {
            toast.error("File size exceeds 5 MB limit.");
            return;
        }

        const formData = new FormData();
        formData.append("image", file);

        try {
            setUploading(true);
            const uploadRes = await uploadProfilePicture(formData);
            if (uploadRes.data?.success) {
                const imageUrl = uploadRes.data.url;
                const updateRes = await updateProfilePicture(imageUrl);
                if (updateRes.data?.success) {
                    toast.success("Profile picture updated successfully!");
                    await refreshUser();
                } else {
                    toast.error("Failed to save profile picture in profile.");
                }
            } else {
                toast.error("Failed to upload image to server.");
            }
        } catch (error) {
            console.error("Upload profile error:", error);
            toast.error(error.response?.data?.message || "Failed to upload image.");
        } finally {
            setUploading(false);
        }
    };

    const handleDeletePhoto = (e) => {
        e.stopPropagation();
        setShowDeleteConfirm(true);
    };

    const handleConfirmDeletePhoto = async () => {
        try {
            setUploading(true);
            const res = await updateProfilePicture("");
            if (res.data?.success) {
                toast.success("Profile picture deleted successfully.");
                setShowDeleteConfirm(false);
                await refreshUser();
            } else {
                toast.error("Failed to delete profile picture.");
            }
        } catch (error) {
            console.error("Delete photo error:", error);
            toast.error(error.response?.data?.message || "Failed to delete photo.");
        } finally {
            setUploading(false);
        }
    };

    const triggerFileSelect = () => {
        fileInputRef.current?.click();
    };

    const formatDate = (dateString) => {
        if (!dateString) return "—";
        return new Date(dateString).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
    };

    const details = [
        { label: "Employee ID", value: user?.employeeId },
        { label: "Department", value: user?.department },
        { label: "Designation", value: user?.designation },
        { label: "Work Location", value: user?.workLocation },
        { label: "Employment Type", value: user?.employementType?.replace("_", " ") },
        { label: "Joining Date", value: formatDate(user?.joiningDate) }
    ];

    const personal = [
        { label: "Father's Name", value: user?.fatherName || "—" },
        { label: "Date of Birth", value: formatDate(user?.dateOfBirth) },
        { label: "Gender", value: user?.gender || "—" },
        { label: "Blood Group", value: user?.bloodGroup || "—" },
        { label: "Emergency Number", value: user?.emergencyContactNumber || "—" },
        { label: "Present Address", value: user?.presentAddress || "—" },
        { label: "Permanent Address", value: user?.permanentAddress || "—" }
    ];

    const name = user?.fullName || `${user?.firstName} ${user?.lastName || ""}`;

    return (
        <div className="space-y-6 animate-fadeIn">
            {/* Top Row: Left Profile Card and Right Personal Details Card */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_2fr] gap-6 items-stretch">
                {/* Left Column Profile Card */}
                <div className="premium-3d-card p-6 text-center flex flex-col items-center justify-start select-none">
                    <div className="relative group inline-block">
                        <div className="relative cursor-pointer" onClick={triggerFileSelect}>
                            <Avatar 
                                src={user?.profilePicture} 
                                name={name} 
                                size="w-28 h-28" 
                                textSize="text-3xl"
                                className="border-4 border-white shadow-md rounded-full object-cover transition-opacity group-hover:opacity-75"
                            />
                            <div className="absolute inset-0 bg-black/40 text-white rounded-full opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-all duration-300">
                                <Camera className="w-6 h-6 mb-1" />
                                <span className="text-[10px] font-bold uppercase tracking-wider">Change photo</span>
                            </div>
                            {uploading && (
                                <div className="absolute inset-0 bg-black/60 text-white rounded-full flex flex-col items-center justify-center z-10">
                                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin mb-1" />
                                    <span className="text-[9px] font-bold">Uploading...</span>
                                </div>
                            )}
                        </div>
                        {user?.profilePicture && (
                            <button
                                type="button"
                                onClick={handleDeletePhoto}
                                title="Delete profile picture"
                                className="absolute -top-1 -right-1 bg-white hover:bg-rose-50 text-rose-500 hover:text-rose-600 border border-gray-150 shadow-md rounded-full p-2 transition-colors cursor-pointer z-20 flex items-center justify-center"
                            >
                                <Trash2 className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>
                    <input 
                        type="file" 
                        ref={fileInputRef} 
                        onChange={handleFileChange} 
                        accept="image/jpeg,image/jpg,image/png,image/webp" 
                        className="hidden" 
                    />

                    <h3 className="text-[#1E1E1E] text-base font-black mt-4 leading-tight">{name}</h3>

                    <div className="w-full border-t border-[#F3F4F6] my-5" />

                    <div className="w-full space-y-3.5 text-left text-xs font-semibold text-gray-500">
                        {details.map(({ label, value }) => (
                            <div key={label} className="flex justify-between items-center">
                                <span>{label}</span>
                                <span className="text-gray-800 font-bold capitalize">{value || "—"}</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Right Column: Personal Details Card */}
                <div className="premium-3d-card p-6 flex flex-col justify-start">
                    <h3 className="text-[#1E1E1E] text-sm font-black mb-4 pb-2 border-b border-[#F3F4F6] text-left uppercase tracking-wider text-[#2D79C7] text-[11px]">Personal Details</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-left text-xs font-semibold text-gray-500 flex-1 flex flex-col justify-center">
                        {personal.map(({ label, value }) => (
                            <div key={label} className="flex flex-col gap-1">
                                <span className="text-[10px] text-gray-400 uppercase tracking-wider font-bold">{label}</span>
                                <span className="text-gray-800 font-bold text-sm capitalize">{value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Bottom Row: Leaves Breakdown Preview (Full Width) */}
            <div className="premium-3d-card p-6">
                <h3 className="text-[#1E1E1E] text-sm font-black mb-4 pb-2 border-b border-[#F3F4F6] text-left uppercase tracking-wider text-[#2D79C7] text-[11px]">Leave Balances</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                        { label: "Casual Leave", total: user?.leaveBalance?.casual?.total ?? 8, used: user?.leaveBalance?.casual?.used ?? 0 },
                        { label: "Sick Leave", total: user?.leaveBalance?.sick?.total ?? 6, used: user?.leaveBalance?.sick?.used ?? 0 },
                        { label: "Earned Leave", total: user?.leaveBalance?.earned?.total ?? 20, used: user?.leaveBalance?.earned?.used ?? 0 }
                    ].map(({ label, total, used }) => (
                        <div key={label} className="bg-[#F9FAFB] border border-[#F3F4F6] rounded-[14px] p-4 text-center">
                            <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider block">{label}</span>
                            <span className="text-xl font-black text-[#1E1E1E] mt-2 block">
                                {total}<span className="text-xs font-bold text-gray-400">/{total + used}</span>
                            </span>
                            <span className="text-[9px] text-gray-400 mt-1 block">{used} days used</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Confirm Delete Photo Dialog */}
            {showDeleteConfirm && (
                <ConfirmDialog
                    isOpen={showDeleteConfirm}
                    title="Delete Profile Picture?"
                    message="Are you sure you want to remove your profile picture? This action cannot be undone."
                    confirmLabel="Delete Picture"
                    variant="danger"
                    loading={uploading}
                    onConfirm={handleConfirmDeletePhoto}
                    onCancel={() => setShowDeleteConfirm(false)}
                />
            )}
        </div>
    );
};

/* ─────────────────────────────────────────────
   Main "Me" Module Component
───────────────────────────────────────────── */
import { useLocation } from "react-router-dom";

const Me = () => {
    const { user, refreshUser } = useAuth();
    const location = useLocation();
    const isMgmt = isManagementUser(user);
    const [activeTab, setActiveTab] = usePersistentTab("tab_me", isMgmt ? "Performance" : "Attendance");

    useEffect(() => {
        if (isMgmt && (activeTab === "Attendance" || activeTab === "Leave")) {
            setActiveTab("Performance");
        }
    }, [isMgmt, activeTab]);

    const employeeId = user?._id || user?.id;

    // Leave Tab Integration States
    const [leaveSummary, setLeaveSummary] = useState(null);
    const [leaveHistory, setLeaveHistory] = useState([]);
    const [loadingSummary, setLoadingSummary] = useState(false);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
    const [isCompOffCreditModalOpen, setIsCompOffCreditModalOpen] = useState(false);
    const [initialLeaveType, setInitialLeaveType] = useState("casual_leave");

    // Web Clock In & Attendance Integration States
    const [todayAttendance, setTodayAttendance] = useState(null);
    const [isWebClockInModalOpen, setIsWebClockInModalOpen] = useState(false);
    const [isWfhModalOpen, setIsWfhModalOpen] = useState(false);

    const fetchTodayAttendance = async () => {
        if (!employeeId) return;
        try {
            const res = await getTodayAttendanceLogs(employeeId);
            const liveData = res.data?.data || res.data?.attendance;
            if (res.data?.success && liveData) {
                setTodayAttendance(liveData);
            }
        } catch (err) {
            console.error("Error fetching today's attendance logs:", err);
        }
    };

    useEffect(() => {
        if (employeeId) {
            fetchTodayAttendance();
        }

        const onAttendanceUpdated = () => {
            fetchTodayAttendance();
            fetchAttendanceHistory();
        };
        window.addEventListener("hrms:attendance-updated", onAttendanceUpdated);
        return () => window.removeEventListener("hrms:attendance-updated", onAttendanceUpdated);
    }, [employeeId]);

    const handleClockInSubmit = async (dailyWorkPlan) => {
        if (!employeeId) return;
        try {
            const res = await clockIn(employeeId, "Office", "", dailyWorkPlan);
            if (res.data?.success) {
                toast.success("Clocked in successfully!");
                if (res.data.attendance) {
                    setTodayAttendance(res.data.attendance);
                }
                await fetchTodayAttendance();
                window.dispatchEvent(new CustomEvent("hrms:attendance-updated"));
            } else {
                toast.error(res.data?.message || "Failed to clock in.");
            }
        } catch (err) {
            console.error(err);
            toast.error(err.response?.data?.message || "Failed to clock in.");
        }
    };

    const handleClockOutSubmit = async () => {
        if (!employeeId) return;
        try {
            const res = await clockOut(employeeId);
            if (res.data?.success) {
                toast.success("Clocked out successfully!");
                if (res.data.attendance) {
                    setTodayAttendance(res.data.attendance);
                }
                await fetchTodayAttendance();
                window.dispatchEvent(new CustomEvent("hrms:attendance-updated"));
            } else {
                toast.error(res.data?.message || "Failed to clock out.");
            }
        } catch (err) {
            console.error(err);
            toast.error(err.response?.data?.message || "Failed to clock out.");
        }
    };

    const handleOpenPartialLeaveModal = () => {
        fetchLeaveData();
        setInitialLeaveType("partial_leave");
        setIsApplyModalOpen(true);
    };

    const handleOpenGeneralLeaveModal = (type = "casual_leave") => {
        fetchLeaveData();
        const cleanType = typeof type === "string" ? type : "casual_leave";
        setInitialLeaveType(cleanType);
        setIsApplyModalOpen(true);
    };

    useEffect(() => {
        if (location.state?.activeTab) {
            const requested = location.state.activeTab;
            if (isMgmt && (requested === "Attendance" || requested === "Leave")) {
                setActiveTab("Performance");
            } else {
                setActiveTab(requested);
            }
        }
        if (location.state?.openApplyLeaveModal) {
            setInitialLeaveType(location.state?.leaveType || "casual_leave");
            setIsApplyModalOpen(true);
        }
    }, [location.state]);

    const fetchLeaveData = async () => {
        if (!employeeId) return;
        
        setLoadingSummary(true);
        setLoadingHistory(true);
        
        try {
            // Fetch balance summary
            const summaryRes = await getLeaveSummary(employeeId);
            if (summaryRes.data?.success) {
                setLeaveSummary(summaryRes.data.leaveSummary);
            }
        } catch (err) {
            console.error("Fetch Leave Summary Error:", err);
        } finally {
            setLoadingSummary(false);
        }

        try {
            // Fetch history list
            const historyRes = await getLeaveHistory(employeeId);
            if (historyRes.data?.success) {
                setLeaveHistory(historyRes.data.leaves || []);
            }
        } catch (err) {
            console.error("Fetch Leave History Error:", err);
        } finally {
            setLoadingHistory(false);
        }
    };

    // Load leave data when user clicks the "Leave" tab
    useEffect(() => {
        if (activeTab === "Leave") {
            fetchLeaveData();
        }
    }, [activeTab, employeeId]);

    const tabs = [
        ...(!isMgmt ? [
            { key: "Attendance", icon: Clock, label: "Attendance" },
            { key: "Leave", icon: Umbrella, label: "Leave" },
        ] : []),
        { key: "Performance", icon: Award, label: "Performance" }
    ];

    return (
        <div className="space-y-4 sm:space-y-6 select-none">
            {/* Top tab sub-navigation bar */}
            <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-[20px] px-3.5 sm:px-6 py-1 flex items-center shadow-[0_1px_4px_rgba(0,0,0,0.02)] overflow-x-auto scrollbar-none">
                <nav className="flex gap-2 sm:gap-4 shrink-0">
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        const isActive = activeTab === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => {
                                    setActiveTab(tab.key);
                                }}
                                className={`flex items-center gap-2 px-3 py-3 sm:py-4 text-xs sm:text-[13px] font-bold border-b-2 transition-all cursor-pointer relative whitespace-nowrap shrink-0 ${isActive
                                    ? "border-[#2D79C7] text-[#2D79C7]"
                                    : "border-transparent text-gray-400 hover:text-gray-600"
                                    }`}
                            >
                                <Icon className={`w-4 h-4 ${isActive ? "text-[#2D79C7]" : "text-gray-400"}`} />
                                <span>{tab.label}</span>
                                {isActive && (
                                    <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#2D79C7] rounded-full" />
                                )}
                            </button>
                        );
                    })}
                </nav>
            </div>

            {/* Tab contents grid containing 3 independent cards side-by-side with custom widths on laptop/desktop */}
            {activeTab === "Attendance" && (
                <div className="space-y-6">
                    <LiveClockCard
                        onOpenPartialLeave={handleOpenPartialLeaveModal}
                        todayAttendance={todayAttendance}
                        onOpenClockInModal={() => setIsWebClockInModalOpen(true)}
                        onDirectClockIn={() => handleClockInSubmit(todayAttendance?.dailyWorkPlan || "")}
                        onClockOut={handleClockOutSubmit}
                        onOpenWfhModal={() => setIsWfhModalOpen(true)}
                    />
                    <AttendanceKPIStats employeeId={employeeId} todayAttendance={todayAttendance} />
                    <AttendanceLogsAndRequestsHub todayAttendance={todayAttendance} />
                </div>
            )}

            {/* Leave Tab Contents */}
            {activeTab === "Leave" && (
                <LeaveTab
                    leaveSummary={leaveSummary}
                    leaveHistory={leaveHistory}
                    loadingSummary={loadingSummary}
                    loadingHistory={loadingHistory}
                    onRequestLeave={handleOpenGeneralLeaveModal}
                    onRequestCompOffCredit={() => setIsCompOffCreditModalOpen(true)}
                    onRefresh={fetchLeaveData}
                />
            )}

            {/* Performance Tab Contents */}
            {activeTab === "Performance" && <PerformanceTab />}

            {/* Apply Leave Modal */}
            <ApplyLeaveModal
                isOpen={isApplyModalOpen}
                initialLeaveType={initialLeaveType}
                onClose={() => setIsApplyModalOpen(false)}
                onSubmitSuccess={fetchLeaveData}
                leaveSummary={leaveSummary}
                leaveHistory={leaveHistory}
            />

            {/* Request Credit for Compensatory Off Modal */}
            <RequestCompOffCreditModal
                isOpen={isCompOffCreditModalOpen}
                onClose={() => setIsCompOffCreditModalOpen(false)}
                onSubmitSuccess={fetchLeaveData}
            />

            {/* Web Clock In Daily Goal Modal */}
            <WebClockInModal
                isOpen={isWebClockInModalOpen}
                onClose={() => setIsWebClockInModalOpen(false)}
                onSubmit={handleClockInSubmit}
            />

            {/* Request Work From Home Drawer Modal */}
            <WfhRequestModal
                isOpen={isWfhModalOpen}
                onClose={() => setIsWfhModalOpen(false)}
                onSubmitSuccess={() => {
                    fetchLeaveData();
                    fetchTodayAttendance();
                }}
            />
        </div>
    );
};

export { WebClockInModal, WfhRequestModal, ApplyLeaveModal, NotifyEmployeeSelector };
export default Me;
