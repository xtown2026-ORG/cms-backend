import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const Item = sequelize.define('Item', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  name_en: {
    type: DataTypes.STRING,
    allowNull: false
  },
  name_ta: {
    type: DataTypes.STRING,
    allowNull: false
  },
  description_en: {
    type: DataTypes.TEXT,
    allowNull: true
  },

  description_ta: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  category: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'General'
  },
  price: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false
  },

  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  },
  image_path: {
    type: DataTypes.STRING,
    allowNull: true
  }
}, {
  tableName: 'items',
  timestamps: true,
  paranoid: true,
  deletedAt: 'deleted_at'
});

export default Item;

