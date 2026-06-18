
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const verifyStructure = async () => {
    let connection;
    try {
        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: process.env.DB_PORT || 3306
        });

        console.log("--- ORDERS TABLE STRUCTURE ---");
        const [columns] = await connection.execute("DESCRIBE `orders`");
        const colNames = columns.map(c => c.Field);
        console.table(columns.map(c => ({ Field: c.Field, Type: c.Type })));

        if (colNames.includes('employee_id')) {
            console.log("\n✅ SUCCESS: 'employee_id' column is present.");
        } else {
            console.error("\n❌ FAILURE: 'employee_id' column is MISSING.");
        }

        if (!colNames.includes('emp_code')) {
            console.log("✅ SUCCESS: 'emp_code' column is absent (cleaned up).");
        } else {
            console.warn("⚠️ NOTICE: 'emp_code' column still exists in DB (harmless, but unneeded).");
        }

    } catch (error) {
        console.error('Error:', error);
    } finally {
        if (connection) await connection.end();
    }
};

verifyStructure();
