
import * as XLSX from 'xlsx';
import fs from 'fs';

/* ============================
   EXCEL PARSING SERVICE
============================ */
export const parseExcel = (input) => {
    try {
        let workbook;
        if (typeof input === 'string') {
            // Read file from disk manually to ensure reliability
            const fileBuffer = fs.readFileSync(input);
            workbook = XLSX.read(fileBuffer, { type: 'buffer' });
        } else {
            workbook = XLSX.read(input, { type: 'buffer' });
        }

        const sheetName = workbook.SheetNames[0]; // Read First Sheet
        const sheet = workbook.Sheets[sheetName];

        // Convert Sheet to JSON
        const data = XLSX.utils.sheet_to_json(sheet, { defval: null });
        return data;
    } catch (error) {
        throw new Error(`Excel Parse Error: ${error.message}`);
    }
};

/* ============================
   VALIDATION HELPERS
============================ */
export const validateRequiredColumns = (row, columns) => {
    const missing = columns.filter(col => !row[col] && row[col] !== 0);
    if (missing.length > 0) {
        return `Missing required fields: ${missing.join(', ')}`;
    }
    return null;
};

/* ============================
   TEMPLATE GENERATOR
============================ */
export const generateExcelTemplate = (headers, data = []) => {
    try {
        const ws = XLSX.utils.json_to_sheet(data, { header: headers });
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Template');

        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        return buffer;
    } catch (error) {
        throw new Error(`Template Generation Error: ${error.message}`);
    }
};
