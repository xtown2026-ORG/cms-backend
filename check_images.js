import sequelize from './config/database.js';
import { Item } from './models/index.js';

async function check() {
  await sequelize.authenticate();
  const items = await Item.findAll({
    attributes: ['id', 'name_en', 'image_path']
  });
  console.log("Items:");
  for (const item of items) {
    if (item.image_path && item.image_path.includes('177254')) {
      console.log(item.dataValues);
    }
  }
  process.exit(0);
}
check();
