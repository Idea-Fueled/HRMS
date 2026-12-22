import React, { useState, useEffect, useCallback, useRef } from "react";
import {
    Folder, FolderPlus, UploadCloud, File, FileText, Image as ImageIcon, Video, Music,
    Archive, Download, Link2, Trash2, Eye, Search,
    X, HardDrive, RefreshCw, Loader2, ExternalLink, AlertTriangle, FileSpreadsheet,
    ChevronRight, ArrowLeft, Home, MoreVertical, Share2, Users, Plus, Edit3, Sparkles, RotateCcw
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../context/AuthContext";
import { ViewToggle } from "../../components/SharedComponents";
import ConfirmDialog from "../../components/ConfirmDialog";
import * as XLSX from "xlsx";
import {
    getFiles,
    getFolders,
    createFolder,
    renameFolder,
    deleteFolder,
    getStorageStats,
    uploadFiles,
    updateFile,
    deleteFile,
    getTrashedFiles,
    restoreFile,
    permanentDeleteFile,
    getTodayNewFilesCount,
    markSharedFilesSeen
} from "../../services/file.service";

import ShareFileModal from "./ShareFileModal";
import SpreadsheetEditorModal from "./SpreadsheetEditorModal";
import WordEditorModal from "./WordEditorModal";
import CreateDocModal from "./CreateDocModal";

/* ─────────────────────────────────────────────
   HELPERS & BADGES
 ───────────────────────────────────────────── */
const categoryBadge = (cat) => {
    switch (cat) {
        case "image":
            return "bg-emerald-50 text-emerald-700 border-emerald-200";
        case "document":
            return "bg-blue-50 text-blue-700 border-blue-200";
        case "video":
            return "bg-purple-50 text-purple-700 border-purple-200";
        case "audio":
            return "bg-amber-50 text-amber-700 border-amber-200";
        case "archive":
            return "bg-orange-50 text-orange-700 border-orange-200";
        default:
            return "bg-slate-50 text-slate-700 border-slate-200";
    }
};

const getFileIcon = (file) => {
    const ext = (file.extension || "").toLowerCase();
    const cat = file.category || "other";

    if (["xls", "xlsx", "csv"].includes(ext)) {
        return <FileSpreadsheet className="w-5 h-5 text-emerald-600" />;
    }
    if (["doc", "docx"].includes(ext) || file.mimeType?.includes("word")) {
        return <FileText className="w-5 h-5 text-blue-600" />;
    }
    if (cat === "image") {
        return <ImageIcon className="w-5 h-5 text-emerald-600" />;
    }
    if (cat === "video") {
        return <Video className="w-5 h-5 text-purple-600" />;
    }
    if (cat === "audio") {
        return <Music className="w-5 h-5 text-amber-600" />;
    }
    if (cat === "document") {
        return <FileText className="w-5 h-5 text-blue-600" />;
    }
    if (cat === "archive") {
        return <Archive className="w-5 h-5 text-orange-600" />;
    }
    return <File className="w-5 h-5 text-slate-500" />;
};

const CARD_3D = "bg-white rounded-[20px] shadow-[0_10px_28px_-10px_rgba(15,23,42,0.09),0_4px_12px_-4px_rgba(15,23,42,0.04)]";
const CARD_3D_STAT = "bg-white p-4.5 rounded-[18px] shadow-[0_10px_28px_-10px_rgba(15,23,42,0.09),0_4px_12px_-4px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:shadow-[0_16px_34px_-12px_rgba(15,23,42,0.13),0_6px_16px_-6px_rgba(15,23,42,0.06)] transition-all duration-200";
const CARD_3D_ITEM = "bg-white rounded-[16px] shadow-[0_8px_22px_-8px_rgba(15,23,42,0.08),0_3px_10px_-3px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:shadow-[0_16px_32px_-10px_rgba(45,121,199,0.16),0_6px_14px_-4px_rgba(15,23,42,0.06)] transition-all duration-200";

const FileManager = () => {
    const { user } = useAuth();
    const currentUserId = user?._id || user?.id;
    const isGlobalAdmin = ["global_admin", "admin", "management"].includes((user?.role || "").toLowerCase());

    // Current directory state (null = Home / Root)
    const [currentFolder, setCurrentFolder] = useState(null);
    const [breadcrumbs, setBreadcrumbs] = useState([{ _id: null, name: "Home" }]);

    // Content in current directory
    const [folders, setFolders] = useState([]);
    const [files, setFiles] = useState([]);
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [view, setView] = useState("card");

    // Filtering & Search
    const [fileFilter, setFileFilter] = useState("all"); // 'all' | 'my' | 'shared'
    const [sharedNewCount, setSharedNewCount] = useState(0);
    const [selectedCategory, setSelectedCategory] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");

    // Modals
    const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
    const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
    const [newFolderName, setNewFolderName] = useState("");
    const [previewFile, setPreviewFile] = useState(null);
    const [deleteTargetFile, setDeleteTargetFile] = useState(null);
    const [deleting, setDeleting] = useState(false);

    // Document Creation / Editing Modals
    const [createDocType, setCreateDocType] = useState(null); // 'excel' | 'word'
    const [spreadsheetFile, setSpreadsheetFile] = useState(null);
    const [wordDocFile, setWordDocFile] = useState(null);

    // Sharing Modal
    const [shareTargetFile, setShareTargetFile] = useState(null);

    // Delete folder states
    const [deleteTargetFolder, setDeleteTargetFolder] = useState(null);
    const [folderContainsMediaAlert, setFolderContainsMediaAlert] = useState(null);
    const [deletingFolder, setDeletingFolder] = useState(false);

    // Rename states
    const [renameTarget, setRenameTarget] = useState(null); // { type: 'folder' | 'file', item, extension }
    const [renameValue, setRenameValue] = useState("");
    const [isRenaming, setIsRenaming] = useState(false);

    // Upload state
    const [uploadQueue, setUploadQueue] = useState([]);
    const [uploading, setUploading] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const fileInputRef = useRef(null);

    // Fetch folders and files in the currently selected directory
    const fetchData = useCallback(async () => {
        try {
            setLoading(true);
            const parentId = currentFolder?._id || null;

            if (fileFilter === "trash" && isGlobalAdmin) {
                const [trashRes, statsRes] = await Promise.all([
                    getTrashedFiles(),
                    getStorageStats()
                ]);
                setFolders([]);
                setFiles(trashRes.data?.success ? (trashRes.data.files || []) : []);
                if (statsRes.data?.success) setStats(statsRes.data.stats || null);
                return;
            }

            const [foldersRes, filesRes, statsRes] = await Promise.all([
                getFolders(parentId),
                getFiles({
                    folderId: parentId || (searchQuery.trim() || fileFilter === "shared" ? undefined : "root"),
                    category: selectedCategory !== "all" ? selectedCategory : undefined,
                    filter: fileFilter !== "all" ? fileFilter : undefined,
                    search: searchQuery.trim() || undefined,
                    all: searchQuery.trim() || fileFilter === "shared" ? "true" : undefined
                }),
                getStorageStats()
            ]);

            if (foldersRes.data?.success) {
                setFolders(foldersRes.data.folders || []);
                if (foldersRes.data.breadcrumbs && Array.isArray(foldersRes.data.breadcrumbs)) {
                    setBreadcrumbs(foldersRes.data.breadcrumbs);
                } else if (!parentId) {
                    setBreadcrumbs([{ _id: null, name: "Home" }]);
                }
            }

            if (filesRes.data?.success) {
                setFiles(filesRes.data.files || []);
            }

            if (statsRes.data?.success) {
                setStats(statsRes.data.stats || null);
            }
        } catch (err) {
            console.error("Failed to load files and folders:", err);
            toast.error("Failed to load directory. Please try again.");
        } finally {
            setLoading(false);
        }
    }, [currentFolder, selectedCategory, searchQuery, fileFilter, isGlobalAdmin]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    useEffect(() => {
        const loadSharedCount = async () => {
            try {
                const res = await getTodayNewFilesCount();
                if (res.data?.success) {
                    setSharedNewCount(Number(res.data.count) || 0);
                }
            } catch {}
        };
        loadSharedCount();
        window.addEventListener("hrms:file_manager_updated", loadSharedCount);
        return () => window.removeEventListener("hrms:file_manager_updated", loadSharedCount);
    }, [fileFilter]);

    useEffect(() => {
        if (fileFilter === "shared" && !loading) {
            markSharedFilesSeen();
            setSharedNewCount(0);
        }
    }, [fileFilter, loading]);

    // Open a folder (navigate into it)
    const handleOpenFolder = (folder) => {
        setCurrentFolder(folder);
        setSearchQuery("");
    };

    // Navigate to a specific breadcrumb
    const handleBreadcrumbClick = (crumb) => {
        if (!crumb._id) {
            setCurrentFolder(null);
            setBreadcrumbs([{ _id: null, name: "Home" }]);
        } else {
            setCurrentFolder({
                _id: crumb._id,
                name: crumb.name
            });
        }
        setSearchQuery("");
    };

    // Navigate up one level (Back button)
    const handleGoUp = () => {
        if (!currentFolder) return;
        if (breadcrumbs.length <= 2) {
            setCurrentFolder(null);
            setBreadcrumbs([{ _id: null, name: "Home" }]);
        } else {
            const parentCrumb = breadcrumbs[breadcrumbs.length - 2];
            handleBreadcrumbClick(parentCrumb);
        }
    };

    // Handle File Click (Smart Opener: Excel -> Spreadsheet, Word -> Word Editor, Else -> Preview)
    const handleOpenFile = (file) => {
        const ext = (file.extension || "").toLowerCase();
        if (["xls", "xlsx"].includes(ext) || file.documentContent) {
            if (ext === "xlsx" || ext === "xls" || ext === "csv") {
                setSpreadsheetFile(file);
                return;
            }
        }
        if (["doc", "docx"].includes(ext) || file.mimeType?.includes("word") || (typeof file.documentContent === "string")) {
            setWordDocFile(file);
            return;
        }
        setPreviewFile(file);
    };

    // Handle Copy Link
    const handleCopyLink = (url) => {
        if (!url) return;
        navigator.clipboard.writeText(url);
        toast.success("File link copied to clipboard!");
    };

    // Handle Direct Download (exports latest edited Excel/Word content, or fetches Blob with proper filename)
    const handleDownload = async (file) => {
        if (!file) return;
        const baseName = (file.name || "download").replace(/\.[^/.]+$/, "");

        // 1. In-app / edited Excel workbook -> export latest sheets as .xlsx
        if (file.documentContent && typeof file.documentContent === "object" && Array.isArray(file.documentContent.sheets)) {
            try {
                const wb = XLSX.utils.book_new();
                file.documentContent.sheets.forEach((s, idx) => {
                    const ws = XLSX.utils.aoa_to_sheet(Array.isArray(s.data) ? s.data : [[""]]);
                    XLSX.utils.book_append_sheet(wb, ws, (s.name || `Sheet${idx + 1}`).slice(0, 31));
                });
                XLSX.writeFile(wb, `${baseName}.xlsx`);
                return;
            } catch (e) {
                console.warn("Excel export fallback to URL:", e);
            }
        }

        // 2. In-app / edited Word document -> export latest HTML as .doc
        if (typeof file.documentContent === "string" && file.documentContent.trim()) {
            const header =
                "<html xmlns:o='urn:schemas-microsoft-com:office:office' " +
                "xmlns:w='urn:schemas-microsoft-com:office:word' " +
                "xmlns='http://www.w3.org/TR/REC-html40'>" +
                "<head><meta charset='utf-8'><title>" + baseName + "</title>" +
                "<style>body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.6;color:#1e293b;}table{border-collapse:collapse;width:100%;}td,th{border:1px solid #94a3b8;padding:8px;}</style>" +
                "</head><body>" + file.documentContent + "</body></html>";
            const blob = new Blob(["\ufeff", header], { type: "application/msword" });
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = blobUrl;
            link.download = `${baseName}.doc`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(blobUrl);
            return;
        }

        if (!file.url) return;

        // 3. Binary/media files on Cloudinary -> fetch as Blob so browser respects exact filename & extension
        const ext = file.extension ? `.${file.extension.replace(/^\./, "")}` : "";
        const targetName = file.originalName || (file.name?.toLowerCase().endsWith(ext.toLowerCase()) ? file.name : `${baseName}${ext}`);
        try {
            const resp = await fetch(file.url);
            if (!resp.ok) throw new Error("Fetch failed");
            const blob = await resp.blob();
            const blobUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = blobUrl;
            link.download = targetName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(blobUrl);
        } catch {
            const link = document.createElement("a");
            link.href = file.url;
            link.download = targetName;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    };

    // Handle File Delete (soft-delete to Trash, or permanent delete when inside Trash tab)
    const handleDeleteConfirm = async () => {
        if (!deleteTargetFile) return;
        setDeleting(true);
        try {
            const isPermanent = fileFilter === "trash";
            const res = isPermanent
                ? await permanentDeleteFile(deleteTargetFile._id)
                : await deleteFile(deleteTargetFile._id);
            if (res.data?.success) {
                toast.success(res.data.message || (isPermanent ? "File permanently deleted." : "File moved to Trash."));
                setFiles((prev) => prev.filter((f) => f._id !== deleteTargetFile._id));
                setDeleteTargetFile(null);
                window.dispatchEvent(new Event("hrms:file_manager_updated"));
                fetchData();
            } else {
                toast.error(res.data?.message || "Failed to delete file.");
            }
        } catch (err) {
            console.error("Delete Error:", err);
            toast.error(err.response?.data?.message || "Failed to delete file.");
        } finally {
            setDeleting(false);
        }
    };

    const handleRestoreFile = async (file) => {
        try {
            const res = await restoreFile(file._id);
            if (res.data?.success) {
                toast.success(res.data.message || `"${file.name}" restored.`);
                setFiles((prev) => prev.filter((f) => f._id !== file._id));
                window.dispatchEvent(new Event("hrms:file_manager_updated"));
                fetchData();
            } else {
                toast.error(res.data?.message || "Failed to restore file.");
            }
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to restore file.");
        }
    };

    // Handle Create Folder / Subfolder
    const handleCreateFolder = async (e) => {
        e.preventDefault();
        const trimmed = newFolderName.trim();
        if (!trimmed) {
            toast.error("Please enter a folder name.");
            return;
        }

        if (folders.some((f) => f.name.toLowerCase() === trimmed.toLowerCase())) {
            toast.error(`A folder named "${trimmed}" already exists here.`);
            return;
        }

        try {
            const parentId = currentFolder?._id || null;
            const res = await createFolder(trimmed, parentId);
            if (res.data?.success) {
                toast.success(res.data.message || `Folder "${trimmed}" created!`);
                setNewFolderName("");
                setIsFolderModalOpen(false);
                fetchData();
            } else {
                toast.error(res.data?.message || "Failed to create folder.");
            }
        } catch (err) {
            console.error("Create Folder Error:", err);
            toast.error(err.response?.data?.message || "Failed to create folder.");
        }
    };

    // Request Delete Folder — checks if folder or its subfolders contain media
    const onRequestDeleteFolder = (folder, e) => {
        e.stopPropagation();
        if (!folder) return;

        const totalItems = (folder.filesCount || 0) + (folder.count || 0);

        if (folder.filesCount > 0 || totalItems > 0) {
            setFolderContainsMediaAlert({
                name: folder.name,
                count: folder.filesCount || totalItems
            });
            return;
        }

        setDeleteTargetFolder(folder);
    };

    // Confirm Delete Folder
    const handleConfirmDeleteFolder = async () => {
        if (!deleteTargetFolder) return;
        setDeletingFolder(true);
        try {
            const targetId = deleteTargetFolder._id || deleteTargetFolder.name;
            const res = await deleteFolder(targetId);
            if (res.data?.success) {
                toast.success(res.data.message || `Folder "${deleteTargetFolder.name}" deleted.`);
                setDeleteTargetFolder(null);
                fetchData();
            } else {
                toast.error(res.data?.message || "Failed to delete folder.");
            }
        } catch (err) {
            if (err.response?.data?.containsMedia) {
                const count = err.response.data.fileCount || 1;
                setDeleteTargetFolder(null);
                setFolderContainsMediaAlert({
                    name: deleteTargetFolder.name,
                    count
                });
                return;
            }
            toast.error(err.response?.data?.message || "Failed to delete folder.");
        } finally {
            setDeletingFolder(false);
        }
    };

    // Max file size constant: 50MB
    const MAX_FILE_SIZE = 50 * 1024 * 1024;

    const processFilesForUpload = (filesList) => {
        const valid = [];
        for (const file of filesList) {
            if (file.size > MAX_FILE_SIZE) {
                toast.error(`"${file.name}" exceeds maximum 50MB limit.`);
            } else {
                valid.push(file);
            }
        }
        return valid;
    };

    // Handle File Input Selection
    const handleFilesSelected = (e) => {
        const selected = Array.from(e.target.files || []);
        if (selected.length === 0) return;
        const valid = processFilesForUpload(selected);
        if (valid.length > 0) {
            setUploadQueue((prev) => [...prev, ...valid]);
        }
        if (e.target) e.target.value = "";
    };

    // Handle Drag & Drop in upload modal
    const handleDrop = (e) => {
        e.preventDefault();
        const dropped = Array.from(e.dataTransfer.files || []);
        if (dropped.length === 0) return;
        const valid = processFilesForUpload(dropped);
        if (valid.length > 0) {
            setUploadQueue((prev) => [...prev, ...valid]);
        }
    };

    // Open Rename Modal for Folder
    const handleOpenRenameFolder = (folder, e) => {
        if (e) e.stopPropagation();
        setRenameTarget({
            type: "folder",
            item: folder,
            extension: ""
        });
        setRenameValue(folder.name || "");
    };

    // Open Rename Modal for File
    const handleOpenRenameFile = (file) => {
        let ext = "";
        let base = file.name || "";
        if (file.extension) {
            ext = file.extension.startsWith(".") ? file.extension : `.${file.extension}`;
            if (base.toLowerCase().endsWith(ext.toLowerCase())) {
                base = base.slice(0, base.length - ext.length);
            }
        } else {
            const lastDot = base.lastIndexOf(".");
            if (lastDot > 0) {
                ext = base.substring(lastDot);
                base = base.substring(0, lastDot);
            }
        }
        setRenameTarget({
            type: "file",
            item: file,
            extension: ext
        });
        setRenameValue(base);
    };

    // Submit Rename for Folder or File
    const handleRenameSubmit = async (e) => {
        e.preventDefault();
        if (!renameTarget || !renameValue.trim()) return;
        setIsRenaming(true);
        try {
            if (renameTarget.type === "folder") {
                const folderId = renameTarget.item._id || renameTarget.item.name;
                const res = await renameFolder(folderId, renameValue.trim());
                if (res.data?.success) {
                    toast.success(res.data.message || "Folder renamed successfully.");
                    setRenameTarget(null);
                    fetchData();
                } else {
                    toast.error(res.data?.message || "Failed to rename folder.");
                }
            } else {
                const finalName = renameTarget.extension
                    ? `${renameValue.trim()}${renameTarget.extension}`
                    : renameValue.trim();
                const res = await updateFile(renameTarget.item._id, { name: finalName });
                if (res.data?.success) {
                    toast.success(res.data.message || "File renamed successfully.");
                    setRenameTarget(null);
                    fetchData();
                } else {
                    toast.error(res.data?.message || "Failed to rename file.");
                }
            }
        } catch (err) {
            console.error("Rename Error:", err);
            toast.error(err.response?.data?.message || "Failed to rename.");
        } finally {
            setIsRenaming(false);
        }
    };

    // Submit Upload into the current folder
    const handleUploadSubmit = async () => {
        if (uploadQueue.length === 0) {
            toast.error("Please select at least one file to upload.");
            return;
        }

        const oversized = uploadQueue.find(f => f.size > MAX_FILE_SIZE);
        if (oversized) {
            toast.error(`"${oversized.name}" exceeds the maximum 50MB limit.`);
            return;
        }

        setUploading(true);
        setUploadProgress(0);

        try {
            const formData = new FormData();
            uploadQueue.forEach((file) => {
                formData.append("files", file);
            });

            if (currentFolder?._id) {
                formData.append("folderId", currentFolder._id);
                formData.append("folder", currentFolder.name);
            } else {
                formData.append("folder", "");
            }

            const res = await uploadFiles(formData, (progress) => {
                setUploadProgress(progress);
            });

            if (res.data?.success) {
                toast.success(res.data.message || "Files uploaded successfully!");
                setUploadQueue([]);
                setIsUploadModalOpen(false);
                fetchData();
            } else {
                toast.error(res.data?.message || "Upload failed.");
            }
        } catch (err) {
            console.error("Upload error:", err);
            toast.error(err.response?.data?.message || "Failed to upload files.");
        } finally {
            setUploading(false);
            setUploadProgress(0);
        }
    };

    // Newly created in-app document opened directly
    const handleDocCreated = (newFile) => {
        fetchData();
        if (newFile.extension === "xlsx") {
            setSpreadsheetFile(newFile);
        } else {
            setWordDocFile(newFile);
        }
    };

    return (
        <div className="space-y-6 pb-12 select-none animate-fadeIn">
            {/* ── HEADER ── */}
            <div className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-6 ${CARD_3D}`}>
                <div>
                    <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#2D79C7] flex items-center justify-center font-bold shadow-xs">
                            <Folder className="w-5 h-5" />
                        </div>
                        <div>
                            <h1 className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight">
                                File Manager
                            </h1>
                            <p className="text-xs font-semibold text-slate-500 mt-0.5">
                                Personal cloud workspace, spreadsheets, word documents & shared company repository
                            </p>
                        </div>
                    </div>
                </div>

                {/* Header Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        onClick={() => setIsFolderModalOpen(true)}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-slate-700 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
                    >
                        <FolderPlus className="w-4 h-4 text-[#2D79C7]" />
                        <span>{currentFolder ? "New Subfolder" : "New Folder"}</span>
                    </button>

                    <button
                        onClick={() => setCreateDocType("excel")}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
                    >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        <span>New Sheet</span>
                    </button>

                    <button
                        onClick={() => setCreateDocType("word")}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-[#2D79C7] text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-95"
                    >
                        <FileText className="w-4 h-4 text-[#2D79C7]" />
                        <span>New Word Doc</span>
                    </button>

                    <button
                        onClick={() => setIsUploadModalOpen(true)}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white transition-all shadow-sm shadow-[#2D79C7]/30 hover:opacity-95 active:scale-95 cursor-pointer"
                        style={{ background: "linear-gradient(135deg, #2D79C7 0%, #1F5EA8 100%)" }}
                    >
                        <UploadCloud className="w-4 h-4" />
                        <span>Upload</span>
                    </button>
                </div>
            </div>

            {/* ── STORAGE STATS CARDS ── */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className={CARD_3D_STAT}>
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Files</span>
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#2D79C7] flex items-center justify-center">
                            <File className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-slate-800 mt-2">
                        {stats?.totalFiles ?? files.length}
                    </div>
                    <p className="text-[11px] font-semibold text-slate-400 mt-0.5">Stored in Cloud</p>
                </div>

                <div className={CARD_3D_STAT}>
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Space</span>
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                            <HardDrive className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-slate-800 mt-2">
                        {stats?.totalFormatted || "0 B"}
                    </div>
                    <p className="text-[11px] font-semibold text-slate-400 mt-0.5">Used storage</p>
                </div>

                <div className={CARD_3D_STAT}>
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Images & Media</span>
                        <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center">
                            <ImageIcon className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-slate-800 mt-2">
                        {(stats?.breakdown?.image?.count || 0) + (stats?.breakdown?.video?.count || 0)}
                    </div>
                    <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                        {stats?.breakdown?.image?.formatted || "0 B"}
                    </p>
                </div>

                <div className={CARD_3D_STAT}>
                    <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Documents & Sheets</span>
                        <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                            <FileText className="w-4 h-4" />
                        </div>
                    </div>
                    <div className="text-2xl font-black text-slate-800 mt-2">
                        {stats?.breakdown?.document?.count || 0}
                    </div>
                    <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                        {stats?.breakdown?.document?.formatted || "0 B"}
                    </p>
                </div>
            </div>

            {/* ── BREADCRUMB ADDRESS BAR & CONTROLS ── */}
            <div className={`p-3 sm:p-4 flex flex-col md:flex-row items-center justify-between gap-3 ${CARD_3D}`}>
                {/* Left: Back button + Breadcrumb Trail */}
                <div className="flex items-center gap-2 w-full md:w-auto flex-1 overflow-x-auto scrollbar-none">
                    {currentFolder && (
                        <button
                            type="button"
                            onClick={handleGoUp}
                            title="Go to Parent Folder"
                            className="p-1.5 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-slate-600 transition-all cursor-pointer shrink-0"
                        >
                            <ArrowLeft className="w-4 h-4" />
                        </button>
                    )}

                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 shrink-0">
                        {breadcrumbs.map((crumb, idx) => {
                            const isLast = idx === breadcrumbs.length - 1;
                            const isRoot = idx === 0;

                            return (
                                <React.Fragment key={crumb._id || "root"}>
                                    {idx > 0 && (
                                        <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => handleBreadcrumbClick(crumb)}
                                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg transition-all cursor-pointer shrink-0 ${
                                            isLast
                                                ? "bg-blue-50/80 text-[#2D79C7] font-black border border-blue-200/50"
                                                : "hover:bg-gray-100 text-slate-600 font-semibold"
                                        }`}
                                    >
                                        {isRoot && <Home className="w-3.5 h-3.5 text-[#2D79C7]" />}
                                        <span>{crumb.name}</span>
                                    </button>
                                </React.Fragment>
                            );
                        })}
                    </div>
                </div>

                {/* Right: Quick Scope Filter, Search & View Controls */}
                <div className="flex items-center gap-2.5 w-full md:w-auto justify-end shrink-0">
                    {/* Filter: All / My Files / Shared / Trash (Global Admin) */}
                    <div className="flex items-center bg-slate-100/90 p-1 rounded-xl text-xs font-bold shadow-inner">
                        <button
                            type="button"
                            onClick={() => setFileFilter("all")}
                            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                fileFilter === "all" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500 hover:text-slate-700"
                            }`}
                        >
                            All
                        </button>
                        <button
                            type="button"
                            onClick={() => setFileFilter("my")}
                            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                fileFilter === "my" ? "bg-white text-slate-800 shadow-2xs" : "text-slate-500 hover:text-slate-700"
                            }`}
                        >
                            My Files
                        </button>
                        <button
                            type="button"
                            onClick={() => setFileFilter("shared")}
                            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                                fileFilter === "shared" ? "bg-white text-blue-600 shadow-2xs" : "text-slate-500 hover:text-slate-700"
                            }`}
                        >
                            <Users className="w-3 h-3" />
                            <span>Shared with me</span>
                            {sharedNewCount > 0 && (
                                <span className="ml-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center leading-none">
                                    {sharedNewCount > 99 ? "99+" : sharedNewCount}
                                </span>
                            )}
                        </button>
                        {isGlobalAdmin && (
                            <button
                                type="button"
                                onClick={() => setFileFilter("trash")}
                                className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                                    fileFilter === "trash" ? "bg-white text-rose-600 shadow-2xs" : "text-slate-500 hover:text-rose-600"
                                }`}
                            >
                                <Trash2 className="w-3 h-3" />
                                <span>Trash</span>
                            </button>
                        )}
                    </div>

                    {/* Search Input */}
                    <div className="relative w-full sm:w-52">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search files..."
                            className="w-full bg-gray-50 border border-gray-200 pl-9 pr-3 py-1.5 text-xs font-semibold text-slate-800 rounded-xl focus:outline-none focus:border-[#2D79C7] focus:bg-white transition-all shadow-inner"
                        />
                        {searchQuery && (
                            <button
                                onClick={() => setSearchQuery("")}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Category Filter */}
                    <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                        className="bg-gray-50 border border-gray-200 px-2.5 py-1.5 text-xs font-bold text-slate-700 rounded-xl focus:outline-none focus:border-[#2D79C7] cursor-pointer shadow-inner shrink-0"
                    >
                        <option value="all">All Types</option>
                        <option value="document">Docs & Sheets</option>
                        <option value="image">Images</option>
                        <option value="video">Videos</option>
                        <option value="audio">Audios</option>
                        <option value="archive">Archives</option>
                    </select>

                    <button
                        onClick={fetchData}
                        title="Refresh"
                        className="p-1.5 border border-gray-200 bg-gray-50 hover:bg-gray-100 text-slate-600 rounded-xl transition-all cursor-pointer shrink-0"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-[#2D79C7]" : ""}`} />
                    </button>

                    <ViewToggle view={view} onViewChange={setView} />
                </div>
            </div>

            {/* ── FOLDERS SECTION ── */}
            {folders.length > 0 && !searchQuery && fileFilter !== "shared" && (
                <div className="space-y-3">
                    <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                            <Folder className="w-4 h-4 text-amber-500 fill-amber-100" />
                            <span>Folders ({folders.length})</span>
                        </h3>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                        {folders.map((f) => (
                            <div
                                key={f._id}
                                onClick={() => handleOpenFolder(f)}
                                className={`group relative p-3.5 cursor-pointer flex items-center justify-between gap-2.5 ${CARD_3D_ITEM}`}
                            >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200/60 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                                        <Folder className="w-5 h-5 text-amber-500 fill-amber-200/50" />
                                    </div>
                                    <div className="min-w-0">
                                        <h4 className="text-xs font-bold text-slate-800 truncate group-hover:text-[#2D79C7] transition-colors">
                                            {f.name}
                                        </h4>
                                        <p className="text-[10.5px] font-medium text-slate-400 mt-0.5">
                                            {f.subfoldersCount > 0 ? `${f.subfoldersCount} fld` : ""}
                                            {f.subfoldersCount > 0 && f.filesCount > 0 ? " • " : ""}
                                            {f.filesCount > 0 ? `${f.filesCount} file${f.filesCount > 1 ? "s" : ""}` : ""}
                                            {f.subfoldersCount === 0 && f.filesCount === 0 ? "Empty" : ""}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button
                                        type="button"
                                        onClick={(e) => handleOpenRenameFolder(f, e)}
                                        title={`Rename folder "${f.name}"`}
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#2D79C7] hover:bg-blue-50 transition-all cursor-pointer shrink-0"
                                    >
                                        <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(e) => onRequestDeleteFolder(f, e)}
                                        title={`Delete folder "${f.name}"`}
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-all cursor-pointer shrink-0"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* ── FILES SECTION ── */}
            <div className="space-y-3">
                {(folders.length > 0 || currentFolder || fileFilter === "shared") && (
                    <div className="flex items-center justify-between">
                        <h3 className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                            <File className="w-4 h-4 text-[#2D79C7]" />
                            <span>
                                {fileFilter === "shared" ? "Shared With Me" : "Files"} ({files.length})
                            </span>
                        </h3>
                    </div>
                )}

                {loading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                            <div key={i} className={`p-4 h-48 animate-pulse ${CARD_3D_ITEM}`} />
                        ))}
                    </div>
                ) : folders.length === 0 && files.length === 0 ? (
                    /* ── EMPTY FOLDER / TRASH STATE ── */
                    <div className={`p-12 text-center ${CARD_3D}`}>
                        <div className="w-16 h-16 rounded-2xl bg-blue-50 text-[#2D79C7] flex items-center justify-center mx-auto mb-4">
                            {fileFilter === "trash" ? <Trash2 className="w-8 h-8 text-rose-500" /> : <Folder className="w-8 h-8 fill-blue-100" />}
                        </div>
                        <h3 className="text-base font-black text-slate-800">
                            {fileFilter === "trash"
                                ? "Trash is empty"
                                : fileFilter === "shared"
                                ? "No files shared with you yet"
                                : currentFolder
                                ? `"${currentFolder.name}" is empty`
                                : "No files or folders yet"}
                        </h3>
                        <p className="text-xs font-semibold text-slate-400 mt-1 max-w-sm mx-auto">
                            {fileFilter === "trash"
                                ? "Deleted files will appear here so Global Admins can restore them anytime."
                                : fileFilter === "shared"
                                ? "When colleagues share files with you, they will appear here."
                                : currentFolder
                                ? "Create a subfolder, excel sheet, word doc or upload files here."
                                : "Start by creating a folder, sheet, word document or upload files."}
                        </p>
                        {fileFilter !== "shared" && fileFilter !== "trash" && (
                            <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
                                <button
                                    onClick={() => setIsFolderModalOpen(true)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-white border border-gray-200 hover:bg-gray-50 shadow-2xs transition-all cursor-pointer"
                                >
                                    <FolderPlus className="w-4 h-4 text-[#2D79C7]" />
                                    <span>{currentFolder ? "+ New Subfolder" : "+ New Folder"}</span>
                                </button>
                                <button
                                    onClick={() => setCreateDocType("excel")}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 shadow-2xs transition-all cursor-pointer"
                                >
                                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                                    <span>+ New Sheet</span>
                                </button>
                                <button
                                    onClick={() => setIsUploadModalOpen(true)}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#2D79C7] hover:bg-[#1F5EA8] shadow-sm transition-all cursor-pointer"
                                >
                                    <UploadCloud className="w-4 h-4" />
                                    <span>Upload Files</span>
                                </button>
                            </div>
                        )}
                    </div>
                ) : view === "card" ? (
                    /* ── CARD GRID VIEW ── */
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                        {files.map((file) => {
                            const isImage = file.category === "image";
                            const isOwner = file.uploadedBy?._id?.toString() === currentUserId?.toString();
                            const sharedCount = (file.sharedWith || []).length;
                            const isSharedWithMe = !isOwner && sharedCount > 0;
                            const isSharedByMe = isOwner && sharedCount > 0;

                            const ext = (file.extension || "").toLowerCase();
                            const isDocOrSheet = ["xlsx", "xls", "csv", "doc", "docx"].includes(ext) || file.documentContent;

                            return (
                                <div
                                    key={file._id}
                                    className={`group overflow-hidden flex flex-col justify-between ${CARD_3D_ITEM}`}
                                >
                                    {/* Thumbnail / Preview Box */}
                                    <div
                                        onClick={() => handleOpenFile(file)}
                                        className="h-32 bg-slate-50 relative flex items-center justify-center cursor-pointer overflow-hidden border-b border-gray-100"
                                    >
                                        {isImage && file.url ? (
                                            <img
                                                src={file.url}
                                                alt={file.name}
                                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                                loading="lazy"
                                            />
                                        ) : (
                                            <div className="w-12 h-12 rounded-xl bg-white border border-gray-200/80 shadow-2xs flex items-center justify-center group-hover:scale-110 transition-transform">
                                                {getFileIcon(file)}
                                            </div>
                                        )}

                                        {/* Extension Badge */}
                                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-white/90 backdrop-blur-xs text-[10px] font-extrabold text-slate-700 shadow-2xs uppercase tracking-wider font-mono">
                                            {file.extension || file.category}
                                        </span>

                                        {/* Quick Open/Edit Hover Pill */}
                                        <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                            <span className="px-3 py-1 bg-white rounded-lg text-xs font-bold text-slate-800 shadow-md flex items-center gap-1.5">
                                                {isDocOrSheet ? (
                                                    <>
                                                        <Edit3 className="w-3.5 h-3.5 text-emerald-600" /> Open & Edit
                                                    </>
                                                ) : (
                                                    <>
                                                        <Eye className="w-3.5 h-3.5 text-[#2D79C7]" /> Preview
                                                    </>
                                                )}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Body Information */}
                                    <div className="p-3.5 flex flex-col gap-1.5 flex-1 justify-between">
                                        <div>
                                            <h4
                                                onClick={() => handleOpenFile(file)}
                                                title={file.name}
                                                className="text-xs font-bold text-slate-800 truncate leading-snug group-hover:text-[#2D79C7] transition-colors cursor-pointer"
                                            >
                                                {file.name}
                                            </h4>
                                            <div className="flex items-center justify-between text-[10.5px] font-semibold text-slate-400 mt-1">
                                                <span>{file.formattedSize || "0 B"}</span>
                                                <span className="truncate max-w-[90px]">{file.folder || "Home"}</span>
                                            </div>
                                        </div>

                                         {/* Sharing / Trash Status Label */}
                                        {fileFilter === "trash" ? (
                                            <div className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-md truncate flex items-center gap-1">
                                                <Trash2 className="w-2.5 h-2.5 shrink-0" />
                                                <span className="truncate">
                                                    Deleted by {file.trashedBy?.fullName || file.uploadedBy?.fullName || "User"}
                                                </span>
                                            </div>
                                        ) : isSharedWithMe ? (
                                            <div className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md truncate flex items-center gap-1">
                                                <Users className="w-2.5 h-2.5 shrink-0" />
                                                <span className="truncate">
                                                    Shared by {file.uploadedBy?.fullName || "Colleague"}
                                                </span>
                                            </div>
                                        ) : isSharedByMe ? (
                                            <div className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md truncate flex items-center gap-1">
                                                <Share2 className="w-2.5 h-2.5 shrink-0" />
                                                <span className="truncate">
                                                    Shared with {sharedCount === 1 ? (file.sharedWith[0]?.user?.fullName || "1 person") : `${sharedCount} people`}
                                                </span>
                                            </div>
                                        ) : null}

                                        {/* Action Bar */}
                                        <div className="flex items-center justify-between pt-2 border-t border-gray-100 mt-1">
                                            <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-md border uppercase tracking-wider ${categoryBadge(file.category)}`}>
                                                {file.category}
                                            </span>

                                            {fileFilter === "trash" ? (
                                                <div className="flex items-center gap-1">
                                                    <button
                                                        onClick={() => handleRestoreFile(file)}
                                                        title="Restore File"
                                                        className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors cursor-pointer"
                                                    >
                                                        <RotateCcw className="w-3 h-3" />
                                                        <span>Restore</span>
                                                    </button>
                                                    <button
                                                        onClick={() => setDeleteTargetFile(file)}
                                                        title="Delete Forever"
                                                        className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            ) : (
                                            <div className="flex items-center gap-1">
                                                {/* Share button */}
                                                <button
                                                    onClick={() => setShareTargetFile(file)}
                                                    title="Share with Colleagues"
                                                    className="p-1.5 text-blue-500 hover:text-blue-700 hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                                                >
                                                    <Share2 className="w-3.5 h-3.5" />
                                                </button>

                                                <button
                                                    onClick={() => handleCopyLink(file.url)}
                                                    title="Copy Shareable Link"
                                                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-gray-100 rounded-md transition-colors cursor-pointer"
                                                >
                                                    <Link2 className="w-3.5 h-3.5" />
                                                </button>

                                                <button
                                                    onClick={() => handleDownload(file)}
                                                    title="Download File"
                                                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-gray-100 rounded-md transition-colors cursor-pointer"
                                                >
                                                    <Download className="w-3.5 h-3.5" />
                                                </button>

                                                {/* Rename only if owner or admin */}
                                                {(isOwner || isGlobalAdmin) && (
                                                    <button
                                                        onClick={() => handleOpenRenameFile(file)}
                                                        title="Rename File"
                                                        className="p-1.5 text-slate-400 hover:text-[#2D79C7] hover:bg-blue-50 rounded-md transition-colors cursor-pointer"
                                                    >
                                                        <Edit3 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}

                                                {/* Delete only if owner or admin */}
                                                {(isOwner || isGlobalAdmin) && (
                                                    <button
                                                        onClick={() => setDeleteTargetFile(file)}
                                                        title="Move to Trash"
                                                        className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                )}
                                            </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    /* ── LIST / TABLE VIEW ── */
                    <div className={`overflow-hidden ${CARD_3D}`}>
                        <div className="overflow-x-auto">
                            <table className="w-full whitespace-nowrap text-left">
                                <thead className="bg-gray-50/75 border-b border-gray-150 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                    <tr>
                                        <th className="py-3 px-4">Name</th>
                                        <th className="py-3 px-4">Folder</th>
                                        <th className="py-3 px-4">Sharing Status</th>
                                        <th className="py-3 px-4">Size</th>
                                        <th className="py-3 px-4">Uploaded By</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 text-xs font-semibold text-slate-700">
                                    {files.map((file) => {
                                        const isOwner = file.uploadedBy?._id?.toString() === currentUserId?.toString();
                                        const sharedCount = (file.sharedWith || []).length;
                                        const isSharedWithMe = !isOwner && sharedCount > 0;
                                        const isSharedByMe = isOwner && sharedCount > 0;
                                        const ext = (file.extension || "").toLowerCase();
                                        const isDocOrSheet = ["xlsx", "xls", "csv", "doc", "docx"].includes(ext) || file.documentContent;

                                        return (
                                            <tr key={file._id} className="hover:bg-slate-50/70 transition-colors">
                                                <td className="py-3 px-4 flex items-center gap-3">
                                                    <div className="w-8 h-8 rounded-lg bg-gray-50 border border-gray-200 flex items-center justify-center shrink-0">
                                                        {getFileIcon(file)}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <p
                                                            onClick={() => handleOpenFile(file)}
                                                            className="font-bold text-slate-800 hover:text-[#2D79C7] cursor-pointer truncate max-w-xs"
                                                        >
                                                            {file.name}
                                                        </p>
                                                        <p className="text-[10px] text-slate-400 font-mono truncate max-w-xs">
                                                            {file.originalName}
                                                        </p>
                                                    </div>
                                                </td>
                                                <td className="py-3 px-4 text-slate-600 font-bold">{file.folder || "Home"}</td>
                                                <td className="py-3 px-4">
                                                    {isSharedWithMe ? (
                                                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                                                            <Users className="w-2.5 h-2.5" />
                                                            Shared by {file.uploadedBy?.fullName || "Colleague"}
                                                        </span>
                                                    ) : isSharedByMe ? (
                                                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                                                            <Share2 className="w-2.5 h-2.5" />
                                                            Shared with {sharedCount === 1 ? (file.sharedWith[0]?.user?.fullName || "1 person") : `${sharedCount} people`}
                                                        </span>
                                                    ) : (
                                                        <span className="text-[10px] text-slate-400 font-medium">Private (Only You)</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 text-slate-500 font-mono">{file.formattedSize || "0 B"}</td>
                                                <td className="py-3 px-4 text-slate-500">
                                                    {file.uploadedBy?.fullName || "Admin"}
                                                </td>
                                                <td className="py-3 px-4 text-right">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        {fileFilter === "trash" ? (
                                                            <>
                                                                <button
                                                                    onClick={() => handleRestoreFile(file)}
                                                                    title="Restore File"
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                                                                >
                                                                    <RotateCcw className="w-3.5 h-3.5" />
                                                                    <span>Restore</span>
                                                                </button>
                                                                <button
                                                                    onClick={() => setDeleteTargetFile(file)}
                                                                    title="Delete Forever"
                                                                    className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                                                >
                                                                    <Trash2 className="w-4 h-4" />
                                                                </button>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <button
                                                                    onClick={() => handleOpenFile(file)}
                                                                    title={isDocOrSheet ? "Open & Edit" : "Preview"}
                                                                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
                                                                >
                                                                    {isDocOrSheet ? <Edit3 className="w-4 h-4 text-emerald-600" /> : <Eye className="w-4 h-4" />}
                                                                </button>
                                                                <button
                                                                    onClick={() => setShareTargetFile(file)}
                                                                    title="Share"
                                                                    className="p-1.5 text-blue-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                                                >
                                                                    <Share2 className="w-4 h-4" />
                                                                </button>
                                                                <button
                                                                    onClick={() => handleCopyLink(file.url)}
                                                                    title="Copy Link"
                                                                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
                                                                >
                                                                    <Link2 className="w-4 h-4" />
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDownload(file)}
                                                                    title="Download"
                                                                    className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
                                                                >
                                                                    <Download className="w-4 h-4" />
                                                                </button>
                                                                {(isOwner || isGlobalAdmin) && (
                                                                    <button
                                                                        onClick={() => handleOpenRenameFile(file)}
                                                                        title="Rename"
                                                                        className="p-1.5 text-slate-400 hover:text-[#2D79C7] hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                                                                    >
                                                                        <Edit3 className="w-4 h-4" />
                                                                    </button>
                                                                )}
                                                                {(isOwner || isGlobalAdmin) && (
                                                                    <button
                                                                        onClick={() => setDeleteTargetFile(file)}
                                                                        title="Move to Trash"
                                                                        className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                                                    >
                                                                        <Trash2 className="w-4 h-4" />
                                                                    </button>
                                                                )}
                                                            </>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* ── UPLOAD MODAL ── */}
            {isUploadModalOpen && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fadeIn">
                    <div className="bg-white border border-gray-150 rounded-[22px] shadow-2xl w-full max-w-lg overflow-hidden text-left transform transition-all">
                        {/* Header */}
                        <div className="px-6 py-4.5 border-b border-gray-150 flex items-center justify-between">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-blue-50 text-[#2D79C7] flex items-center justify-center">
                                    <UploadCloud className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="text-base font-black text-slate-800">Upload Files</h3>
                                    <p className="text-[11px] font-semibold text-slate-400">
                                        Destination: <span className="text-[#2D79C7] font-bold">{currentFolder ? currentFolder.name : "Home / Root"}</span>
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => {
                                    setIsUploadModalOpen(false);
                                    setUploadQueue([]);
                                }}
                                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-gray-100 cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        {/* Body */}
                        <div className="p-6 space-y-4">
                            <div
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={handleDrop}
                                onClick={() => fileInputRef.current?.click()}
                                className="border-2 border-dashed border-gray-200 hover:border-[#2D79C7] bg-slate-50/60 hover:bg-blue-50/20 rounded-[16px] p-6 text-center cursor-pointer transition-all duration-200"
                            >
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    multiple
                                    onChange={handleFilesSelected}
                                    className="hidden"
                                />
                                <div className="w-12 h-12 rounded-2xl bg-white border border-gray-200 shadow-2xs flex items-center justify-center mx-auto mb-3 text-[#2D79C7]">
                                    <UploadCloud className="w-6 h-6" />
                                </div>
                                <p className="text-xs font-black text-slate-800">
                                    Click to browse or drag and drop files here
                                </p>
                                <p className="text-[11px] font-semibold text-slate-400 mt-1">
                                    Images, PDFs, Word, Excel, Videos, Audio, ZIP (Max 50MB per file)
                                </p>
                            </div>

                            {uploadQueue.length > 0 && (
                                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                    <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                        Selected Files ({uploadQueue.length}):
                                    </p>
                                    {uploadQueue.map((file, idx) => (
                                        <div
                                            key={idx}
                                            className="flex items-center justify-between p-2 rounded-lg bg-gray-50 border border-gray-150 text-xs font-semibold text-slate-700"
                                        >
                                            <span className="truncate max-w-[280px]">{file.name}</span>
                                            <span className="text-[10px] text-slate-400 font-mono">
                                                {(file.size / (1024 * 1024)).toFixed(2)} MB
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {uploading && (
                                <div className="space-y-1.5">
                                    <div className="flex justify-between text-xs font-bold text-[#2D79C7]">
                                        <span>Uploading to Cloud...</span>
                                        <span>{uploadProgress}%</span>
                                    </div>
                                    <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                                        <div
                                            className="bg-[#2D79C7] h-full rounded-full transition-all duration-300"
                                            style={{ width: `${uploadProgress}%` }}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Footer */}
                        <div className="px-6 py-4 border-t border-gray-150 bg-gray-50/50 flex items-center justify-end gap-3">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsUploadModalOpen(false);
                                    setUploadQueue([]);
                                }}
                                disabled={uploading}
                                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-gray-100 transition-all cursor-pointer disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleUploadSubmit}
                                disabled={uploading || uploadQueue.length === 0}
                                className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-[#2D79C7] hover:bg-[#1F5EA8] shadow-sm shadow-[#2D79C7]/30 transition-all cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {uploading ? (
                                    <>
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        <span>Uploading...</span>
                                    </>
                                ) : (
                                    <>
                                        <UploadCloud className="w-3.5 h-3.5" />
                                        <span>Upload {uploadQueue.length > 0 ? `(${uploadQueue.length})` : ""}</span>
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── CREATE FOLDER MODAL ── */}
            {isFolderModalOpen && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fadeIn">
                    <div className="bg-white border border-gray-150 rounded-[22px] shadow-2xl w-full max-w-sm overflow-hidden text-left transform transition-all">
                        <div className="px-6 py-4.5 border-b border-gray-150 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black text-slate-800">
                                    {currentFolder ? "Create New Subfolder" : "Create New Folder"}
                                </h3>
                                <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                                    Location: <span className="text-[#2D79C7] font-bold">{currentFolder ? currentFolder.name : "Home / Root"}</span>
                                </p>
                            </div>
                            <button
                                onClick={() => setIsFolderModalOpen(false)}
                                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-gray-100 cursor-pointer"
                            >
                                <X className="w-5 h-5" />
                            </button>
                        </div>

                        <form onSubmit={handleCreateFolder} className="p-6 space-y-4">
                            <div>
                                <label className="text-xs font-bold text-slate-700 block mb-1.5">
                                    Folder Name
                                </label>
                                <input
                                    type="text"
                                    value={newFolderName}
                                    onChange={(e) => setNewFolderName(e.target.value)}
                                    placeholder={currentFolder ? `e.g. Subfolder in ${currentFolder.name}...` : "e.g. Marketing, Projects 2026..."}
                                    className="w-full bg-gray-50 border border-gray-200 px-3.5 py-2.5 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-[#2D79C7] focus:bg-white transition-all shadow-inner"
                                    autoFocus
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2.5 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setIsFolderModalOpen(false)}
                                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-gray-100 cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-[#2D79C7] hover:bg-[#1F5EA8] shadow-sm transition-all cursor-pointer"
                                >
                                    Create Folder
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ── CREATE IN-APP DOCUMENT MODAL (EXCEL / WORD) ── */}
            <CreateDocModal
                isOpen={!!createDocType}
                type={createDocType}
                folderId={currentFolder?._id}
                folderName={currentFolder?.name}
                onClose={() => setCreateDocType(null)}
                onCreated={handleDocCreated}
            />

            {/* ── SPREADSHEET EDITOR MODAL (EXCEL) ── */}
            <SpreadsheetEditorModal
                isOpen={!!spreadsheetFile}
                file={spreadsheetFile}
                onClose={() => setSpreadsheetFile(null)}
                onSaveSuccess={() => fetchData()}
            />

            {/* ── WORD DOCUMENT EDITOR MODAL ── */}
            <WordEditorModal
                isOpen={!!wordDocFile}
                file={wordDocFile}
                onClose={() => setWordDocFile(null)}
                onSaveSuccess={() => fetchData()}
            />

            {/* ── SHARE FILE MODAL ── */}
            <ShareFileModal
                isOpen={!!shareTargetFile}
                file={shareTargetFile}
                onClose={() => setShareTargetFile(null)}
                onShareSuccess={() => fetchData()}
            />

            {/* ── PREVIEW MODAL (FOR IMAGES, PDFS, VIDEOS, AUDIO) ── */}
            {previewFile && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fadeIn">
                    <div className="bg-white rounded-[22px] border border-gray-150 shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[85vh]">
                        {/* Header */}
                        <div className="px-6 py-4 border-b border-gray-150 flex items-center justify-between bg-white shrink-0">
                            <div className="min-w-0 pr-4">
                                <h3 className="text-sm font-black text-slate-800 truncate">{previewFile.name}</h3>
                                <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
                                    {previewFile.formattedSize} • {previewFile.folder || "Home"} • Uploaded by {previewFile.uploadedBy?.fullName || "Colleague"}
                                </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    onClick={() => handleCopyLink(previewFile.url)}
                                    className="p-2 border border-gray-200 hover:bg-gray-100 text-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                    title="Copy Link"
                                >
                                    <Link2 className="w-3.5 h-3.5" />
                                    <span>Copy</span>
                                </button>
                                <button
                                    onClick={() => handleDownload(previewFile)}
                                    className="p-2 bg-[#2D79C7] hover:bg-[#1F5EA8] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm shadow-[#2D79C7]/20"
                                    title="Download"
                                >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Download</span>
                                </button>
                                <button
                                    onClick={() => setPreviewFile(null)}
                                    className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-gray-100 cursor-pointer ml-1"
                                >
                                    <X className="w-5 h-5" />
                                </button>
                            </div>
                        </div>

                        {/* Viewer Body */}
                        <div className="p-6 overflow-auto flex items-center justify-center bg-slate-50 min-h-[300px]">
                            {previewFile.category === "image" ? (
                                <img
                                    src={previewFile.url}
                                    alt={previewFile.name}
                                    className="max-h-[65vh] max-w-full rounded-lg object-contain shadow-md"
                                />
                            ) : previewFile.category === "video" ? (
                                <video
                                    src={previewFile.url}
                                    controls
                                    className="max-h-[65vh] max-w-full rounded-lg shadow-md"
                                />
                            ) : previewFile.category === "audio" ? (
                                <audio src={previewFile.url} controls className="w-full max-w-md" />
                            ) : (previewFile.extension === "pdf" || previewFile.mimeType?.includes("pdf")) ? (
                                <iframe
                                    src={previewFile.url}
                                    title={previewFile.name}
                                    className="w-full h-[65vh] rounded-lg border border-gray-200 bg-white"
                                />
                            ) : (
                                <div className="text-center p-8 bg-white rounded-2xl border border-gray-200 max-w-sm">
                                    <div className="w-16 h-16 rounded-2xl bg-blue-50 text-[#2D79C7] flex items-center justify-center mx-auto mb-3">
                                        {getFileIcon(previewFile)}
                                    </div>
                                    <h4 className="text-sm font-black text-slate-800">{previewFile.name}</h4>
                                    <p className="text-xs text-slate-400 mt-1 font-mono">{previewFile.originalName}</p>
                                    <p className="text-[11px] text-slate-500 mt-3 font-semibold">
                                        Direct in-browser preview is not available for this file type. Click below to download or view.
                                    </p>
                                    <button
                                        onClick={() => handleDownload(previewFile)}
                                        className="mt-4 px-4 py-2 bg-[#2D79C7] text-white text-xs font-bold rounded-xl shadow-sm hover:bg-[#1F5EA8] transition-all cursor-pointer inline-flex items-center gap-1.5"
                                    >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                        <span>Download / Open File</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ── DELETE FILE CONFIRMATION DIALOG ── */}
            <ConfirmDialog
                isOpen={!!deleteTargetFile}
                onClose={() => setDeleteTargetFile(null)}
                onConfirm={handleDeleteConfirm}
                title={fileFilter === "trash" ? "Delete File Permanently?" : "Move File to Trash?"}
                message={
                    fileFilter === "trash"
                        ? `Are you sure you want to permanently delete "${deleteTargetFile?.name}"? This cannot be undone and the file will be removed from storage.`
                        : `Are you sure you want to move "${deleteTargetFile?.name}" to Trash? Global Admins can restore it from the Trash tab.`
                }
                confirmText={deleting ? "Deleting..." : (fileFilter === "trash" ? "Delete Forever" : "Move to Trash")}
                cancelText="Cancel"
                isDestructive={true}
            />

            {/* ── RENAME MODAL (FOLDER & FILE WITH LOCKED EXTENSION) ── */}
            {renameTarget && (
                <div 
                    className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fadeIn select-none"
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setRenameTarget(null);
                    }}
                >
                    <div 
                        className="bg-white rounded-2xl border border-gray-150 shadow-2xl w-full max-w-md overflow-hidden p-6 animate-scaleUp"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-4">
                            <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#2D79C7] flex items-center justify-center">
                                    {renameTarget.type === "folder" ? <Folder className="w-4 h-4 fill-blue-100" /> : <File className="w-4 h-4" />}
                                </div>
                                <h3 className="text-sm font-black text-slate-800">
                                    {renameTarget.type === "folder" ? "Rename Folder" : "Rename File"}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setRenameTarget(null)}
                                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-gray-100 cursor-pointer"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <form onSubmit={handleRenameSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                                    {renameTarget.type === "folder" ? "Folder Name" : "File Name"}
                                </label>
                                {renameTarget.type === "folder" ? (
                                    <input
                                        type="text"
                                        value={renameValue}
                                        onChange={(e) => setRenameValue(e.target.value)}
                                        placeholder="Enter folder name..."
                                        autoFocus
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-gray-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:border-[#2D79C7] focus:ring-2 focus:ring-[#2D79C7]/20 transition-all"
                                    />
                                ) : (
                                    <div className="flex items-center bg-slate-50 border border-gray-200 rounded-xl overflow-hidden focus-within:border-[#2D79C7] focus-within:ring-2 focus-within:ring-[#2D79C7]/20 transition-all">
                                        <input
                                            type="text"
                                            value={renameValue}
                                            onChange={(e) => setRenameValue(e.target.value)}
                                            placeholder="Enter file name..."
                                            autoFocus
                                            className="flex-1 px-3.5 py-2.5 bg-transparent text-xs font-bold text-slate-800 focus:outline-none"
                                        />
                                        {renameTarget.extension && (
                                            <span 
                                                title="Extension cannot be changed"
                                                className="px-3 py-2.5 text-xs font-mono font-black text-slate-500 bg-slate-200/80 border-l border-gray-200 select-none shrink-0"
                                            >
                                                {renameTarget.extension}
                                            </span>
                                        )}
                                    </div>
                                )}
                                {renameTarget.type === "file" && (
                                    <p className="text-[11px] text-slate-400 mt-1.5 font-medium">
                                        File extension ({renameTarget.extension || "none"}) is locked to prevent file corruption.
                                    </p>
                                )}
                            </div>

                            <div className="flex items-center justify-end gap-2.5 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setRenameTarget(null)}
                                    className="px-4 py-2 text-xs font-bold text-slate-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isRenaming || !renameValue.trim()}
                                    className="px-5 py-2 text-xs font-bold text-white bg-[#2D79C7] hover:bg-[#1F5EA8] disabled:opacity-50 rounded-xl transition-all cursor-pointer shadow-sm"
                                >
                                    {isRenaming ? "Saving..." : "Save Changes"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ── FOLDER CONTAINS MEDIA WARNING POPUP MODAL ── */}
            {folderContainsMediaAlert && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fadeIn select-none">
                    <div className="bg-white rounded-[22px] border border-gray-150 shadow-2xl w-full max-w-sm overflow-hidden p-6 text-center animate-scaleUp">
                        <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto mb-3.5 shadow-2xs">
                            <AlertTriangle className="w-6 h-6" />
                        </div>
                        <h3 className="text-base font-black text-slate-800">
                            Cannot Delete Folder
                        </h3>
                        <p className="text-xs font-semibold text-slate-600 mt-2 px-2 leading-relaxed">
                            This folder contains some media, first delete them.
                        </p>
                        <p className="text-[11px] font-medium text-slate-400 mt-1">
                            Folder "{folderContainsMediaAlert.name}" contains {folderContainsMediaAlert.count} file(s) or subfolders with files.
                        </p>
                        <div className="mt-5">
                            <button
                                type="button"
                                onClick={() => setFolderContainsMediaAlert(null)}
                                className="w-full py-2.5 px-4 bg-[#2D79C7] hover:bg-[#1F5EA8] text-white text-xs font-bold rounded-xl shadow-sm transition-all cursor-pointer"
                            >
                                Got it
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── DELETE FOLDER CONFIRM DIALOG ── */}
            <ConfirmDialog
                isOpen={!!deleteTargetFolder}
                onClose={() => setDeleteTargetFolder(null)}
                onConfirm={handleConfirmDeleteFolder}
                title="Delete Folder?"
                message={`Are you sure you want to delete the folder "${deleteTargetFolder?.name}"? This action cannot be undone.`}
                confirmText={deletingFolder ? "Deleting..." : "Delete Folder"}
                cancelText="Cancel"
                isDestructive={true}
            />
        </div>
    );
};

export default FileManager;
