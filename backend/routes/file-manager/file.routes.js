import express from "express";
import { isAuthenticated } from "../../middlewares/auth.middleware.js";
import { uploadFileManager } from "../../middlewares/upload.middleware.js";
import {
    uploadFiles,
    getFiles,
    getFolders,
    createFolder,
    renameFolder,
    deleteFolder,
    updateFile,
    deleteFile,
    getTrashedFiles,
    restoreFile,
    permanentDeleteFile,
    getTodayNewFilesCount,
    getWordDocumentContent,
    getStorageStats,
    shareFile,
    createDocument,
    updateDocumentContent,
    getShareableEmployees
} from "../../controllers/file-manager/file.controller.js";

const router = express.Router();

// Middleware: Check if user has fileManager access
const canAccessFileManager = (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ success: false, message: "Unauthorized. Please log in." });
    }
    const role = (req.user.role || "").toLowerCase();
    const email = (req.user.email || "").toLowerCase();
    const globalAdmins = ["rishabhloomba860@gmail.com", "esha@ideafueled.com", "prashant.kumar@ideafueled.com", "prashant@ideafueled.com", "puneet@ideafueled.com"];

    if (["global_admin", "admin", "management"].includes(role) || globalAdmins.includes(email)) {
        return next();
    }
    if (req.user.permissions?.fileManager === false) {
        return res.status(403).json({
            success: false,
            message: "Access denied. You do not have permission to access File Manager."
        });
    }
    next();
};

router.use(isAuthenticated, canAccessFileManager);

// Routes
router.post("/upload", uploadFileManager.array("files", 20), uploadFiles);
router.post("/create-document", createDocument);
router.put("/:id/content", updateDocumentContent);
router.get("/:id/word-content", getWordDocumentContent);
router.post("/:id/share", shareFile);
router.get("/employees", getShareableEmployees);
router.get("/today-count", getTodayNewFilesCount);
router.get("/trash", getTrashedFiles);
router.post("/:id/restore", restoreFile);
router.delete("/:id/permanent", permanentDeleteFile);
router.get("/", getFiles);
router.get("/folders", getFolders);
router.post("/folders", createFolder);
router.put("/folders/:nameOrId", renameFolder);
router.delete("/folders/:nameOrId", deleteFolder);
router.get("/stats", getStorageStats);
router.put("/:id", updateFile);
router.delete("/:id", deleteFile);

export default router;
