import net from 'net';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { PNG } from 'pngjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ESC/POS commands
const ESC = '\x1B';
const GS = '\x1D';

const commands = {
  INIT: ESC + '@',
  CUT: GS + 'V' + '\x41' + '\x03',
  FEED_LINES: (n) => ESC + 'd' + String.fromCharCode(n),
  SET_ALIGN_LEFT: ESC + 'a' + '\x00',
  SET_ALIGN_CENTER: ESC + 'a' + '\x01',
  SET_ALIGN_RIGHT: ESC + 'a' + '\x02',
  SET_FONT_A: ESC + '!' + '\x00',
  SET_BOLD_ON: ESC + 'E' + '\x01',
  SET_BOLD_OFF: ESC + 'E' + '\x00',
  HORIZONTAL_LINE: '-'.repeat(32) + '\n',
  // Page Mode Commands
  PAGE_MODE: ESC + 'L',
  STD_MODE: ESC + 'S',
  PRINT_PAGE: '\x0C', // FF
  SET_AREA: ESC + 'W',
  SET_DIRECTION: ESC + 'T',
};

// -------------- SEND COMMAND --------------
const sendCommand = (socket, command) => {
  return new Promise((resolve, reject) => {
    if (Buffer.isBuffer(command)) {
      socket.write(command, (err) => (err ? reject(err) : resolve()));
    } else {
      socket.write(command, 'binary', (err) =>
        err ? reject(err) : resolve()
      );
    }
  });
};

// -------------- LOGO HANDLER --------------
let cachedLogoBuffer = null;

const loadLogoEscPos = () => {
  if (cachedLogoBuffer !== null) return cachedLogoBuffer;

  try {
    const logoPath = path.join(__dirname, 'prithvi_logo.png');
    if (!fs.existsSync(logoPath)) return null;

    const fileData = fs.readFileSync(logoPath);
    const png = PNG.sync.read(fileData);

    const srcWidth = png.width;
    const srcHeight = png.height;

    const width = 144; // Target width
    const height = 72; // Target height
    const bytesPerRow = Math.ceil(width / 8);
    const imageBytes = Buffer.alloc(bytesPerRow * height);

    let offset = 0;
    const threshold = 150;

    for (let y = 0; y < height; y++) {
      const srcY = Math.min(
        srcHeight - 1,
        Math.floor((y + 0.5) * srcHeight / height)
      );

      for (let xByte = 0; xByte < bytesPerRow; xByte++) {
        let byte = 0;

        for (let bit = 0; bit < 8; bit++) {
          const x = xByte * 8 + bit;
          if (x >= width) continue;

          const srcX = Math.min(
            srcWidth - 1,
            Math.floor((x + 0.5) * srcWidth / width)
          );

          const idx = (srcWidth * srcY + srcX) << 2;
          const r = png.data[idx];
          const g = png.data[idx + 1];
          const b = png.data[idx + 2];
          const a = png.data[idx + 3];

          const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
          if (a > 128 && luminance < threshold) byte |= 0x80 >> bit;
        }

        imageBytes[offset++] = byte;
      }
    }

    const xL = bytesPerRow & 0xff;
    const xH = (bytesPerRow >> 8) & 0xff;
    const yL = height & 0xff;
    const yH = (height >> 8) & 0xff;

    const header = Buffer.from([
      0x1d, 0x76, 0x30, 0x00,
      xL, xH, yL, yH,
    ]);

    cachedLogoBuffer = Buffer.concat([header, imageBytes]);
  } catch (err) {
    console.error('[Printer] Logo load error:', err.message);
    cachedLogoBuffer = null;
  }

  return cachedLogoBuffer;
};

// Start preloading logo
loadLogoEscPos();

// -------------- PNG TO ESC/POS CONVERTER --------------
const convertPngToEscPos = (pngBuffer) => {
  try {
    const png = PNG.sync.read(pngBuffer);
    const srcWidth = png.width;
    const srcHeight = png.height;

    // For QR codes, keep original size (usually 200x200 or similar)
    const width = srcWidth;
    const height = srcHeight;
    const bytesPerRow = Math.ceil(width / 8);
    const imageBytes = Buffer.alloc(bytesPerRow * height);

    let offset = 0;
    const threshold = 150;

    for (let y = 0; y < height; y++) {
      for (let xByte = 0; xByte < bytesPerRow; xByte++) {
        let byte = 0;

        for (let bit = 0; bit < 8; bit++) {
          const x = xByte * 8 + bit;
          if (x >= width) continue;

          const idx = (srcWidth * y + x) << 2;
          const r = png.data[idx];
          const g = png.data[idx + 1];
          const b = png.data[idx + 2];
          const a = png.data[idx + 3];

          const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
          if (a > 128 && luminance < threshold) byte |= 0x80 >> bit;
        }

        imageBytes[offset++] = byte;
      }
    }

    const xL = bytesPerRow & 0xff;
    const xH = (bytesPerRow >> 8) & 0xff;
    const yL = height & 0xff;
    const yH = (height >> 8) & 0xff;

    const header = Buffer.from([
      0x1d, 0x76, 0x30, 0x00,
      xL, xH, yL, yH,
    ]);

    return Buffer.concat([header, imageBytes]);
  } catch (err) {
    console.error('[Printer] PNG conversion error:', err.message);
    return null;
  }
};

// -------------- PRINT BILL DIRECTLY --------------
export const printBill = async (unit, orderDayBill, order, products, qrBuffer = null) => {
  return new Promise((resolve, reject) => {
    if (!unit || !unit.printer_ip || !unit.printer_port) {
      return reject(new Error('Invalid printer configuration'));
    }

    const socket = new net.Socket();
    socket.setTimeout(5000);

    socket.on('connect', async () => {
      try {
        await sendCommand(socket, commands.INIT);

        // 1. Logo
        const logo = loadLogoEscPos();
        if (logo) {
          await sendCommand(socket, commands.SET_ALIGN_CENTER);
          await sendCommand(socket, logo);
          await sendCommand(socket, '\n');
        }

        // 2. Unit Name
        const unitName = (unit.name || '')
          .toString()
          .replace(/[^\x20-\x7E]/g, '');

        if (unitName) {
          await sendCommand(socket, commands.SET_ALIGN_CENTER);
          await sendCommand(socket, unitName + '\n');
        }

        // 3. Separator
        await sendCommand(socket, commands.SET_ALIGN_LEFT);
        await sendCommand(socket, commands.HORIZONTAL_LINE);

        // 4. Header Info
        await sendCommand(
          socket,
          `Txn:${order.id}  Bill:${orderDayBill.id}\n`
        );
        await sendCommand(
          socket,
          `Date:${new Date(orderDayBill.bill_date).toLocaleDateString('en-IN')}\n`
        );
        await sendCommand(socket, commands.HORIZONTAL_LINE);

        // 6. Products (Simplified for Slips)
        for (const item of products) {
            const product = item.item || item.product; // Handle both structures
            const name = (product?.name_en || 'Item').replace(/[^\x20-\x7E]/g, '');
            const qty = item.quantity;
            const price = Number(item.total_price || 0).toFixed(2);

            // Single item slip format: "Item Name x 1" with price on next line or same line
            if (products.length === 1 && qty === 1) {
                await sendCommand(socket, commands.SET_BOLD_ON);
                await sendCommand(socket, `${name} x 1\n`);
                await sendCommand(socket, commands.SET_BOLD_OFF);
            } else {
                const left = `${name} x ${qty}`;
                const right = `Rs ${price}`;

                const maxWidth = 32;
                const rightLen = right.length;
                const leftMax = Math.max(0, maxWidth - rightLen - 1);
                const trimmedLeft =
                    left.length > leftMax ? left.slice(0, leftMax) : left;

                const spaces = ' '.repeat(
                    Math.max(1, maxWidth - trimmedLeft.length - rightLen)
                );

                await sendCommand(socket, trimmedLeft + spaces + right + '\n');
            }
        }

        await sendCommand(socket, commands.HORIZONTAL_LINE);

        // 7. Payment Info
        const mode = {
          UPI: 'UPI Payment',
          CASH: 'Paid by Cash',
          FREE: 'Free Meals',
          GUEST: 'Guest',
          PENDING: 'Pending',
        }[order.payment_mode] || order.payment_mode;

        await sendCommand(socket, `Payment Mode: ${mode}\n`);

        // 8. Total
        let total = 0;
        for (const i of products) total += Number(i.total_price || 0);

        await sendCommand(socket, `Total: Rs ${total.toFixed(2)}\n`);

        // 9. QR Code (Bottom Center)
        if (qrBuffer) {
          const qrEscPos = convertPngToEscPos(qrBuffer);
          if (qrEscPos) {
            await sendCommand(socket, commands.SET_ALIGN_CENTER);
            await sendCommand(socket, qrEscPos);
            await sendCommand(socket, commands.SET_ALIGN_LEFT);
          }
        }

        // 10. Cut
        await sendCommand(socket, commands.FEED_LINES(1));
        await sendCommand(socket, commands.CUT);

        socket.end();
        resolve({ success: true, message: 'Printed successfully' });

      } catch (err) {
        socket.destroy();
        reject(err);
      }
    });

    socket.on('error', (err) => reject(err));
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('Printer timeout'));
    });

    console.log("CONNECTING TO PRINTER:", unit.printer_ip, unit.printer_port);
    socket.connect(unit.printer_port, unit.printer_ip);
  });
};

// -------------- PING --------------
export const pingPrinter = async (unit) => {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    socket.setTimeout(2000);

    socket.on('connect', async () => {
      try {
        await sendCommand(socket, commands.INIT);
        socket.end();
        resolve(true);
      } catch (err) {
        socket.destroy();
        reject(err);
      }
    });

    socket.on('error', reject);
    socket.on('timeout', () =>
      reject(new Error('Printer ping timeout'))
    );

    socket.connect(unit.printer_port, unit.printer_ip);
  });
};

// Legacy support (noop)
export const initPrinterWorker = () => {
  console.log('Printer worker skipped (Direct printing mode enabled)');
};
