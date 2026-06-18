import sequelize from '../config/database.js';
import User from './User.js';
import Unit from './Unit.js';
import Item from './Item.js';
import Order from './Order.js';
import OrderDayBill from './OrderDayBill.js';
import OrderItem from './OrderItem.js';
import QRToken from './qr.js';
import Employee from './Employee.js';
import MenuPlan from './MenuPlan.js';



// Define associations


User.belongsTo(Unit, { foreignKey: 'unit_id', as: 'unit' });
Unit.hasMany(User, { foreignKey: 'unit_id', as: 'users' });

Order.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Order.belongsTo(Employee, { foreignKey: 'employee_id', as: 'employee' });
Order.belongsTo(Unit, { foreignKey: 'unit_id', as: 'unit' });
Order.hasMany(OrderDayBill, { foreignKey: 'order_id', as: 'dayBills' });

OrderDayBill.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });
OrderDayBill.hasMany(OrderItem, { foreignKey: 'order_day_bill_id', as: 'items' });

OrderItem.belongsTo(OrderDayBill, { foreignKey: 'order_day_bill_id', as: 'dayBill' });
OrderItem.belongsTo(Item, { foreignKey: 'item_id', as: 'item' });

User.hasMany(Order, { foreignKey: 'user_id', as: 'orders' });

Order.hasMany(QRToken, { foreignKey: 'order_id', as: 'qrTokens' });
QRToken.belongsTo(Order, { foreignKey: 'order_id', as: 'order' });

MenuPlan.belongsTo(Item, { foreignKey: 'item_id', as: 'item' });
Item.hasMany(MenuPlan, { foreignKey: 'item_id', as: 'menuPlans' });




export {
  sequelize,
  User,
  Unit,
  Item,
  Order,
  OrderDayBill,
  OrderItem,
  QRToken,
  Employee,
  MenuPlan
};

