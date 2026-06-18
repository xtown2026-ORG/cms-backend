
import { Sequelize, DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const addEmpCodeColumn = async () => {
    try {
        const queryInterface = sequelize.getQueryInterface();
        const tableInfo = await queryInterface.describeTable('orders');

        if (!tableInfo.emp_code) {
            console.log('Adding emp_code column to orders table...');
            await queryInterface.addColumn('orders', 'emp_code', {
                type: DataTypes.STRING(50),
                allowNull: true
            });
            console.log('Column emp_code added successfully.');
        } else {
            console.log('Column emp_code already exists.');
        }

        // Checking if we should remove employee_id if it's no longer used, 
        // but for now let's just ensure emp_code exists.

    } catch (error) {
        console.error('Error adding column:', error);
    } finally {
        await sequelize.close();
    }
};

addEmpCodeColumn();
