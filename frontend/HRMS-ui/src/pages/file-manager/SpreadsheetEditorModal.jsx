import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
import { FileSpreadsheet, Download, Save, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { updateDocumentContent } from "../../services/file.service";

import { createUniver, LocaleType, mergeLocales } from "@univerjs/presets";
import { UniverSheetsCorePreset } from "@univerjs/preset-sheets-core";
import UniverPresetSheetsCoreEnUS from "@univerjs/preset-sheets-core/locales/en-US";
import { UniverSheetsFilterPreset } from "@univerjs/preset-sheets-filter";
import UniverPresetSheetsFilterEnUS from "@univerjs/preset-sheets-filter/locales/en-US";
import { UniverSheetsSortPreset } from "@univerjs/preset-sheets-sort";
import UniverPresetSheetsSortEnUS from "@univerjs/preset-sheets-sort/locales/en-US";
import { UniverSheetsFindReplacePreset } from "@univerjs/preset-sheets-find-replace";
import UniverPresetSheetsFindReplaceEnUS from "@univerjs/preset-sheets-find-replace/locales/en-US";
import { UniverSheetsDataValidationPreset } from "@univerjs/preset-sheets-data-validation";
import UniverPresetSheetsDataValidationEnUS from "@univerjs/preset-sheets-data-validation/locales/en-US";
import { UniverSheetsConditionalFormattingPreset } from "@univerjs/preset-sheets-conditional-formatting";
import UniverPresetSheetsConditionalFormattingEnUS from "@univerjs/preset-sheets-conditional-formatting/locales/en-US";

import "@univerjs/preset-sheets-core/lib/index.css";
import "@univerjs/preset-sheets-filter/lib/index.css";
import "@univerjs/preset-sheets-sort/lib/index.css";
import "@univerjs/preset-sheets-find-replace/lib/index.css";
import "@univerjs/preset-sheets-data-validation/lib/index.css";
import "@univerjs/preset-sheets-conditional-formatting/lib/index.css";

const DEFAULT_ROW_COUNT = 100;
const DEFAULT_COL_COUNT = 26;

const mapAlign = (align) => {
    if (align === "center") return 2;
    if (align === "right") return 3;
    if (align === "left") return 1;
    return undefined;
};

const convertLegacyGridToUniverSheet = (sheetObj, idx) => {
    const id = sheetObj.id || `sheet-${idx + 1}`;
    const name = sheetObj.name || `Sheet${idx + 1}`;
    const data = Array.isArray(sheetObj.data) ? sheetObj.data : [];
    const legacyStyles = sheetObj.styles && typeof sheetObj.styles === "object" ? sheetObj.styles : {};
    const legacyColWidths = sheetObj.colWidths && typeof sheetObj.colWidths === "object" ? sheetObj.colWidths : {};

    const cellData = {};
    let maxCols = DEFAULT_COL_COUNT;

    data.forEach((row, r) => {
        if (!Array.isArray(row)) return;
        if (row.length > maxCols) maxCols = row.length;
        row.forEach((rawVal, c) => {
            const st = legacyStyles[`${r}_${c}`];
            const hasVal = rawVal !== undefined && rawVal !== null && String(rawVal) !== "";
            if (!hasVal && !st) return;

            if (!cellData[r]) cellData[r] = {};
            const cell = {};

            if (hasVal) {
                const strVal = String(rawVal);
                if (strVal.startsWith("=")) {
                    cell.f = strVal;
                } else {
                    const numVal = Number(strVal);
                    if (strVal.trim() !== "" && Number.isFinite(numVal) && !/^0\d+/.test(strVal.trim())) {
                        cell.v = numVal;
                        cell.t = 2; // NUMBER
                    } else {
                        cell.v = strVal;
                        cell.t = 1; // STRING
                    }
                }
            }

            if (st && typeof st === "object") {
                const sObj = {};
                if (st.bold) sObj.bl = 1;
                if (st.italic) sObj.it = 1;
                if (st.underline) sObj.ul = { s: 1 };
                if (st.color) sObj.cl = { rgb: st.color };
                if (st.bg) sObj.bg = { rgb: st.bg };
                if (st.fontSize) sObj.fs = Number(st.fontSize);
                const ht = mapAlign(st.align);
                if (ht !== undefined) sObj.ht = ht;
                if (st.format === "currency") sObj.n = { pattern: "₹#,##0.00" };
                else if (st.format === "percent") sObj.n = { pattern: "0.0%" };
                else if (st.format === "number") sObj.n = { pattern: "#,##0.##" };

                if (Object.keys(sObj).length > 0) {
                    cell.s = sObj;
                }
            }

            cellData[r][c] = cell;
        });
    });

    const columnData = {};
    Object.entries(legacyColWidths).forEach(([colIdx, w]) => {
        const widthNum = Number(w);
        if (Number.isFinite(widthNum) && widthNum > 20) {
            columnData[colIdx] = { w: widthNum };
        }
    });

    return {
        id,
        name,
        rowCount: Math.max(DEFAULT_ROW_COUNT, data.length + 20),
        columnCount: Math.max(DEFAULT_COL_COUNT, maxCols + 5),
        cellData,
        columnData,
        freeze: sheetObj.freezeHeader
            ? { startRow: 1, startColumn: 0, xSplit: 0, ySplit: 1 }
            : { startRow: 0, startColumn: 0, xSplit: 0, ySplit: 0 }
    };
};

const convertAoaToUniverWorkbook = (aoa, title = "Workbook") => {
    const sheet = convertLegacyGridToUniverSheet({ id: "sheet-1", name: "Sheet1", data: aoa }, 0);
    return {
        id: `wb-${Date.now()}`,
        name: title,
        sheetOrder: [sheet.id],
        sheets: { [sheet.id]: sheet }
    };
};

const convertXlsxWorkbookToUniver = (wb, title = "Workbook") => {
    const sheetOrder = [];
    const sheets = {};

    (wb.SheetNames || []).forEach((sheetName, idx) => {
        const ws = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
        const sheetId = `sheet-${idx + 1}`;
        const sheet = convertLegacyGridToUniverSheet(
            { id: sheetId, name: sheetName || `Sheet${idx + 1}`, data: rows.length > 0 ? rows : [[""]] },
            idx
        );

        // Preserve native Excel formulas & merges if present
        if (ws && ws["!ref"]) {
            const range = XLSX.utils.decode_range(ws["!ref"]);
            for (let r = range.s.r; r <= range.e.r; r++) {
                for (let c = range.s.c; c <= range.e.c; c++) {
                    const addr = XLSX.utils.encode_cell({ r, c });
                    const rawCell = ws[addr];
                    if (rawCell?.f) {
                        if (!sheet.cellData[r]) sheet.cellData[r] = {};
                        sheet.cellData[r][c] = {
                            ...(sheet.cellData[r][c] || {}),
                            f: rawCell.f.startsWith("=") ? rawCell.f : `=${rawCell.f}`
                        };
                    }
                }
            }
        }

        if (Array.isArray(ws?.["!merges"]) && ws["!merges"].length > 0) {
            sheet.mergeData = ws["!merges"].map((m) => ({
                startRow: m.s.r,
                startColumn: m.s.c,
                endRow: m.e.r,
                endColumn: m.e.c
            }));
        }

        sheetOrder.push(sheetId);
        sheets[sheetId] = sheet;
    });

    if (sheetOrder.length === 0) {
        return convertAoaToUniverWorkbook([[""]], title);
    }

    return {
        id: `wb-${Date.now()}`,
        name: title,
        sheetOrder,
        sheets
    };
};

const resolveInitialWorkbookData = async (file) => {
    const title = file?.name || "Workbook";
    const content = file?.documentContent;

    // 1. Saved Univer snapshot
    if (content && typeof content === "object" && !Array.isArray(content)) {
        if (content.engine === "univer" && content.workbookData && typeof content.workbookData === "object") {
            return content.workbookData;
        }
        if (Array.isArray(content.sheetOrder) && content.sheets && !Array.isArray(content.sheets)) {
            return content;
        }
        // 2. Legacy custom editor format
        if (Array.isArray(content.sheets) && content.sheets.length > 0) {
            const sheetOrder = [];
            const sheets = {};
            content.sheets.forEach((s, idx) => {
                const converted = convertLegacyGridToUniverSheet(s, idx);
                sheetOrder.push(converted.id);
                sheets[converted.id] = converted;
            });
            return {
                id: `wb-${Date.now()}`,
                name: title,
                sheetOrder,
                sheets
            };
        }
    }

    // 3. Plain 2D array
    if (Array.isArray(content) && content.length > 0) {
        return convertAoaToUniverWorkbook(content, title);
    }

    // 4. Remote .xlsx / .csv file URL
    if (file?.url) {
        try {
            const resp = await fetch(file.url);
            if (!resp.ok) throw new Error("Failed to fetch spreadsheet file");
            const buf = await resp.arrayBuffer();
            const wb = XLSX.read(buf, { type: "array" });
            return convertXlsxWorkbookToUniver(wb, title);
        } catch (err) {
            console.warn("Could not parse remote spreadsheet:", err);
        }
    }

    // 5. Blank workbook
    return {
        id: `wb-${Date.now()}`,
        name: title
    };
};

const SpreadsheetEditorModal = ({ file, isOpen, onClose, onSaveSuccess }) => {
    const containerRef = useRef(null);
    const univerAPIRef = useRef(null);
    const [loadingSheet, setLoadingSheet] = useState(false);
    const [saving, setSaving] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

    useEffect(() => {
        if (!isOpen || !file) return;
        const host = containerRef.current;
        if (!host) return;

        let disposed = false;
        let univerInstance = null;
        let commandDisposable = null;
        const container = document.createElement("div");
        container.style.width = "100%";
        container.style.height = "100%";
        host.append(container);

        setLoadingSheet(true);
        setHasUnsavedChanges(false);

        (async () => {
            const initialData = await resolveInitialWorkbookData(file);
            if (disposed) return;

            const { univer, univerAPI } = createUniver({
                locale: LocaleType.EN_US,
                locales: {
                    [LocaleType.EN_US]: mergeLocales(
                        UniverPresetSheetsCoreEnUS,
                        UniverPresetSheetsFilterEnUS,
                        UniverPresetSheetsSortEnUS,
                        UniverPresetSheetsFindReplaceEnUS,
                        UniverPresetSheetsDataValidationEnUS,
                        UniverPresetSheetsConditionalFormattingEnUS
                    )
                },
                presets: [
                    UniverSheetsCorePreset({ container }),
                    UniverSheetsFilterPreset(),
                    UniverSheetsSortPreset(),
                    UniverSheetsFindReplacePreset(),
                    UniverSheetsDataValidationPreset(),
                    UniverSheetsConditionalFormattingPreset()
                ]
            });

            if (disposed) {
                univer.dispose();
                return;
            }

            univerInstance = univer;
            univerAPIRef.current = univerAPI;
            univerAPI.createWorkbook(initialData);
            setLoadingSheet(false);

            // Track real sheet mutations (CommandType.MUTATION === 2)
            if (typeof univerAPI.onCommandExecuted === "function") {
                commandDisposable = univerAPI.onCommandExecuted((command) => {
                    if (command?.type === 2) {
                        setHasUnsavedChanges(true);
                    }
                });
            }
        })();

        return () => {
            disposed = true;
            univerAPIRef.current = null;
            if (commandDisposable && typeof commandDisposable.dispose === "function") {
                try { commandDisposable.dispose(); } catch {}
            }
            queueMicrotask(() => {
                if (univerInstance) {
                    try { univerInstance.dispose(); } catch {}
                }
                container.remove();
            });
        };
    }, [isOpen, file]);

    // Lock body scroll when modal is open
    useEffect(() => {
        if (!isOpen) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = prevOverflow;
        };
    }, [isOpen]);

    const handleSave = useCallback(async () => {
        const api = univerAPIRef.current;
        const fWorkbook = api?.getActiveWorkbook?.();
        if (!fWorkbook) {
            toast.error("Spreadsheet is still loading.");
            return;
        }
        try {
            setSaving(true);
            const snapshot = fWorkbook.save();
            const res = await updateDocumentContent(file._id, {
                engine: "univer",
                workbookData: snapshot
            });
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
    }, [file, onSaveSuccess]);

    // Ctrl+S / Cmd+S shortcut
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                handleSave();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isOpen, handleSave]);

    const handleDownloadXlsx = () => {
        const api = univerAPIRef.current;
        const fWorkbook = api?.getActiveWorkbook?.();
        if (!fWorkbook) {
            toast.error("Spreadsheet is still loading.");
            return;
        }
        try {
            const snapshot = fWorkbook.save();
            const wb = XLSX.utils.book_new();
            const usedNames = new Set();
            const order = Array.isArray(snapshot.sheetOrder) ? snapshot.sheetOrder : Object.keys(snapshot.sheets || {});

            order.forEach((sid, idx) => {
                const sh = snapshot.sheets?.[sid];
                if (!sh) return;

                const cellData = sh.cellData || {};
                const rowIndices = Object.keys(cellData).map(Number).filter(Number.isFinite);
                const maxRow = rowIndices.length > 0 ? Math.max(...rowIndices) : 0;
                let maxCol = 0;
                rowIndices.forEach((r) => {
                    const cols = Object.keys(cellData[r] || {}).map(Number).filter(Number.isFinite);
                    if (cols.length > 0) maxCol = Math.max(maxCol, ...cols);
                });

                const aoa = Array.from({ length: maxRow + 1 }, (_, r) =>
                    Array.from({ length: maxCol + 1 }, (_, c) => {
                        const cell = cellData[r]?.[c];
                        if (!cell) return "";
                        if (cell.v !== undefined && cell.v !== null) return cell.v;
                        if (cell.p?.body?.dataStream) {
                            return cell.p.body.dataStream.replace(/\r\n|\n|\r$/g, "");
                        }
                        if (cell.f) return cell.f;
                        return "";
                    })
                );

                const ws = XLSX.utils.aoa_to_sheet(aoa);

                // Attach formulas & merges
                rowIndices.forEach((r) => {
                    Object.entries(cellData[r] || {}).forEach(([cStr, cell]) => {
                        const c = Number(cStr);
                        if (cell?.f) {
                            const addr = XLSX.utils.encode_cell({ r, c });
                            ws[addr] = {
                                ...(ws[addr] || { t: typeof cell.v === "number" ? "n" : "s", v: cell.v ?? "" }),
                                f: cell.f.startsWith("=") ? cell.f.slice(1) : cell.f
                            };
                        }
                    });
                });

                if (Array.isArray(sh.mergeData) && sh.mergeData.length > 0) {
                    ws["!merges"] = sh.mergeData.map((m) => ({
                        s: { r: m.startRow, c: m.startColumn },
                        e: { r: m.endRow, c: m.endColumn }
                    }));
                }

                if (sh.columnData) {
                    ws["!cols"] = Array.from({ length: maxCol + 1 }, (_, c) => ({
                        wpx: Number(sh.columnData[c]?.w) || 100
                    }));
                }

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

    const handleClose = () => {
        if (hasUnsavedChanges && !window.confirm("You have unsaved changes. Close without saving?")) {
            return;
        }
        onClose();
    };

    if (!isOpen || !file) return null;

    return createPortal(
        <div className="fixed inset-0 z-[900] flex flex-col bg-[#F8FAFC] overflow-hidden">
            {/* Top Header */}
            <div className="flex items-center justify-between px-4 py-2.5 bg-white border-b border-slate-200 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h2 className="text-sm font-bold text-slate-900 truncate">{file.name || "Untitled Spreadsheet"}</h2>
                            {hasUnsavedChanges && (
                                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                                    Unsaved
                                </span>
                            )}
                        </div>
                        <p className="text-[11px] text-slate-500">Full Excel Engine (Formulas, Merge, Borders, Filter, Sort, Validation &amp; Conditional Formatting)</p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={handleDownloadXlsx}
                        disabled={loadingSheet}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
                    >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download .xlsx</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving || loadingSheet}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition cursor-pointer disabled:opacity-60 shadow-sm"
                    >
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span>{saving ? "Saving..." : "Save"}</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                        title="Close"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Univer Sheets Canvas */}
            <div className="relative flex-1 min-h-0 w-full bg-white">
                {loadingSheet && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/80">
                        <div className="flex items-center gap-2 text-sm font-semibold text-slate-600">
                            <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                            <span>Loading Excel workspace...</span>
                        </div>
                    </div>
                )}
                <div ref={containerRef} className="w-full h-full" />
            </div>
        </div>,
        document.body
    );
};

export default SpreadsheetEditorModal;
