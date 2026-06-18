import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const MenuPlan = sequelize.define('MenuPlan', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    date: {
        type: DataTypes.DATEONLY,
        allowNull: false
    },
    meal_type: {
        type: DataTypes.ENUM('Breakfast', 'Lunch', 'Dinner', 'Snack'),
        allowNull: false
    },
    item_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: {
            model: 'items',
            key: 'id'
        },
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE'
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    }
}, {
    tableName: 'menu_plans',
    timestamps: true,
    indexes: [
        {
            unique: true,
            fields: ['date', 'meal_type', 'item_id'],
            name: 'unique_menu_item_per_meal'
        },
        {
            fields: ['date']
        }
    ]
});

export default MenuPlan;
