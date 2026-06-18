import sequelize from './config/database.js';
import process from 'process';

async function checkSchema() {
    try {
        const [results] = await sequelize.query('SHOW COLUMNS FROM units');
        console.log('--- UNIT COLUMNS ---');
        console.log(JSON.stringify(results, null, 2));

        const [data] = await sequelize.query('SELECT * FROM units');
        console.log('--- UNIT DATA RAW ---');
        console.log(JSON.stringify(data, null, 2));

        process.exit(0);
    } catch (e) {
        console.error('Error fetching schema:', e);
        process.exit(1);
    }
}

checkSchema();
