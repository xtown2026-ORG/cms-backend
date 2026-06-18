
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '.env') });

async function listUnits() {
    try {
        const connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: process.env.DB_PORT || 3306
        });

        const [rows] = await connection.execute('SELECT * FROM units');
        const output = JSON.stringify(rows, null, 2);
        fs.writeFileSync('units_list_output.txt', output);
        await connection.end();
        process.exit(0);
    } catch (err) {
        fs.writeFileSync('units_list_output.txt', 'Error: ' + err.message);
        process.exit(1);
    }
}

listUnits();
