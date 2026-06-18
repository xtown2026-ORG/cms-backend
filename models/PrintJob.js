import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const PrintJob = sequelize.define('PrintJob', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    order_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    unit_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    status: {
        type: DataTypes.ENUM('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'),
        defaultValue: 'PENDING'
    },
    attempt_count: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    max_attempts: {
        type: DataTypes.INTEGER,
        defaultValue: 3
    },
    last_error: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    payload: {
        type: DataTypes.JSON, // Stores the bill data snapshot to avoid re-fetching or data changes affecting print
        allowNull: true
    },
    printer_type: {
        type: DataTypes.STRING, // 'NETWORK', 'USB'
        defaultValue: 'NETWORK'
    },
    printer_config: {
        type: DataTypes.JSON, // { ip: '...', port: 9100 }
        allowNull: true
    }
}, {
    tableName: 'print_jobs',
    timestamps: true,
    indexes: [
        { fields: ['status'] },
        { fields: ['order_id'] } // For quick lookups
    ]
});

export default PrintJob;
