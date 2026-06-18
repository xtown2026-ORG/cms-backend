
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const diag = async () => {
    let connection;
    try {
        console.log(`Connecting to ${process.env.DB_NAME} on ${process.env.DB_HOST}...`);
        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: process.env.DB_PORT || 3306
        });

        console.log('Connected.');

        // Describe orders
        console.log("\n--- ORDERS TABLE COLUMNS ---");
        const [columns] = await connection.execute("DESCRIBE `orders`");
        console.table(columns.map(c => ({ Field: c.Field, Type: c.Type, Null: c.Null })));

        const empCodeExists = columns.find(c => c.Field === 'emp_code');
        if (empCodeExists) {
            console.log("\nSUCCESS: 'emp_code' column EXISTS.");
        } else {
            console.error("\nFAILURE: 'emp_code' column DOES NOT EXIST.");

            // Try adding it right here if missing
            console.log("Attempting to ADD 'emp_code' now...");
            await connection.execute("ALTER TABLE `orders` ADD COLUMN `emp_code` VARCHAR(50) NULL");
            console.log("Added 'emp_code'. Verifying...");
            const [columns2] = await connection.execute("DESCRIBE `orders`");
            if (columns2.find(c => c.Field === 'emp_code')) {
                console.log("SUCCESS: Added and verified.");
            } else {
                console.error("FAILURE: Could not add column.");
            }
        }

    } catch (error) {
        console.error('DIAG ERROR:', error);
    } finally {
        if (connection) await connection.end();
    }
};

diag();
