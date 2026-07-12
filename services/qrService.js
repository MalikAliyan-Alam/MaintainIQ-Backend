const QRCode = require('qrcode');

const generateAssetQR = async (code) => {
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  const assetUrl = `${frontendUrl}/public/asset/${code}`;
  
  try {
    const dataUrl = await QRCode.toDataURL(assetUrl);
    return dataUrl;
  } catch (error) {
    console.error('Failed to generate QR code:', error);
    throw new Error('QR Code generation failed');
  }
};

module.exports = {
  generateAssetQR,
};
