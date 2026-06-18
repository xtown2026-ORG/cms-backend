
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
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

        const [rows] = await connection.execute('SELECT id, name FROM units');
        console.log('--- UNITS ---');
        rows.forEach(r => console.log(`ID: ${r.id}, Name: '${r.name}'`));
        console.log('------------');
        await connection.end();
    } catch (err) {
        console.error(err);
    }
}

listUnits();
