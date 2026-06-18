import { DataTypes } from 'sequelize';
import sequelize from '../config/database.js';

const QRToken = sequelize.define('QRToken', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  order_id: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  bill_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  token: {
    type: DataTypes.STRING,
    allowNull: false
  },
  is_used: {
    type: DataTypes.BOOLEAN,
    defaultValue: false
  },
  used_at: {
    type: DataTypes.DATE,
    allowNull: true
  },
  item_id: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  item_index: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  }
}, {
  tableName: 'qr_tokens',
  timestamps: true,
  hooks: {
    afterFind: async (result, options) => {
      // Auto-heal legacy tokens missing a bill_id upon any find operation (like scanning)
      if (!result) return;
      
      const records = Array.isArray(result) ? result : [result];
      for (const record of records) {
        if (record && !record.bill_id && record.order_id) {
          try {
            const [firstBill] = await sequelize.query(
              'SELECT id FROM order_day_bills WHERE order_id = ? ORDER BY bill_date ASC LIMIT 1',
              { replacements: [record.order_id], type: sequelize.QueryTypes.SELECT }
            );
            if (firstBill && firstBill.id) {
              record.bill_id = firstBill.id;
              // Silently update the database to persist the fix
              await sequelize.query(
                'UPDATE qr_tokens SET bill_id = ? WHERE id = ?',
                { replacements: [firstBill.id, record.id] }
              );
            }
          } catch (err) {
            console.error('Error auto-healing QR token in afterFind hook:', err);
          }
        }
      }
    }
  }
});

export default QRToken;
