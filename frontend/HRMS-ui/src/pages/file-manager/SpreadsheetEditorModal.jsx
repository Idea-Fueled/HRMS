import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
import {
    FileSpreadsheet, Plus, Trash2, Download, Save, X, Loader2,
    Bold, Italic, Underline, AlignLeft, AlignCenter, AlignRight,
    Undo2, Redo2, Columns, Rows, ArrowUpAZ, ArrowDownZA,
    Search, Palette, PaintBucket, Copy, Snowflake, Eraser,
    IndianRupee, Percent, Hash, Check, MoreHorizontal,
    Filter, ChevronDown
} from "lucide-react";
import { toast } from "sonner";
import { updateDocumentContent } from "../../services/file.service";

const DEFAULT_ROWS = 30;
const DEFAULT_COLS = 14;
const DEFAULT_COL_WIDTH = 130;

const TEXT_COLORS = [
    "#0F172A", "#475569", "#DC2626", "#EA580C", "#D97706",
    "#16A34A", "#0D9488", "#2563EB", "#4F46E5", "#9333EA", "#DB2777", "#FFFFFF"
];

const FILL_COLORS = [
    "", "#F8FAFC", "#F1F5F9", "#FEE2E2", "#FFEDD5", "#FEF3C7",
    "#DCFCE7", "#CCFBF1", "#DBEAFE", "#E0E7FF", "#F3E8FF", "#FCE7F3",
    "#1E293B", "#2D79C7", "#059669"
];

const FONT_SIZES = [11, 12, 13, 14, 16, 18, 20];

// Column index <-> Excel letter helpers (0 -> A, 26 -> AA)
const getColLetter = (index) => {
    let letter = "";
    let temp = index;
    while (temp >= 0) {
        letter = String.fromCharCode((temp % 26) + 65) + letter;
        temp = Math.floor(temp / 26) - 1;
    }
    return letter;
};

const colLetterToIndex = (letters) => {
    let idx = 0;
    const up = letters.toUpperCase();
    for (let i = 0; i < up.length; i++) {
        idx = idx * 26 + (up.charCodeAt(i) - 64);
    }
    return idx - 1;
};

const createEmptyGrid = (rows = DEFAULT_ROWS, cols = DEFAULT_COLS) =>
    Array.from({ length: rows }, () => Array.from({ length: cols }, () => ""));

const padGrid = (rawData, minRows = DEFAULT_ROWS, minCols = DEFAULT_COLS) => {
    const src = Array.isArray(rawData) ? rawData : [];
    const maxCols = Math.max(minCols, ...src.map((r) => (Array.isArray(r) ? r.length : 0)));
    const totalRows = Math.max(minRows, src.length);
    return Array.from({ length: totalRows }, (_, r) => {
        const row = Array.isArray(src[r]) ? src[r] : [];
        return Array.from({ length: maxCols }, (_, c) => (row[c] !== undefined && row[c] !== null ? String(row[c]) : ""));
    });
};

const createBlankSheet = (id, name, initialData = null) => ({
    id,
    name,
    data: initialData ? padGrid(initialData) : createEmptyGrid(DEFAULT_ROWS, DEFAULT_COLS),
    styles: {},
    colWidths: {},
    freezeHeader: true
});

// Safe Excel Formula Evaluator (=SUM, =AVERAGE, =MIN, =MAX, =COUNT, =COUNTA, arithmetic)
const evaluateFormula = (rawVal, grid, depth = 0) => {
    if (typeof rawVal !== "string" || !rawVal.startsWith("=")) return rawVal;
    if (depth > 8) return "#REF!";

    try {
        const expr = rawVal.slice(1).trim();
        if (!expr) return "";

        const getCellNum = (r, c) => {
            if (r < 0 || c < 0 || r >= grid.length || c >= (grid[r]?.length || 0)) return 0;
            const v = evaluateFormula(grid[r][c], grid, depth + 1);
            const cleaned = String(v ?? "").replace(/[₹$,%\s]/g, "");
            const num = Number(cleaned);
            return Number.isFinite(num) ? num : 0;
        };

        const getRangeValues = (refStart, refEnd) => {
            const m1 = refStart.match(/^([A-Z]+)(\d+)$/i);
            const m2 = refEnd.match(/^([A-Z]+)(\d+)$/i);
            if (!m1 || !m2) return [];
            const c1 = colLetterToIndex(m1[1]);
            const r1 = parseInt(m1[2], 10) - 1;
            const c2 = colLetterToIndex(m2[1]);
            const r2 = parseInt(m2[2], 10) - 1;
            const vals = [];
            for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
                for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
                    if (r >= 0 && c >= 0 && r < grid.length && c < (grid[r]?.length || 0)) {
                        vals.push(evaluateFormula(grid[r][c], grid, depth + 1));
                    }
                }
            }
            return vals;
        };

        const toNumbers = (vals) =>
            vals
                .map((v) => String(v ?? "").replace(/[₹$,%\s]/g, ""))
                .filter((s) => s !== "" && Number.isFinite(Number(s)))
                .map(Number);

        // Replace aggregate functions: SUM(A1:A10), AVERAGE(...), MIN(...), MAX(...), COUNT(...), COUNTA(...)
        let parsed = expr.replace(
            /\b(SUM|AVERAGE|AVG|MIN|MAX|COUNT|COUNTA)\s*\(([^)]+)\)/gi,
            (_, fn, argsStr) => {
                const fnUp = fn.toUpperCase();
                const parts = argsStr.split(",").map((s) => s.trim()).filter(Boolean);
                let collected = [];
                for (const p of parts) {
                    if (p.includes(":")) {
                        const [s, e] = p.split(":").map((x) => x.trim());
                        collected.push(...getRangeValues(s, e));
                    } else if (/^[A-Z]+\d+$/i.test(p)) {
                        const m = p.match(/^([A-Z]+)(\d+)$/i);
                        const r = parseInt(m[2], 10) - 1;
                        const c = colLetterToIndex(m[1]);
                        if (r >= 0 && c >= 0 && r < grid.length) {
                            collected.push(evaluateFormula(grid[r][c], grid, depth + 1));
                        }
                    } else {
                        collected.push(p);
                    }
                }

                if (fnUp === "COUNTA") {
                    return String(collected.filter((v) => String(v ?? "").trim() !== "").length);
                }
                const nums = toNumbers(collected);
                if (fnUp === "COUNT") return String(nums.length);
                if (nums.length === 0) return "0";
                if (fnUp === "SUM") return String(nums.reduce((a, b) => a + b, 0));
                if (fnUp === "AVERAGE" || fnUp === "AVG") return String(nums.reduce((a, b) => a + b, 0) / nums.length);
                if (fnUp === "MIN") return String(Math.min(...nums));
                if (fnUp === "MAX") return String(Math.max(...nums));
                return "0";
            }
        );

        // Replace individual cell references (e.g. A1, B12)
        parsed = parsed.replace(/\b([A-Z]+)(\d+)\b/gi, (_, colStr, rowStr) => {
            const c = colLetterToIndex(colStr);
            const r = parseInt(rowStr, 10) - 1;
            return String(getCellNum(r, c));
        });

        // Allow strictly safe arithmetic characters only
        if (!/^[\d+\-*/().\s]+$/.test(parsed)) {
            return "#ERR!";
        }
        // eslint-disable-next-line no-new-func
        const result = Function(`"use strict"; return (${parsed});`)();
        if (typeof result === "number" && Number.isFinite(result)) {
            return Number.isInteger(result) ? String(result) : String(Number(result.toFixed(2)));
        }
        return "#ERR!";
    } catch {
        return "#ERR!";
    }
};

const formatDisplayValue = (val, fmt) => {
    if (val === "" || val === null || val === undefined) return "";
    if (!fmt || fmt === "general") return String(val);
    const cleaned = String(val).replace(/[₹$,%\s]/g, "");
    const num = Number(cleaned);
    if (!Number.isFinite(num) || cleaned === "") return String(val);
    if (fmt === "currency") {
        return `₹${num.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
    }
    if (fmt === "percent") {
        return `${num.toFixed(1)}%`;
    }
    if (fmt === "number") {
        return num.toLocaleString("en-IN", { maximumFractionDigits: 2 });
    }
    return String(val);
};

const SpreadsheetEditorModal = ({ file, isOpen, onClose, onSaveSuccess }) => {
    const [sheets, setSheets] = useState([createBlankSheet("sheet-1", "Sheet1")]);
    const [activeSheetId, setActiveSheetId] = useState("sheet-1");
    const [activeCell, setActiveCell] = useState({ r: 0, c: 0 });
    const [editingCell, setEditingCell] = useState(null);
    const [saving, setSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

    // Undo/Redo stacks
    const [history, setHistory] = useState([]);
    const [redoStack, setRedoStack] = useState([]);

    // Toolbar popovers & UI state
    const [showTextColor, setShowTextColor] = useState(false);
    const [showFillColor, setShowFillColor] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [showSearch, setShowSearch] = useState(false);
    const [renamingSheetId, setRenamingSheetId] = useState(null);
    const [renameDraft, setRenameDraft] = useState("");
    const [sheetMenuId, setSheetMenuId] = useState(null);

    // Excel Auto-Filter state
    const [filterEnabled, setFilterEnabled] = useState(false);
    const [columnFilters, setColumnFilters] = useState({}); // { [colIdx]: string[] }
    const [openFilterCol, setOpenFilterCol] = useState(null);
    const [filterSearch, setFilterSearch] = useState("");
    const [filterDraft, setFilterDraft] = useState(new Set());

    // Column resize state
    const resizingRef = useRef(null);
    const cellInputRefs = useRef({});
    const toolbarRef = useRef(null);

    // Initialize workbook from file.documentContent, or fallback to fetching & parsing file.url for uploaded Excel/CSV files
    useEffect(() => {
        if (!isOpen || !file) return;
        let cancelled = false;

        const resetEditorUi = () => {
            setActiveCell({ r: 0, c: 0 });
            setEditingCell(null);
            setHistory([]);
            setRedoStack([]);
            setHasUnsavedChanges(false);
            setSearchQuery("");
            setShowSearch(false);
            setFilterEnabled(false);
            setColumnFilters({});
            setOpenFilterCol(null);
        };

        const content = file.documentContent;
        if (content && typeof content === "object" && !Array.isArray(content) && Array.isArray(content.sheets) && content.sheets.length > 0) {
            const loaded = content.sheets.map((s, idx) => ({
                id: s.id || `sheet-${idx + 1}`,
                name: s.name || `Sheet${idx + 1}`,
                data: padGrid(s.data),
                styles: s.styles && typeof s.styles === "object" ? { ...s.styles } : {},
                colWidths: s.colWidths && typeof s.colWidths === "object" ? { ...s.colWidths } : {},
                freezeHeader: s.freezeHeader !== undefined ? Boolean(s.freezeHeader) : true
            }));
            setSheets(loaded);
            setActiveSheetId(content.activeSheetId && loaded.some(s => s.id === content.activeSheetId) ? content.activeSheetId : loaded[0].id);
            resetEditorUi();
            return;
        }

        if (Array.isArray(content) && content.length > 0) {
            setSheets([createBlankSheet("sheet-1", "Sheet1", content)]);
            setActiveSheetId("sheet-1");
            resetEditorUi();
            return;
        }

        if (file.url) {
            (async () => {
                try {
                    const resp = await fetch(file.url);
                    if (!resp.ok) throw new Error("Failed to fetch spreadsheet file");
                    const buf = await resp.arrayBuffer();
                    if (cancelled) return;
                    const wb = XLSX.read(buf, { type: "array" });
                    const parsedSheets = (wb.SheetNames || []).map((sheetName, idx) => {
                        const ws = wb.Sheets[sheetName];
                        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
                        return createBlankSheet(`sheet-${idx + 1}`, sheetName || `Sheet${idx + 1}`, rows.length > 0 ? rows : [[""]]);
                    });
                    if (parsedSheets.length > 0) {
                        setSheets(parsedSheets);
                        setActiveSheetId(parsedSheets[0].id);
                        resetEditorUi();
                        return;
                    }
                } catch (err) {
                    console.warn("Could not parse remote spreadsheet:", err);
                }
                if (!cancelled) {
                    setSheets([createBlankSheet("sheet-1", "Sheet1")]);
                    setActiveSheetId("sheet-1");
                    resetEditorUi();
                }
            })();
        } else {
            setSheets([createBlankSheet("sheet-1", "Sheet1")]);
            setActiveSheetId("sheet-1");
            resetEditorUi();
        }

        return () => {
            cancelled = true;
        };
    }, [isOpen, file]);

    // Lock body scroll when full-screen editor is open
    useEffect(() => {
        if (!isOpen) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [isOpen]);

    // Close color/sheet/filter popovers on outside click
    useEffect(() => {
        const handleOutside = (e) => {
            if (toolbarRef.current && !toolbarRef.current.contains(e.target)) {
                setShowTextColor(false);
                setShowFillColor(false);
            }
            if (!e.target.closest("[data-sheet-menu]")) {
                setSheetMenuId(null);
            }
            if (!e.target.closest("[data-filter-popover]")) {
                setOpenFilterCol(null);
            }
        };
        document.addEventListener("mousedown", handleOutside);
        return () => document.removeEventListener("mousedown", handleOutside);
    }, []);

    // Column drag-resize mouse handlers
    useEffect(() => {
        const onMouseMove = (e) => {
            if (!resizingRef.current) return;
            const { colIdx, startX, startW } = resizingRef.current;
            const nextW = Math.max(60, Math.min(500, startW + (e.clientX - startX)));
            setSheets((prev) =>
                prev.map((s) =>
                    s.id === activeSheetId
                        ? { ...s, colWidths: { ...s.colWidths, [colIdx]: nextW } }
                        : s
                )
            );
            setHasUnsavedChanges(true);
        };
        const onMouseUp = () => {
            resizingRef.current = null;
            document.body.style.cursor = "";
        };
        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);
        return () => {
            window.removeEventListener("mousemove", onMouseMove);
            window.removeEventListener("mouseup", onMouseUp);
        };
    }, [activeSheetId]);

    const activeSheet = useMemo(
        () => sheets.find((s) => s.id === activeSheetId) || sheets[0],
        [sheets, activeSheetId]
    );

    const pushHistory = useCallback((snapshot) => {
        setHistory((prev) => [...prev.slice(-29), snapshot]);
        setRedoStack([]);
    }, []);

    const updateActiveSheet = useCallback((updater, recordHistory = true) => {
        setSheets((prev) => {
            if (recordHistory) {
                pushHistory(prev);
            }
            return prev.map((s) => (s.id === activeSheetId ? updater(s) : s));
        });
        setHasUnsavedChanges(true);
    }, [activeSheetId, pushHistory]);

    const handleUndo = useCallback(() => {
        if (history.length === 0) return;
        const previous = history[history.length - 1];
        setRedoStack((r) => [...r, sheets]);
        setHistory((h) => h.slice(0, -1));
        setSheets(previous);
        setHasUnsavedChanges(true);
    }, [history, sheets]);

    const handleRedo = useCallback(() => {
        if (redoStack.length === 0) return;
        const next = redoStack[redoStack.length - 1];
        setHistory((h) => [...h, sheets]);
        setRedoStack((r) => r.slice(0, -1));
        setSheets(next);
        setHasUnsavedChanges(true);
    }, [redoStack, sheets]);

    // Global shortcuts: Ctrl+S, Ctrl+Z, Ctrl+Y, Ctrl+F
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                handleSave();
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
                if (document.activeElement?.tagName !== "INPUT") {
                    e.preventDefault();
                    handleUndo();
                }
            } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
                if (document.activeElement?.tagName !== "INPUT") {
                    e.preventDefault();
                    handleRedo();
                }
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
                e.preventDefault();
                setShowSearch(true);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    });

    // Visible row indices respecting active Excel column filters (must stay above early return)
    const activeSheetData = activeSheet?.data || [];
    const activeFilterEntries = Object.entries(columnFilters);

    const visibleRowIndices = useMemo(() => {
        if (!filterEnabled || activeFilterEntries.length === 0) {
            return activeSheetData.map((_, idx) => idx);
        }
        const indices = [];
        for (let r = 0; r < activeSheetData.length; r++) {
            if (r === 0) {
                indices.push(0); // Always show header row when filter is on
                continue;
            }
            let matchesAll = true;
            for (const [colIdxStr, allowedArr] of activeFilterEntries) {
                const cIdx = Number(colIdxStr);
                const raw = activeSheetData[r]?.[cIdx] ?? "";
                const ev = typeof raw === "string" && raw.startsWith("=")
                    ? String(evaluateFormula(raw, activeSheetData) ?? "")
                    : String(raw);
                const norm = ev.trim() === "" ? "(Blank)" : ev.trim();
                if (!allowedArr.includes(norm)) {
                    matchesAll = false;
                    break;
                }
            }
            if (matchesAll) indices.push(r);
        }
        return indices;
    }, [activeSheetData, filterEnabled, activeFilterEntries]);

    // Active column quick stats for bottom status bar (must stay above early return to satisfy Rules of Hooks)
    const colStats = useMemo(() => {
        const nums = [];
        for (const r of visibleRowIndices) {
            const raw = activeSheetData[r]?.[activeCell.c];
            if (raw === undefined || raw === "") continue;
            const ev = evaluateFormula(raw, activeSheetData);
            const cleaned = String(ev).replace(/[₹$,%\s]/g, "");
            if (cleaned !== "" && Number.isFinite(Number(cleaned))) {
                nums.push(Number(cleaned));
            }
        }
        if (nums.length === 0) return null;
        const sum = nums.reduce((a, b) => a + b, 0);
        return {
            count: nums.length,
            sum: Number(sum.toFixed(2)),
            avg: Number((sum / nums.length).toFixed(2))
        };
    }, [activeSheetData, visibleRowIndices, activeCell.c]);

    if (!isOpen || !file || !activeSheet) return null;

    const data = activeSheet.data;
    const rowCount = data.length;
    const colCount = Math.max(...data.map((r) => r.length), DEFAULT_COLS);
    const activeCellKey = `${activeCell.r}:${activeCell.c}`;
    const activeStyle = activeSheet.styles?.[activeCellKey] || {};
    const activeRawVal = data[activeCell.r]?.[activeCell.c] ?? "";

    const handleCellChange = (r, c, value) => {
        updateActiveSheet((sheet) => {
            const nextData = sheet.data.map((row) => [...row]);
            while (nextData.length <= r) nextData.push(new Array(colCount).fill(""));
            while (nextData[r].length <= c) nextData[r].push("");
            nextData[r][c] = value;
            return { ...sheet, data: nextData };
        }, false);
    };

    const toggleCellStyle = (prop, value) => {
        updateActiveSheet((sheet) => {
            const key = `${activeCell.r}:${activeCell.c}`;
            const cur = sheet.styles?.[key] || {};
            const nextVal = value === undefined ? !cur[prop] : value;
            return {
                ...sheet,
                styles: {
                    ...sheet.styles,
                    [key]: { ...cur, [prop]: nextVal }
                }
            };
        });
    };

    const clearCellFormatting = () => {
        updateActiveSheet((sheet) => {
            const key = `${activeCell.r}:${activeCell.c}`;
            const nextStyles = { ...sheet.styles };
            delete nextStyles[key];
            return { ...sheet, styles: nextStyles };
        });
    };

    const addRow = (atIndex = null) => {
        updateActiveSheet((sheet) => {
            const nextData = sheet.data.map((r) => [...r]);
            const emptyRow = new Array(colCount).fill("");
            if (atIndex !== null && atIndex >= 0 && atIndex <= nextData.length) {
                nextData.splice(atIndex, 0, emptyRow);
            } else {
                nextData.push(emptyRow);
            }
            return { ...sheet, data: nextData };
        });
    };

    const deleteRow = (rIdx) => {
        if (rowCount <= 1) {
            toast.error("Sheet must have at least 1 row.");
            return;
        }
        updateActiveSheet((sheet) => ({
            ...sheet,
            data: sheet.data.filter((_, idx) => idx !== rIdx)
        }));
        setActiveCell((prev) => ({ r: Math.max(0, Math.min(prev.r, rowCount - 2)), c: prev.c }));
    };

    const addColumn = () => {
        updateActiveSheet((sheet) => ({
            ...sheet,
            data: sheet.data.map((row) => [...row, ""])
        }));
    };

    const deleteColumn = (cIdx) => {
        if (colCount <= 1) {
            toast.error("Sheet must have at least 1 column.");
            return;
        }
        updateActiveSheet((sheet) => ({
            ...sheet,
            data: sheet.data.map((row) => row.filter((_, idx) => idx !== cIdx))
        }));
        setActiveCell((prev) => ({ r: prev.r, c: Math.max(0, Math.min(prev.c, colCount - 2)) }));
    };

    const sortByActiveColumn = (direction = "asc") => {
        const colIdx = activeCell.c;
        updateActiveSheet((sheet) => {
            if (sheet.data.length <= 2) return sheet;
            const header = sheet.data[0];
            const body = sheet.data.slice(1);
            const nonEmpty = body.filter((row) => row.some((cell) => String(cell || "").trim() !== ""));
            const empty = body.filter((row) => !row.some((cell) => String(cell || "").trim() !== ""));

            nonEmpty.sort((a, b) => {
                const va = String(a[colIdx] || "").trim();
                const vb = String(b[colIdx] || "").trim();
                const na = Number(va.replace(/[₹$,%\s]/g, ""));
                const nb = Number(vb.replace(/[₹$,%\s]/g, ""));
                let cmp = 0;
                if (va !== "" && vb !== "" && Number.isFinite(na) && Number.isFinite(nb)) {
                    cmp = na - nb;
                } else {
                    cmp = va.localeCompare(vb, undefined, { numeric: true, sensitivity: "base" });
                }
                return direction === "asc" ? cmp : -cmp;
            });

            return { ...sheet, data: [header, ...nonEmpty, ...empty] };
        });
        toast.success(`Sorted column ${getColLetter(colIdx)} (${direction === "asc" ? "A → Z" : "Z → A"})`);
    };

    // Multi-cell TSV paste support (from real MS Excel / Google Sheets)
    const handleGridPaste = (e, startR, startC) => {
        const text = e.clipboardData?.getData("text/plain");
        if (!text || (!text.includes("\t") && !text.includes("\n"))) return;
        e.preventDefault();
        const pastedRows = text
            .replace(/\r\n/g, "\n")
            .replace(/\r/g, "\n")
            .split("\n");
        if (pastedRows.length > 0 && pastedRows[pastedRows.length - 1] === "") {
            pastedRows.pop();
        }
        const matrix = pastedRows.map((line) => line.split("\t"));

        updateActiveSheet((sheet) => {
            const neededRows = Math.max(sheet.data.length, startR + matrix.length);
            const neededCols = Math.max(colCount, ...matrix.map((r) => startC + r.length));
            const nextData = padGrid(sheet.data, neededRows, neededCols);
            for (let r = 0; r < matrix.length; r++) {
                for (let c = 0; c < matrix[r].length; c++) {
                    nextData[startR + r][startC + c] = matrix[r][c];
                }
            }
            return { ...sheet, data: nextData };
        });
        toast.success(`Pasted ${matrix.length} row(s) cleanly!`);
    };

    // Sheet Tab Management
    const handleAddSheet = () => {
        const nextNum = sheets.length + 1;
        let name = `Sheet${nextNum}`;
        let counter = nextNum;
        while (sheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
            counter++;
            name = `Sheet${counter}`;
        }
        const newId = `sheet-${Date.now()}`;
        const newSheet = createBlankSheet(newId, name);
        pushHistory(sheets);
        setSheets((prev) => [...prev, newSheet]);
        setActiveSheetId(newId);
        setActiveCell({ r: 0, c: 0 });
        setHasUnsavedChanges(true);
    };

    const handleDuplicateSheet = (sheetId) => {
        const src = sheets.find((s) => s.id === sheetId);
        if (!src) return;
        const newId = `sheet-${Date.now()}`;
        const copy = {
            ...src,
            id: newId,
            name: `${src.name} (Copy)`,
            data: src.data.map((r) => [...r]),
            styles: { ...src.styles },
            colWidths: { ...src.colWidths }
        };
        pushHistory(sheets);
        setSheets((prev) => [...prev, copy]);
        setActiveSheetId(newId);
        setSheetMenuId(null);
        setHasUnsavedChanges(true);
    };

    const handleDeleteSheet = (sheetId) => {
        if (sheets.length <= 1) {
            toast.error("Workbook must have at least 1 sheet.");
            return;
        }
        pushHistory(sheets);
        const remaining = sheets.filter((s) => s.id !== sheetId);
        setSheets(remaining);
        if (activeSheetId === sheetId) {
            setActiveSheetId(remaining[0].id);
        }
        setSheetMenuId(null);
        setHasUnsavedChanges(true);
    };

    const commitRenameSheet = (sheetId) => {
        const trimmed = renameDraft.trim();
        if (trimmed) {
            setSheets((prev) => prev.map((s) => (s.id === sheetId ? { ...s, name: trimmed.slice(0, 31) } : s)));
            setHasUnsavedChanges(true);
        }
        setRenamingSheetId(null);
    };

    // Build compact trimmed workbook payload for saving
    const buildWorkbookPayload = () => ({
        version: 2,
        activeSheetId,
        sheets: sheets.map((s) => ({
            id: s.id,
            name: s.name,
            data: s.data,
            styles: s.styles,
            colWidths: s.colWidths,
            freezeHeader: s.freezeHeader
        }))
    });

    const handleSave = async () => {
        try {
            setSaving(true);
            const payload = buildWorkbookPayload();
            const res = await updateDocumentContent(file._id, payload);
            if (res.data?.success) {
                toast.success("Excel workbook saved to cloud!");
                setHasUnsavedChanges(false);
                if (onSaveSuccess) onSaveSuccess(res.data.file);
            } else {
                toast.error(res.data?.message || "Failed to save workbook.");
            }
        } catch (err) {
            console.error(err);
            toast.error("Failed to save Excel workbook.");
        } finally {
            setSaving(false);
        }
    };

    // Direct multi-sheet .xlsx download in browser
    const handleDownloadXlsx = () => {
        try {
            const wb = XLSX.utils.book_new();
            const usedNames = new Set();
            sheets.forEach((sh, idx) => {
                // Export evaluated values for formulas so Excel shows clean numbers
                const evaluatedAoa = sh.data.map((row) =>
                    row.map((cell) => {
                        if (typeof cell === "string" && cell.startsWith("=")) {
                            const ev = evaluateFormula(cell, sh.data);
                            const num = Number(ev);
                            return Number.isFinite(num) && ev !== "" ? num : ev;
                        }
                        return cell;
                    })
                );
                const ws = XLSX.utils.aoa_to_sheet(evaluatedAoa);
                const maxC = Math.max(...evaluatedAoa.map((r) => r.length), 1);
                ws["!cols"] = Array.from({ length: maxC }, (_, c) => ({
                    wpx: Number(sh.colWidths?.[c]) || DEFAULT_COL_WIDTH
                }));
                let baseName = String(sh.name || `Sheet${idx + 1}`).replace(/[\\/?*[\]:]/g, "").trim().slice(0, 31) || `Sheet${idx + 1}`;
                let finalName = baseName;
                let suffix = 1;
                while (usedNames.has(finalName.toLowerCase())) {
                    finalName = `${baseName.slice(0, 28)}_${suffix++}`;
                }
                usedNames.add(finalName.toLowerCase());
                XLSX.utils.book_append_sheet(wb, ws, finalName);
            });
            const fname = (file.originalName || file.name || "Spreadsheet").replace(/\.xlsx$/i, "") + ".xlsx";
            XLSX.writeFile(wb, fname);
            toast.success(`Downloaded ${fname}`);
        } catch (err) {
            console.error(err);
            toast.error("Failed to export Excel file.");
        }
    };

    // Keyboard navigation inside grid
    const handleCellKeyDown = (e, r, c) => {
        const move = (nr, nc) => {
            const clampedR = Math.max(0, Math.min(rowCount - 1, nr));
            const clampedC = Math.max(0, Math.min(colCount - 1, nc));
            setActiveCell({ r: clampedR, c: clampedC });
            setEditingCell(null);
            setTimeout(() => {
                const el = cellInputRefs.current[`${clampedR}:${clampedC}`];
                if (el) el.focus();
            }, 0);
        };

        if (e.key === "Enter") {
            e.preventDefault();
            move(r + (e.shiftKey ? -1 : 1), c);
        } else if (e.key === "Tab") {
            e.preventDefault();
            move(r, c + (e.shiftKey ? -1 : 1));
        } else if (e.key === "ArrowDown" && !editingCell) {
            e.preventDefault();
            move(r + 1, c);
        } else if (e.key === "ArrowUp" && !editingCell) {
            e.preventDefault();
            move(r - 1, c);
        } else if (e.key === "ArrowRight" && !editingCell) {
            e.preventDefault();
            move(r, c + 1);
        } else if (e.key === "ArrowLeft" && !editingCell) {
            e.preventDefault();
            move(r, c - 1);
        } else if (e.key === "Escape") {
            setEditingCell(null);
        }
    };

    const searchLower = searchQuery.trim().toLowerCase();

    const getColumnUniqueValues = (cIdx) => {
        const vals = new Set();
        for (let r = 1; r < data.length; r++) {
            const raw = data[r]?.[cIdx] ?? "";
            const ev = typeof raw === "string" && raw.startsWith("=")
                ? String(evaluateFormula(raw, data) ?? "")
                : String(raw);
            const norm = ev.trim() === "" ? "(Blank)" : ev.trim();
            vals.add(norm);
        }
        return Array.from(vals).sort((a, b) => {
            if (a === "(Blank)") return 1;
            if (b === "(Blank)") return -1;
            return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
        });
    };

    const openColumnFilter = (cIdx) => {
        if (openFilterCol === cIdx) {
            setOpenFilterCol(null);
            return;
        }
        const uniqueVals = getColumnUniqueValues(cIdx);
        const existing = columnFilters[cIdx];
        setFilterDraft(new Set(existing ? existing : uniqueVals));
        setFilterSearch("");
        setOpenFilterCol(cIdx);
    };

    const applyColumnFilter = (cIdx) => {
        const uniqueVals = getColumnUniqueValues(cIdx);
        if (filterDraft.size === uniqueVals.length) {
            // All selected -> clear filter for this column
            setColumnFilters((prev) => {
                const next = { ...prev };
                delete next[cIdx];
                return next;
            });
        } else {
            setColumnFilters((prev) => ({
                ...prev,
                [cIdx]: Array.from(filterDraft)
            }));
        }
        setOpenFilterCol(null);
    };

    const clearColumnFilter = (cIdx) => {
        setColumnFilters((prev) => {
            const next = { ...prev };
            delete next[cIdx];
            return next;
        });
        setOpenFilterCol(null);
    };

    const modalContent = (
        <div className="fixed inset-0 z-[100] w-screen h-screen bg-[#F8FAFC] flex flex-col select-none font-sans">
            {/* 1. TOP EXCEL HEADER BAR */}
            <div className="px-4 py-2.5 bg-gradient-to-r from-[#0F5132] via-[#146C43] to-[#0F5132] text-white flex items-center justify-between gap-3 shrink-0 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-4.5 h-4.5 text-emerald-100" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h2 className="text-sm font-bold tracking-tight truncate">
                                {file.originalName || file.name}
                            </h2>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                hasUnsavedChanges
                                    ? "bg-amber-400/25 text-amber-100 border border-amber-300/40"
                                    : "bg-emerald-400/20 text-emerald-100 border border-emerald-300/30"
                            }`}>
                                {hasUnsavedChanges ? "Unsaved" : "Saved"}
                            </span>
                        </div>
                        <p className="text-[10.5px] text-emerald-100/80 font-medium">
                            Idea Fueled Cloud Spreadsheet • {sheets.length} Sheet{sheets.length > 1 ? "s" : ""} • Ctrl+S to Save
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    {showSearch ? (
                        <div className="flex items-center bg-white/15 border border-white/25 rounded-lg px-2.5 py-1 gap-1.5">
                            <Search className="w-3.5 h-3.5 text-emerald-100" />
                            <input
                                type="text"
                                autoFocus
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Find in sheet..."
                                className="bg-transparent text-xs text-white placeholder-emerald-100/70 focus:outline-none w-36"
                            />
                            <button
                                type="button"
                                onClick={() => { setSearchQuery(""); setShowSearch(false); }}
                                className="text-emerald-100 hover:text-white cursor-pointer"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={() => setShowSearch(true)}
                            title="Find (Ctrl+F)"
                            className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
                        >
                            <Search className="w-4 h-4" />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={handleDownloadXlsx}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold text-white transition-all cursor-pointer"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Download .xlsx</span>
                    </button>

                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-white text-[#0F5132] hover:bg-emerald-50 text-xs font-extrabold transition-all shadow-sm cursor-pointer disabled:opacity-60"
                    >
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span>{saving ? "Saving..." : "Save"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            if (hasUnsavedChanges) {
                                if (!window.confirm("You have unsaved changes. Close without saving?")) return;
                            }
                            onClose();
                        }}
                        title="Close Spreadsheet"
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500 text-white transition-all cursor-pointer ml-1"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* 2. EXCEL FORMATTING RIBBON TOOLBAR */}
            <div ref={toolbarRef} className="px-3 py-1.5 bg-white border-b border-slate-200 flex items-center gap-1 flex-wrap shrink-0 shadow-2xs">
                {/* Undo / Redo */}
                <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200">
                    <button
                        type="button"
                        onClick={handleUndo}
                        disabled={history.length === 0}
                        title="Undo (Ctrl+Z)"
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-700 disabled:opacity-35 cursor-pointer"
                    >
                        <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleRedo}
                        disabled={redoStack.length === 0}
                        title="Redo (Ctrl+Y)"
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-700 disabled:opacity-35 cursor-pointer"
                    >
                        <Redo2 className="w-3.5 h-3.5" />
                    </button>
                </div>

                {/* Font Size */}
                <div className="flex items-center pr-2 border-r border-slate-200">
                    <select
                        value={activeStyle.fontSize || 13}
                        onChange={(e) => toggleCellStyle("fontSize", Number(e.target.value))}
                        title="Font Size"
                        className="text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-md px-1.5 py-1 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                        {FONT_SIZES.map((sz) => (
                            <option key={sz} value={sz}>{sz}px</option>
                        ))}
                    </select>
                </div>

                {/* Bold / Italic / Underline */}
                <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200">
                    <button
                        type="button"
                        onClick={() => toggleCellStyle("bold")}
                        title="Bold"
                        className={`p-1.5 rounded-md cursor-pointer transition-colors ${activeStyle.bold ? "bg-emerald-100 text-emerald-800" : "hover:bg-slate-100 text-slate-700"}`}
                    >
                        <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => toggleCellStyle("italic")}
                        title="Italic"
                        className={`p-1.5 rounded-md cursor-pointer transition-colors ${activeStyle.italic ? "bg-emerald-100 text-emerald-800" : "hover:bg-slate-100 text-slate-700"}`}
                    >
                        <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => toggleCellStyle("underline")}
                        title="Underline"
                        className={`p-1.5 rounded-md cursor-pointer transition-colors ${activeStyle.underline ? "bg-emerald-100 text-emerald-800" : "hover:bg-slate-100 text-slate-700"}`}
                    >
                        <Underline className="w-3.5 h-3.5" />
                    </button>
                </div>

                {/* Text & Fill Colors */}
                <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200 relative">
                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => { setShowTextColor((v) => !v); setShowFillColor(false); }}
                            title="Text Color"
                            className="p-1.5 rounded-md hover:bg-slate-100 text-slate-700 flex flex-col items-center cursor-pointer"
                        >
                            <Palette className="w-3.5 h-3.5" />
                            <span className="w-3.5 h-1 rounded-full mt-0.5" style={{ backgroundColor: activeStyle.color || "#0F172A" }} />
                        </button>
                        {showTextColor && (
                            <div className="absolute left-0 top-full mt-1.5 p-2 bg-white border border-slate-200 rounded-xl shadow-xl z-50 grid grid-cols-6 gap-1.5 w-44">
                                {TEXT_COLORS.map((col) => (
                                    <button
                                        key={col}
                                        type="button"
                                        onClick={() => { toggleCellStyle("color", col); setShowTextColor(false); }}
                                        className="w-5 h-5 rounded-md border border-slate-300 cursor-pointer hover:scale-110 transition-transform"
                                        style={{ backgroundColor: col }}
                                        title={col}
                                    />
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => { setShowFillColor((v) => !v); setShowTextColor(false); }}
                            title="Cell Fill Color"
                            className="p-1.5 rounded-md hover:bg-slate-100 text-slate-700 flex flex-col items-center cursor-pointer"
                        >
                            <PaintBucket className="w-3.5 h-3.5" />
                            <span className="w-3.5 h-1 rounded-full mt-0.5 border border-slate-300" style={{ backgroundColor: activeStyle.bg || "#FFFFFF" }} />
                        </button>
                        {showFillColor && (
                            <div className="absolute left-0 top-full mt-1.5 p-2 bg-white border border-slate-200 rounded-xl shadow-xl z-50 grid grid-cols-5 gap-1.5 w-40">
                                {FILL_COLORS.map((col, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => { toggleCellStyle("bg", col); setShowFillColor(false); }}
                                        className="w-6 h-6 rounded-md border border-slate-300 cursor-pointer hover:scale-110 transition-transform flex items-center justify-center text-[9px] font-bold text-slate-400"
                                        style={{ backgroundColor: col || "#FFFFFF" }}
                                        title={col || "No Fill"}
                                    >
                                        {!col && "×"}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* Alignment */}
                <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200">
                    {[
                        { val: "left", Icon: AlignLeft, title: "Align Left" },
                        { val: "center", Icon: AlignCenter, title: "Align Center" },
                        { val: "right", Icon: AlignRight, title: "Align Right" }
                    ].map(({ val, Icon, title }) => (
                        <button
                            key={val}
                            type="button"
                            onClick={() => toggleCellStyle("align", val)}
                            title={title}
                            className={`p-1.5 rounded-md cursor-pointer transition-colors ${(activeStyle.align || "left") === val ? "bg-emerald-100 text-emerald-800" : "hover:bg-slate-100 text-slate-700"}`}
                        >
                            <Icon className="w-3.5 h-3.5" />
                        </button>
                    ))}
                </div>

                {/* Number Formatting */}
                <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200">
                    <button
                        type="button"
                        onClick={() => toggleCellStyle("format", activeStyle.format === "currency" ? "general" : "currency")}
                        title="Format as Currency (₹)"
                        className={`p-1.5 rounded-md cursor-pointer transition-colors ${activeStyle.format === "currency" ? "bg-emerald-100 text-emerald-800" : "hover:bg-slate-100 text-slate-700"}`}
                    >
                        <IndianRupee className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => toggleCellStyle("format", activeStyle.format === "percent" ? "general" : "percent")}
                        title="Format as Percentage (%)"
                        className={`p-1.5 rounded-md cursor-pointer transition-colors ${activeStyle.format === "percent" ? "bg-emerald-100 text-emerald-800" : "hover:bg-slate-100 text-slate-700"}`}
                    >
                        <Percent className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => toggleCellStyle("format", activeStyle.format === "number" ? "general" : "number")}
                        title="Format as Number (1,234)"
                        className={`p-1.5 rounded-md cursor-pointer transition-colors ${activeStyle.format === "number" ? "bg-emerald-100 text-emerald-800" : "hover:bg-slate-100 text-slate-700"}`}
                    >
                        <Hash className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={clearCellFormatting}
                        title="Clear Cell Formatting"
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-600 cursor-pointer"
                    >
                        <Eraser className="w-3.5 h-3.5" />
                    </button>
                </div>

                {/* Sort & Freeze */}
                <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200">
                    <button
                        type="button"
                        onClick={() => sortByActiveColumn("asc")}
                        title={`Sort Column ${getColLetter(activeCell.c)} A → Z`}
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                        <ArrowUpAZ className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => sortByActiveColumn("desc")}
                        title={`Sort Column ${getColLetter(activeCell.c)} Z → A`}
                        className="p-1.5 rounded-md hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                        <ArrowDownZA className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => updateActiveSheet((s) => ({ ...s, freezeHeader: !s.freezeHeader }), false)}
                        title="Freeze / Unfreeze Top Row"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${activeSheet.freezeHeader ? "bg-blue-100 text-[#2D79C7]" : "hover:bg-slate-100 text-slate-600"}`}
                    >
                        <Snowflake className="w-3 h-3" />
                        <span className="hidden md:inline">Freeze Row 1</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (filterEnabled) {
                                setFilterEnabled(false);
                                setColumnFilters({});
                                setOpenFilterCol(null);
                            } else {
                                setFilterEnabled(true);
                                toast.success("Column filters enabled on Row 1");
                            }
                        }}
                        title="Toggle Excel Column Auto-Filter on Row 1"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-colors ${filterEnabled ? "bg-emerald-100 text-emerald-800 border border-emerald-300" : "hover:bg-slate-100 text-slate-600"}`}
                    >
                        <Filter className="w-3 h-3" />
                        <span className="hidden md:inline">Filter</span>
                    </button>
                    {filterEnabled && Object.keys(columnFilters).length > 0 && (
                        <button
                            type="button"
                            onClick={() => { setColumnFilters({}); setOpenFilterCol(null); }}
                            title="Clear all active column filters"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 hover:bg-amber-200 cursor-pointer transition-colors"
                        >
                            <X className="w-3 h-3" />
                            <span>Clear ({Object.keys(columnFilters).length})</span>
                        </button>
                    )}
                </div>

                {/* Row / Column Controls */}
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => addRow()}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-50 hover:bg-emerald-50 hover:text-emerald-700 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                        <Rows className="w-3 h-3" /> + Row
                    </button>
                    <button
                        type="button"
                        onClick={addColumn}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-50 hover:bg-emerald-50 hover:text-emerald-700 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                        <Columns className="w-3 h-3" /> + Col
                    </button>
                    <button
                        type="button"
                        onClick={() => deleteRow(activeCell.r)}
                        title={`Delete Row ${activeCell.r + 1}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-50 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 border border-slate-200 text-[11px] font-bold text-slate-600 cursor-pointer"
                    >
                        <Trash2 className="w-3 h-3" /> Row {activeCell.r + 1}
                    </button>
                    <button
                        type="button"
                        onClick={() => deleteColumn(activeCell.c)}
                        title={`Delete Column ${getColLetter(activeCell.c)}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-50 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 border border-slate-200 text-[11px] font-bold text-slate-600 cursor-pointer"
                    >
                        <Trash2 className="w-3 h-3" /> Col {getColLetter(activeCell.c)}
                    </button>
                </div>
            </div>

            {/* 3. FORMULA BAR (fx) */}
            <div className="px-3 py-1.5 bg-[#F8FAFC] border-b border-slate-200 flex items-center gap-2 shrink-0">
                <div className="w-16 text-center px-2 py-1 bg-white border border-slate-200 rounded-md font-mono text-xs font-extrabold text-slate-700 shrink-0">
                    {getColLetter(activeCell.c)}{activeCell.r + 1}
                </div>
                <span className="text-xs font-serif italic font-bold text-slate-400 px-1 select-none">fx</span>
                <input
                    type="text"
                    value={activeRawVal}
                    onFocus={() => pushHistory(sheets)}
                    onChange={(e) => handleCellChange(activeCell.r, activeCell.c, e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            setActiveCell((prev) => ({ r: Math.min(rowCount - 1, prev.r + 1), c: prev.c }));
                        }
                    }}
                    placeholder="Enter value or Excel formula e.g. =SUM(C2:C10), =AVERAGE(B2:B5), =B2*C2..."
                    className="flex-1 bg-white border border-slate-200 rounded-md px-3 py-1 text-xs font-mono text-slate-800 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15"
                />
            </div>

            {/* 4. FULL-SCREEN SPREADSHEET GRID */}
            <div className="flex-1 overflow-auto bg-[#EDF2F7] relative">
                <table className="border-collapse bg-white" style={{ tableLayout: "fixed" }}>
                    <thead className="sticky top-0 z-30">
                        <tr>
                            {/* Corner Cell */}
                            <th className="w-12 min-w-[48px] h-7 bg-slate-100 border-b border-r border-slate-300 sticky left-0 z-40 text-[10px] font-bold text-slate-400 select-none">
                                #
                            </th>
                            {Array.from({ length: colCount }).map((_, cIdx) => {
                                const colW = activeSheet.colWidths?.[cIdx] || DEFAULT_COL_WIDTH;
                                const isColActive = activeCell.c === cIdx;
                                return (
                                    <th
                                        key={cIdx}
                                        style={{ width: `${colW}px`, minWidth: `${colW}px` }}
                                        onClick={() => setActiveCell({ r: activeCell.r, c: cIdx })}
                                        className={`h-7 border-b border-r border-slate-300 text-[11px] font-bold relative cursor-pointer select-none transition-colors ${
                                            isColActive ? "bg-emerald-100/90 text-emerald-900 border-b-2 border-b-emerald-600" : "bg-slate-100 text-slate-600 hover:bg-slate-200/70"
                                        }`}
                                    >
                                        {getColLetter(cIdx)}
                                        {/* Column Resize Handle */}
                                        <div
                                            onMouseDown={(e) => {
                                                e.stopPropagation();
                                                resizingRef.current = { colIdx: cIdx, startX: e.clientX, startW: colW };
                                                document.body.style.cursor = "col-resize";
                                            }}
                                            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-emerald-500/60"
                                        />
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>

                    <tbody>
                        {visibleRowIndices.map((rIdx) => {
                            const row = data[rIdx] || [];
                            const isRowActive = activeCell.r === rIdx;
                            const isFrozenRow = rIdx === 0 && (activeSheet.freezeHeader || filterEnabled);
                            return (
                                <tr
                                    key={rIdx}
                                    className={isFrozenRow ? `sticky top-[28px] shadow-2xs ${rIdx === 0 && openFilterCol !== null ? "z-30" : "z-20"}` : ""}
                                >
                                    {/* Row Header */}
                                    <td
                                        onClick={() => setActiveCell({ r: rIdx, c: activeCell.c })}
                                        className={`w-12 min-w-[48px] h-8 border-b border-r border-slate-300 text-center text-[11px] font-mono font-bold sticky left-0 z-10 cursor-pointer select-none ${
                                            isRowActive
                                                ? "bg-emerald-100/90 text-emerald-900 border-r-2 border-r-emerald-600"
                                                : isFrozenRow
                                                ? "bg-slate-200/90 text-slate-700"
                                                : "bg-slate-100 text-slate-500 hover:bg-slate-200/70"
                                        }`}
                                    >
                                        {rIdx + 1}
                                    </td>

                                    {Array.from({ length: colCount }).map((_, cIdx) => {
                                        const cellKey = `${rIdx}:${cIdx}`;
                                        const rawVal = row[cIdx] ?? "";
                                        const style = activeSheet.styles?.[cellKey] || {};
                                        const isActive = activeCell.r === rIdx && activeCell.c === cIdx;
                                        const isEditing = editingCell?.r === rIdx && editingCell?.c === cIdx;
                                        const evaluated = typeof rawVal === "string" && rawVal.startsWith("=")
                                            ? evaluateFormula(rawVal, data)
                                            : rawVal;
                                        const displayText = isEditing ? rawVal : formatDisplayValue(evaluated, style.format);
                                        const isSearchMatch = searchLower && String(evaluated).toLowerCase().includes(searchLower);
                                        const colW = activeSheet.colWidths?.[cIdx] || DEFAULT_COL_WIDTH;
                                        const hasColFilter = Boolean(columnFilters[cIdx]);
                                        const showFilterTrigger = rIdx === 0 && filterEnabled;
                                        const isPopoverOpen = rIdx === 0 && openFilterCol === cIdx;

                                        return (
                                            <td
                                                key={cIdx}
                                                style={{
                                                    width: `${colW}px`,
                                                    minWidth: `${colW}px`,
                                                    backgroundColor: isSearchMatch
                                                        ? "#FEF08A"
                                                        : style.bg || (isFrozenRow ? "#F8FAFC" : "#FFFFFF")
                                                }}
                                                onClick={() => setActiveCell({ r: rIdx, c: cIdx })}
                                                onDoubleClick={() => {
                                                    setActiveCell({ r: rIdx, c: cIdx });
                                                    setEditingCell({ r: rIdx, c: cIdx });
                                                }}
                                                className={`h-8 p-0 border-b border-r border-slate-200 relative ${
                                                    isActive ? "ring-2 ring-inset ring-emerald-600 z-10" : ""
                                                }`}
                                            >
                                                <input
                                                    ref={(el) => { cellInputRefs.current[cellKey] = el; }}
                                                    type="text"
                                                    value={displayText}
                                                    onFocus={() => {
                                                        setActiveCell({ r: rIdx, c: cIdx });
                                                        if (typeof rawVal === "string" && rawVal.startsWith("=")) {
                                                            setEditingCell({ r: rIdx, c: cIdx });
                                                        }
                                                    }}
                                                    onBlur={() => {
                                                        if (isEditing) setEditingCell(null);
                                                    }}
                                                    onChange={(e) => {
                                                        if (!isEditing) setEditingCell({ r: rIdx, c: cIdx });
                                                        handleCellChange(rIdx, cIdx, e.target.value);
                                                    }}
                                                    onPaste={(e) => handleGridPaste(e, rIdx, cIdx)}
                                                    onKeyDown={(e) => handleCellKeyDown(e, rIdx, cIdx)}
                                                    style={{
                                                        fontWeight: style.bold ? 700 : (isFrozenRow ? 700 : 400),
                                                        fontStyle: style.italic ? "italic" : "normal",
                                                        textDecoration: style.underline ? "underline" : "none",
                                                        color: style.color || "#0F172A",
                                                        textAlign: style.align || "left",
                                                        fontSize: `${style.fontSize || 13}px`
                                                    }}
                                                    className={`w-full h-full bg-transparent focus:outline-none truncate ${showFilterTrigger ? "pl-2 pr-6" : "px-2"}`}
                                                />

                                                {showFilterTrigger && (
                                                    <div data-filter-popover className="absolute right-1 top-1/2 -translate-y-1/2 z-20">
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                openColumnFilter(cIdx);
                                                            }}
                                                            title={`Filter Column ${getColLetter(cIdx)}`}
                                                            className={`w-5 h-5 rounded flex items-center justify-center transition-colors cursor-pointer ${
                                                                hasColFilter
                                                                    ? "bg-emerald-600 text-white shadow-2xs"
                                                                    : "bg-slate-200/80 hover:bg-slate-300 text-slate-600"
                                                            }`}
                                                        >
                                                            {hasColFilter ? <Filter className="w-2.5 h-2.5" /> : <ChevronDown className="w-3 h-3" />}
                                                        </button>

                                                        {isPopoverOpen && (() => {
                                                            const allUnique = getColumnUniqueValues(cIdx);
                                                            const fSearch = filterSearch.trim().toLowerCase();
                                                            const shownVals = fSearch
                                                                ? allUnique.filter((v) => v.toLowerCase().includes(fSearch))
                                                                : allUnique;
                                                            const allChecked = allUnique.length > 0 && allUnique.every((v) => filterDraft.has(v));

                                                            return (
                                                                <div
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    className="absolute right-0 top-full mt-1.5 w-60 bg-white border border-slate-200 rounded-xl shadow-2xl p-2.5 z-50 text-left"
                                                                >
                                                                    {/* Quick Sort */}
                                                                    <div className="flex items-center gap-1 pb-2 mb-2 border-b border-slate-100">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setActiveCell({ r: 0, c: cIdx });
                                                                                sortByActiveColumn("asc");
                                                                                setOpenFilterCol(null);
                                                                            }}
                                                                            className="flex-1 flex items-center justify-center gap-1 py-1 rounded-md bg-slate-50 hover:bg-emerald-50 text-[11px] font-bold text-slate-700 hover:text-emerald-700 cursor-pointer"
                                                                        >
                                                                            <ArrowUpAZ className="w-3.5 h-3.5" /> A → Z
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setActiveCell({ r: 0, c: cIdx });
                                                                                sortByActiveColumn("desc");
                                                                                setOpenFilterCol(null);
                                                                            }}
                                                                            className="flex-1 flex items-center justify-center gap-1 py-1 rounded-md bg-slate-50 hover:bg-emerald-50 text-[11px] font-bold text-slate-700 hover:text-emerald-700 cursor-pointer"
                                                                        >
                                                                            <ArrowDownZA className="w-3.5 h-3.5" /> Z → A
                                                                        </button>
                                                                    </div>

                                                                    {/* Search Values */}
                                                                    <div className="relative mb-2">
                                                                        <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                                                                        <input
                                                                            type="text"
                                                                            autoFocus
                                                                            value={filterSearch}
                                                                            onChange={(e) => setFilterSearch(e.target.value)}
                                                                            placeholder="Search values..."
                                                                            className="w-full pl-6 pr-2 py-1 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-emerald-500"
                                                                        />
                                                                    </div>

                                                                    {/* Select All */}
                                                                    <label className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer border-b border-slate-100 mb-1">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={allChecked}
                                                                            onChange={() => {
                                                                                if (allChecked) {
                                                                                    setFilterDraft(new Set());
                                                                                } else {
                                                                                    setFilterDraft(new Set(allUnique));
                                                                                }
                                                                            }}
                                                                            className="rounded text-emerald-600 focus:ring-emerald-500"
                                                                        />
                                                                        <span>(Select All)</span>
                                                                    </label>

                                                                    {/* Value Checkboxes */}
                                                                    <div className="max-h-44 overflow-y-auto space-y-0.5 pr-1">
                                                                        {shownVals.length === 0 ? (
                                                                            <p className="text-[11px] text-slate-400 text-center py-2">No matches</p>
                                                                        ) : (
                                                                            shownVals.map((val) => {
                                                                                const checked = filterDraft.has(val);
                                                                                return (
                                                                                    <label
                                                                                        key={val}
                                                                                        className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-50 text-xs text-slate-700 cursor-pointer"
                                                                                    >
                                                                                        <input
                                                                                            type="checkbox"
                                                                                            checked={checked}
                                                                                            onChange={() => {
                                                                                                setFilterDraft((prev) => {
                                                                                                    const next = new Set(prev);
                                                                                                    if (next.has(val)) next.delete(val);
                                                                                                    else next.add(val);
                                                                                                    return next;
                                                                                                });
                                                                                            }}
                                                                                            className="rounded text-emerald-600 focus:ring-emerald-500"
                                                                                        />
                                                                                        <span className={`truncate ${val === "(Blank)" ? "italic text-slate-400" : ""}`}>
                                                                                            {val}
                                                                                        </span>
                                                                                    </label>
                                                                                );
                                                                            })
                                                                        )}
                                                                    </div>

                                                                    {/* Actions */}
                                                                    <div className="flex items-center justify-between gap-2 pt-2 mt-2 border-t border-slate-100">
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => clearColumnFilter(cIdx)}
                                                                            className="px-2.5 py-1 rounded-md text-[11px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                                                                        >
                                                                            Clear
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => applyColumnFilter(cIdx)}
                                                                            className="px-3 py-1 rounded-md text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                                                                        >
                                                                            Apply
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })()}
                                                    </div>
                                                )}
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* 5. BOTTOM MULTI-SHEET TAB BAR + LIVE STATUS BAR */}
            <div className="px-3 py-1.5 bg-[#F1F5F9] border-t border-slate-300 flex items-center justify-between gap-3 shrink-0">
                {/* Left: Add Sheet + Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <button
                        type="button"
                        onClick={handleAddSheet}
                        title="Add New Sheet Tab"
                        className="p-1.5 rounded-lg bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-300 hover:border-emerald-400 transition-all cursor-pointer shrink-0 shadow-2xs"
                    >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    </button>

                    {sheets.map((sh) => {
                        const isTabActive = sh.id === activeSheetId;
                        const isRenaming = renamingSheetId === sh.id;
                        return (
                            <div
                                key={sh.id}
                                data-sheet-menu
                                className={`relative group flex items-center gap-1 px-3 py-1 rounded-t-lg text-xs font-bold transition-all cursor-pointer shrink-0 border ${
                                    isTabActive
                                        ? "bg-white text-emerald-800 border-slate-300 border-b-2 border-b-emerald-600 shadow-2xs"
                                        : "bg-slate-200/70 text-slate-600 border-transparent hover:bg-slate-200"
                                }`}
                                onClick={() => {
                                    setActiveSheetId(sh.id);
                                    setActiveCell({ r: 0, c: 0 });
                                    setEditingCell(null);
                                }}
                                onDoubleClick={() => {
                                    setRenamingSheetId(sh.id);
                                    setRenameDraft(sh.name);
                                }}
                            >
                                {isRenaming ? (
                                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                        <input
                                            type="text"
                                            autoFocus
                                            value={renameDraft}
                                            onChange={(e) => setRenameDraft(e.target.value)}
                                            onBlur={() => commitRenameSheet(sh.id)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") commitRenameSheet(sh.id);
                                                if (e.key === "Escape") setRenamingSheetId(null);
                                            }}
                                            className="w-24 px-1 py-0.5 text-xs bg-emerald-50 border border-emerald-400 rounded focus:outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => commitRenameSheet(sh.id)}
                                            className="text-emerald-700 cursor-pointer"
                                        >
                                            <Check className="w-3 h-3" />
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <span>{sh.name}</span>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSheetMenuId(sheetMenuId === sh.id ? null : sh.id);
                                            }}
                                            className="p-0.5 rounded hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 cursor-pointer"
                                            title="Sheet options"
                                        >
                                            <MoreHorizontal className="w-3 h-3" />
                                        </button>
                                    </>
                                )}

                                {sheetMenuId === sh.id && (
                                    <div
                                        onClick={(e) => e.stopPropagation()}
                                        className="absolute bottom-full left-0 mb-1.5 w-36 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setRenamingSheetId(sh.id);
                                                setRenameDraft(sh.name);
                                                setSheetMenuId(null);
                                            }}
                                            className="w-full text-left px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                        >
                                            Rename
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDuplicateSheet(sh.id)}
                                            className="w-full text-left px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                                        >
                                            <Copy className="w-3 h-3" /> Duplicate
                                        </button>
                                        {sheets.length > 1 && (
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteSheet(sh.id)}
                                                className="w-full text-left px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-1.5 cursor-pointer"
                                            >
                                                <Trash2 className="w-3 h-3" /> Delete
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* Right: Live Formula & Column Stats */}
                <div className="hidden md:flex items-center gap-4 text-[11px] font-semibold text-slate-500 shrink-0">
                    {colStats && (
                        <div className="flex items-center gap-3 px-2.5 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-slate-700">
                            <span>Sum: <strong className="text-emerald-700">{colStats.sum.toLocaleString("en-IN")}</strong></span>
                            <span>Avg: <strong>{colStats.avg.toLocaleString("en-IN")}</strong></span>
                            <span>Count: <strong>{colStats.count}</strong></span>
                        </div>
                    )}
                    <span>{rowCount} rows × {colCount} cols</span>
                </div>
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
};

export default SpreadsheetEditorModal;
