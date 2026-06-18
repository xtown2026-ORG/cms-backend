import axios from 'axios';

async function checkProductionImages() {
  try {
    const res = await axios.get('https://api.prithviinnerwears.com/api/items?limit=100');
    const items = res.data.items || res.data.data || [];
    console.log("Found", items.length, "items.");
    const issueItems = items.filter(i => i.image_path && i.image_path.includes('177254'));
    if (issueItems.length > 0) {
      console.log('Items with 177254 in path:', issueItems.map(i => ({ id: i.id, path: i.image_path })));
    } else {
      console.log('No items found with 177254 in path. Here are the first 5 item image paths:');
      console.log(items.slice(0, 5).map(i => ({ id: i.id, path: i.image_path })));
    }
  } catch (err) {
    console.error("Error fetching items:", err.message);
  }
}

checkProductionImages();
