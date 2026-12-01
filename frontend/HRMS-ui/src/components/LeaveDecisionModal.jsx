import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Check, X, Loader2 } from "lucide-react";
import { toast } from "sonner";

/**
 * Shared modal for Leave Approval (optional note) & Leave Rejection (mandatory reason).
 */
const LeaveDecisionModal = ({
    isOpen,
    mode = "approved", // "approved" | "rejected"
    employeeName = "",
    leaveTypeLabel = "",
    isGlobalAdmin = false,
    onClose,
    onConfirm
}) => {
    const [note, setNote] = useState("");
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setNote("");
            setSubmitting(false);
        }
    }, [isOpen, mode, employeeName]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e) => {
            if (e.key === "Escape" && !submitting) onClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, submitting, onClose]);

    if (!isOpen) return null;

    const isReject = mode === "rejected";
    const trimmedNote = note.trim();

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isReject && !trimmedNote) {
            toast.error("Please enter a rejection reason before rejecting.");
            return;
        }
        try {
            setSubmitting(true);
            await onConfirm(trimmedNote);
        } finally {
            setSubmitting(false);
        }
    };

    const modalContent = (
        <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs z-[100] flex items-center justify-center p-4 animate-fadeIn select-none"
            onClick={() => !submitting && onClose()}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            >
                <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                    <div className="flex items-center gap-2.5">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                            isReject ? "bg-rose-100 text-rose-600" : "bg-emerald-100 text-emerald-600"
                        }`}>
                            {isReject ? <X className="w-4 h-4 stroke-[2.5]" /> : <Check className="w-4 h-4 stroke-[2.5]" />}
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900">
                                {isReject
                                    ? "Reject Leave Application"
                                    : isGlobalAdmin
                                    ? "Approve Leave Application"
                                    : "Approve Leave (Manager)"}
                            </h3>
                            <p className="text-[11px] text-slate-500 font-medium">
                                {employeeName ? `For ${employeeName}` : "Leave Decision"}
                                {leaveTypeLabel ? ` • ${leaveTypeLabel}` : ""}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        disabled={submitting}
                        onClick={onClose}
                        className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-5 space-y-3">
                    <div>
                        <label className="text-xs font-bold text-slate-700 block mb-1.5">
                            {isReject ? (
                                <>
                                    Rejection Reason <span className="text-rose-500">*</span>
                                </>
                            ) : (
                                <>
                                    Approval Note <span className="text-slate-400 font-normal">(Optional)</span>
                                </>
                            )}
                        </label>
                        <textarea
                            rows={3}
                            autoFocus
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder={
                                isReject
                                    ? "Explain why this leave request is being rejected (mandatory)..."
                                    : "Add an optional note or message for the employee..."
                            }
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 resize-none ${
                                isReject
                                    ? "border-slate-200 focus:border-rose-400 focus:ring-rose-500/15"
                                    : "border-slate-200 focus:border-emerald-500 focus:ring-emerald-500/15"
                            }`}
                        />
                        <p className="text-[10.5px] text-slate-400 mt-1.5">
                            Email notification will be sent to the Employee, Reporting Manager, and Global Admins.
                        </p>
                    </div>

                    <div className="flex items-center justify-end gap-2.5 pt-2">
                        <button
                            type="button"
                            disabled={submitting}
                            onClick={onClose}
                            className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl border border-slate-200 cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={submitting || (isReject && !trimmedNote)}
                            className={`inline-flex items-center gap-1.5 px-5 py-2 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50 ${
                                isReject
                                    ? "bg-rose-600 hover:bg-rose-700"
                                    : "bg-emerald-600 hover:bg-emerald-700"
                            }`}
                        >
                            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>
                                {submitting
                                    ? (isReject ? "Rejecting..." : "Approving...")
                                    : (isReject ? "Confirm Rejection" : "Confirm Approval")}
                            </span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
};

export default LeaveDecisionModal;
