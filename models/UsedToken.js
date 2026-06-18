import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const UsedToken = sequelize.define('UsedToken', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  token_hash: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  employee_id: {
    type: DataTypes.UUID,
    allowNull: false
  },
  used_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  }
}, {
  tableName: 'used_tokens',
  timestamps: false
});

export default UsedToken;
