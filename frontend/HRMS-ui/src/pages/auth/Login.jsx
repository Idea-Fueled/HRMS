import React, { useState } from "react";
import { useNavigate, Navigate } from "react-router-dom";
import { loginUser, getCurrentUser, forgotPasswordRequest } from "../../services/auth.service";
import { useAuth } from "../../context/AuthContext";
import ideaFueledLogo from "../../assets/IF-black.png";
import { Mail, Phone, Lock, AlertCircle, ArrowRight, Eye, EyeOff, KeyRound, CheckCircle2, ArrowLeft, ShieldCheck, Copy, Check } from "lucide-react";
import { toast } from "sonner";
import { unlockAudio } from "../../utils/audioChime";
import { verifyMfaCode } from "../../services/auth.service";

const Login = () => {
    const [email, setEmail] = useState("");
    const [phoneNumber, setPhoneNumber] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [errors, setErrors] = useState({ email: "", phoneNumber: "", password: "" });
    const [loading, setLoading] = useState(false);

    // Authenticator 2FA states
    const [mfaState, setMfaState] = useState(null); // { mfaToken, mfaSetupRequired, qrCodeDataUrl, manualKey }
    const [mfaCode, setMfaCode] = useState("");
    const [mfaError, setMfaError] = useState("");
    const [mfaLoading, setMfaLoading] = useState(false);
    const [copiedKey, setCopiedKey] = useState(false);

    // Forgot password states
    const [isForgotOpen, setIsForgotOpen] = useState(false);
    const [forgotEmail, setForgotEmail] = useState("");
    const [forgotLoading, setForgotLoading] = useState(false);
    const [forgotSuccess, setForgotSuccess] = useState(false);
    const [forgotError, setForgotError] = useState("");

    const { user, setUser } = useAuth();
    const navigate = useNavigate();

    // Already authenticated — skip the login page entirely
    if (user) {
        return <Navigate to="/dashboard" replace />;
    }

    const handleForgotPasswordSubmit = async (e) => {
        e.preventDefault();
        setForgotError("");

        if (!forgotEmail.trim()) {
            setForgotError("Please enter your email address.");
            return;
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim())) {
            setForgotError("Please enter a valid email address.");
            return;
        }

        try {
            setForgotLoading(true);
            const res = await forgotPasswordRequest(forgotEmail.trim());

            if (res.data && res.data.success) {
                setForgotSuccess(true);
                toast.success(res.data.message || "Password reset link sent!");
            } else {
                setForgotError(res.data?.message || "Failed to send reset link.");
            }
        } catch (err) {
            console.error("Forgot password error:", err);
            setForgotError(err.response?.data?.message || "Failed to send reset link. Please check your email.");
        } finally {
            setForgotLoading(false);
        }
    };

    const finalizeLogin = async (data) => {
        unlockAudio();

        const token = data.token;
        if (token) {
            try {
                sessionStorage.setItem("token", token);
                localStorage.removeItem("token");
            } catch (e) {
                console.warn("Could not save token:", e);
            }
        }

        const loggedInUser = data.user;
        if (loggedInUser) {
            try {
                const now = Date.now().toString();
                sessionStorage.setItem("user", JSON.stringify(loggedInUser));
                sessionStorage.setItem("loginTime", now);
                localStorage.setItem("loginTime", now);
                localStorage.removeItem("user");
            } catch (e) {
                console.warn("Could not save user:", e);
            }
            setUser(loggedInUser);
            toast.success("Login successful. Redirecting...");
            navigate("/dashboard", { replace: true });
        } else {
            const profileRes = await getCurrentUser();
            if (profileRes.data && profileRes.data.success) {
                const fetchedUser = profileRes.data.user;
                const now = Date.now().toString();
                sessionStorage.setItem("user", JSON.stringify(fetchedUser));
                sessionStorage.setItem("loginTime", now);
                localStorage.setItem("loginTime", now);
                localStorage.removeItem("user");
                setUser(fetchedUser);
                toast.success("Login successful. Redirecting...");
                navigate("/dashboard", { replace: true });
            } else {
                toast.error("Failed to retrieve user profile after login.");
            }
        }
    };

    const handleMfaSubmit = async (e) => {
        e.preventDefault();
        setMfaError("");
        const cleanCode = mfaCode.replace(/\s+/g, "");
        if (!/^\d{6}$/.test(cleanCode)) {
            setMfaError("Please enter a valid 6-digit Authenticator code.");
            return;
        }
        try {
            setMfaLoading(true);
            const res = await verifyMfaCode(mfaState.mfaToken, cleanCode);
            if (res.data?.success) {
                await finalizeLogin(res.data);
            } else {
                setMfaError(res.data?.message || "Invalid Authenticator code.");
            }
        } catch (err) {
            setMfaError(err.response?.data?.message || "Invalid Authenticator code. Please try again.");
        } finally {
            setMfaLoading(false);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        let hasErrors = false;
        const newErrors = { email: "", phoneNumber: "", password: "" };

        if (!email.trim()) {
            newErrors.email = "Email address is required.";
            hasErrors = true;
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            newErrors.email = "Please enter a valid email address.";
            hasErrors = true;
        }

        const phoneDigits = phoneNumber.replace(/\D/g, "");
        if (!phoneNumber.trim()) {
            newErrors.phoneNumber = "Phone number is required.";
            hasErrors = true;
        } else if (phoneDigits.length < 6) {
            newErrors.phoneNumber = "Please enter a valid registered phone number.";
            hasErrors = true;
        }

        if (!password.trim()) {
            newErrors.password = "Password is required.";
            hasErrors = true;
        }

        setErrors(newErrors);
        if (hasErrors) return;

        try {
            setLoading(true);

            const response = await loginUser(email.trim(), phoneNumber.trim(), password);

            if (response.data && response.data.success) {
                if (response.data.mfaRequired) {
                    setMfaState({
                        mfaToken: response.data.mfaToken,
                        mfaSetupRequired: Boolean(response.data.mfaSetupRequired),
                        qrCodeDataUrl: response.data.qrCodeDataUrl || "",
                        manualKey: response.data.manualKey || "",
                    });
                    setMfaCode("");
                    setMfaError("");
                    toast.info(response.data.message || "Enter your 6-digit Authenticator code.");
                    return;
                }
                await finalizeLogin(response.data);
            } else {
                toast.error(response.data?.message || "Invalid credentials.");
            }
        } catch (err) {
            console.error("Login error:", err);
            if (err.response) {
                toast.error(err.response.data?.message || "Invalid credentials.");
            } else {
                toast.error("Unable to connect to server. Please try again.");
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#EEF4FB] via-[#F8FAFD] to-[#E5EFF9] p-3.5 sm:p-6 select-none relative overflow-hidden">
            {/* Ambient colorful orbs for rich glassmorphism backdrop blur */}
            <div className="absolute top-[-8%] left-[-8%] w-[420px] h-[420px] sm:w-[540px] sm:h-[540px] bg-gradient-to-br from-[#2D79C7]/25 to-[#60A5FA]/20 rounded-full blur-[100px] pointer-events-none" />
            <div className="absolute bottom-[-10%] right-[-10%] w-[440px] h-[440px] sm:w-[560px] sm:h-[560px] bg-gradient-to-tl from-[#38BDF8]/25 via-[#2D79C7]/20 to-[#818CF8]/18 rounded-full blur-[120px] pointer-events-none" />
            <div className="absolute top-1/2 left-1/4 -translate-y-1/2 w-[280px] h-[280px] bg-indigo-300/15 rounded-full blur-[90px] pointer-events-none" />

            <div className="w-full max-w-[460px] sm:max-w-[480px] relative z-10 flex flex-col items-center">
                {/* Brand Logo placed outside & centered above the card per reference design */}
                <div className="auth-logo-wrapper mb-8 sm:mb-10 flex items-center justify-center">
                    <img
                        src={ideaFueledLogo}
                        alt="Idea Fueled logo"
                        style={{ height: "42px", maxHeight: "42px", width: "auto" }}
                        className="auth-brand-logo h-[42px] max-h-[42px] w-auto object-contain drop-shadow-xs"
                    />
                </div>

                {/* Glassmorphism Card */}
                <div className="w-full relative rounded-[28px] sm:rounded-[32px] p-5 sm:p-10 bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_20px_60px_-15px_rgba(45,121,199,0.14),0_10px_25px_-5px_rgba(0,0,0,0.04)] ring-1 ring-slate-900/[0.03] transition-all">
                    {/* Subtle top inner reflection */}
                    <div className="absolute inset-0 rounded-[28px] sm:rounded-[32px] bg-gradient-to-b from-white/70 via-white/20 to-transparent pointer-events-none" />

                    <div className="relative z-10">
                        {/* FORGOT PASSWORD VIEW */}
                        {isForgotOpen ? (
                            <div className="space-y-6 animate-fadeIn">
                                {forgotSuccess ? (
                                    <div className="text-center py-3 space-y-4">
                                        <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-500 shadow-sm animate-bounce">
                                            <CheckCircle2 className="w-8 h-8" />
                                        </div>
                                        <div>
                                            <h2 className="text-[#1E1E1E] text-2xl font-bold tracking-tight">
                                                Check your email
                                            </h2>
                                            <p className="text-slate-600 text-[13px] font-medium mt-2 leading-relaxed">
                                                We've sent a password reset link to <strong className="text-slate-800">{forgotEmail}</strong>. Please check your inbox and follow the instructions.
                                            </p>
                                        </div>
                                        <div className="pt-3">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsForgotOpen(false);
                                                    setForgotSuccess(false);
                                                }}
                                                className="w-full bg-[#2D79C7] hover:bg-[#1F5EA8] text-white font-bold text-[13.5px] py-3.5 rounded-[14px] shadow-md shadow-[#2D79C7]/20 transition-all cursor-pointer"
                                            >
                                                Back to Sign In
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div className="text-center mb-5">
                                            <div className="w-11 h-11 rounded-2xl bg-[#2D79C7]/10 border border-[#2D79C7]/20 flex items-center justify-center mx-auto text-[#2D79C7] mb-3">
                                                <KeyRound className="w-5 h-5" />
                                            </div>
                                            <h2 className="text-[#1E1E1E] text-2xl font-bold tracking-tight">
                                                Reset Password
                                            </h2>
                                            <p className="text-slate-500 text-[13px] font-medium mt-1 leading-normal">
                                                Enter your registered email and we'll send you a link to reset your password.
                                            </p>
                                        </div>

                                        <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
                                            <div className="space-y-2">
                                                <label className="text-slate-600 text-[11.5px] font-bold uppercase tracking-wider block">
                                                    Your Work Email
                                                </label>
                                                <div className="relative flex items-center group">
                                                    <Mail className="w-4.5 h-4.5 text-slate-400 absolute left-4 z-10 group-focus-within:text-[#2D79C7] transition-colors pointer-events-none" />
                                                    <input
                                                        type="email"
                                                        value={forgotEmail}
                                                        onChange={(e) => {
                                                            if (!email) setForgotEmail(e.target.value);
                                                            if (forgotError) setForgotError("");
                                                        }}
                                                        readOnly={Boolean(email)}
                                                        placeholder="Enter your registered email"
                                                        disabled={forgotLoading}
                                                        className={`w-full pl-11 pr-4 py-3.5 ${Boolean(email) ? "bg-slate-100/90 text-slate-700 cursor-not-allowed border-slate-200/90" : "bg-white/80 text-[#1E1E1E] border-slate-200/90 hover:border-slate-300 focus:border-[#2D79C7] focus:ring-[#2D79C7]/15"} backdrop-blur-xs border ${forgotError ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15" : ""} rounded-[14px] text-[13.5px] placeholder-slate-400 focus:outline-none focus:ring-4 transition-all duration-200 shadow-2xs font-medium`}
                                                    />
                                                </div>
                                                {email && (
                                                    <p className="text-slate-400 text-[11px] font-medium mt-1">
                                                        Using email entered on the sign in screen.
                                                    </p>
                                                )}
                                                {forgotError && (
                                                    <p className="text-rose-500 text-[11px] font-semibold mt-1 flex items-center gap-1">
                                                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                                        <span>{forgotError}</span>
                                                    </p>
                                                )}
                                            </div>

                                            <div className="pt-2">
                                                <button
                                                    type="submit"
                                                    disabled={forgotLoading}
                                                    className="w-full bg-[#2D79C7] hover:bg-[#1F5EA8] active:scale-[0.99] disabled:bg-[#4B8FD8] text-white font-bold text-[14px] py-3.5 rounded-[14px] flex items-center justify-center gap-2.5 shadow-[0_4px_14px_rgba(45,121,199,0.25)] hover:shadow-[0_6px_20px_rgba(45,121,199,0.35)] transition-all duration-200 cursor-pointer"
                                                >
                                                    {forgotLoading ? (
                                                        <div className="flex items-center gap-2 text-white">
                                                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                            <span>Sending link...</span>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <span>Send Reset Link</span>
                                                            <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                                                        </>
                                                    )}
                                                </button>
                                            </div>

                                            <div className="text-center pt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsForgotOpen(false);
                                                        setForgotError("");
                                                    }}
                                                    className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-800 text-[12.5px] font-semibold transition-colors cursor-pointer"
                                                >
                                                    <ArrowLeft className="w-3.5 h-3.5" />
                                                    <span>Back to sign in</span>
                                                </button>
                                            </div>
                                        </form>
                                    </>
                                )}
                            </div>
                        ) : mfaState ? (
                            /* AUTHENTICATOR 2FA VERIFICATION VIEW */
                            <div className="space-y-5 animate-fadeIn">
                                <div className="text-center mb-4">
                                    <div className="w-12 h-12 rounded-2xl bg-[#2D79C7]/10 border border-[#2D79C7]/20 flex items-center justify-center mx-auto text-[#2D79C7] mb-3">
                                        <ShieldCheck className="w-6 h-6" />
                                    </div>
                                    <h2 className="text-[#1E1E1E] text-2xl font-bold tracking-tight">
                                        {mfaState.mfaSetupRequired ? "Setup Authenticator 2FA" : "Two-Factor Verification"}
                                    </h2>
                                    <p className="text-slate-500 text-[12.5px] font-medium mt-1.5 leading-relaxed">
                                        {mfaState.mfaSetupRequired
                                            ? "Authenticator not linked yet — scan this QR code in Google/Microsoft Authenticator and enter the 6-digit code."
                                            : "Enter the 6-digit code from your Authenticator app to sign in."}
                                    </p>
                                </div>

                                {mfaState.mfaSetupRequired && mfaState.qrCodeDataUrl && (
                                    <div className="bg-white/90 border border-slate-200 rounded-2xl p-4 flex flex-col items-center gap-3">
                                        <img
                                            src={mfaState.qrCodeDataUrl}
                                            alt="Authenticator QR Code"
                                            className="w-40 h-40 rounded-lg border border-slate-100"
                                        />
                                        {mfaState.manualKey && (
                                            <div className="w-full flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                                                <span className="text-[11px] font-mono text-slate-700 truncate">
                                                    {mfaState.manualKey}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        navigator.clipboard.writeText(mfaState.manualKey);
                                                        setCopiedKey(true);
                                                        setTimeout(() => setCopiedKey(false), 2000);
                                                    }}
                                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2D79C7] hover:text-[#1F5EA8] shrink-0 cursor-pointer"
                                                >
                                                    {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                                    <span>{copiedKey ? "Copied" : "Copy Key"}</span>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}

                                <form onSubmit={handleMfaSubmit} className="space-y-4">
                                    <div className="space-y-2">
                                        <label className="text-slate-600 text-[11.5px] font-bold uppercase tracking-wider block">
                                            6-Digit Authenticator Code
                                        </label>
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            maxLength={6}
                                            autoFocus
                                            value={mfaCode}
                                            onChange={(e) => {
                                                setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                                                if (mfaError) setMfaError("");
                                            }}
                                            placeholder="000000"
                                            disabled={mfaLoading}
                                            className={`w-full text-center tracking-[0.45em] font-mono font-bold text-lg py-3.5 px-4 bg-white/85 border ${mfaError ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15" : "border-slate-200/90 focus:border-[#2D79C7] focus:ring-[#2D79C7]/15"} rounded-[14px] text-[#1E1E1E] placeholder-slate-300 focus:outline-none focus:ring-4 transition-all`}
                                        />
                                        {mfaError && (
                                            <p className="text-rose-500 text-[11px] font-semibold mt-1 flex items-center gap-1">
                                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                                <span>{mfaError}</span>
                                            </p>
                                        )}
                                    </div>

                                    <button
                                        type="submit"
                                        disabled={mfaLoading}
                                        className="w-full bg-[#2D79C7] hover:bg-[#1F5EA8] active:scale-[0.99] disabled:bg-[#4B8FD8] text-white font-bold text-[14px] py-3.5 rounded-[14px] flex items-center justify-center gap-2.5 shadow-[0_4px_14px_rgba(45,121,199,0.25)] transition-all cursor-pointer"
                                    >
                                        {mfaLoading ? (
                                            <div className="flex items-center gap-2 text-white">
                                                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                <span>Verifying...</span>
                                            </div>
                                        ) : (
                                            <>
                                                <span>Verify & Sign In</span>
                                                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
                                            </>
                                        )}
                                    </button>

                                    <div className="text-center pt-1 space-y-1.5">
                                        {!mfaState.mfaSetupRequired && (
                                            <p className="text-[11px] text-slate-400 font-medium">
                                                Lost access to your Authenticator app? Ask HR / Global Admin to reset your 2FA.
                                            </p>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setMfaState(null);
                                                setMfaCode("");
                                                setMfaError("");
                                            }}
                                            className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-800 text-[12.5px] font-semibold transition-colors cursor-pointer"
                                        >
                                            <ArrowLeft className="w-3.5 h-3.5" />
                                            <span>Back to sign in</span>
                                        </button>
                                    </div>
                                </form>
                            </div>
                        ) : (
                            /* STANDARD LOGIN VIEW */
                            <>
                                {/* Heading & Tagline */}
                                <div className="text-center mb-7">
                                    <h2 className="text-[#1E1E1E] text-2xl sm:text-[26px] font-bold tracking-tight">
                                        Access your workspace
                                    </h2>
                                    <p className="text-slate-500 text-[13px] font-medium mt-1.5 leading-normal">
                                        Sign in to manage your workday, attendance, and team.
                                    </p>
                                </div>

                                {/* Login Form */}
                                <form onSubmit={handleSubmit} className="space-y-5">
                                    {/* Email Address */}
                                    <div className="space-y-2">
                                        <label className="text-slate-600 text-[11.5px] font-bold uppercase tracking-wider block">
                                            Email Address
                                        </label>
                                        <div className="relative flex items-center group">
                                            <Mail className="w-4.5 h-4.5 text-slate-400 absolute left-4 z-10 group-focus-within:text-[#2D79C7] transition-colors pointer-events-none" />
                                            <input
                                                type="email"
                                                value={email}
                                                onChange={(e) => {
                                                    setEmail(e.target.value);
                                                    if (errors.email) setErrors(prev => ({ ...prev, email: "" }));
                                                }}
                                                placeholder="Enter your email"
                                                disabled={loading}
                                                className={`w-full pl-11 pr-4 py-3.5 bg-white/80 backdrop-blur-xs border ${errors.email ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15" : "border-slate-200/90 hover:border-slate-300 focus:border-[#2D79C7] focus:ring-[#2D79C7]/15"} rounded-[14px] text-[13.5px] text-[#1E1E1E] placeholder-slate-400 focus:outline-none focus:ring-4 transition-all duration-200 shadow-2xs`}
                                            />
                                        </div>
                                        {errors.email && (
                                            <p className="text-rose-500 text-[11px] font-semibold mt-1 flex items-center gap-1">
                                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                                <span>{errors.email}</span>
                                            </p>
                                        )}
                                    </div>

                                    {/* Phone Number */}
                                    <div className="space-y-2">
                                        <label className="text-slate-600 text-[11.5px] font-bold uppercase tracking-wider block">
                                            Phone Number
                                        </label>
                                        <div className="relative flex items-center group">
                                            <Phone className="w-4.5 h-4.5 text-slate-400 absolute left-4 z-10 group-focus-within:text-[#2D79C7] transition-colors pointer-events-none" />
                                            <input
                                                type="tel"
                                                value={phoneNumber}
                                                onChange={(e) => {
                                                    setPhoneNumber(e.target.value);
                                                    if (errors.phoneNumber) setErrors(prev => ({ ...prev, phoneNumber: "" }));
                                                }}
                                                placeholder="Enter your registered phone number"
                                                disabled={loading}
                                                className={`w-full pl-11 pr-4 py-3.5 bg-white/80 backdrop-blur-xs border ${errors.phoneNumber ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15" : "border-slate-200/90 hover:border-slate-300 focus:border-[#2D79C7] focus:ring-[#2D79C7]/15"} rounded-[14px] text-[13.5px] text-[#1E1E1E] placeholder-slate-400 focus:outline-none focus:ring-4 transition-all duration-200 shadow-2xs`}
                                            />
                                        </div>
                                        {errors.phoneNumber && (
                                            <p className="text-rose-500 text-[11px] font-semibold mt-1 flex items-center gap-1">
                                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                                <span>{errors.phoneNumber}</span>
                                            </p>
                                        )}
                                    </div>

                                    {/* Password */}
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center">
                                            <label className="text-slate-600 text-[11.5px] font-bold uppercase tracking-wider">
                                                Password
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsForgotOpen(true);
                                                    setForgotEmail(email);
                                                    setForgotError("");
                                                    setForgotSuccess(false);
                                                }}
                                                className="text-[#2D79C7] hover:text-[#1F5EA8] hover:underline text-[12px] font-bold transition-all cursor-pointer bg-transparent border-0 p-0"
                                            >
                                                Forgot password?
                                            </button>
                                        </div>
                                        <div className="relative flex items-center group">
                                            <Lock className="w-4.5 h-4.5 text-slate-400 absolute left-4 z-10 group-focus-within:text-[#2D79C7] transition-colors pointer-events-none" />
                                            <input
                                                type={showPassword ? "text" : "password"}
                                                value={password}
                                                onChange={(e) => {
                                                    setPassword(e.target.value);
                                                    if (errors.password) setErrors(prev => ({ ...prev, password: "" }));
                                                }}
                                                placeholder="••••••••"
                                                disabled={loading}
                                                className={`w-full pl-11 pr-11 py-3.5 bg-white/80 backdrop-blur-xs border ${errors.password ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15" : "border-slate-200/90 hover:border-slate-300 focus:border-[#2D79C7] focus:ring-[#2D79C7]/15"} rounded-[14px] text-[13.5px] text-[#1E1E1E] placeholder-slate-400 focus:outline-none focus:ring-4 transition-all duration-200 shadow-2xs`}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="absolute right-4 z-10 text-slate-400 hover:text-slate-600 transition-colors focus:outline-none cursor-pointer p-1"
                                            >
                                                {showPassword ? <EyeOff className="w-4.5 h-4.5" /> : <Eye className="w-4.5 h-4.5" />}
                                            </button>
                                        </div>
                                        {errors.password && (
                                            <p className="text-rose-500 text-[11px] font-semibold mt-1 flex items-center gap-1">
                                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                                <span>{errors.password}</span>
                                            </p>
                                        )}
                                    </div>

                                    {/* Sign In Button */}
                                    <div className="pt-2">
                                        <button
                                            type="submit"
                                            disabled={loading}
                                            className="w-full bg-[#2D79C7] hover:bg-[#1F5EA8] active:scale-[0.99] disabled:bg-[#4B8FD8] disabled:opacity-90 disabled:cursor-not-allowed text-white font-bold text-[14px] py-3.5 rounded-[14px] flex items-center justify-center gap-2.5 shadow-[0_4px_14px_rgba(45,121,199,0.25)] hover:shadow-[0_6px_20px_rgba(45,121,199,0.35)] transition-all duration-200 cursor-pointer"
                                        >
                                            {loading ? (
                                                <div className="flex items-center gap-2.5 text-white">
                                                    <div className="w-4.5 h-4.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                                    <span>Signing in...</span>
                                                </div>
                                            ) : (
                                                <>
                                                    <span>Sign In</span>
                                                    <ArrowRight className="w-4.5 h-4.5 stroke-[2.5]" />
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </form>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Login;
